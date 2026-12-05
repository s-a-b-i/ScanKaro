/**
 * A signature from a photo: the ink, lifted off the paper onto a transparent background.
 *
 * The paper's own brightness is estimated around every pixel (a closing wider than a pen stroke),
 * so shadows and uneven light are not taken for ink; pixels clearly darker than the paper around
 * them are ink. The result is cropped to the ink and painted in one clean
 * colour (the ink's own, deepened) with soft edges, so it sits on a page like a pen stroke.
 *
 * Pure (no React Native imports): tested with plain Node.
 */

export type Rgba = { width: number; height: number; data: Uint8Array };

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Running max (or min) over a window of 2r+1 along rows or columns. */
function slide(src: Float32Array, out: Float32Array, w: number, h: number, r: number, max: boolean, rows: boolean) {
  const len = rows ? w : h;
  const lines = rows ? h : w;
  const step = rows ? 1 : w;
  const q = new Int32Array(len);
  for (let l = 0; l < lines; l++) {
    const base = rows ? l * w : l;
    let head = 0;
    let tail = 0;
    for (let i = 0; i < len + r; i++) {
      if (i < len) {
        const v = src[base + i * step];
        while (tail > head && (max ? src[base + q[tail - 1] * step] <= v : src[base + q[tail - 1] * step] >= v)) tail--;
        q[tail++] = i;
      }
      const c = i - r;
      if (c < 0) continue;
      while (q[head] < c - r) head++;
      out[base + c * step] = src[base + q[head] * step];
    }
  }
}

/**
 * Paper brightness at every pixel: a morphological closing (max filter, then min filter) wider
 * than any pen stroke. Strokes vanish from it; shadows and light falloff, even hard-edged ones,
 * stay, so they are not taken for ink.
 */
function paperLevel(lum: Float32Array, w: number, h: number): Float32Array {
  const r = Math.max(6, Math.round(Math.max(w, h) / 70));
  const a = new Float32Array(w * h);
  const b = new Float32Array(w * h);
  // First a small opening: bright specks (glare dots, sensor noise) must not lift the paper.
  slide(lum, a, w, h, 1, false, true);
  slide(a, b, w, h, 1, false, false);
  slide(b, a, w, h, 1, true, true);
  slide(a, b, w, h, 1, true, false);
  slide(b, a, w, h, r, true, true);
  slide(a, b, w, h, r, true, false);
  slide(b, a, w, h, r, false, true);
  slide(a, b, w, h, r, false, false);
  return b;
}

/** The signature's ink, cropped, on transparency; null when the photo holds no clear ink. */
export function extractSignature(img: Rgba): Rgba | null {
  const { width: w, height: h, data } = img;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  const paper = paperLevel(lum, w, h);

  // Ink strength 0..1: how much darker than the paper around it.
  const ink = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = paper[i];
    if (p < 70) continue; // not paper (a dark table, a shadowed edge)
    ink[i] = smooth(0.12, 0.32, (p - lum[i]) / p);
  }
  // Specks (paper grain, dust, noise) are dropped: ink comes in strokes. Connected pieces of
  // clear ink smaller than a dot of the pen are removed, with the faint pixels around them.
  const label = new Int32Array(w * h).fill(-1);
  const stack = new Int32Array(w * h);
  const sizes: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (label[s] !== -1 || ink[s] <= 0.5) continue;
    const id = sizes.length;
    let top = 0;
    let n = 0;
    stack[top++] = s;
    label[s] = id;
    while (top > 0) {
      const i = stack[--top];
      n++;
      const x = i % w;
      const y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (label[j] === -1 && ink[j] > 0.5) {
            label[j] = id;
            stack[top++] = j;
          }
        }
    }
    sizes.push(n);
  }
  const minSize = Math.max(6, Math.round((Math.max(w, h) / 300) ** 2 * 3));
  const near = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (label[i] < 0 || sizes[label[i]] < minSize) continue;
    const x = i % w;
    const y = (i - x) / w;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) near[ny * w + nx] = 1;
      }
  }
  for (let i = 0; i < w * h; i++) if (!near[i]) ink[i] = 0;

  // Bounds of the ink, a stray mark or two at the side left out (0.5% of the ink each way).
  const cols = new Float64Array(w);
  const rows = new Float64Array(h);
  let total = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = ink[y * w + x] > 0.5 ? 1 : 0;
      cols[x] += v;
      rows[y] += v;
      total += v;
    }
  if (total < 40) return null;
  const bounds = (arr: Float64Array) => {
    let lo = 0;
    let hi = arr.length - 1;
    let acc = 0;
    while (lo < arr.length - 1 && acc + arr[lo] < total * 0.005) acc += arr[lo++];
    acc = 0;
    while (hi > lo && acc + arr[hi] < total * 0.005) acc += arr[hi--];
    return [lo, hi];
  };
  const [bx0, bx1] = bounds(cols);
  const [by0, by1] = bounds(rows);
  const pad = Math.round(Math.max(bx1 - bx0, by1 - by0) * 0.05) + 4;
  const x0 = Math.max(0, bx0 - pad);
  const y0 = Math.max(0, by0 - pad);
  const x1 = Math.min(w - 1, bx1 + pad);
  const y1 = Math.min(h - 1, by1 + pad);
  const ow = x1 - x0 + 1;
  const oh = y1 - y0 + 1;

  // The ink's colour: the mean of its darkest strokes, deepened (a pen, not a pencil).
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      if (ink[i] < 0.9) continue;
      r += data[i * 4];
      g += data[i * 4 + 1];
      b += data[i * 4 + 2];
      n++;
    }
  if (n === 0) return null;
  r /= n;
  g /= n;
  b /= n;
  const l = 0.299 * r + 0.587 * g + 0.114 * b;
  const k = l > 45 ? 45 / l : 1;
  const ir = Math.round(r * k);
  const ig = Math.round(g * k);
  const ib = Math.round(b * k);

  const out = new Uint8Array(ow * oh * 4);
  for (let y = 0; y < oh; y++)
    for (let x = 0; x < ow; x++) {
      const a = ink[(y + y0) * w + (x + x0)];
      const o = (y * ow + x) * 4;
      out[o] = ir;
      out[o + 1] = ig;
      out[o + 2] = ib;
      out[o + 3] = Math.round(a * 255);
    }
  return { width: ow, height: oh, data: out };
}
