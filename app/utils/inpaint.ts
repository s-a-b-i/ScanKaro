/**
 * Removes fingers, thumbs and other obstacles from a page, on the device.
 *
 * 1. Only the obstacle goes. Inside the area the user painted, large solid non-paper
 *    blobs (a finger, skin colour, its dark core) are the obstacle; thin dark strokes next
 *    to it (text, table lines) are page content and stay exactly as they are.
 * 2. Lines are rebuilt. A horizontal or vertical rule (table, form line, underline) that
 *    enters the obstacle on one side and leaves on the other is drawn straight across, in
 *    its own colour, row by row, so its thickness is kept.
 * 3. The rest of the obstacle is filled from the surrounding paper with a push-pull fill
 *    (smooth, matches the paper's colour and shading, no seams).
 * Text that was completely hidden under the finger can't be recovered.
 *
 * All GPU images are opaque (colour and weight are kept apart), so the result doesn't
 * depend on how a GPU stores transparency.
 */
import {
  AlphaType,
  ColorType,
  FilterMode,
  MipmapMode,
  PaintStyle,
  Skia,
  SkImage,
  StrokeCap,
  StrokeJoin,
  TileMode,
} from '@shopify/react-native-skia';

import { inkPath } from './ink';
import { lightingMap, makeSurface } from './scanFilter';
import { loadImage, saveJpeg, type SavedImage } from './skiaImage';

export type EraseStroke = { points: number[]; width: number };

/** which = 0: weighted colour (c * a); which = 1: the weight a (grey). Paper only feeds the fill. */
const SOURCE_SKSL = `
uniform shader image;
uniform shader paper;
uniform shader mask;
uniform float which;
half4 main(float2 p) {
  half3 c = image.eval(p).rgb;
  half3 bg = max(paper.eval(p).rgb, half3(0.05));
  half l = dot(c, half3(0.299, 0.587, 0.114)) / dot(bg, half3(0.299, 0.587, 0.114));
  half a = (1.0 - mask.eval(p).r) * smoothstep(0.78, 0.92, l);
  return which < 0.5 ? half4(c * a, 1.0) : half4(half3(a), 1.0);
}
`;
/** Coarsest level: plain colour (white where nothing fed it). */
const NORMALIZE_SKSL = `
uniform shader col;
uniform shader wgt;
half4 main(float2 p) {
  half a = wgt.eval(p).r;
  if (a < 0.002) return half4(1.0);
  return half4(clamp(col.eval(p).rgb / a, 0.0, 1.0), 1.0);
}
`;
/** One level up: keep this level's weighted colour, fill the rest from the level below. */
const PULL_SKSL = `
uniform shader col;
uniform shader wgt;
uniform shader below;
half4 main(float2 p) {
  half a = clamp(wgt.eval(p).r, 0.0, 1.0);
  return half4(clamp(col.eval(p).rgb + (1.0 - a) * below.eval(p).rgb, 0.0, 1.0), 1.0);
}
`;
/** Final: the page outside the removed area; inside it, rebuilt lines, else paper fill. */
const COMPOSE_SKSL = `
uniform shader image;
uniform shader fill;
uniform shader mask;
uniform shader lineColor;
uniform shader lineMask;
half4 main(float2 p) {
  half m = mask.eval(p).r;
  half3 inside = mix(fill.eval(p).rgb, lineColor.eval(p).rgb, lineMask.eval(p).r);
  return half4(mix(image.eval(p).rgb, inside, m), 1.0);
}
`;

const compiled: Record<string, ReturnType<typeof Skia.RuntimeEffect.Make>> = {};
function run(key: string, sksl: string, w: number, h: number, children: SkImage[], uniforms: number[] = []): SkImage {
  compiled[key] ??= Skia.RuntimeEffect.Make(sksl);
  const effect = compiled[key];
  if (!effect) throw new Error('Could not compile the fill shader.');
  const paint = Skia.Paint();
  paint.setShader(
    effect.makeShaderWithChildren(
      uniforms,
      children.map((img) =>
        img.makeShaderOptions(
          TileMode.Clamp,
          TileMode.Clamp,
          FilterMode.Linear,
          MipmapMode.None,
          Skia.Matrix().scale(w / img.width(), h / img.height()),
        ),
      ),
    ),
  );
  const s = makeSurface(w, h);
  s.getCanvas().drawRect(Skia.XYWHRect(0, 0, w, h), paint);
  s.flush();
  return s.makeImageSnapshot();
}

function half(img: SkImage): SkImage {
  const w = Math.max(1, Math.ceil(img.width() / 2));
  const h = Math.max(1, Math.ceil(img.height() / 2));
  const s = makeSurface(w, h);
  s.getCanvas().drawImageRectOptions(img, Skia.XYWHRect(0, 0, img.width(), img.height()), Skia.XYWHRect(0, 0, w, h), FilterMode.Linear, MipmapMode.None, null);
  s.flush();
  return s.makeImageSnapshot();
}

function readRgba(img: SkImage, x: number, y: number, w: number, h: number): Uint8Array {
  const px = img.readPixels(x, y, { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  if (!px) throw new Error('Could not read the page.');
  return px instanceof Uint8Array ? px : new Uint8Array(px.buffer);
}

/** Opaque full-size image (black outside the box) from RGBA pixels of a box. */
function boxImage(rgba: Uint8Array, bx: number, by: number, bw: number, bh: number, w: number, h: number): SkImage {
  const img = Skia.Image.MakeImage(
    { width: bw, height: bh, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul },
    Skia.Data.fromBytes(rgba),
    bw * 4,
  );
  if (!img) throw new Error('Could not build the mask.');
  const s = makeSurface(w, h);
  const c = s.getCanvas();
  c.clear(Skia.Color('black'));
  c.drawImage(img, bx, by);
  s.flush();
  return s.makeImageSnapshot();
}

/** Square erode (grow = false) or dilate (grow = true) of a 0/1 mask, separable, O(n) per row. */
export function morph(m: Uint8Array, w: number, h: number, r: number, grow: boolean): Uint8Array {
  const pass = (src: Uint8Array, len: number, lines: number, at: (line: number, k: number) => number) => {
    const out = new Uint8Array(src.length);
    const acc = new Int32Array(len + 1);
    for (let line = 0; line < lines; line++) {
      // Prefix sums of 1s along the line; a window is all-1 / any-1 by its sum.
      acc[0] = 0;
      for (let k = 0; k < len; k++) acc[k + 1] = acc[k] + src[at(line, k)];
      for (let k = 0; k < len; k++) {
        const a = Math.max(0, k - r);
        const b = Math.min(len - 1, k + r);
        const sum = acc[b + 1] - acc[a];
        out[at(line, k)] = grow ? (sum > 0 ? 1 : 0) : sum === b - a + 1 ? 1 : 0;
      }
    }
    return out;
  };
  const rows = pass(m, w, h, (y, x) => y * w + x);
  return pass(rows, h, w, (x, y) => y * w + x);
}

/**
 * Inside the painted area: what really is the obstacle, and which rules to rebuild across
 * it. `page` / `paper` are RGBA of the box; `painted` is 0/1 per pixel of the box.
 */
export function analyseArea(page: Uint8Array, paper: Uint8Array, painted: Uint8Array, bw: number, bh: number, long: number) {
  const n = bw * bh;
  const ratio = new Float32Array(n);
  const nonPaper = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const l = 0.299 * page[o] + 0.587 * page[o + 1] + 0.114 * page[o + 2];
    const pl = Math.max(0.299 * paper[o] + 0.587 * paper[o + 1] + 0.114 * paper[o + 2], 12);
    ratio[i] = l / pl;
    // Colour direction against clean paper's: skin and most objects aren't paper-coloured.
    const ps = paper[o] + paper[o + 1] + paper[o + 2] + 1;
    const cs = page[o] + page[o + 1] + page[o + 2] + 1;
    const chroma = Math.abs(page[o] / cs - paper[o] / ps) + Math.abs(page[o + 2] / cs - paper[o + 2] / ps);
    nonPaper[i] = ratio[i] < 0.82 || chroma > 0.05 ? 1 : 0;
  }
  // Opening drops anything thinner than ~2r (text strokes, rules); a finger stays.
  const r = Math.max(3, Math.round(long * 0.004));
  let obstacle = morph(morph(nonPaper, bw, bh, r, false), bw, bh, r, true);
  // Only obstacles at the painting count.
  const nearPaint = morph(painted, bw, bh, Math.round(r * 1.5), true);
  let found = 0;
  for (let i = 0; i < n; i++) {
    obstacle[i] = obstacle[i] && nearPaint[i] ? 1 : 0;
    found += obstacle[i];
  }
  // The finger itself, before growing over its rim (lines are followed up to it).
  const core = obstacle.slice();
  if (found === 0) {
    // Nothing blob-like (a pen mark, a stain): remove exactly what was painted.
    obstacle = painted.slice();
  } else {
    // Grow over the finger's blurry rim, and take in the soft shadow it casts: pixels near
    // it that are a little darker than paper but not ink (text in the shadow stays).
    // The camera blurs the finger's outline: near it, also take pixels whose colour is a
    // blend of the finger's colour and the paper (its soft edge). Text and rules are dark
    // and neutral, not on that blend, so they stay.
    const rim = morph(obstacle, bw, bh, r, true);
    const around = morph(obstacle, bw, bh, r * 3, true);
    const fc = [0, 0, 0];
    let fn = 0;
    for (let i = 0; i < n; i++)
      if (core[i]) {
        fc[0] += page[i * 4];
        fc[1] += page[i * 4 + 1];
        fc[2] += page[i * 4 + 2];
        fn++;
      }
    for (let c = 0; c < 3; c++) fc[c] /= Math.max(1, fn);
    for (let i = 0; i < n; i++) {
      if (rim[i] || !around[i]) continue;
      const o = i * 4;
      // Position along paper -> finger colour, and distance off that line.
      const d0 = fc[0] - paper[o];
      const d1 = fc[1] - paper[o + 1];
      const d2 = fc[2] - paper[o + 2];
      const len2 = d0 * d0 + d1 * d1 + d2 * d2;
      if (len2 < 400) continue;
      const p0 = page[o] - paper[o];
      const p1 = page[o + 1] - paper[o + 1];
      const p2 = page[o + 2] - paper[o + 2];
      const alpha = (p0 * d0 + p1 * d1 + p2 * d2) / len2;
      const off = Math.hypot(p0 - alpha * d0, p1 - alpha * d1, p2 - alpha * d2);
      if (alpha > 0.06 && alpha < 1.2 && off < 18) rim[i] = 1;
    }
    const reach = morph(obstacle, bw, bh, r * 3, true);
    const soft = new Float32Array(n);
    // Smoothed darkness (5x5 box) so a shadow is judged by its area, not single pixels.
    for (let y = 2; y < bh - 2; y++)
      for (let x = 2; x < bw - 2; x++) {
        let sum = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) sum += ratio[(y + dy) * bw + x + dx];
        soft[y * bw + x] = sum / 25;
      }
    for (let i = 0; i < n; i++) {
      // A shadow is smooth: no edge around the pixel (faded letters have edges).
      const shadow = reach[i] && soft[i] > 0 && soft[i] < 0.95 && ratio[i] > 0.8 && Math.abs(ratio[i] - soft[i]) < 0.035;
      obstacle[i] = rim[i] || shadow ? 1 : 0;
    }
  }

  // Rules crossing the obstacle, rebuilt row by row (horizontal) and column by column.
  const minRun = Math.max(8, Math.round(long * 0.004));
  // Printed rules are often light grey and a little blurred: anything clearly darker than
  // paper counts. Text can't pass for a rule: it needs a long straight run, lined up.
  const isInk = (i: number) => ratio[i] < 0.93 && !core[i];
  const lineRgb = new Uint8Array(n * 4);
  const lineMask = new Uint8Array(n);
  /** Ink pixels in a row from `start`, moving by `step` (one 1px gap allowed). */
  const runLength = (start: number, step: number, count: number) => {
    let len = 0;
    let gap = 0;
    for (let k = 0, i = start; k < count; k++, i += step) {
      if (isInk(i)) {
        len++;
        gap = 0;
      } else if (++gap > 1) break;
    }
    return len;
  };
  /** Mostly paper on both sides of the line's first ~12px outside the removed area. */
  const isolated = (start: number, step: number, walk: number) => {
    const across = Math.abs(walk) === 1 ? bw : 1;
    const off = 5;
    let checked = 0;
    let clear = 0;
    for (let k = 0, i = start; k < 12; k++, i += step) {
      if (i < across * off || i >= n - across * off || !isInk(i)) break;
      checked++;
      if (ratio[i - across * off] > 0.94 && ratio[i + across * off] > 0.94) clear++;
    }
    return checked >= 3 && clear / checked >= 0.7;
  };
  const inkColour = (start: number, step: number) => {
    const c = [0, 0, 0];
    let m = 0;
    for (let k = 0, i = start; k < 5; k++, i += step) {
      if (!isInk(i)) continue;
      c[0] += page[i * 4];
      c[1] += page[i * 4 + 1];
      c[2] += page[i * 4 + 2];
      m++;
    }
    return m ? c.map((v) => v / m) : null;
  };
  /**
   * Walks one row (step 1) or column (step bw). Every obstacle run with a rule on both
   * sides is bridged. A rule on one side only (a table corner under the finger) is
   * extended up to a line already rebuilt across its path (the table's side border).
   */
  const bridge = (lineStart: number, step: number, length: number) => {
    let k = 0;
    while (k < length) {
      if (!obstacle[lineStart + k * step]) {
        k++;
        continue;
      }
      const a = k;
      while (k < length && obstacle[lineStart + k * step]) k++;
      const b = k - 1;
      // A finger at the page edge: the removed area runs off the edge on that side, so a
      // line can only come in from the other side.
      const openL = a >= 2;
      const openR = b <= length - 3;
      if (!openL && !openR) continue;
      const before = lineStart + (openL ? a - 1 : a) * step;
      const after = lineStart + (openR ? b + 1 : b) * step;
      // Ink outside the removed area, plus the line's pixels on the finger's rim (inside the
      // removed area but not under the finger itself).
      const lenL = openL ? runLength(before, -step, Math.min(a, 160)) + runLength(lineStart + a * step, step, b - a + 1) : 0;
      const lenR = openR ? runLength(after, step, Math.min(length - b - 1, 160)) + runLength(lineStart + b * step, -step, b - a + 1) : 0;
      // Both sides line up: one solid piece of rule plus a stub on the other side is enough.
      const both = Math.max(lenL, lenR) >= minRun && Math.min(lenL, lenR) >= 3;
      // A printed rule has paper right beside it; a letter stem has other strokes around it.
      if (!(openL && isolated(before, -step, step)) && !(openR && isolated(after, step, step))) continue;
      const left = both || lenL >= minRun;
      const right = both || lenR >= minRun;
      let from = a;
      let to = b;
      if (!left || !right) {
        // One-sided: only a long rule, and only up to a rebuilt crossing line.
        const side = left ? before : right ? after : -1;
        if (side < 0 || runLength(side, left ? -step : step, 160) < minRun * 3) continue;
        let stop = -1;
        if (left) {
          for (let j = a; j <= b && stop < 0; j++) if (crossesLine(lineStart + j * step, step)) stop = j;
          if (stop < 0) continue;
          to = stop;
        } else {
          for (let j = b; j >= a && stop < 0; j--) if (crossesLine(lineStart + j * step, step)) stop = j;
          if (stop < 0) continue;
          from = stop;
        }
      }
      const c0 = inkColour(left ? before : after, left ? -step : step);
      const c1 = right ? inkColour(after, step) : c0;
      if (!c0 || !c1) continue;
      for (let j = from; j <= to; j++) {
        const t = (j - from + 1) / (to - from + 2);
        const i = lineStart + j * step;
        lineMask[i] = 1;
        lineRgb[i * 4] = c0[0] + (c1[0] - c0[0]) * t;
        lineRgb[i * 4 + 1] = c0[1] + (c1[1] - c0[1]) * t;
        lineRgb[i * 4 + 2] = c0[2] + (c1[2] - c0[2]) * t;
        lineRgb[i * 4 + 3] = 255;
      }
    }
  };
  /** A rebuilt line passes through this pixel across the walking direction. */
  const crossesLine = (i: number, step: number) => {
    const across = step === 1 ? bw : 1;
    return lineMask[i] === 1 && (lineMask[i - across] === 1 || lineMask[i + across] === 1);
  };
  // Lines with a rule on both sides first, then corners against those lines.
  for (let x = 0; x < bw; x++) bridge(x, bw, bh);
  for (let y = 0; y < bh; y++) bridge(y * bw, 1, bw);
  for (let x = 0; x < bw; x++) bridge(x, bw, bh);
  return { obstacle, lineRgb, lineMask };
}

const toRgba = (m: Uint8Array) => {
  const out = new Uint8Array(m.length * 4);
  for (let i = 0; i < m.length; i++) {
    const v = m[i] ? 255 : 0;
    out[i * 4] = v;
    out[i * 4 + 1] = v;
    out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return out;
};

/** Removes the obstacles in the painted strokes (image pixels) and saves a new JPEG. */
export async function eraseAreas(uri: string, strokes: EraseStroke[]): Promise<SavedImage> {
  const base = await loadImage(uri);
  const w = base.width();
  const h = base.height();
  const long = Math.max(w, h);

  // 1. What the user painted (a little wider), as a hard mask, and the box around it.
  const grow = Math.max(4, Math.round(long * 0.004));
  const maskSurface = makeSurface(w, h);
  const mc = maskSurface.getCanvas();
  mc.clear(Skia.Color('black'));
  const pen = Skia.Paint();
  pen.setColor(Skia.Color('white'));
  pen.setStyle(PaintStyle.Stroke);
  pen.setStrokeCap(StrokeCap.Round);
  pen.setStrokeJoin(StrokeJoin.Round);
  let x0 = w;
  let y0 = h;
  let x1 = 0;
  let y1 = 0;
  for (const s of strokes) {
    pen.setStrokeWidth(s.width + grow * 2);
    mc.drawPath(inkPath(s.points, undefined, s.width), pen);
    const reach = s.width / 2 + grow * 2;
    for (let i = 0; i < s.points.length; i += 2) {
      x0 = Math.min(x0, s.points[i] - reach);
      x1 = Math.max(x1, s.points[i] + reach);
      y0 = Math.min(y0, s.points[i + 1] - reach);
      y1 = Math.max(y1, s.points[i + 1] + reach);
    }
  }
  maskSurface.flush();
  // Margin: room for rules to be followed outside the painting.
  const pad = Math.round(long * 0.05);
  const bx = Math.max(0, Math.floor(x0 - pad));
  const by = Math.max(0, Math.floor(y0 - pad));
  const bw = Math.min(w, Math.ceil(x1 + pad)) - bx;
  const bh = Math.min(h, Math.ceil(y1 + pad)) - by;
  if (bw < 2 || bh < 2) return saveJpeg(base, 92, 'page');

  // 2. In that box: the real obstacle, and the rules to rebuild.
  const paper = lightingMap(base, false);
  const paperBox = makeSurface(bw, bh);
  paperBox.getCanvas().drawImageRectOptions(
    paper,
    Skia.XYWHRect((bx * paper.width()) / w, (by * paper.height()) / h, (bw * paper.width()) / w, (bh * paper.height()) / h),
    Skia.XYWHRect(0, 0, bw, bh),
    FilterMode.Linear,
    MipmapMode.None,
    null,
  );
  paperBox.flush();
  const pagePx = readRgba(base, bx, by, bw, bh);
  const paperPx = readRgba(paperBox.makeImageSnapshot(), 0, 0, bw, bh);
  const paintPx = readRgba(maskSurface.makeImageSnapshot(), bx, by, bw, bh);
  const painted = new Uint8Array(bw * bh);
  for (let i = 0; i < painted.length; i++) painted[i] = paintPx[i * 4] > 127 ? 1 : 0;
  const { obstacle, lineRgb, lineMask } = analyseArea(pagePx, paperPx, painted, bw, bh, long);

  const hardMask = boxImage(toRgba(obstacle), bx, by, bw, bh, w, h);
  const linesColor = boxImage(lineRgb, bx, by, bw, bh, w, h);
  const linesMask = boxImage(toRgba(lineMask), bx, by, bw, bh, w, h);
  // Feathered edge so the fill blends in.
  const featherPaint = Skia.Paint();
  featherPaint.setImageFilter(Skia.ImageFilter.MakeBlur(grow * 0.5, grow * 0.5, TileMode.Clamp, null));
  const feathered = makeSurface(w, h);
  feathered.getCanvas().drawImage(hardMask, 0, 0, featherPaint);
  feathered.flush();
  const mask = feathered.makeImageSnapshot();

  // 3. Weighted colour and weights (paper outside the removed area only).
  const cols: SkImage[] = [run('source', SOURCE_SKSL, w, h, [base, paper, mask], [0])];
  const wgts: SkImage[] = [run('source', SOURCE_SKSL, w, h, [base, paper, mask], [1])];

  // 4. Push: halve both until tiny.
  while (Math.max(cols[cols.length - 1].width(), cols[cols.length - 1].height()) > 4) {
    cols.push(half(cols[cols.length - 1]));
    wgts.push(half(wgts[wgts.length - 1]));
  }

  // 5. Pull: from the coarsest level back up.
  const last = cols.length - 1;
  let fill = run('normalize', NORMALIZE_SKSL, cols[last].width(), cols[last].height(), [cols[last], wgts[last]]);
  for (let k = last - 1; k >= 0; k--) {
    fill = run('pull', PULL_SKSL, cols[k].width(), cols[k].height(), [cols[k], wgts[k], fill]);
  }

  // 6. The page everywhere except the removed area: rebuilt lines there, else paper.
  return saveJpeg(run('compose', COMPOSE_SKSL, w, h, [base, fill, mask, linesColor, linesMask]), 92, 'page');
}
