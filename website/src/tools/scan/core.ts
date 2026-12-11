// Pixel work for the scan tools: page detection, perspective warp, filters, stamps.
// Everything runs on canvases in the browser. Long loops run in time slices (chunked).
import { makeCanvas } from '../../lib/image';

export type Pt = { x: number; y: number };
/** Corners in order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt];

export const nextTick = () => new Promise<void>((r) => setTimeout(r, 0));

/** Calls fn(i) for i in [0, n) in short time slices so the page keeps responding. */
export async function chunked(n: number, fn: (i: number) => void, budget = 20) {
  let i = 0;
  while (i < n) {
    const t = performance.now();
    while (i < n && performance.now() - t < budget) fn(i++);
    if (i < n) await nextTick();
  }
}

export function copyCanvas(src: HTMLCanvasElement | HTMLImageElement | ImageBitmap | HTMLVideoElement, maxSide = 0) {
  const w = src instanceof HTMLVideoElement ? src.videoWidth : src.width;
  const h = src instanceof HTMLVideoElement ? src.videoHeight : src.height;
  const s = maxSide ? Math.min(1, maxSide / Math.max(w, h)) : 1;
  const [c, ctx] = makeCanvas(w * s, h * s);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export function ctx2d(c: HTMLCanvasElement) {
  return c.getContext('2d', { willReadFrequently: true })!;
}

export function rotateCanvas(src: HTMLCanvasElement, deg: number): HTMLCanvasElement {
  const r = ((deg % 360) + 360) % 360;
  if (!r) return src;
  const swap = r === 90 || r === 270;
  const [c, ctx] = makeCanvas(swap ? src.height : src.width, swap ? src.width : src.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((r * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

// ---------------------------------------------------------------- geometry
export function fullQuad(w: number, h: number, inset = 0): Quad {
  const dx = w * inset;
  const dy = h * inset;
  return [
    { x: dx, y: dy },
    { x: w - dx, y: dy },
    { x: w - dx, y: h - dy },
    { x: dx, y: h - dy },
  ];
}

export function scaleQuad(q: Quad, s: number): Quad {
  return q.map((p) => ({ x: p.x * s, y: p.y * s })) as Quad;
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Output size from the edge lengths of the quad. */
export function quadSize(q: Quad) {
  return { w: Math.max(dist(q[0], q[1]), dist(q[3], q[2])), h: Math.max(dist(q[0], q[3]), dist(q[1], q[2])) };
}

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      if (!f) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / (row[i] || 1e-12));
}

/** 3x3 homography (row-major, 9 numbers) taking `from` points onto `to` points. */
export function homography(from: Pt[], to: Pt[]): number[] {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const { x: u, y: v } = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  return [...solve(A, b), 1];
}

/** Perspective warp of the quad in src onto a new outW x outH canvas (bilinear). */
export async function warp(src: HTMLCanvasElement, q: Quad, outW: number, outH: number): Promise<HTMLCanvasElement> {
  const W = src.width;
  const H = src.height;
  const sd = ctx2d(src).getImageData(0, 0, W, H).data;
  const [out, octx] = makeCanvas(outW, outH);
  const ow = out.width;
  const oh = out.height;
  const img = octx.createImageData(ow, oh);
  const o = img.data;
  const h = homography(
    [
      { x: 0, y: 0 },
      { x: ow, y: 0 },
      { x: ow, y: oh },
      { x: 0, y: oh },
    ],
    q,
  );
  await chunked(oh, (y) => {
    const yy = y + 0.5;
    let oi = y * ow * 4;
    for (let x = 0; x < ow; x++, oi += 4) {
      const xx = x + 0.5;
      const den = h[6] * xx + h[7] * yy + h[8];
      let sx = (h[0] * xx + h[1] * yy + h[2]) / den - 0.5;
      let sy = (h[3] * xx + h[4] * yy + h[5]) / den - 0.5;
      if (sx < 0) sx = 0;
      else if (sx > W - 1.001) sx = W - 1.001;
      if (sy < 0) sy = 0;
      else if (sy > H - 1.001) sy = H - 1.001;
      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * W + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + W * 4;
      const i11 = i01 + 4;
      for (let c = 0; c < 3; c++) {
        const top = sd[i00 + c] + (sd[i10 + c] - sd[i00 + c]) * fx;
        const bot = sd[i01 + c] + (sd[i11 + c] - sd[i01 + c]) * fx;
        o[oi + c] = top + (bot - top) * fy;
      }
      o[oi + 3] = 255;
    }
  });
  octx.putImageData(img, 0, 0);
  return out;
}

// ---------------------------------------------------------------- page detection
function blur(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / n;
      acc += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / n;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

function otsu(v: Float32Array): number {
  const hist = new Array(256).fill(0);
  for (const x of v) hist[Math.max(0, Math.min(255, x | 0))]++;
  const total = v.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let thr = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      thr = i;
    }
  }
  return thr;
}

/** Largest 4-connected component of mask==1. Returns its pixel count and a mask of it. */
function largestComponent(mask: Uint8Array, w: number, h: number) {
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let bestId = 0;
  let bestSize = 0;
  let id = 0;
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || label[i]) continue;
    id++;
    let sp = 0;
    stack[sp++] = i;
    label[i] = id;
    let size = 0;
    while (sp) {
      const p = stack[--sp];
      size++;
      const x = p % w;
      const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w];
      for (const q of nb) {
        if (q < 0 || q >= w * h || !mask[q] || label[q]) continue;
        label[q] = id;
        stack[sp++] = q;
      }
    }
    if (size > bestSize) {
      bestSize = size;
      bestId = id;
    }
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (label[i] === bestId && bestId) out[i] = 1;
  return { size: bestSize, mask: out };
}

function cross(o: Pt, a: Pt, b: Pt) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function convexHull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

const triArea = (a: Pt, b: Pt, c: Pt) => Math.abs(cross(a, b, c)) / 2;

export function quadArea(q: Pt[]) {
  return triArea(q[0], q[1], q[2]) + triArea(q[0], q[2], q[3]);
}

/** Puts 4 points in top-left, top-right, bottom-right, bottom-left order. */
export function orderQuad(pts: Pt[]): Quad {
  const cx = pts.reduce((s, p) => s + p.x, 0) / 4;
  const cy = pts.reduce((s, p) => s + p.y, 0) / 4;
  const sorted = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let start = 0;
  sorted.forEach((p, i) => {
    if (p.x + p.y < sorted[start].x + sorted[start].y) start = i;
  });
  return [0, 1, 2, 3].map((i) => sorted[(start + i) % 4]) as Quad;
}

/** Largest quadrilateral with corners on the hull (local search from the extreme corners). */
function hullQuad(hull: Pt[]): Quad | null {
  const n = hull.length;
  if (n < 4) return null;
  const pick = (f: (p: Pt) => number) => hull.reduce((bi, p, i) => (f(p) > f(hull[bi]) ? i : bi), 0);
  let c = [pick((p) => -p.x - p.y), pick((p) => p.x - p.y), pick((p) => p.x + p.y), pick((p) => -p.x + p.y)];
  if (new Set(c).size < 4) {
    c = [0, Math.floor(n / 4), Math.floor(n / 2), Math.floor((3 * n) / 4)];
  }
  c.sort((a, b) => a - b);
  for (let iter = 0; iter < 8; iter++) {
    let changed = false;
    for (let k = 0; k < 4; k++) {
      const prev = c[(k + 3) % 4];
      const next = c[(k + 1) % 4];
      let best = c[k];
      let bestA = triArea(hull[prev], hull[best], hull[next]);
      for (let j = (prev + 1) % n; j !== next; j = (j + 1) % n) {
        const a = triArea(hull[prev], hull[j], hull[next]);
        if (a > bestA + 1e-9) {
          bestA = a;
          best = j;
        }
      }
      if (best !== c[k]) {
        c[k] = best;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return orderQuad(c.map((i) => hull[i]));
}

function componentQuad(mask: Uint8Array, w: number, h: number) {
  const pts: Pt[] = [];
  for (let y = 0; y < h; y++) {
    let minX = -1;
    let maxX = -1;
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        if (minX < 0) minX = x;
        maxX = x;
      }
    }
    if (minX >= 0) {
      pts.push({ x: minX, y });
      pts.push({ x: maxX + 1, y });
      pts.push({ x: minX, y: y + 1 });
      pts.push({ x: maxX + 1, y: y + 1 });
    }
  }
  if (pts.length < 8) return null;
  return hullQuad(convexHull(pts));
}

function isConvex(q: Quad) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const c = cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4]);
    if (Math.abs(c) < 1e-6) return false;
    const s = Math.sign(c);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

/**
 * Finds the page in a photo: downscale, grayscale, blur, then (a) Otsu threshold for a bright
 * page on a darker table and (b) edges closed into a region. The largest convex quad that the
 * region fills well wins. Falls back to a small inset of the whole image.
 */
export function detectQuad(src: HTMLCanvasElement): Quad {
  const W = src.width;
  const H = src.height;
  const fallback = fullQuad(W, H, 0.03);
  try {
    const s = Math.min(1, 320 / Math.max(W, H));
    const small = copyCanvas(src, 320);
    const w = small.width;
    const h = small.height;
    const d = ctx2d(small).getImageData(0, 0, w, h).data;
    const gray = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) gray[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    const g = blur(blur(gray, w, h, 2), w, h, 1);
    const total = w * h;
    const candidates: { q: Quad; area: number; kind: 'bright' | 'edge' }[] = [];
    const consider = (mask: Uint8Array, kind: 'bright' | 'edge') => {
      const comp = largestComponent(mask, w, h);
      if (comp.size < total * 0.1) return;
      const q = componentQuad(comp.mask, w, h);
      if (!q || !isConvex(q)) return;
      const area = quadArea(q);
      if (area < total * 0.12 || area > total * 0.985) return;
      const fill = comp.size / area;
      if (fill < 0.8) return;
      candidates.push({ q, area, kind });
    };

    // (a) bright region
    const t = otsu(g);
    const bright = new Uint8Array(total);
    for (let i = 0; i < total; i++) bright[i] = g[i] > t ? 1 : 0;
    consider(bright, 'bright');

    // (b) edges, closed, then everything not reachable from the border
    const mag = new Float32Array(total);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1];
        const gy = g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1];
        mag[i] = Math.hypot(gx, gy);
      }
    }
    const sortedMag = Array.from(mag).sort((a, b) => a - b);
    const thr = Math.max(40, sortedMag[Math.floor(total * 0.9)]);
    let edge = new Uint8Array(total);
    for (let i = 0; i < total; i++) edge[i] = mag[i] > thr ? 1 : 0;
    for (let k = 0; k < 2; k++) {
      const next = new Uint8Array(total);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          next[i] =
            edge[i] || (x > 0 && edge[i - 1]) || (x < w - 1 && edge[i + 1]) || (y > 0 && edge[i - w]) || (y < h - 1 && edge[i + w])
              ? 1
              : 0;
        }
      edge = next;
    }
    const outside = new Uint8Array(total);
    const stack: number[] = [];
    for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
    while (stack.length) {
      const p = stack.pop()!;
      if (p < 0 || p >= total || outside[p] || edge[p]) continue;
      outside[p] = 1;
      const x = p % w;
      if (x > 0) stack.push(p - 1);
      if (x < w - 1) stack.push(p + 1);
      stack.push(p - w, p + w);
    }
    const inside = new Uint8Array(total);
    for (let i = 0; i < total; i++) inside[i] = outside[i] ? 0 : 1;
    consider(inside, 'edge');

    if (!candidates.length) return fallback;
    // the bright region is tighter; the edge region is grown by blur and dilation, so pull it in
    const brightC = candidates.find((c) => c.kind === 'bright');
    const edgeC = candidates.find((c) => c.kind === 'edge');
    let best: Quad;
    if (brightC && (!edgeC || edgeC.area < brightC.area * 1.25)) best = brightC.q;
    else {
      const e = edgeC!.q;
      const cx = (e[0].x + e[1].x + e[2].x + e[3].x) / 4;
      const cy = (e[0].y + e[1].y + e[2].y + e[3].y) / 4;
      best = e.map((p) => ({ x: p.x + Math.sign(cx - p.x) * 2.5, y: p.y + Math.sign(cy - p.y) * 2.5 })) as Quad;
    }
    const q = scaleQuad(best, 1 / s);
    return q.map((p) => ({ x: Math.max(0, Math.min(W, p.x)), y: Math.max(0, Math.min(H, p.y)) })) as Quad;
  } catch (e) {
    console.warn('Page detection failed', e);
    return fallback;
  }
}

// ---------------------------------------------------------------- filters
export type FilterKey = 'original' | 'enhance' | 'auto' | 'gray' | 'bw' | 'whiteboard' | 'contrast' | 'receipt';

export const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'original', label: 'Original' },
  { key: 'enhance', label: 'Enhanced' },
  { key: 'auto', label: 'Auto colour' },
  { key: 'gray', label: 'Grayscale' },
  { key: 'bw', label: 'Black & white' },
  { key: 'whiteboard', label: 'Whiteboard' },
  { key: 'contrast', label: 'Contrast boost' },
  { key: 'receipt', label: 'High contrast' },
];

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

function percentiles(hist: number[], total: number, lo: number, hi: number): [number, number] {
  let acc = 0;
  let a = 0;
  let b = 255;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= total * lo) {
      a = i;
      break;
    }
  }
  acc = 0;
  for (let i = 255; i >= 0; i--) {
    acc += hist[i];
    if (acc >= total * (1 - hi)) {
      b = i;
      break;
    }
  }
  if (b - a < 10) return [0, 255];
  return [a, b];
}

/** Paper / board brightness per pixel: a downscaled max-filtered and blurred copy, scaled back up. */
function background(c: HTMLCanvasElement): Uint8ClampedArray {
  const sw = Math.max(8, Math.round(c.width / Math.max(c.width, c.height) * 128));
  const sh = Math.max(8, Math.round(c.height / Math.max(c.width, c.height) * 128));
  const [sm, sctx] = makeCanvas(sw, sh);
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(c, 0, 0, sw, sh);
  const img = sctx.getImageData(0, 0, sw, sh);
  let a = img.data;
  // Morphological closing (imclose): 2 max-filter passes erase text strokes, then 2 min-filter passes
  // put the edges of shadows and the paper back where they were, so no bright halo spills into shadows.
  for (let pass = 0; pass < 4; pass++) {
    const useMax = pass < 2;
    const b = new Uint8ClampedArray(a);
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++)
        for (let ch = 0; ch < 3; ch++) {
          let m = useMax ? 0 : 255;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const xx = Math.min(sw - 1, Math.max(0, x + dx));
              const yy = Math.min(sh - 1, Math.max(0, y + dy));
              const v = a[(yy * sw + xx) * 4 + ch];
              m = useMax ? (v > m ? v : m) : v < m ? v : m;
            }
          b[(y * sw + x) * 4 + ch] = m;
        }
    a = b;
  }
  img.data.set(a);
  sctx.putImageData(img, 0, 0);
  const [big, bctx] = makeCanvas(c.width, c.height);
  bctx.imageSmoothingQuality = 'high';
  bctx.filter = 'blur(1px)';
  bctx.drawImage(sm, 0, 0, c.width, c.height);
  return bctx.getImageData(0, 0, c.width, c.height).data;
}

/** Returns a new canvas with the filter applied. */
/**
 * Document enhancement, the classic MATLAB recipe done by hand:
 *   1. imflatfield: divide each channel by its estimated paper brightness, so shadows and uneven light go away
 *   2. imadjust:    stretch luminance between the 0.5th and 99th percentile, with a soft white knee so paper is clean white
 *   3. gamma 1.25:  darken mid-tones, so thin pen and print strokes get bolder
 *   4. imsharpen:   unsharp mask on luminance (radius ~1 px, amount 0.9, small threshold) for crisper letters
 * Colour is kept (gently saturated), so stamps, logos and highlights survive.
 */
function enhanceDocument(src: HTMLCanvasElement, out: ImageData) {
  const d = out.data;
  const w = src.width;
  const h = src.height;
  const n = w * h;
  const bg = background(src);
  // 1. flat field per channel
  const L = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = Math.min(255, (d[p] / Math.max(24, bg[p])) * 255);
    const g = Math.min(255, (d[p + 1] / Math.max(24, bg[p + 1])) * 255);
    const b = Math.min(255, (d[p + 2] / Math.max(24, bg[p + 2])) * 255);
    d[p] = r;
    d[p + 1] = g;
    d[p + 2] = b;
    L[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }
  // 2. levels from the luminance histogram
  const hist = new Array(256).fill(0);
  for (let i = 0; i < n; i++) hist[L[i] | 0]++;
  const [lo, hiRaw] = percentiles(hist, n, 0.005, 0.99);
  const hi = Math.max(lo + 40, Math.min(hiRaw, 245));
  const curve = new Float32Array(256);
  for (let v = 0; v < 256; v++) {
    let x = (v - lo) / (hi - lo);
    x = x <= 0 ? 0 : x >= 1 ? 1 : x;
    x = Math.pow(x, 1.25); // 3. gamma: bolder strokes
    if (x > 0.9) x = 0.9 + (x - 0.9) * 2.2; // soft knee: near-white paper becomes white
    curve[v] = Math.min(255, x * 255);
  }
  // 4. unsharp mask on the adjusted luminance
  const adj = new Float32Array(n);
  for (let i = 0; i < n; i++) adj[i] = curve[L[i] | 0];
  const soft = blur(adj, w, h, 1);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const diff = adj[i] - soft[i];
    const sharp = Math.abs(diff) > 2 ? adj[i] + diff * 0.9 : adj[i];
    const k = L[i] > 0.5 ? sharp / L[i] : 0; // scale colour by the luminance change, keeping hue
    let r = d[p] * k;
    let g = d[p + 1] * k;
    let b = d[p + 2] * k;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    r = l + (r - l) * 1.12;
    g = l + (g - l) * 1.12;
    b = l + (b - l) * 1.12;
    d[p] = clamp(r);
    d[p + 1] = clamp(g);
    d[p + 2] = clamp(b);
  }
}

export function applyFilter(src: HTMLCanvasElement, f: FilterKey): HTMLCanvasElement {
  if (f === 'original') return src;
  const c = copyCanvas(src);
  const ctx = ctx2d(c);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const n = c.width * c.height;

  if (f === 'enhance') {
    enhanceDocument(src, img);
  } else if (f === 'auto' || f === 'contrast') {
    const hs = [0, 1, 2].map(() => new Array(256).fill(0));
    for (let i = 0; i < n * 4; i += 4) {
      hs[0][d[i]]++;
      hs[1][d[i + 1]]++;
      hs[2][d[i + 2]]++;
    }
    const lim = hs.map((h) => percentiles(h, n, f === 'contrast' ? 0.01 : 0.005, f === 'contrast' ? 0.99 : 0.995));
    const sat = f === 'contrast' ? 1.3 : 1.15;
    const con = f === 'contrast' ? 1.25 : 1;
    for (let i = 0; i < n * 4; i += 4) {
      let r = ((d[i] - lim[0][0]) * 255) / (lim[0][1] - lim[0][0]);
      let g = ((d[i + 1] - lim[1][0]) * 255) / (lim[1][1] - lim[1][0]);
      let b = ((d[i + 2] - lim[2][0]) * 255) / (lim[2][1] - lim[2][0]);
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      r = (l + (r - l) * sat - 128) * con + 128;
      g = (l + (g - l) * sat - 128) * con + 128;
      b = (l + (b - l) * sat - 128) * con + 128;
      d[i] = clamp(r);
      d[i + 1] = clamp(g);
      d[i + 2] = clamp(b);
    }
  } else if (f === 'gray') {
    const hist = new Array(256).fill(0);
    const g = new Uint8ClampedArray(n);
    for (let i = 0; i < n; i++) {
      g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      hist[g[i]]++;
    }
    const [lo, hi] = percentiles(hist, n, 0.01, 0.99);
    for (let i = 0; i < n; i++) {
      const v = clamp(((g[i] - lo) * 255) / (hi - lo));
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
    }
  } else if (f === 'receipt' || f === 'bw') {
    const bg = background(src);
    const g = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const l = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      const lb = 0.299 * bg[i * 4] + 0.587 * bg[i * 4 + 1] + 0.114 * bg[i * 4 + 2];
      g[i] = Math.min(255, (l / Math.max(1, lb)) * 255);
    }
    if (f === 'receipt') {
      for (let i = 0; i < n; i++) {
        // flatten, then a strong curve: paper to white, print to near black
        const x = g[i] / 255;
        const v = clamp(255 * Math.pow(Math.max(0, (x - 0.35) / 0.55), 1.6));
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
      }
    } else {
      // Sauvola threshold: T = mean * (1 + k * (std / R - 1)), from integral images of g and g^2
      const w = c.width;
      const h = c.height;
      const integ = new Float64Array((w + 1) * (h + 1));
      const integ2 = new Float64Array((w + 1) * (h + 1));
      for (let y = 0; y < h; y++) {
        let row = 0;
        let row2 = 0;
        for (let x = 0; x < w; x++) {
          const v = g[y * w + x];
          row += v;
          row2 += v * v;
          integ[(y + 1) * (w + 1) + x + 1] = integ[y * (w + 1) + x + 1] + row;
          integ2[(y + 1) * (w + 1) + x + 1] = integ2[y * (w + 1) + x + 1] + row2;
        }
      }
      const r = Math.max(7, Math.round(Math.min(w, h) / 40));
      for (let y = 0; y < h; y++) {
        const y0 = Math.max(0, y - r);
        const y1 = Math.min(h, y + r + 1);
        for (let x = 0; x < w; x++) {
          const x0 = Math.max(0, x - r);
          const x1 = Math.min(w, x + r + 1);
          const area = (x1 - x0) * (y1 - y0);
          const sum = integ[y1 * (w + 1) + x1] - integ[y0 * (w + 1) + x1] - integ[y1 * (w + 1) + x0] + integ[y0 * (w + 1) + x0];
          const sum2 = integ2[y1 * (w + 1) + x1] - integ2[y0 * (w + 1) + x1] - integ2[y1 * (w + 1) + x0] + integ2[y0 * (w + 1) + x0];
          const mean = sum / area;
          const std = Math.sqrt(Math.max(0, sum2 / area - mean * mean));
          const t = Math.min(mean * (1 + 0.18 * (std / 128 - 1)), 235);
          const diff = g[y * w + x] - t;
          const v = diff >= 0 ? 255 : clamp(255 + diff * 14);
          const i = y * w + x;
          d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
        }
      }
    }
  } else if (f === 'whiteboard') {
    const bg = background(src);
    for (let i = 0; i < n * 4; i += 4) {
      let r = (d[i] / Math.max(1, bg[i])) * 255;
      let g = (d[i + 1] / Math.max(1, bg[i + 1])) * 255;
      let b = (d[i + 2] / Math.max(1, bg[i + 2])) * 255;
      // anything close to the board colour becomes white (takes out glare and shadows)
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      if (l > 215) {
        d[i] = d[i + 1] = d[i + 2] = 255;
        continue;
      }
      // marker strokes: darker and more saturated
      const k = Math.pow(l / 255, 1.5) * 255 - l;
      r += k;
      g += k;
      b += k;
      const l2 = 0.299 * r + 0.587 * g + 0.114 * b;
      d[i] = clamp(l2 + (r - l2) * 1.8);
      d[i + 1] = clamp(l2 + (g - l2) * 1.8);
      d[i + 2] = clamp(l2 + (b - l2) * 1.8);
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// ---------------------------------------------------------------- stamps
export type StampPos = 'tl' | 'tr' | 'bl' | 'br';

export function formatStamp(t: number) {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Draws the date stamp on a copy of the canvas. */
export function drawStamp(src: HTMLCanvasElement, text: string, pos: StampPos): HTMLCanvasElement {
  const c = copyCanvas(src);
  const ctx = ctx2d(c);
  const size = Math.max(12, Math.round(Math.min(c.width, c.height) * 0.035));
  ctx.font = `bold ${size}px ui-monospace, Consolas, monospace`;
  const m = size * 0.8;
  const tw = ctx.measureText(text).width;
  const x = pos.endsWith('l') ? m : c.width - m - tw;
  const y = pos.startsWith('t') ? m + size : c.height - m;
  ctx.lineWidth = Math.max(2, size / 7);
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = '#ff8a1f';
  ctx.fillText(text, x, y);
  return c;
}

export function canvasToJpeg(c: HTMLCanvasElement, q = 0.9): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not make the image'))), 'image/jpeg', q));
}
