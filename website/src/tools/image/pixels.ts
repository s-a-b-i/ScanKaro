// Pixel helpers for the photo tools. Loops yield to the browser every ~25 ms so big photos
// do not freeze the page.

export const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** Returns a function that says "time to yield" about every 25 ms. */
export function makeYield(ms = 25) {
  let last = performance.now();
  return () => {
    const now = performance.now();
    if (now - last > ms) {
      last = now;
      return true;
    }
    return false;
  };
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Separable box blur of the RGB channels; alpha is copied. */
export async function boxBlur(src: Uint8ClampedArray, w: number, h: number, r: number): Promise<Uint8ClampedArray> {
  const tmp = new Uint8ClampedArray(src.length);
  const out = new Uint8ClampedArray(src.length);
  const d = 2 * r + 1;
  const y = makeYield();
  for (let row = 0; row < h; row++) {
    const o = row * w * 4;
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += src[o + clamp(k, 0, w - 1) * 4 + c];
      for (let x = 0; x < w; x++) {
        tmp[o + x * 4 + c] = sum / d;
        sum += src[o + Math.min(x + r + 1, w - 1) * 4 + c] - src[o + Math.max(x - r, 0) * 4 + c];
      }
    }
    if (y()) await tick();
  }
  const stride = w * 4;
  for (let x = 0; x < w; x++) {
    const o = x * 4;
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += tmp[o + clamp(k, 0, h - 1) * stride + c];
      for (let row = 0; row < h; row++) {
        out[o + row * stride + c] = sum / d;
        sum += tmp[o + Math.min(row + r + 1, h - 1) * stride + c] - tmp[o + Math.max(row - r, 0) * stride + c];
      }
    }
    if (y()) await tick();
  }
  for (let i = 3; i < src.length; i += 4) out[i] = src[i];
  return out;
}

/** Unsharp mask in place: px + amount * (px - blur). */
export async function unsharp(img: ImageData, amount: number, radius: number) {
  if (amount <= 0) return;
  const d = img.data;
  const blur = await boxBlur(d, img.width, img.height, radius);
  const y = makeYield();
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i] + amount * (d[i] - blur[i]);
    d[i + 1] = d[i + 1] + amount * (d[i + 1] - blur[i + 1]);
    d[i + 2] = d[i + 2] + amount * (d[i + 2] - blur[i + 2]);
    if ((i & 0xfffff) === 0 && y()) await tick();
  }
}

/** Light denoise: mix the image with a small blur. */
export async function denoise(img: ImageData, mix: number, radius = 1) {
  if (mix <= 0) return;
  const d = img.data;
  const blur = await boxBlur(d, img.width, img.height, radius);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i] + mix * (blur[i] - d[i]);
    d[i + 1] = d[i + 1] + mix * (blur[i + 1] - d[i + 1]);
    d[i + 2] = d[i + 2] + mix * (blur[i + 2] - d[i + 2]);
  }
}

export type Levels = { lo: [number, number, number]; hi: [number, number, number] };

/** Black and white points from the histogram, clipping `clip` of pixels at each end. */
export function findLevels(img: ImageData, clip = 0.005, perChannel = true): Levels {
  const d = img.data;
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  const step = Math.max(1, Math.floor(d.length / 4 / 400_000)) * 4;
  let n = 0;
  for (let i = 0; i < d.length; i += step) {
    if (d[i + 3] < 8) continue;
    hist[0][d[i]]++;
    hist[1][d[i + 1]]++;
    hist[2][d[i + 2]]++;
    hist[3][Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2])]++;
    n++;
  }
  const cut = n * clip;
  const range = (hs: Uint32Array): [number, number] => {
    let lo = 0;
    let hi = 255;
    for (let s = 0; lo < 255 && s + hs[lo] <= cut; lo++) s += hs[lo];
    for (let s = 0; hi > 0 && s + hs[hi] <= cut; hi--) s += hs[hi];
    if (hi - lo < 16) return [0, 255];
    return [lo, hi];
  };
  if (!perChannel) {
    const [lo, hi] = range(hist[3]);
    return { lo: [lo, lo, lo], hi: [hi, hi, hi] };
  }
  const r = range(hist[0]);
  const g = range(hist[1]);
  const b = range(hist[2]);
  return { lo: [r[0], g[0], b[0]], hi: [r[1], g[1], b[1]] };
}

export function getData(c: HTMLCanvasElement) {
  return c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);
}
export function putData(c: HTMLCanvasElement, img: ImageData) {
  c.getContext('2d')!.putImageData(img, 0, 0);
}

// ------------------------------------------------------------------ enhance
export type EnhanceParams = {
  brightness: number; // -100..100
  contrast: number; // -100..100
  saturation: number; // -100..100
  warmth: number; // -100..100
  sharpness: number; // 0..100
  shadows: number; // 0..100
  levels: Levels | null;
};

export const NO_ENHANCE: EnhanceParams = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, sharpness: 0, shadows: 0, levels: null };

export async function applyEnhance(img: ImageData, p: EnhanceParams) {
  const d = img.data;
  // Per-channel lookup tables: levels, brightness, contrast, warmth.
  const luts = [0, 1, 2].map((c) => {
    const lut = new Float32Array(256);
    const lo = p.levels ? p.levels.lo[c] : 0;
    const hi = p.levels ? p.levels.hi[c] : 255;
    const cf = (259 * (p.contrast * 1.275 + 255)) / (255 * (259 - p.contrast * 1.275));
    const warm = c === 0 ? p.warmth * 0.25 : c === 2 ? -p.warmth * 0.25 : p.warmth * 0.05;
    for (let v = 0; v < 256; v++) {
      let x = ((v - lo) * 255) / Math.max(1, hi - lo);
      x += p.brightness * 0.6;
      x = cf * (x - 128) + 128;
      x += warm;
      lut[v] = x;
    }
    return lut;
  });
  const sat = 1 + p.saturation / 100;
  const sh = p.shadows / 100;
  const y = makeYield();
  for (let i = 0; i < d.length; i += 4) {
    let r = luts[0][d[i]];
    let g = luts[1][d[i + 1]];
    let b = luts[2][d[i + 2]];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    if (sh > 0) {
      const t = 1 - clamp(l / 255, 0, 1);
      const lift = sh * 70 * t * t * t;
      r += lift;
      g += lift;
      b += lift;
    }
    if (sat !== 1) {
      const l2 = 0.299 * r + 0.587 * g + 0.114 * b;
      r = l2 + (r - l2) * sat;
      g = l2 + (g - l2) * sat;
      b = l2 + (b - l2) * sat;
    }
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
    if ((i & 0x3ffff) === 0 && y()) await tick();
  }
  if (p.sharpness > 0) await unsharp(img, (p.sharpness / 100) * 1.5, sharpRadius(img));
}

/** Radius that looks the same on a preview and on the full photo. */
export const sharpRadius = (img: { width: number; height: number }) =>
  Math.max(1, Math.round(Math.max(img.width, img.height) / 1100));

// ------------------------------------------------------------------ restore
export async function applyRestore(img: ImageData, strength: number) {
  if (strength <= 0) return;
  const d = img.data;
  const orig = new Uint8ClampedArray(d);
  // Gray world: scale channels so their averages match.
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let n = 0;
  const step = Math.max(1, Math.floor(d.length / 4 / 300_000)) * 4;
  for (let i = 0; i < d.length; i += step) {
    sr += d[i];
    sg += d[i + 1];
    sb += d[i + 2];
    n++;
  }
  const mr = sr / n;
  const mg = sg / n;
  const mb = sb / n;
  const gray = (mr + mg + mb) / 3;
  const k = [gray / Math.max(1, mr), gray / Math.max(1, mg), gray / Math.max(1, mb)].map((v) => clamp(v, 0.6, 1.6));
  const y = makeYield();
  for (let i = 0; i < d.length; i += 4) {
    d[i] *= k[0];
    d[i + 1] *= k[1];
    d[i + 2] *= k[2];
    if ((i & 0x3ffff) === 0 && y()) await tick();
  }
  // Per-channel auto levels, a little contrast and colour back.
  const lv = findLevels(img, 0.006, true);
  const luts = [0, 1, 2].map((c) => {
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) {
      const x = (v - lv.lo[c]) / Math.max(1, lv.hi[c] - lv.lo[c]);
      // stretch, then a gentle S curve
      const s = clamp(x, 0, 1);
      lut[v] = Math.round(255 * (0.85 * s + 0.15 * (s * s * (3 - 2 * s))));
    }
    return lut;
  });
  for (let i = 0; i < d.length; i += 4) {
    let r = luts[0][d[i]];
    let g = luts[1][d[i + 1]];
    let b = luts[2][d[i + 2]];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    r = l + (r - l) * 1.12;
    g = l + (g - l) * 1.12;
    b = l + (b - l) * 1.12;
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
    if ((i & 0x3ffff) === 0 && y()) await tick();
  }
  await denoise(img, 0.45, Math.max(1, Math.round(sharpRadius(img) * 0.8)));
  await unsharp(img, 0.7, sharpRadius(img));
  if (strength < 1) {
    for (let i = 0; i < d.length; i += 4) {
      d[i] = orig[i] + strength * (d[i] - orig[i]);
      d[i + 1] = orig[i + 1] + strength * (d[i + 1] - orig[i + 1]);
      d[i + 2] = orig[i + 2] + strength * (d[i + 2] - orig[i + 2]);
    }
  }
}

// ------------------------------------------------------------------ colour
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const dd = max - min;
    s = l > 0.5 ? dd / (2 - max - min) : dd / (max + min);
    if (max === r) h = (g - b) / dd + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / dd + 2;
    else h = (r - g) / dd + 4;
    h *= 60;
  }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}

export const toHex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();

/** k-means on sampled pixels; returns colours sorted by how much of the image they cover. */
export function dominantColors(img: ImageData, k = 6): { rgb: [number, number, number]; share: number }[] {
  const d = img.data;
  const pts: number[][] = [];
  const step = Math.max(1, Math.floor(d.length / 4 / 6000)) * 4;
  for (let i = 0; i < d.length; i += step) if (d[i + 3] > 128) pts.push([d[i], d[i + 1], d[i + 2]]);
  if (!pts.length) return [];
  // k-means++ style seeding: spread starting points.
  const centers: number[][] = [pts[Math.floor(pts.length / 2)].slice()];
  while (centers.length < k) {
    let best = pts[0];
    let bestD = -1;
    for (const p of pts) {
      let m = Infinity;
      for (const c of centers) m = Math.min(m, (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2);
      if (m > bestD) {
        bestD = m;
        best = p;
      }
    }
    centers.push(best.slice());
  }
  const assign = new Int32Array(pts.length);
  for (let it = 0; it < 12; it++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    pts.forEach((p, i) => {
      let bi = 0;
      let bd = Infinity;
      centers.forEach((c, j) => {
        const dd = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
        if (dd < bd) {
          bd = dd;
          bi = j;
        }
      });
      assign[i] = bi;
      const s = sums[bi];
      s[0] += p[0];
      s[1] += p[1];
      s[2] += p[2];
      s[3]++;
    });
    sums.forEach((s, j) => {
      if (s[3]) centers[j] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
    });
  }
  const counts = new Array(k).fill(0);
  assign.forEach((a) => counts[a]++);
  return centers
    .map((c, j) => ({ rgb: [Math.round(c[0]), Math.round(c[1]), Math.round(c[2])] as [number, number, number], share: counts[j] / pts.length }))
    .filter((c) => c.share > 0)
    .sort((a, b) => b.share - a.share);
}
