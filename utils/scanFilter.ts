/**
 * Scan filters (Skia; the per-pixel work runs on the GPU).
 *
 * Every filter except Original is built from the same cleaned-up page:
 *  1. Lighting map: the page with all writing removed (a large min/max "closing" on a small
 *     copy, then blurred). It keeps shadows, folds and uneven light, but not text, headings
 *     or small pictures. Dividing the photo by it removes shadows and paper tint.
 *  2. Measured once per page (scale-free, so thumbnails, preview and saved page match):
 *     how dark the ink is, where the paper sits, a black/white threshold, and how blurred
 *     the text edges are.
 *  3. Text sharpening scaled to the measured blur (fine detail + local contrast), then
 *     levels so the faintest real ink becomes dark and the paper becomes white.
 *  4. Each filter only shapes tones and colour from there.
 */
import { AlphaType, ColorType, FilterMode, MipmapMode, Skia, SkImage, SkSurface, TileMode } from '@shopify/react-native-skia';

import type { EnhanceFilter } from './enhance';

export function makeSurface(width: number, height: number): SkSurface {
  const surface = Skia.Surface.MakeOffscreen(width, height) ?? Skia.Surface.Make(width, height);
  if (!surface) throw new Error('Could not allocate an image buffer.');
  return surface;
}

/** `image` scaled to fit within `maxSide` (never upscales), with smooth downsampling. */
export function scaled(image: SkImage, maxSide: number): SkImage {
  const w = image.width();
  const h = image.height();
  const s = Math.min(1, maxSide / Math.max(w, h));
  if (s === 1) return image;
  return resized(image, Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)));
}

function resized(image: SkImage, outW: number, outH: number): SkImage {
  const surface = makeSurface(outW, outH);
  surface
    .getCanvas()
    .drawImageRectOptions(
      image,
      Skia.XYWHRect(0, 0, image.width(), image.height()),
      Skia.XYWHRect(0, 0, outW, outH),
      FilterMode.Linear,
      MipmapMode.Linear,
      null,
    );
  surface.flush();
  return surface.makeImageSnapshot();
}

export function readRgba(image: SkImage): Uint8Array {
  const pixels = image.readPixels(0, 0, {
    width: image.width(),
    height: image.height(),
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  if (!pixels) throw new Error('Could not read image pixels.');
  return pixels instanceof Uint8Array ? pixels : new Uint8Array(pixels.buffer);
}

// ---------------------------------------------------------------------------
// Lighting maps
// ---------------------------------------------------------------------------

/**
 * Lighting of the page without its content. `dark` = false: the paper (bright background,
 * dark writing; a closing removes the writing). `dark` = true: a board (dark background,
 * bright chalk; an opening removes the chalk).
 */
export function lightingMap(base: SkImage, dark: boolean): SkImage {
  const small = scaled(base, 256);
  const w = small.width();
  const h = small.height();
  // Content narrower than ~2r (text, headings, lines, small logos) disappears; large
  // areas such as a shadow keep their edges.
  const r = Math.max(2, Math.round(Math.max(w, h) * 0.05));
  const pad = r * 2 + 4;

  // Padded copy with repeated edges, so the min/max filters never see a transparent border.
  const padded = makeSurface(w + pad * 2, h + pad * 2);
  const fill = Skia.Paint();
  fill.setShader(
    small.makeShaderOptions(
      TileMode.Clamp,
      TileMode.Clamp,
      FilterMode.Linear,
      MipmapMode.None,
      Skia.Matrix().translate(pad, pad),
    ),
  );
  padded.getCanvas().drawRect(Skia.XYWHRect(0, 0, w + pad * 2, h + pad * 2), fill);
  padded.flush();

  const IF = Skia.ImageFilter;
  const morph = dark ? IF.MakeDilate(r, r, IF.MakeErode(r, r)) : IF.MakeErode(r, r, IF.MakeDilate(r, r));
  const paint = Skia.Paint();
  paint.setImageFilter(IF.MakeBlur(r * 0.6, r * 0.6, TileMode.Clamp, morph));
  const out = makeSurface(w, h);
  out.getCanvas().drawImage(padded.makeImageSnapshot(), -pad, -pad, paint);
  out.flush();
  return out.makeImageSnapshot();
}

function blurred(base: SkImage, sigma: number): SkImage {
  const paint = Skia.Paint();
  paint.setImageFilter(Skia.ImageFilter.MakeBlur(sigma, sigma, TileMode.Clamp, null));
  const out = makeSurface(base.width(), base.height());
  out.getCanvas().drawImage(base, 0, 0, paint);
  out.flush();
  return out.makeImageSnapshot();
}

// ---------------------------------------------------------------------------
// Page measurements
// ---------------------------------------------------------------------------

/** Scale-free measurements of one page; see the file comment. */
export type PageStats = {
  /** Paper-normalised luma (paper = ~1) of the darkest real ink, capped so blank pages stay calm. */
  ink: number;
  /** Same, allowed much fainter (receipts, pencil). */
  faintInk: number;
  /** Paper-normalised luma that becomes pure white. */
  white: number;
  /** Black/white split, 0..1 between `ink` and `white`. */
  threshold: number;
  /** The same three for a dark board, measured on the inverted page. */
  boardInk: number;
  boardWhite: number;
  /** Colour of clean paper with its brightness removed (keeps a natural tint). */
  paperTint: [number, number, number];
  /** 1st / 99th percentile per channel of the raw photo (screens and slides). */
  rawLo: [number, number, number];
  rawHi: [number, number, number];
  /** Edge blur as a fraction of the page's long side. */
  blur: number;
  /** Bright writing on a dark background (chalkboard, dark slide): filters work on it inverted. */
  dark: boolean;
  /** Paper grain / sensor noise in well-lit paper (paper-normalised luma). */
  noise: number;
  /** Brightness of the best-lit part of the lighting map (screens: evens out glare and shade). */
  lightHi: number;
};

const ANALYSIS_SIDE = 900;

function percentile(hist: Uint32Array, total: number, q: number): number {
  const target = total * q;
  let sum = 0;
  for (let i = 0; i < hist.length; i++) {
    sum += hist[i];
    if (sum >= target) return i / (hist.length - 1);
  }
  return 1;
}

/** Otsu split of a 256-bin histogram, limited to bins [from, to]. */
function otsu(hist: Uint32Array, from: number, to: number): number {
  let total = 0;
  let sumAll = 0;
  for (let i = from; i <= to; i++) {
    total += hist[i];
    sumAll += i * hist[i];
  }
  if (total === 0) return (from + to) / 2;
  let wB = 0;
  let sumB = 0;
  let best = -1;
  let split = (from + to) / 2;
  for (let i = from; i <= to; i++) {
    wB += hist[i];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += i * hist[i];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      split = i;
    }
  }
  return split;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Box blur of a w*h luma field (radius r), separable, edges clamped. */
function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const k = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / k;
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / k;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/** Running min or max of `len` values (stride `step`) over a (2r+1) window, in O(len) (van Herk). */
function run1d(src: Float32Array, dst: Float32Array, start: number, step: number, len: number, r: number, max: boolean, g: Float32Array, h: Float32Array) {
  const k = 2 * r + 1;
  const pick = max ? (a: number, b: number) => (a > b ? a : b) : (a: number, b: number) => (a < b ? a : b);
  const at = (i: number) => src[start + Math.min(len - 1, Math.max(0, i)) * step];
  // Padded index space [-r, len + r): g = running value from each block's start, h = from its end.
  const n = len + 2 * r;
  for (let i = 0; i < n; i++) g[i] = i % k === 0 ? at(i - r) : pick(g[i - 1], at(i - r));
  for (let i = n - 1; i >= 0; i--) h[i] = i === n - 1 || (i + 1) % k === 0 ? at(i - r) : pick(h[i + 1], at(i - r));
  for (let x = 0; x < len; x++) dst[start + x * step] = pick(h[x], g[x + 2 * r]);
}

/** Running min or max over a (2r+1) square window, separable, edges clamped. */
function rangeFilter(src: Float32Array, w: number, h: number, r: number, max: boolean): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const g = new Float32Array(Math.max(w, h) + 2 * r);
  const hh = new Float32Array(Math.max(w, h) + 2 * r);
  for (let y = 0; y < h; y++) run1d(src, tmp, y * w, 1, w, r, max, g, hh);
  for (let x = 0; x < w; x++) run1d(tmp, out, x, w, h, r, max, g, hh);
  return out;
}

/**
 * Text blur (Gaussian sigma, in pixels of the given field). At the page's steepest edges,
 * edge width = local ink-to-paper range / slope. Slopes are taken on a lightly smoothed
 * copy so paper grain and sensor noise don't pass for sharp edges.
 */
export function estimateBlur(n: Float32Array, w: number, h: number): number {
  const b = boxBlur(n, w, h, 1);
  const lo = rangeFilter(b, w, h, 6, false);
  const hi = rangeFilter(b, w, h, 6, true);
  const slope = new Float32Array(w * h);
  const hist = new Uint32Array(512);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const g = Math.hypot((b[i + 1] - b[i - 1]) / 2, (b[i + w] - b[i - w]) / 2);
      slope[i] = g;
      hist[Math.min(511, Math.round(g * 1024))]++;
    }
  const cut = Math.max(((percentile(hist, w * h, 0.99) * 511) / 1024) * 0.5, 0.01);
  const widths = new Uint32Array(400);
  let count = 0;
  for (let i = 0; i < slope.length; i++) {
    const g = slope[i];
    const amp = hi[i] - lo[i];
    if (g < cut || amp < 0.12) continue;
    widths[Math.min(399, Math.round((amp / g) * 10))]++;
    count++;
  }
  if (count < 50) return 1;
  // Width of a blurred step ~ sqrt(2*pi) * sigma; the 3x3 smoothing adds a fixed amount.
  const width = percentile(widths, count, 0.5) * 39.9;
  const est = Math.sqrt(Math.max(0, (width / 2.5) ** 2 - 0.8));
  // Calibrated on rendered text blurred by known amounts (the 13px window saturates past ~3).
  return est <= 2.7 ? Math.max(0, (est - 1) * 1.18) : 2 + (est - 2.7) * 2.67;
}

/** Luma-inverted copy (dark <-> light) that keeps each pixel's colour difference. */
function invertLuma(px: Uint8Array): Uint8Array {
  const out = new Uint8Array(px.length);
  for (let i = 0; i < px.length; i += 4) {
    const shift = 255 - 2 * (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
    out[i] = Math.max(0, Math.min(255, px[i] + shift));
    out[i + 1] = Math.max(0, Math.min(255, px[i + 1] + shift));
    out[i + 2] = Math.max(0, Math.min(255, px[i + 2] + shift));
    out[i + 3] = 255;
  }
  return out;
}

/**
 * Bright writing on a dark background: the background (median) is dark and the content
 * sits far above it, not below. A dim photo of paper has its content (ink) below the
 * median instead, so it is never mistaken for a board.
 */
export function isDarkBoard(px: Uint8Array, lighting?: Uint8Array): boolean {
  const hist = new Uint32Array(256);
  for (let i = 0; i < px.length; i += 4) hist[Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2])]++;
  const total = px.length / 4;
  const p2 = percentile(hist, total, 0.02);
  const p50 = percentile(hist, total, 0.5);
  const p98 = percentile(hist, total, 0.98);
  if (!(p50 < 0.45 && p98 - p50 > 0.2 && p98 - p50 > 2 * (p50 - p2))) return false;
  if (!lighting) return true;
  // A board is one even surface. A dark ID card or photo has areas of very different
  // brightness, so its lighting map spreads widely: never invert those.
  const lh = new Uint32Array(256);
  for (let i = 0; i < lighting.length; i += 4) lh[Math.round(0.299 * lighting[i] + 0.587 * lighting[i + 1] + 0.114 * lighting[i + 2])]++;
  const lt = lighting.length / 4;
  return percentile(lh, lt, 0.9) - percentile(lh, lt, 0.1) < 0.18;
}

/** Measures a page (any size; works on a ~900px copy). */
export function analyzePage(base: SkImage, paper?: SkImage, board?: SkImage): PageStats {
  const a = scaled(base, ANALYSIS_SIDE);
  const w = a.width();
  const h = a.height();
  const raw0 = readRgba(a);
  const bp = readRgba(resized(board ?? lightingMap(base, true), w, h));
  const dark = isDarkBoard(raw0, bp);
  // A dark board is measured (and later drawn) brightness-inverted, so every filter
  // treats it like paper: dark writing on a light page. Colours keep their hue.
  const px = dark ? invertLuma(raw0) : raw0;
  const pp = dark ? invertLuma(bp) : readRgba(resized(paper ?? lightingMap(base, false), w, h));

  const n = new Float32Array(w * h);
  const hist = new Uint32Array(256);
  const boardHist = new Uint32Array(256);
  const raw = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  for (let i = 0, j = 0; j < w * h; i += 4, j++) {
    const r = px[i];
    const g = px[i + 1];
    const b = px[i + 2];
    raw[0][raw0[i]]++;
    raw[1][raw0[i + 1]]++;
    raw[2][raw0[i + 2]]++;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    const bg = Math.max(0.299 * pp[i] + 0.587 * pp[i + 1] + 0.114 * pp[i + 2], 15);
    const v = Math.min(l / bg, 1);
    n[j] = v;
    hist[Math.round(v * 255)]++;
    const darkBg = Math.max(255 - (0.299 * bp[i] + 0.587 * bp[i + 1] + 0.114 * bp[i + 2]), 15);
    boardHist[Math.round(Math.min((255 - l) / darkBg, 1) * 255)]++;
  }
  const total = w * h;

  const inkRaw = percentile(hist, total, 0.015);
  const white = clamp(percentile(hist, total, 0.6), 0.82, 1);
  // Paper grain / sensor noise (spread of the paper peak). Ink must stand clear of it, so a
  // blank or noisy page is never stretched into speckles, while faint real ink still is.
  const noise = clamp((percentile(hist, total, 0.6) - percentile(hist, total, 0.25)) / 0.93, 0.004, 0.08);
  const ink = Math.min(inkRaw, white - Math.max(0.2, noise * 5));
  const faintInk = Math.min(inkRaw, white - Math.max(0.14, noise * 3.5));
  const t = otsu(hist, Math.round(ink * 255), Math.round(white * 255)) / 255;
  // Kept near the middle: a high split on blurred text would merge letters into blobs.
  const threshold = clamp((t - ink) / Math.max(white - ink, 0.05), 0.35, 0.55);
  // On a detected board the main measurements were already taken on the inverted page.
  const boardInk = dark ? ink : Math.min(percentile(boardHist, total, 0.015), 0.6);
  const boardWhite = dark ? white : clamp(percentile(boardHist, total, 0.6), 0.82, 1);

  // Paper tint: the lighting map's average colour relative to its brightest channel.
  let pr = 0;
  let pg = 0;
  let pb = 0;
  for (let i = 0; i < pp.length; i += 4) {
    pr += pp[i];
    pg += pp[i + 1];
    pb += pp[i + 2];
  }
  const pm = Math.max(pr, pg, pb, 1);
  // Keep only a gentle hint of the tint so "natural" never looks dirty.
  const tint = (c: number) => clamp(1 - (1 - c / pm) * 0.5, 0.85, 1);

  const sigma = estimateBlur(n, w, h);

  const lightHist = new Uint32Array(256);
  for (let i = 0; i < pp.length; i += 4) lightHist[Math.round(0.299 * pp[i] + 0.587 * pp[i + 1] + 0.114 * pp[i + 2])]++;

  return {
    dark,
    noise,
    lightHi: Math.max(percentile(lightHist, total, 0.9), 0.05),
    ink,
    faintInk,
    white,
    threshold,
    boardInk,
    boardWhite,
    paperTint: [tint(pr), tint(pg), tint(pb)],
    rawLo: [0, 1, 2].map((c) => percentile(raw[c], total, 0.01)) as [number, number, number],
    rawHi: [0, 1, 2].map((c) => percentile(raw[c], total, 0.99)) as [number, number, number],
    blur: sigma / Math.max(w, h),
  };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

const FILTER_MODE: Record<EnhanceFilter, number> = {
  original: 0,
  lighten: 1,
  enhance: 2,
  noShadow: 3,
  gray: 4,
  bw: 5,
  whiteboard: 6,
  slides: 7,
  noMarks: 8,
  magicColor: 9,
  receipt: 10,
  inkSaver: 11,
  chalkboard: 12,
};

/** Manual lighting on top of a filter. Both range -1..1; 0 = unchanged. */
export type LightAdjust = { brightness: number; contrast: number };
export const NO_ADJUST: LightAdjust = { brightness: 0, contrast: 0 };

export const isNeutral = (a: LightAdjust) => Math.abs(a.brightness) < 0.005 && Math.abs(a.contrast) < 0.005;

const FILTER_SKSL = `
uniform shader image;
uniform shader paper;
uniform shader board;
uniform shader blur1;
uniform shader blur2;
uniform shader crease;
uniform float mode;
uniform float brightness;
uniform float contrast;
uniform float ink;
uniform float faint;
uniform float white;
uniform float thresh;
uniform float bInk;
uniform float bWhite;
uniform float sharp;
uniform float clarity;
uniform float noise;
uniform float lightHi;
uniform float dark;
uniform float3 tint;
uniform float3 lo;
uniform float3 hi;

float luma(float3 c) { return dot(c, float3(0.299, 0.587, 0.114)); }
float3 sat(float3 c, float k) { float l = luma(c); return float3(l) + (c - float3(l)) * k; }
float3 invertLuma(float3 c) { return clamp(c + (1.0 - 2.0 * luma(c)), 0.0, 1.0); }
float chromaOf(float3 c) { return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); }
// Colour boost for real colour only: near-grey pixels (black print, paper, colour noise
// from the camera) become neutral instead of picking up a brown or green cast. Colour is
// judged on a smoothed copy (chroma), so single noisy pixels don't count.
float3 vivid(float3 c, float k, float chroma) {
  return sat(c, k * smoothstep(0.05, 0.16, chroma));
}
// Near-white becomes white: paper grain, noise and sharpening halos disappear.
float3 clean(float3 c, float a, float b) { return mix(c, float3(1.0), smoothstep(a, b, luma(c))); }
float level(float v, float lo0, float hi0) { return clamp((v - lo0) / max(hi0 - lo0, 0.05), 0.0, 1.0); }

float3 filtered(float2 p) {
  float3 c = image.eval(p).rgb;
  if (mode < 0.5) { return c; }
  float3 c1 = blur1.eval(p).rgb;
  float3 c2 = blur2.eval(p).rgb;

  if (mode > 6.5 && mode < 7.5) {
    // Slides / screens: lit, no paper to divide out. Auto levels, sharper text, richer colour.
    // Shade and glare: lift darker-lit areas toward the best-lit level (never darken; a
    // dark slide's lighting is uniformly dark, so it is left alone).
    float gain = mix(1.0, clamp(lightHi / max(luma(paper.eval(p).rgb), 0.05), 1.0, 2.5), 0.9);
    float d = sharp * (luma(c) - luma(c1)) + clarity * (luma(c1) - luma(c2));
    float3 s = clamp(((c + d) * gain - lo) / max(hi - lo, float3(0.05)), 0.0, 1.0);
    return clamp(sat(s, 1.2), 0.0, 1.0);
  }

  if (mode > 11.5) {
    // Chalkboard: invert so chalk becomes dark writing on a white page.
    float bd = max(1.0 - luma(board.eval(p).rgb), 0.06);
    float n0 = (1.0 - luma(c)) / bd;
    float n1 = (1.0 - luma(c1)) / bd;
    float n2 = (1.0 - luma(c2)) / bd;
    float v = n0 + sharp * (n0 - n1) + clarity * (n1 - n2);
    float g = pow(level(v, bInk, bWhite), 1.3);
    return clean(float3(g), 0.82, 0.95);
  }

  float3 bg = max(paper.eval(p).rgb, float3(0.06));
  if (dark > 0.5) {
    // Dark board: work on the brightness-inverted page (chalk becomes dark writing).
    c = invertLuma(c);
    c1 = invertLuma(c1);
    c2 = invertLuma(c2);
    bg = max(invertLuma(board.eval(p).rgb), float3(0.06));
  }
  // A shadow darkens paper evenly (same hue as clean paper); a large photo or coloured
  // block has its own hue. Where the lighting map has a different hue, it is content, so
  // the page's clean-paper level is used instead (keeps photos from washing out).
  float3 paperLevel = tint * (lightHi / max(luma(tint), 0.05));
  float hueShift = length(bg / max(luma(bg), 0.06) - tint / max(luma(tint), 0.05));
  float content = smoothstep(0.12, 0.3, hueShift);
  bg = mix(bg, max(paperLevel, float3(0.06)), content);
  // Fold lines and creases: lift them back to paper (text and table lines aren't in this map).
  float lift = 1.0 / max(1.0 - min(crease.eval(p).r, 0.45) * (1.0 - content), 0.55);
  bg = bg / lift;
  float3 n = c / bg;
  float l0 = luma(n);
  float l1 = luma(c1 / bg);
  float l2 = luma(c2 / bg);
  // Noise grows where the page was dim (dividing out a shadow amplifies the grain too).
  // (noise is measured across the whole page, so this boost is kept small.)
  float nz = min(noise * clamp(lightHi / max(luma(bg), 0.06), 1.0, 2.0), 0.12);
  // Flat areas (no edge nearby) take the smoothed value: grain goes, edges stay sharp.
  float evenArea = 1.0 - smoothstep(nz, nz * 3.0, abs(l0 - l1));
  n = mix(n, c1 / bg, evenArea);
  l0 = luma(n);
  float d = (sharp * (l0 - l1) + clarity * (l1 - l2)) * (1.0 - evenArea);
  float3 s = n + d;
  float3 t = clamp((s - ink) / max(white - ink, 0.05), 0.0, 1.0);
  // Pictures keep their own tones (the ink stretch would crush them to black).
  t = mix(t, clamp(s / max(white, 0.05), 0.0, 1.0), content);
  // Anything within the noise band of paper is paper; never reaches into text tones.
  float band = nz / max(white - ink, 0.05);
  float from = max(1.0 - band * 4.0 - 0.02, 0.74);
  t = mix(t, float3(1.0), smoothstep(from, max(1.0 - band * 1.5, from + 0.08), luma(t)));
  float L = luma(t);
  float chroma = chromaOf(c1 / bg);

  if (mode < 1.5) {
    // Lighten: bright and even, gentle ink, colours kept.
    float3 o = 0.06 + 0.94 * pow(clamp(vivid(t, 1.05, chroma), 0.0, 1.0), float3(0.9));
    return clean(o, 0.88, 0.98);
  }
  if (mode < 2.5) {
    // Enhance: white paper, deep ink, slightly richer colour.
    float3 o = pow(clamp(vivid(t, 1.3, chroma), 0.0, 1.0), float3(1.25));
    return clean(o, 0.84, 0.96);
  }
  if (mode < 3.5) {
    // No Shadow: even light and natural colours, paper keeps a hint of its tint.
    float3 o = pow(vivid(t, 1.0, chroma), float3(1.08));
    return mix(o, tint, smoothstep(0.9, 0.99, luma(o)));
  }
  if (mode < 4.5) {
    return clean(float3(pow(L, 1.25)), 0.84, 0.96);
  }
  if (mode < 5.5) {
    // B&W: white paper and near-black ink, but letter edges keep a little grey. A hard
    // cut breaks thin or blurred strokes apart (measured: OCR read 75% of the characters
    // with a hard threshold, 95% with this).
    return float3(clean(float3(pow(L, 1.4)), 0.7, 0.85).r);
  }
  if (mode < 6.5) {
    // Whiteboard: board to pure white, marker colours bold.
    float3 o = pow(clamp(vivid(t, 1.9, chroma), 0.0, 1.0), float3(1.1));
    return clean(o, 0.76, 0.9);
  }
  if (mode < 8.5) {
    // No pen marks: coloured ink (pen, highlighter) fades to paper; black print stays.
    float chroma = max(n.r, max(n.g, n.b)) - min(n.r, min(n.g, n.b));
    float g = pow(L, 1.3);
    return clean(float3(mix(g, 1.0, smoothstep(0.1, 0.22, chroma))), 0.84, 0.96);
  }
  if (mode < 9.5) {
    // Magic Color: vivid colour, bright white paper, strong ink.
    float3 o = pow(clamp(vivid(t, 1.6, chroma), 0.0, 1.0), float3(1.3));
    return clean(o, 0.8, 0.93);
  }
  if (mode < 10.5) {
    // Receipt: faded thermal print or pencil pulled up to solid dark grey.
    float v = l0 + d * 1.5;
    float g = level(v, faint, white);
    g = mix(g, 1.0, smoothstep(from, max(1.0 - band * 1.5, from + 0.08), g));
    return clean(float3(pow(g, 1.7)), 0.8, 0.93);
  }
  // Ink Saver: readable mid-grey text, pure white paper, uses far less toner.
  float g = 0.38 + 0.62 * pow(L, 1.1);
  return clean(float3(g), 0.84, 0.96);
}

half4 main(float2 p) {
  float3 c = filtered(p);
  // Contrast pivots on mid-grey (x0.5 .. x2); brightness shifts tones via a gamma curve
  // so whites stay white and blacks stay black while mid-tones move.
  float k = pow(2.0, contrast);
  c = clamp((c - 0.5) * k + 0.5, 0.0, 1.0);
  c = pow(c, float3(pow(2.0, -brightness * 1.2)));
  return half4(half3(c), 1.0);
}
`;

let filterEffect: ReturnType<typeof Skia.RuntimeEffect.Make> | undefined;
function getFilterEffect() {
  if (filterEffect === undefined) {
    filterEffect = Skia.RuntimeEffect.Make(FILTER_SKSL);
    if (!filterEffect) throw new Error('Could not compile the scan filter.');
  }
  return filterEffect!;
}

// ---------------------------------------------------------------------------
// Fold lines and creases
// ---------------------------------------------------------------------------

/**
 * Darkness of the page relative to its paper, kept only where it is faint and soft:
 * creases (a soft shaded line a few pixels wide) pass; ink (too dark) and crisp printed
 * light rules (too thin, vanish in the blur) don't.
 */
const CREASE_INPUT_SKSL = `
uniform shader image;
uniform shader paper;
half4 main(float2 p) {
  float3 c = image.eval(p).rgb;
  float3 bg = max(paper.eval(p).rgb, float3(0.06));
  float r = clamp(1.0 - dot(c / bg, float3(0.299, 0.587, 0.114)), 0.0, 1.0);
  return half4(half3(r), 1.0);
}
`;
const effects: Record<string, ReturnType<typeof Skia.RuntimeEffect.Make>> = {};
function effect(key: string, sksl: string) {
  if (!effects[key]) {
    effects[key] = Skia.RuntimeEffect.Make(sksl);
    if (!effects[key]) throw new Error(`Could not compile the ${key} shader.`);
  }
  return effects[key]!;
}

function shade(w: number, h: number, sksl: string, key: string, uniforms: number[], children: SkImage[]): SkImage {
  const paint = Skia.Paint();
  paint.setShader(
    effect(key, sksl).makeShaderWithChildren(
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
  const out = makeSurface(w, h);
  out.getCanvas().drawRect(Skia.XYWHRect(0, 0, w, h), paint);
  out.flush();
  return out.makeImageSnapshot();
}

/**
 * Finds fold lines and creases in a page's darkness map `r` (0 = paper, 1 = black ink),
 * `w` x `h`, and returns how much to lift each pixel back to paper (0 = untouched).
 *
 * A fold is told apart from page content by four things together:
 *  - straight and long: a Hough vote finds lines; a fold must run across at least ~30% of
 *    the page without a break (words, letters and table cells are much shorter);
 *  - thin: a ridge, clearly darker than the paper a few pixels to either side (a line of
 *    faded text is a band; paper on both sides is close);
 *  - soft and faint: a blurry profile, never ink-dark (crisp printed rules and all text
 *    strokes are excluded pixel by pixel);
 *  - even: about the same darkness all along (text changes letter by letter).
 * Only pixels on an accepted fold are lifted, and ink pixels on it are never touched.
 */
export function findCreases(r: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  const rb = boxBlur(r, w, h, 1);
  const k = Math.max(4, Math.round(Math.max(w, h) / 140));
  const cand = new Uint8Array(w * h);
  const pts: number[] = [];
  for (let y = k; y < h - k; y++) {
    for (let x = k; x < w - k; x++) {
      const i = y * w + x;
      const v = rb[i];
      if (v < 0.035 || v > 0.38 || r[i] > 0.5) continue;
      const m = 0.02 + v * 0.25;
      const ridge =
        (v > rb[i - k] + m && v > rb[i + k] + m) ||
        (v > rb[i - k * w] + m && v > rb[i + k * w] + m) ||
        (v > rb[i - k * w - k] + m && v > rb[i + k * w + k] + m) ||
        (v > rb[i - k * w + k] + m && v > rb[i + k * w - k] + m);
      if (!ridge) continue;
      cand[i] = 1;
      pts.push(x, y);
    }
  }
  if (pts.length < 40) return out;

  // Hough vote (1 degree, 1 px).
  const A = 180;
  const diag = Math.ceil(Math.hypot(w, h));
  const R = diag * 2 + 1;
  const acc = new Uint16Array(A * R);
  const cos = new Float32Array(A);
  const sin = new Float32Array(A);
  for (let a = 0; a < A; a++) {
    cos[a] = Math.cos((a * Math.PI) / 180);
    sin[a] = Math.sin((a * Math.PI) / 180);
  }
  for (let p = 0; p < pts.length; p += 2) {
    const x = pts[p];
    const y = pts[p + 1];
    for (let a = 0; a < A; a++) acc[a * R + Math.round(x * cos[a] + y * sin[a]) + diag]++;
  }

  const minLen = Math.min(w, h) * 0.3;
  const near = (x: number, y: number, nx: number, ny: number) => {
    for (let d = -2; d <= 2; d++) {
      const xi = Math.round(x + nx * d);
      const yi = Math.round(y + ny * d);
      if (xi >= 0 && yi >= 0 && xi < w && yi < h && cand[yi * w + xi]) return yi * w + xi;
    }
    return -1;
  };
  let accepted = 0;
  for (let tries = 0; tries < 16 && accepted < 6; tries++) {
    let best = 0;
    let bi = -1;
    for (let i = 0; i < acc.length; i++)
      if (acc[i] > best) {
        best = acc[i];
        bi = i;
      }
    if (best < minLen * 0.6) break;
    const a = Math.floor(bi / R);
    const rho = (bi % R) - diag;
    // Suppress this peak's neighbourhood before looking for the next one.
    for (let da = -4; da <= 4; da++)
      for (let dr = -8; dr <= 8; dr++) {
        const aa = (a + da + A) % A;
        const rr = rho + dr + diag;
        if (rr >= 0 && rr < R) acc[aa * R + rr] = 0;
      }
    // Walk the line; keep its longest stretch with candidates (gaps up to ~1.5% allowed).
    const nx = cos[a];
    const ny = sin[a];
    const dx = -ny;
    const dy = nx;
    const x0 = nx * rho;
    const y0 = ny * rho;
    const maxGap = Math.max(4, Math.round(Math.max(w, h) * 0.015));
    let runStart = 0;
    let lastHit = 0;
    let inRun = false;
    let bestStart = 0;
    let bestEnd = -1;
    const hits: number[] = [];
    let tMin = Infinity;
    let tMax = -Infinity;
    for (let t = -diag; t <= diag; t++) {
      const x = x0 + dx * t;
      const y = y0 + dy * t;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      if (t < tMin) tMin = t;
      tMax = t;
      const hit = near(x, y, nx, ny);
      if (hit >= 0) {
        if (!inRun || t - lastHit > maxGap) runStart = t;
        inRun = true;
        lastHit = t;
        if (lastHit - runStart > bestEnd - bestStart) {
          bestStart = runStart;
          bestEnd = lastHit;
        }
      }
    }
    if (bestEnd - bestStart < minLen) continue;
    // A fold crosses the whole page; a table rule or underline stops inside the margins.
    const edge = Math.max(w, h) * 0.02 + k;
    if (bestStart - tMin > edge || tMax - bestEnd > edge) continue;
    // Coverage and evenness along the stretch.
    let covered = 0;
    let total = 0;
    for (let t = bestStart; t <= bestEnd; t++) {
      total++;
      const hit = near(x0 + dx * t, y0 + dy * t, nx, ny);
      if (hit >= 0) {
        covered++;
        hits.push(rb[hit]);
      }
    }
    if (covered / total < 0.75 || hits.length < 10) continue;
    let mean = 0;
    for (const v of hits) mean += v;
    mean /= hits.length;
    let varSum = 0;
    for (const v of hits) varSum += (v - mean) * (v - mean);
    if (Math.sqrt(varSum / hits.length) / mean > 0.35) continue;
    accepted++;
    // The fold's own darkness across its width: the median along the whole line, so text
    // the fold crosses can't inflate it. Each pixel is lifted by at most that much, so
    // letters on the fold keep their ink and only the fold's shading goes.
    const ox = Math.round(nx * (k + 2));
    const oy = Math.round(ny * (k + 2));
    const profile: number[] = [];
    for (let d = -3; d <= 3; d++) {
      const vals: number[] = [];
      for (let t = bestStart; t <= bestEnd; t += 2) {
        const x = Math.round(x0 + dx * t + nx * d);
        const y = Math.round(y0 + dy * t + ny * d);
        if (x < k + 2 || y < k + 2 || x >= w - k - 2 || y >= h - k - 2) continue;
        const side = Math.min(rb[(y + oy) * w + (x + ox)], rb[(y - oy) * w + (x - ox)]);
        vals.push(r[y * w + x] - side);
      }
      vals.sort((p, q) => p - q);
      profile.push(vals.length ? Math.max(0, vals[Math.floor(vals.length / 2)]) : 0);
    }
    for (let t = bestStart; t <= bestEnd; t++) {
      for (let d = -3; d <= 3; d++) {
        const x = Math.round(x0 + dx * t + nx * d);
        const y = Math.round(y0 + dy * t + ny * d);
        if (x < k || y < k || x >= w - k || y >= h - k) continue;
        const i = y * w + x;
        if (r[i] > 0.5) continue; // ink on the fold stays ink
        const lift = Math.min(profile[d + 3], Math.max(0, r[i]));
        if (lift > out[i]) out[i] = lift;
      }
    }
  }
  return out;
}

/** Map of fold lines and creases (see findCreases) on a ~720px copy, as a grey image. */
export function creaseMap(base: SkImage, paper: SkImage): SkImage {
  const small = scaled(base, 720);
  const w = small.width();
  const h = small.height();
  const residual = readRgba(shade(w, h, CREASE_INPUT_SKSL, 'creaseInput', [], [small, paper]));
  const r = new Float32Array(w * h);
  for (let i = 0; i < r.length; i++) r[i] = residual[i * 4] / 255;
  const lift = findCreases(r, w, h);
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < lift.length; i++) {
    const v = Math.min(255, Math.round(lift[i] * 255));
    rgba[i * 4] = v;
    rgba[i * 4 + 1] = v;
    rgba[i * 4 + 2] = v;
    rgba[i * 4 + 3] = 255;
  }
  const img = Skia.Image.MakeImage(
    { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul },
    Skia.Data.fromBytes(rgba),
    w * 4,
  );
  if (!img) throw new Error('Could not build the crease map.');
  return blurred(img, 0.6);
}

/** Everything a page needs for rendering filters at one size; build once, render many. */
export type PreparedPage = {
  base: SkImage;
  stats: PageStats;
  paper: SkImage;
  board: SkImage;
  blur1: SkImage;
  blur2: SkImage;
  /** Fold lines / creases to lift back to paper (black = none). */
  crease: SkImage;
  sharp: number;
};

/**
 * Prepares `base` (already at output size). Pass `stats` measured on a larger copy of the
 * same page (e.g. for thumbnails) so every size gets the same treatment.
 */
export function preparePage(base: SkImage, stats?: PageStats): PreparedPage {
  const paper = lightingMap(base, false);
  const board = lightingMap(base, true);
  const s = stats ?? analyzePage(base, paper, board);
  const long = Math.max(base.width(), base.height());
  // Sharpen at the measured blur radius (in this image's pixels); stronger for blurrier pages.
  const sigma = clamp(s.blur * long, 0.5, 10);
  const blurAt900 = s.blur * ANALYSIS_SIDE;
  // Creases only matter on paper pages big enough to show them (not thumbnails or boards).
  let crease: SkImage;
  if (long >= 600 && !s.dark) {
    crease = creaseMap(base, paper);
  } else {
    const none = makeSurface(4, 4);
    none.getCanvas().clear(Skia.Color('black'));
    crease = none.makeImageSnapshot();
  }
  return {
    crease,
    base,
    stats: s,
    paper,
    board,
    blur1: blurred(base, sigma),
    blur2: blurred(base, sigma * 4),
    sharp: clamp(0.6 + 0.4 * blurAt900, 0.6, 2.4),
  };
}

/** Renders `filter` (plus manual lighting) for a prepared page. */
export function renderFilter(page: PreparedPage, filter: EnhanceFilter, adjust = NO_ADJUST): SkImage {
  const { base, stats } = page;
  if (filter === 'original' && isNeutral(adjust)) return base;
  const w = base.width();
  const h = base.height();
  const pixel = (img: SkImage) =>
    img.makeShaderOptions(TileMode.Clamp, TileMode.Clamp, FilterMode.Nearest, MipmapMode.None);
  const stretched = (img: SkImage) =>
    img.makeShaderOptions(
      TileMode.Clamp,
      TileMode.Clamp,
      FilterMode.Linear,
      MipmapMode.None,
      Skia.Matrix().scale(w / img.width(), h / img.height()),
    );
  const paint = Skia.Paint();
  paint.setShader(
    getFilterEffect().makeShaderWithChildren(
      [
        FILTER_MODE[filter],
        adjust.brightness,
        adjust.contrast,
        stats.ink,
        stats.faintInk,
        stats.white,
        stats.threshold,
        stats.boardInk,
        stats.boardWhite,
        page.sharp,
        0.35,
        stats.noise,
        stats.lightHi,
        stats.dark ? 1 : 0,
        ...stats.paperTint,
        ...stats.rawLo,
        ...stats.rawHi,
      ],
      [pixel(base), stretched(page.paper), stretched(page.board), pixel(page.blur1), pixel(page.blur2), stretched(page.crease)],
    ),
  );
  const surface = makeSurface(w, h);
  surface.getCanvas().drawRect(Skia.XYWHRect(0, 0, w, h), paint);
  surface.flush();
  return surface.makeImageSnapshot();
}
