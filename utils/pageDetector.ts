/**
 * Page (document) edge detection on a small grayscale image.
 *
 * The same code runs in two places:
 *  - live, on the camera's frame thread (VisionCamera frame output), ~10 times a second,
 *    to draw the page outline over the preview;
 *  - once on the captured photo, so the crop frame starts exactly where the outline was.
 * Every function is a worklet, so it can run on the camera thread; on the JS thread the
 * 'worklet' directive is a no-op.
 *
 * Pipeline (all on a ~220px copy, a few ms):
 *  1. Light blur, Sobel gradients, Canny-style thin edges (non-maximum suppression +
 *     hysteresis) with thresholds taken from this image's own gradient histogram.
 *  2. Candidates: each large connected edge component, plus the largest bright region
 *     (white paper on a darker surface), reduced to its convex hull.
 *  3. Each hull is reduced to the 4-corner polygon with the largest area.
 *  4. A candidate is only accepted if its four sides really lie on edges (or on the image
 *     border, for pages larger than the view), its angles look like a sheet seen in
 *     perspective, and it is big enough. The best-scoring candidate wins.
 */

export type PageQuad = {
  /** Corners in normalized image coordinates (0..1): top-left, top-right, bottom-right, bottom-left. */
  points: { x: number; y: number }[];
  /** 0..1: how well the sides sit on edges, weighted by size. */
  score: number;
};

/** Box blur (radius 1), separable, edges clamped. */
function blur3(src: Uint8Array, w: number, h: number): Uint8Array {
  'worklet';
  const tmp = new Uint16Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) {
      const a = src[r + (x > 0 ? x - 1 : 0)];
      const c = src[r + (x < w - 1 ? x + 1 : w - 1)];
      tmp[r + x] = a + src[r + x] + c;
    }
  }
  for (let y = 0; y < h; y++) {
    const up = (y > 0 ? y - 1 : 0) * w;
    const dn = (y < h - 1 ? y + 1 : h - 1) * w;
    const r = y * w;
    for (let x = 0; x < w; x++) out[r + x] = ((tmp[up + x] + tmp[r + x] + tmp[dn + x]) / 9) | 0;
  }
  return out;
}

type Gradients = { gx: Int16Array; gy: Int16Array; mag: Uint16Array };

/** Sobel gradients (x, y and |gx| + |gy|). */
function gradients(g: Uint8Array, w: number, h: number): Gradients {
  'worklet';
  const n = w * h;
  const gx = new Int16Array(n);
  const gy = new Int16Array(n);
  const mag = new Uint16Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const a = g[i - w - 1];
      const b = g[i - w];
      const c = g[i - w + 1];
      const d = g[i - 1];
      const f = g[i + 1];
      const p = g[i + w - 1];
      const q = g[i + w];
      const r = g[i + w + 1];
      const sx = c + 2 * f + r - a - 2 * d - p;
      const sy = p + 2 * q + r - a - 2 * b - c;
      gx[i] = sx;
      gy[i] = sy;
      mag[i] = Math.abs(sx) + Math.abs(sy);
    }
  }
  return { gx, gy, mag };
}

/**
 * Local texture: mean gradient magnitude in a (2R+1)² box around each pixel (summed-area
 * table, so it costs the same for any R). Paper is smooth apart from thin text; fabric,
 * wood grain, patterns and clutter are textured even when they are as light as the page.
 */
function textureMap(mag: Uint16Array, w: number, h: number, R: number): Float32Array {
  'worklet';
  const W1 = w + 1;
  const sat = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += mag[y * w + x];
      sat[(y + 1) * W1 + x + 1] = sat[y * W1 + x + 1] + row;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - R);
    const y1 = Math.min(h, y + R + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - R);
      const x1 = Math.min(w, x + R + 1);
      const s = sat[y1 * W1 + x1] - sat[y0 * W1 + x1] - sat[y1 * W1 + x0] + sat[y0 * W1 + x0];
      out[y * w + x] = s / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

/** Mean texture along a line, `d` px to the side of it (positive = along the normal n). */
function stripTexture(tex: Float32Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number, nx: number, ny: number, d: number): number {
  'worklet';
  let s = 0;
  let n = 0;
  for (let k = 1; k <= 10; k++) {
    const t = 0.05 + (0.9 * k) / 11;
    const x = Math.round(x0 + (x1 - x0) * t + nx * d);
    const y = Math.round(y0 + (y1 - y0) * t + ny * d);
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    s += tex[y * w + x];
    n++;
  }
  return n >= 4 ? s / n : -1;
}

/** 1 for paper-smooth texture, falling to 0 for fabric / clutter. -1 (off the image) counts as smooth. */
function smoothness(t: number): number {
  'worklet';
  if (t < 0) return 1;
  // Texture levels on the detector's twice-blurred image: paper margins sit below 16, fabric above 40.
  // (Literals, not module constants: a worklet on the camera thread can't see those.)
  return Math.max(0, Math.min(1, (40 - t) / 24));
}


/** Thin edges (Canny-style). Returns 1 for edge pixels. */
function edges(gr: Gradients, w: number, h: number): Uint8Array {
  'worklet';
  const n = w * h;
  const { gx, gy, mag } = gr;
  const hist = new Uint32Array(1024);
  let counted = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const m = mag[y * w + x];
      hist[m > 1023 ? 1023 : m]++;
      counted++;
    }
  // Strong edges: the top ~10% of gradients, never below a contrast a page border has.
  let acc = 0;
  let high = 1023;
  const target = counted * 0.9;
  for (let v = 0; v < 1024; v++) {
    acc += hist[v];
    if (acc >= target) {
      high = v;
      break;
    }
  }
  if (high < 40) high = 40;
  const low = high * 0.45;

  // Non-maximum suppression along the gradient direction.
  const nms = new Uint8Array(n); // 2 strong, 1 weak
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const m = mag[i];
      if (m < low) continue;
      const ax = Math.abs(gx[i]);
      const ay = Math.abs(gy[i]);
      let n1: number;
      let n2: number;
      if (ay * 2.414 < ax) {
        n1 = mag[i - 1];
        n2 = mag[i + 1];
      } else if (ax * 2.414 < ay) {
        n1 = mag[i - w];
        n2 = mag[i + w];
      } else if ((gx[i] > 0) === (gy[i] > 0)) {
        n1 = mag[i - w - 1];
        n2 = mag[i + w + 1];
      } else {
        n1 = mag[i - w + 1];
        n2 = mag[i + w - 1];
      }
      if (m >= n1 && m >= n2) nms[i] = m >= high ? 2 : 1;
    }
  }
  // Hysteresis: weak edges survive only when connected to strong ones.
  const out = new Uint8Array(n);
  const stack = new Int32Array(n);
  let sp = 0;
  for (let i = 0; i < n; i++) {
    if (nms[i] === 2) {
      out[i] = 1;
      stack[sp++] = i;
    }
  }
  while (sp > 0) {
    const i = stack[--sp];
    const x = i % w;
    const y = (i / w) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= w) continue;
        const j = yy * w + xx;
        if (nms[j] === 1 && out[j] === 0) {
          out[j] = 1;
          stack[sp++] = j;
        }
      }
    }
  }
  return out;
}

/** 3x3 dilation (closes 1px gaps in page borders). */
function dilate1(m: Uint8Array, w: number, h: number): Uint8Array {
  'worklet';
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!m[y * w + x]) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < w) out[yy * w + xx] = 1;
        }
      }
    }
  }
  return out;
}

/**
 * Connected components of a mask (8-connected). For each component big enough to be a
 * page, returns the leftmost and rightmost pixel of every row it covers (the convex hull
 * of a region only needs these).
 */
function componentOutlines(m: Uint8Array, w: number, h: number, minSpan: number): number[][] {
  'worklet';
  const n = w * h;
  const label = new Int32Array(n);
  const stack = new Int32Array(n);
  const rowMin = new Int32Array(h);
  const rowMax = new Int32Array(h);
  const outlines: number[][] = [];
  let next = 0;
  for (let s = 0; s < n; s++) {
    if (!m[s] || label[s]) continue;
    next++;
    rowMin.fill(w);
    rowMax.fill(-1);
    let minX = w;
    let maxX = -1;
    let minY = h;
    let maxY = -1;
    let sp = 0;
    stack[sp++] = s;
    label[s] = next;
    while (sp > 0) {
      const i = stack[--sp];
      const x = i % w;
      const y = (i / w) | 0;
      if (x < rowMin[y]) rowMin[y] = x;
      if (x > rowMax[y]) rowMax[y] = x;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (m[j] && !label[j]) {
            label[j] = next;
            stack[sp++] = j;
          }
        }
      }
    }
    if (maxX - minX < minSpan || maxY - minY < minSpan) continue;
    const pts: number[] = [];
    for (let y = minY; y <= maxY; y++) {
      if (rowMax[y] < 0) continue;
      pts.push(rowMin[y], y);
      if (rowMax[y] !== rowMin[y]) pts.push(rowMax[y], y);
    }
    outlines.push(pts);
  }
  return outlines;
}

/** Convex hull (Andrew's monotone chain) of flat [x, y, x, y, ...] points, counter-clockwise. */
function convexHull(flat: number[]): number[] {
  'worklet';
  const count = flat.length / 2;
  if (count < 3) return flat.slice();
  const idx: number[] = [];
  for (let i = 0; i < count; i++) idx.push(i);
  idx.sort((a, b) => flat[a * 2] - flat[b * 2] || flat[a * 2 + 1] - flat[b * 2 + 1]);
  const cross = (o: number, a: number, b: number) =>
    (flat[a * 2] - flat[o * 2]) * (flat[b * 2 + 1] - flat[o * 2 + 1]) -
    (flat[a * 2 + 1] - flat[o * 2 + 1]) * (flat[b * 2] - flat[o * 2]);
  const lower: number[] = [];
  for (const i of idx) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], i) <= 0) lower.pop();
    lower.push(i);
  }
  const upper: number[] = [];
  for (let k = idx.length - 1; k >= 0; k--) {
    const i = idx[k];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], i) <= 0) upper.pop();
    upper.push(i);
  }
  lower.pop();
  upper.pop();
  const hull = lower.concat(upper);
  const out: number[] = [];
  for (const i of hull) out.push(flat[i * 2], flat[i * 2 + 1]);
  return out;
}

/** Drops hull vertices that barely change the outline, until at most `max` remain. */
function simplifyHull(hull: number[], max: number): number[] {
  'worklet';
  let pts = hull.slice();
  while (pts.length / 2 > max) {
    // Remove the vertex whose triangle with its neighbours has the smallest area.
    const k = pts.length / 2;
    let best = -1;
    let bestArea = Infinity;
    for (let i = 0; i < k; i++) {
      const a = (i + k - 1) % k;
      const c = (i + 1) % k;
      const area = Math.abs(
        (pts[i * 2] - pts[a * 2]) * (pts[c * 2 + 1] - pts[a * 2 + 1]) -
          (pts[i * 2 + 1] - pts[a * 2 + 1]) * (pts[c * 2] - pts[a * 2]),
      );
      if (area < bestArea) {
        bestArea = area;
        best = i;
      }
    }
    pts.splice(best * 2, 2);
  }
  return pts;
}

function polyArea(p: number[]): number {
  'worklet';
  let a = 0;
  const k = p.length / 2;
  for (let i = 0; i < k; i++) {
    const j = (i + 1) % k;
    a += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1];
  }
  return Math.abs(a) / 2;
}

/** The 4 hull vertices enclosing the largest area (hull is convex, so any 4 in order are). */
function bestQuad(hull: number[]): number[] | null {
  'worklet';
  const k = hull.length / 2;
  if (k < 4) return null;
  let best: number[] | null = null;
  let bestArea = -1;
  for (let a = 0; a < k - 3; a++)
    for (let b = a + 1; b < k - 2; b++)
      for (let c = b + 1; c < k - 1; c++)
        for (let d = c + 1; d < k; d++) {
          const q = [hull[a * 2], hull[a * 2 + 1], hull[b * 2], hull[b * 2 + 1], hull[c * 2], hull[c * 2 + 1], hull[d * 2], hull[d * 2 + 1]];
          const area = polyArea(q);
          if (area > bestArea) {
            bestArea = area;
            best = q;
          }
        }
  return best;
}

/**
 * Quad from the 4 longest edges of a convex outline: each kept edge is extended to a full
 * line and neighbours are intersected. Returns null if the result leaves the image by
 * more than a little (then the outline wasn't a page with a hidden corner).
 */
function longestSidesQuad(hull: number[], w: number, h: number): number[] | null {
  'worklet';
  const k = hull.length / 2;
  if (k < 5) return null;
  const edgesIdx: { i: number; len: number }[] = [];
  for (let i = 0; i < k; i++) {
    const j = (i + 1) % k;
    edgesIdx.push({ i, len: Math.hypot(hull[j * 2] - hull[i * 2], hull[j * 2 + 1] - hull[i * 2 + 1]) });
  }
  const top = edgesIdx
    .slice()
    .sort((a, b) => b.len - a.len)
    .slice(0, 4)
    .map((e2) => e2.i)
    .sort((a, b) => a - b);
  const out: number[] = [];
  for (let n = 0; n < 4; n++) {
    const a = top[n];
    const b = top[(n + 1) % 4];
    const ax = hull[a * 2];
    const ay = hull[a * 2 + 1];
    const adx = hull[((a + 1) % k) * 2] - ax;
    const ady = hull[((a + 1) % k) * 2 + 1] - ay;
    const bx = hull[b * 2];
    const by = hull[b * 2 + 1];
    const bdx = hull[((b + 1) % k) * 2] - bx;
    const bdy = hull[((b + 1) % k) * 2 + 1] - by;
    const det = adx * bdy - ady * bdx;
    if (Math.abs(det) < 1e-6) return null;
    const t = ((bx - ax) * bdy - (by - ay) * bdx) / det;
    const x = ax + adx * t;
    const y = ay + ady * t;
    if (x < -w * 0.15 || y < -h * 0.15 || x > w * 1.15 || y > h * 1.15) return null;
    out.push(Math.min(w, Math.max(0, x)), Math.min(h, Math.max(0, y)));
  }
  return out;
}

/** Orders 4 points as top-left, top-right, bottom-right, bottom-left. */
function orderQuad(q: number[]): number[] {
  'worklet';
  const cx = (q[0] + q[2] + q[4] + q[6]) / 4;
  const cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  const pts = [0, 1, 2, 3].map((i) => ({ x: q[i * 2], y: q[i * 2 + 1], a: Math.atan2(q[i * 2 + 1] - cy, q[i * 2] - cx) }));
  // Clockwise from the top-left (angles from -pi, i.e. left, going up and around).
  pts.sort((p, r) => p.a - r.a);
  // Start at the point with the smallest x + y (top-left).
  let start = 0;
  for (let i = 1; i < 4; i++) if (pts[i].x + pts[i].y < pts[start].x + pts[start].y) start = i;
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const p = pts[(start + i) % 4];
    out.push(p.x, p.y);
  }
  return out;
}

/**
 * How much of a side is a real border: the fraction of points along it that have a
 * contrast step facing across the side (gradient roughly perpendicular to it) within 2px,
 * all with the same light/dark direction. Faint borders count (white paper on a white
 * table); texture and text don't line up like that. Points on the image border count as
 * supported, for pages larger than the view.
 */
function sideSupport(gr: Gradients, w: number, h: number, x0: number, y0: number, x1: number, y1: number): number {
  'worklet';
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const nx = -(y1 - y0) / len;
  const ny = (x1 - x0) / len;
  const samples = 28;
  let pos = 0;
  let neg = 0;
  let border = 0;
  for (let s = 0; s < samples; s++) {
    const t = 0.08 + (0.84 * s) / (samples - 1);
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t;
    if (x <= 2 || y <= 2 || x >= w - 3 || y >= h - 3) {
      border++;
      continue;
    }
    let bestDot = 0;
    for (let d = -2; d <= 2; d++) {
      const xi = Math.round(x + nx * d);
      const yi = Math.round(y + ny * d);
      if (xi < 1 || yi < 1 || xi >= w - 1 || yi >= h - 1) continue;
      const i = yi * w + xi;
      if (gr.mag[i] < 14) continue;
      const gxv = gr.gx[i];
      const gyv = gr.gy[i];
      const norm = Math.hypot(gxv, gyv);
      const dot = (gxv * nx + gyv * ny) / norm;
      // Gradient must face across the side (within ~37 degrees).
      if (Math.abs(dot) >= 0.8 && Math.abs(dot) * norm > Math.abs(bestDot)) bestDot = dot * norm;
    }
    if (bestDot > 0) pos++;
    else if (bestDot < 0) neg++;
  }
  // One consistent direction (page lighter or darker than its surroundings all along). The
  // image border is only weak support: otherwise a shape running off-screen wins for free.
  return (Math.max(pos, neg) + border * 0.6) / samples;
}

/** Interior angles (degrees) of an ordered quad. */
function angles(q: number[]): number[] {
  'worklet';
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i + 3) % 4;
    const c = (i + 1) % 4;
    const v1x = q[a * 2] - q[i * 2];
    const v1y = q[a * 2 + 1] - q[i * 2 + 1];
    const v2x = q[c * 2] - q[i * 2];
    const v2y = q[c * 2 + 1] - q[i * 2 + 1];
    const cos = (v1x * v2x + v1y * v2y) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) + 1e-9);
    out.push((Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI);
  }
  return out;
}

/** Scores a candidate quad; 0 when it doesn't look like a page. */
function scoreQuad(q: number[], gr: Gradients, w: number, h: number, P: number[]): number {
  'worklet';
  const areaFrac = polyArea(q) / (w * h);
  if (areaFrac < P[0] || areaFrac > 0.995 || !aspectOk(q, P)) return 0;
  const ang = angles(q);
  for (const a of ang) if (a < 50 || a > 130) return 0;
  let minSide = Infinity;
  let support = 0;
  let worst = 1;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const len = Math.hypot(q[j * 2] - q[i * 2], q[j * 2 + 1] - q[i * 2 + 1]);
    if (len < minSide) minSide = len;
    const s = sideSupport(gr, w, h, q[i * 2], q[i * 2 + 1], q[j * 2], q[j * 2 + 1]);
    support += s / 4;
    if (s < worst) worst = s;
  }
  if (minSide < Math.min(w, h) * 0.12) return 0;
  // Every side must sit on an edge for most of its length.
  if (worst < 0.5 || support < 0.68) return 0;
  // A quad that only follows the image border is the view itself, not a page.
  let borderSides = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const mx = (q[i * 2] + q[j * 2]) / 2;
    const my = (q[i * 2 + 1] + q[j * 2 + 1]) / 2;
    if (mx <= 3 || my <= 3 || mx >= w - 4 || my >= h - 4) borderSides++;
  }
  if (borderSides >= 2) return 0;
  return Math.sqrt(areaFrac) * support;
}

/**
 * Sharpens the corners: fits a straight line to the edge pixels along each side (total
 * least squares) and intersects neighbouring lines. Hull corners sit on the outermost
 * pixel; the fitted lines follow the whole border, so corners land within a pixel.
 */
function refineQuad(q: number[], e: Uint8Array, w: number, h: number): number[] {
  'worklet';
  const lines: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const x0 = q[i * 2];
    const y0 = q[i * 2 + 1];
    const x1 = q[j * 2];
    const y1 = q[j * 2 + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const nx = -(y1 - y0) / len;
    const ny = (x1 - x0) / len;
    // Edge pixels within 2px of the side, away from the corners.
    let sx = 0;
    let sy = 0;
    let n = 0;
    const px: number[] = [];
    const minX = Math.max(0, Math.floor(Math.min(x0, x1) - 3));
    const maxX = Math.min(w - 1, Math.ceil(Math.max(x0, x1) + 3));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1) - 3));
    const maxY = Math.min(h - 1, Math.ceil(Math.max(y0, y1) + 3));
    for (let y = minY; y <= maxY; y++)
      for (let x = minX; x <= maxX; x++) {
        if (!e[y * w + x]) continue;
        const d = (x - x0) * nx + (y - y0) * ny;
        if (d < -2 || d > 2) continue;
        const t = ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / (len * len);
        if (t < 0.1 || t > 0.9) continue;
        px.push(x, y);
        sx += x;
        sy += y;
        n++;
      }
    if (n < Math.max(8, len * 0.3)) {
      lines.push([x0, y0, x1 - x0, y1 - y0]);
      continue;
    }
    const mx = sx / n;
    const my = sy / n;
    let cxx = 0;
    let cxy = 0;
    let cyy = 0;
    for (let k = 0; k < px.length; k += 2) {
      const dx = px[k] - mx;
      const dy = px[k + 1] - my;
      cxx += dx * dx;
      cxy += dx * dy;
      cyy += dy * dy;
    }
    // Direction = principal axis of the point cloud.
    const angle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    lines.push([mx, my, Math.cos(angle), Math.sin(angle)]);
  }
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = lines[(i + 3) % 4];
    const b = lines[i];
    const det = a[2] * b[3] - a[3] * b[2];
    if (Math.abs(det) < 1e-6) {
      out.push(q[i * 2], q[i * 2 + 1]);
      continue;
    }
    const t = ((b[0] - a[0]) * b[3] - (b[1] - a[1]) * b[2]) / det;
    const x = a[0] + a[2] * t;
    const y = a[1] + a[3] * t;
    // A refined corner far from the original means a bad fit (e.g. text next to the edge).
    if (Math.hypot(x - q[i * 2], y - q[i * 2 + 1]) > Math.max(4, Math.min(w, h) * 0.04)) out.push(q[i * 2], q[i * 2 + 1]);
    else out.push(Math.min(w, Math.max(0, x)), Math.min(h, Math.max(0, y)));
  }
  return out;
}

/** 3x3 erosion of a mask: thin bridges between the page and a light background break apart. */
function erode1(m: Uint8Array, w: number, h: number): Uint8Array {
  'worklet';
  const out = new Uint8Array(m.length);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (
        m[i] &&
        m[i - 1] &&
        m[i + 1] &&
        m[i - w] &&
        m[i + w] &&
        m[i - w - 1] &&
        m[i - w + 1] &&
        m[i + w - 1] &&
        m[i + w + 1]
      )
        out[i] = 1;
    }
  return out;
}

/** Otsu split of the image histogram, plus a few brighter cut-offs (the page is the brightest thing). */
function brightThresholds(g: Uint8Array): number[] {
  'worklet';
  const hist = new Uint32Array(256);
  for (let i = 0; i < g.length; i++) hist[g[i]]++;
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * hist[v];
  let wB = 0;
  let sumB = 0;
  let best = -1;
  let otsu = 128;
  for (let v = 0; v < 256; v++) {
    wB += hist[v];
    if (!wB) continue;
    const wF = g.length - wB;
    if (!wF) break;
    sumB += v * hist[v];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) {
      best = between;
      otsu = v;
    }
  }
  // Percentiles: the brightest 45% / 30% of the view.
  const pct = (p: number) => {
    let acc = 0;
    const target = g.length * p;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= target) return v;
    }
    return 255;
  };
  const list = [otsu, Math.round(otsu + (255 - otsu) * 0.25), Math.round(otsu + (255 - otsu) * 0.45), pct(0.5), pct(0.62), pct(0.74), pct(0.84)];
  const out: number[] = [];
  for (const t of list) if (t > 20 && t < 245 && !out.some((o) => Math.abs(o - t) < 6)) out.push(t);
  return out;
}

/** Mean gray at (fractional) points, skipping those off the image. */
function meanAt(g: Uint8Array, w: number, h: number, pts: number[]): number {
  'worklet';
  let s = 0;
  let n = 0;
  for (let k = 0; k < pts.length; k += 2) {
    const x = Math.round(pts[k]);
    const y = Math.round(pts[k + 1]);
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    s += g[y * w + x];
    n++;
  }
  return n ? s / n : -1;
}

/**
 * Scores a page found as a bright region: 0 unless it fills its 4-corner shape like a sheet
 * does, is clearly brighter inside than just outside, has page-like angles and size, and
 * does not mostly follow the image border.
 */
function scoreRegionQuad(q: number[], pixels: number, g: Uint8Array, gr: Gradients, w: number, h: number, P: number[]): number {
  'worklet';
  const area = polyArea(q);
  const areaFrac = area / (w * h);
  if (areaFrac < Math.min(0.06, P[0]) || areaFrac > 0.92) return 0;
  const fill = pixels / area;
  if (fill < 0.8) return 0;
  for (const a of angles(q)) if (a < 55 || a > 125) return 0;
  let minSide = Infinity;
  let borderSides = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    minSide = Math.min(minSide, Math.hypot(q[j * 2] - q[i * 2], q[j * 2 + 1] - q[i * 2 + 1]));
    const mx = (q[i * 2] + q[j * 2]) / 2;
    const my = (q[i * 2 + 1] + q[j * 2 + 1]) / 2;
    if (mx <= 3 || my <= 3 || mx >= w - 4 || my >= h - 4) borderSides++;
  }
  if (minSide < Math.min(w, h) * 0.15 || borderSides >= 2) return 0;
  // Inside: a grid over the quad (bilinear between its corners). Outside: just past each side.
  const cx = (q[0] + q[2] + q[4] + q[6]) / 4;
  const cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  const inside: number[] = [];
  for (let a = 1; a <= 5; a++)
    for (let b = 1; b <= 5; b++) {
      const u = a / 6;
      const v = b / 6;
      const tx = q[0] + (q[2] - q[0]) * u;
      const ty = q[1] + (q[3] - q[1]) * u;
      const bx = q[6] + (q[4] - q[6]) * u;
      const by = q[7] + (q[5] - q[7]) * u;
      inside.push(tx + (bx - tx) * v, ty + (by - ty) * v);
    }
  const off = Math.min(w, h) * 0.05;
  const outside: number[] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    for (let s = 1; s <= 4; s++) {
      const t = s / 5;
      const px = q[i * 2] + (q[j * 2] - q[i * 2]) * t;
      const py = q[i * 2 + 1] + (q[j * 2 + 1] - q[i * 2 + 1]) * t;
      const dx = px - cx;
      const dy = py - cy;
      const d = Math.hypot(dx, dy) || 1;
      outside.push(px + (dx / d) * off, py + (dy / d) * off);
    }
  }
  const mIn = meanAt(g, w, h, inside);
  const mOut = meanAt(g, w, h, outside);
  const contrast = mOut < 0 ? 40 : mIn - mOut;
  if (contrast < 14) return 0;
  // Each side must lie on a real boundary: a shape whose side cuts across the page or runs
  // over a light background (page merged with it) has no edge there.
  let support = 0;
  let worst = 1;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const s = sideSupport(gr, w, h, q[i * 2], q[i * 2 + 1], q[j * 2], q[j * 2 + 1]);
    support += s / 4;
    if (s < worst) worst = s;
  }
  if (worst < 0.35 || support < 0.55) return 0;
  // Slight preference for pages near the middle of the view.
  const centre = 1 - Math.min(1, Math.hypot(cx / w - 0.5, cy / h - 0.5) * 1.4);
  return Math.sqrt(areaFrac) * fill * Math.min(1, contrast / 50) * support * (0.75 + 0.25 * centre) * (borderSides ? 0.8 : 1);
}

/**
 * Slides and tilts each side of a found quad onto the real page border, inward or outward.
 * A bright-region quad often stops short where the page is shadowed, or spills over onto a
 * light background (white paper on a light bedsheet). The border is where a continuous edge
 * runs along the side, paper is brighter inside than just outside (a ruled line or text
 * inside the page has paper on both sides, so it doesn't qualify), and the strip just
 * inside is smooth like a page margin rather than textured like fabric.
 */
function snapSides(q: number[], g: Uint8Array, gr: Gradients, tex: Float32Array, w: number, h: number): number[] {
  'worklet';
  const cx = (q[0] + q[2] + q[4] + q[6]) / 4;
  const cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  const reach = Math.round(Math.min(w, h) * 0.16);
  const inward = Math.round(Math.min(w, h) * 0.32);
  const probe = 2.5;
  const lines: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const ax = q[i * 2];
    const ay = q[i * 2 + 1];
    const bx = q[j * 2];
    const by = q[j * 2 + 1];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    // Outward normal (away from the quad's centre).
    let nx = -(by - ay) / len;
    let ny = (bx - ax) / len;
    if (nx * ((ax + bx) / 2 - cx) + ny * ((ay + by) / 2 - cy) < 0) {
      nx = -nx;
      ny = -ny;
    }
    // Never pull a side past a third of the way to the opposite side.
    const maxIn = Math.min(inward, Math.abs(nx * (cx - (ax + bx) / 2) + ny * (cy - (ay + by) / 2)) * 0.66);
    const lineScore = (da: number, db: number) => {
      const x0 = ax + nx * da;
      const y0 = ay + ny * da;
      const x1 = bx + nx * db;
      const y1 = by + ny * db;
      let inS = 0;
      let outS = 0;
      let n = 0;
      for (let s = 1; s <= 10; s++) {
        const t = s / 11;
        const px = x0 + (x1 - x0) * t;
        const py = y0 + (y1 - y0) * t;
        const ix = Math.round(px - nx * probe);
        const iy = Math.round(py - ny * probe);
        const ox = Math.round(px + nx * probe);
        const oy = Math.round(py + ny * probe);
        if (ix < 0 || iy < 0 || ix >= w || iy >= h || ox < 0 || oy < 0 || ox >= w || oy >= h) continue;
        inS += g[iy * w + ix];
        outS += g[oy * w + ox];
        n++;
      }
      const contrast = n >= 5 ? (inS - outS) / n : 0;
      if (contrast <= 4) return -1;
      const support = sideSupport(gr, w, h, x0, y0, x1, y1);
      const smooth = Math.max(smoothness(stripTexture(tex, w, h, x0, y0, x1, y1, -nx, -ny, 5)), smoothness(stripTexture(tex, w, h, x0, y0, x1, y1, -nx, -ny, 8)));
      // Strong border with paper inside; among equals, stay close to where the region ended.
      return support * Math.min(1, contrast / 40) * (0.3 + 0.7 * smooth) - (Math.abs(da) + Math.abs(db)) * 0.0015;
    };
    let best = -1;
    let bestA = 0;
    let bestB = 0;
    // Coarse pass, then a fine pass around the best line.
    for (let da = -maxIn; da <= reach; da += 4)
      for (let db = -maxIn; db <= reach; db += 4) {
        const s = lineScore(da, db);
        if (s > best) {
          best = s;
          bestA = da;
          bestB = db;
        }
      }
    if (best > 0) {
      const ca = bestA;
      const cb = bestB;
      for (let da = ca - 3; da <= ca + 3; da++)
        for (let db = cb - 3; db <= cb + 3; db++) {
          const s = lineScore(da, db);
          if (s > best) {
            best = s;
            bestA = da;
            bestB = db;
          }
        }
    } else {
      bestA = 0;
      bestB = 0;
    }
    lines.push([ax + nx * bestA, ay + ny * bestA, bx + nx * bestB - (ax + nx * bestA), by + ny * bestB - (ay + ny * bestA)]);
  }
  const out: number[] = [];
  const limit = Math.max(reach, inward) * 1.6;
  for (let i = 0; i < 4; i++) {
    const a = lines[(i + 3) % 4];
    const b = lines[i];
    const det = a[2] * b[3] - a[3] * b[2];
    if (Math.abs(det) < 1e-6) {
      out.push(q[i * 2], q[i * 2 + 1]);
      continue;
    }
    const t = ((b[0] - a[0]) * b[3] - (b[1] - a[1]) * b[2]) / det;
    const x = a[0] + a[2] * t;
    const y = a[1] + a[3] * t;
    // Corners may move a fair way (shadowed edge, spill onto the background), never off into space.
    if (Math.hypot(x - q[i * 2], y - q[i * 2 + 1]) > limit) out.push(q[i * 2], q[i * 2 + 1]);
    else out.push(Math.min(w, Math.max(0, x)), Math.min(h, Math.max(0, y)));
  }
  return out;
}

/**
 * How page-like a final quad is along its border: the strip just inside every side must be
 * smooth (paper margin). 0..1, the worst side counts most. Off-image sides count as smooth.
 */
function borderSmoothness(q: number[], tex: Float32Array, w: number, h: number): number {
  'worklet';
  const cx = (q[0] + q[2] + q[4] + q[6]) / 4;
  const cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  let worst = 1;
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const ax = q[i * 2];
    const ay = q[i * 2 + 1];
    const bx = q[j * 2];
    const by = q[j * 2 + 1];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let nx = -(by - ay) / len;
    let ny = (bx - ax) / len;
    if (nx * (cx - (ax + bx) / 2) + ny * (cy - (ay + by) / 2) < 0) {
      nx = -nx;
      ny = -ny;
    }
    // Two depths: punched holes or a torn edge can roughen the first few pixels.
    const s = Math.max(smoothness(stripTexture(tex, w, h, ax, ay, bx, by, nx, ny, 5)), smoothness(stripTexture(tex, w, h, ax, ay, bx, by, nx, ny, 8)));
    sum += s / 4;
    if (s < worst) worst = s;
  }
  return 0.5 * worst + 0.5 * sum;
}
/**
 * Region-first page finding (the page is usually the largest clearly brighter, solid
 * area): several brightness cut-offs, each mask eroded so a page touching a light
 * background separates, every big component reduced to its 4 corners and scored.
 */
function regionCandidates(g: Uint8Array, gr: Gradients, w: number, h: number, minSpan: number, P: number[]): { q: number[]; score: number }[] {
  'worklet';
  const out: { q: number[]; score: number }[] = [];
  for (const t of brightThresholds(g)) {
    const m = new Uint8Array(g.length);
    for (let i = 0; i < g.length; i++) m[i] = g[i] > t ? 1 : 0;
    const er = erode1(m, w, h);
    for (const o of componentOutlines(er, w, h, minSpan)) {
      // Pixel count from the row spans (the region is near-convex when it is a page).
      let pixels = 0;
      for (let k = 0; k < o.length; ) {
        const y = o[k + 1];
        if (k + 2 < o.length && o[k + 3] === y) {
          pixels += o[k + 2] - o[k] + 1;
          k += 4;
        } else {
          pixels += 1;
          k += 2;
        }
      }
      const hull = simplifyHull(convexHull(o), 14);
      const q = bestQuad(hull);
      if (!q) continue;
      // Erosion took one pixel off every side: put it back.
      const oq = orderQuad(q);
      const qx = (oq[0] + oq[2] + oq[4] + oq[6]) / 4;
      const qy = (oq[1] + oq[3] + oq[5] + oq[7]) / 4;
      const grown: number[] = [];
      for (let i = 0; i < 4; i++) {
        const dx = oq[i * 2] - qx;
        const dy = oq[i * 2 + 1] - qy;
        const d = Math.hypot(dx, dy) || 1;
        grown.push(Math.min(w, Math.max(0, oq[i * 2] + (dx / d) * 1.4)), Math.min(h, Math.max(0, oq[i * 2 + 1] + (dy / d) * 1.4)));
      }
      const s = scoreRegionQuad(grown, pixels, g, gr, w, h, P);
      if (s > 0) out.push({ q: grown, score: s });
    }
  }
  return out;
}

/**
 * Finds the page in a grayscale image (row-major, `w` x `h`, ideally ~160-320px on the
 * long side). Returns null when there is no confident page.
 */
/**
 * How sharp the brightness step across a side is, 0..1. A paper edge is a step a few pixels
 * wide; a shadow's border (hand, phone) fades over many pixels. Ratio of the change within
 * ±2 px of the side (best spot within ±2 px) to the change across ±8 px. Off-image: 1.
 */
function sideSharpness(g: Uint8Array, w: number, h: number, ax: number, ay: number, bx: number, by: number): number {
  'worklet';
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const nx = -(by - ay) / len;
  const ny = (bx - ax) / len;
  const prof = new Float32Array(17);
  for (let d = -8; d <= 8; d++) {
    let s = 0;
    let n = 0;
    for (let k = 1; k <= 12; k++) {
      const t = k / 13;
      const x = Math.round(ax + (bx - ax) * t + nx * d);
      const y = Math.round(ay + (by - ay) * t + ny * d);
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      s += g[y * w + x];
      n++;
    }
    if (n < 4) return 1;
    prof[d + 8] = s / n;
  }
  const total = Math.abs(prof[16] - prof[0]);
  let step = 0;
  for (let c = -2; c <= 2; c++) step = Math.max(step, Math.abs(prof[c + 10] - prof[c + 6]));
  return Math.min(1, step / Math.max(total, step, 1));
}

/**
 * What to look for, per scan mode. The same engine finds every kind of sheet; a profile only
 * sets the size range (fraction of the view) and shape (long side / short side) that count.
 *  - page: A4 / Letter / notes (A4 is 1.41), up to long forms.
 *  - card: ID cards (ISO ID-1, 85.6 x 54 mm = 1.586), business cards (~1.75), passports (~1.42);
 *    often small in the view.
 *  - receipt: long and narrow.
 *  - board: whiteboards and slides (4:3 to 16:9), usually filling the view.
 *  - book: an open book or a single page of one.
 */
export type DetectProfile = 'page' | 'card' | 'receipt' | 'board' | 'book';

/** [minArea, maxArea, minAspect, maxAspect, idealAspect (0 = none)]. Literals: worklets can't read module constants. */
function profileParams(profile: DetectProfile): number[] {
  'worklet';
  switch (profile) {
    case 'card':
      return [0.04, 0.9, 1.2, 2.1, 1.586];
    case 'receipt':
      return [0.06, 0.97, 1.6, 9, 0];
    case 'board':
      return [0.15, 0.99, 1.0, 2.3, 0];
    case 'book':
      return [0.15, 0.99, 1.0, 2.2, 0];
    default:
      // A page held at arm's length fills only ~6-10% of the frame.
      return [0.06, 0.97, 1.0, 2.7, 0];
  }
}

/** Long side / short side of a quad (mean of opposite sides; perspective adds some error). */
function quadAspect(q: number[]): number {
  'worklet';
  const side = (i: number) => {
    const j = (i + 1) % 4;
    return Math.hypot(q[j * 2] - q[i * 2], q[j * 2 + 1] - q[i * 2 + 1]);
  };
  const a = (side(0) + side(2)) / 2;
  const b = (side(1) + side(3)) / 2;
  return Math.max(a, b) / Math.max(1, Math.min(a, b));
}

/** Whether a quad's shape fits the profile (with a little slack for perspective). */
function aspectOk(q: number[], P: number[]): boolean {
  'worklet';
  const r = quadAspect(q);
  return r >= P[2] * 0.92 && r <= P[3] * 1.08;
}

/** Mean brightness just inside minus just outside a side (positive: page lighter). */
function sideContrast(g: Uint8Array, w: number, h: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  'worklet';
  const len = Math.hypot(bx - ax, by - ay) || 1;
  let nx = -(by - ay) / len;
  let ny = (bx - ax) / len;
  if (nx * (cx - (ax + bx) / 2) + ny * (cy - (ay + by) / 2) < 0) {
    nx = -nx;
    ny = -ny;
  }
  let s = 0;
  let n = 0;
  for (let k = 1; k <= 12; k++) {
    const t = k / 13;
    const px = ax + (bx - ax) * t;
    const py = ay + (by - ay) * t;
    const ix = Math.round(px + nx * 3);
    const iy = Math.round(py + ny * 3);
    const ox = Math.round(px - nx * 3);
    const oy = Math.round(py - ny * 3);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h || ox < 0 || oy < 0 || ox >= w || oy >= h) continue;
    s += g[iy * w + ix] - g[oy * w + ox];
    n++;
  }
  // A side running off the image can't be checked: neutral.
  return n >= 4 ? s / n : 20;
}

/**
 * One score for any page candidate, so different finders can be compared: every side on a
 * real, consistent edge with paper lighter inside, the margins inside smooth like paper,
 * page-like angles and size. 0 = not a page.
 */
function finalScore(q: number[], g: Uint8Array, gr: Gradients, tex: Float32Array, w: number, h: number, P: number[]): number {
  'worklet';
  const areaFrac = polyArea(q) / (w * h);
  // Smaller than ~12% of the view is too far away to scan well (and too easy to mistake).
  if (areaFrac < P[0] || areaFrac > P[1] || !aspectOk(q, P)) return 0;
  for (const a of angles(q)) if (a < 50 || a > 130) return 0;
  // Corners may run slightly off the view (page larger than the frame), not far.
  for (let i = 0; i < 4; i++) {
    const x = q[i * 2];
    const y = q[i * 2 + 1];
    if (x < -w * 0.08 || y < -h * 0.08 || x > w * 1.08 || y > h * 1.08) return 0;
  }
  const cx = (q[0] + q[2] + q[4] + q[6]) / 4;
  const cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  let sup = 0;
  let worst = 1;
  let con = 0;
  let minSide = Infinity;
  let borderSides = 0;
  let sharp = 1;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const ax = q[i * 2];
    const ay = q[i * 2 + 1];
    const bx = q[j * 2];
    const by = q[j * 2 + 1];
    minSide = Math.min(minSide, Math.hypot(bx - ax, by - ay));
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    if (mx <= 3 || my <= 3 || mx >= w - 4 || my >= h - 4) borderSides++;
    const s = sideSupport(gr, w, h, ax, ay, bx, by);
    sup += s / 4;
    if (s < worst) worst = s;
    const c = sideContrast(g, w, h, ax, ay, bx, by, cx, cy);
    // Paper is lighter than what it lies on, shadow or not; a ruled line or a fold inside
    // the page has paper on both sides.
    if (c < 3) return 0;
    con += Math.min(1, c / 25) / 4;
    // Beyond a real edge is not paper: textured (fabric) or clearly darker (a table). The
    // same smooth, equally bright paper beyond means a ruled line or fold inside the page.
    {
      const len = Math.hypot(bx - ax, by - ay) || 1;
      let nx = -(by - ay) / len;
      let ny = (bx - ax) / len;
      if (nx * (cx - (ax + bx) / 2) + ny * (cy - (ay + by) / 2) > 0) {
        nx = -nx;
        ny = -ny;
      }
      const outside = Math.min(smoothness(stripTexture(tex, w, h, ax, ay, bx, by, nx, ny, 5)), smoothness(stripTexture(tex, w, h, ax, ay, bx, by, nx, ny, 9)));
      if (outside > 0.6 && c < 22) return 0;
    }
    // A soft border is a shadow, not the page's edge.
    const sh = sideSharpness(g, w, h, ax, ay, bx, by);
    if (sh < 0.33) return 0;
    sharp = Math.min(sharp, Math.max(0, Math.min(1, (sh - 0.3) / 0.3)));
  }
  if (minSide < Math.min(w, h) * 0.12 || borderSides >= 2) return 0;
  if (worst < 0.4 || sup < 0.6) return 0;
  const smooth = borderSmoothness(q, tex, w, h);
  if (smooth < 0.35) return 0;
  // Profiles with a standard shape (ID cards) prefer candidates close to it.
  const fit = P[4] > 0 ? Math.max(0.5, 1 - Math.abs(Math.log(quadAspect(q) / P[4]))) : 1;
  return Math.sqrt(areaFrac) * sup * (0.5 + 0.5 * worst) * (0.4 + 0.6 * smooth) * (0.5 + 0.5 * con) * (0.25 + 0.75 * sharp) * fit;
}

/**
 * Straight-line finder (Hough transform) restricted to each edge pixel's own gradient
 * direction, so a pixel votes only for lines it could lie on. Returns the strongest
 * distinct lines as [cos θ, sin θ, ρ] (points with x·cos θ + y·sin θ = ρ).
 */
function houghLines(e: Uint8Array, gr: Gradients, w: number, h: number, maxLines: number): number[][] {
  'worklet';
  const NT = 90; // 2° steps over 180°
  const diag = Math.ceil(Math.hypot(w, h));
  const NR = diag * 2 + 1;
  const acc = new Uint16Array(NT * NR);
  const cs = new Float32Array(NT);
  const sn = new Float32Array(NT);
  for (let t = 0; t < NT; t++) {
    cs[t] = Math.cos((t * Math.PI) / NT);
    sn[t] = Math.sin((t * Math.PI) / NT);
  }
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!e[i]) continue;
      let phi = Math.atan2(gr.gy[i], gr.gx[i]);
      if (phi < 0) phi += Math.PI;
      const t0 = Math.round((phi / Math.PI) * NT);
      for (let dt = -3; dt <= 3; dt++) {
        const t = (((t0 + dt) % NT) + NT) % NT;
        const r = Math.round(x * cs[t] + y * sn[t]) + diag;
        acc[t * NR + r]++;
      }
    }
  const minVotes = Math.max(10, Math.round(Math.min(w, h) * 0.14));
  const peaks: number[][] = [];
  for (let t = 0; t < NT; t++)
    for (let r = 1; r < NR - 1; r++) {
      const v = acc[t * NR + r];
      if (v < minVotes) continue;
      let isMax = true;
      for (let dt = -2; dt <= 2 && isMax; dt++) {
        const tt = (((t + dt) % NT) + NT) % NT;
        // Wrapping past 180° flips the sign of ρ.
        const flip = t + dt < 0 || t + dt >= NT;
        for (let dr = -2; dr <= 2; dr++) {
          if (!dt && !dr) continue;
          const rr = flip ? NR - 1 - (r + dr) : r + dr;
          if (rr < 0 || rr >= NR) continue;
          const o = acc[tt * NR + rr];
          if (o > v || (o === v && (dt < 0 || (dt === 0 && dr < 0)))) {
            isMax = false;
            break;
          }
        }
      }
      if (isMax) peaks.push([v, t, r - diag]);
    }
  peaks.sort((a, b) => b[0] - a[0]);
  const out: number[][] = [];
  for (const p of peaks) {
    if (out.length >= maxLines) break;
    const c = cs[p[1]];
    const s = sn[p[1]];
    // Skip near-duplicates of a stronger line.
    let dup = false;
    for (const l of out) {
      const dot = c * l[0] + s * l[1];
      if (Math.abs(dot) > 0.985 && Math.abs(p[2] - Math.sign(dot) * l[2]) < 4) {
        dup = true;
        break;
      }
    }
    if (!dup) out.push([c, s, p[2]]);
  }
  return out;
}

/** Intersection of two lines [cos, sin, ρ]; null when (nearly) parallel. */
function crossLines(a: number[], b: number[]): number[] | null {
  'worklet';
  const det = a[0] * b[1] - a[1] * b[0];
  if (Math.abs(det) < 0.2) return null;
  return [(a[2] * b[1] - a[1] * b[2]) / det, (a[0] * b[2] - a[2] * b[0]) / det];
}

/**
 * Page from its four straight sides: two roughly parallel lines crossed by two more, every
 * combination of the strongest lines scored with `finalScore`. Shadows don't fool it (a
 * shadow's border is soft and curved), and it doesn't need the page to be one bright blob.
 */
function lineQuad(e: Uint8Array, g: Uint8Array, gr: Gradients, tex: Float32Array, w: number, h: number, P: number[]): { q: number[]; score: number } | null {
  'worklet';
  // Enough lines that a page's fainter (blurred) edges aren't crowded out by background stripes.
  const lines = houghLines(e, gr, w, h, 30);
  const n = lines.length;
  // Near-parallel pairs (within ~30°, perspective allowing), a sensible distance apart.
  const pairs: number[][] = [];
  const minGap = Math.min(w, h) * 0.15;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const dot = lines[i][0] * lines[j][0] + lines[i][1] * lines[j][1];
      if (Math.abs(dot) < 0.866) continue;
      // Distance between the lines at the image centre.
      const di = lines[i][0] * (w / 2) + lines[i][1] * (h / 2) - lines[i][2];
      const dj = lines[j][0] * (w / 2) + lines[j][1] * (h / 2) - lines[j][2];
      if (Math.abs(di - Math.sign(dot) * dj) < minGap) continue;
      pairs.push([i, j]);
    }
  let best: number[] | null = null;
  let bestScore = 0;
  for (let p = 0; p < pairs.length; p++)
    for (let r = p + 1; r < pairs.length; r++) {
      const A = pairs[p];
      const B = pairs[r];
      if (A[0] === B[0] || A[0] === B[1] || A[1] === B[0] || A[1] === B[1]) continue;
      // The two pairs must cross at a clear angle.
      const dot = lines[A[0]][0] * lines[B[0]][0] + lines[A[0]][1] * lines[B[0]][1];
      if (Math.abs(dot) > 0.6) continue;
      const c1 = crossLines(lines[A[0]], lines[B[0]]);
      const c2 = crossLines(lines[A[0]], lines[B[1]]);
      const c3 = crossLines(lines[A[1]], lines[B[1]]);
      const c4 = crossLines(lines[A[1]], lines[B[0]]);
      if (!c1 || !c2 || !c3 || !c4) continue;
      const q = orderQuad([c1[0], c1[1], c2[0], c2[1], c3[0], c3[1], c4[0], c4[1]]);
      const s = finalScore(q, g, gr, tex, w, h, P);
      if (s > bestScore) {
        bestScore = s;
        best = q;
      }
    }
  return best ? { q: best, score: bestScore } : null;
}

export function detectPageQuad(gray: Uint8Array, w: number, h: number, profile: DetectProfile = 'page', prev: number[] = []): PageQuad | null {
  'worklet';
  const P = profileParams(profile);
  if (w < 32 || h < 32) return null;
  const g = blur3(blur3(gray, w, h), w, h);
  const gr = gradients(g, w, h);
  const e = edges(gr, w, h);
  const ed = dilate1(e, w, h);
  const minSpan = Math.min(w, h) * 0.14;

  // Texture (paper is smooth, fabric / clutter is not), shared by snapping and scoring.
  const tex = textureMap(gr.mag, w, h, 3);

  // Every finder proposes; one score (`finalScore`) picks the winner.
  let best: number[] | null = null;
  let bestScore = 0;
  const consider = (q: number[]) => {
    const s = finalScore(q, g, gr, tex, w, h, P);
    if (s > bestScore) {
      bestScore = s;
      best = q;
    }
  };

  // 1. The page's four straight sides (robust to shadows and light backgrounds).
  const fromLines = lineQuad(e, g, gr, tex, w, h, P);
  if (fromLines) consider(refineQuad(fromLines.q, e, w, h));

  // 2. Tracking: last frame's page (normalized corners in `prev`), snapped onto this frame's
  //    edges. Keeps the page through motion blur, when its edges are too soft to be found
  //    from scratch but still pass every check once looked for in the right place.
  if (prev.length === 8) {
    const seed: number[] = [];
    for (let i = 0; i < 4; i++) seed.push(prev[i * 2] * w - 0.5, prev[i * 2 + 1] * h - 0.5);
    consider(refineQuad(snapSides(seed, g, gr, tex, w, h), e, w, h));
  }

  // 3. The page as a large, solid, brighter area, snapped onto the real edges.
  const regions = regionCandidates(g, gr, w, h, minSpan, P).sort((a, b) => b.score - a.score);
  for (let k = 0; k < regions.length && k < 3; k++) consider(refineQuad(snapSides(regions[k].q, g, gr, tex, w, h), e, w, h));

  if (best) {
    const q: number[] = best;
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i < 4; i++) points.push({ x: Math.min(1, Math.max(0, (q[i * 2] + 0.5) / w)), y: Math.min(1, Math.max(0, (q[i * 2 + 1] + 0.5) / h)) });
    return { points, score: Math.min(1, 0.4 + bestScore) };
  }  // 2. Fallback for low contrast (white page on a white table): edge outlines.
  const candidates: number[][] = [];
  const outlines = componentOutlines(ed, w, h, minSpan);
  for (const o of outlines) {
    const hull = simplifyHull(convexHull(o), 14);
    const q = bestQuad(hull);
    if (q) candidates.push(refineQuad(orderQuad(q), e, w, h));
    // A finger or the frame edge hiding a corner chamfers the outline; the 4 longest
    // straight sides, extended, meet where the hidden corner is.
    const sides = longestSidesQuad(simplifyHull(convexHull(o), 10), w, h);
    if (sides) candidates.push(refineQuad(orderQuad(sides), e, w, h));
  }

  for (const q of candidates) {
    const smooth = borderSmoothness(q, tex, w, h);
    if (smooth < 0.5) continue;
    const s = scoreQuad(q, gr, w, h, P) * smooth;
    if (s > bestScore) {
      bestScore = s;
      best = q;
    }
  }
  if (!best) return null;
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i < 4; i++) points.push({ x: (best[i * 2] + 0.5) / w, y: (best[i * 2 + 1] + 0.5) / h });
  return { points, score: bestScore };
}

/**
 * Grayscale copy of a camera frame's luma (Y) plane, shrunk by box-averaging so the long
 * side is about `target` px. `rotate` turns it upright (degrees clockwise: 0, 90, 180, 270).
 */
export function lumaToGray(
  y: Uint8Array,
  frameW: number,
  frameH: number,
  rowStride: number,
  target: number,
  rotate: number,
): { gray: Uint8Array; w: number; h: number } {
  'worklet';
  const step = Math.max(1, Math.round(Math.max(frameW, frameH) / target));
  const sw = Math.floor(frameW / step);
  const sh = Math.floor(frameH / step);
  const small = new Uint8Array(sw * sh);
  const inv = 1 / (step * step);
  for (let sy = 0; sy < sh; sy++) {
    for (let sx = 0; sx < sw; sx++) {
      let acc = 0;
      const x0 = sx * step;
      const y0 = sy * step;
      for (let dy = 0; dy < step; dy++) {
        const r = (y0 + dy) * rowStride + x0;
        for (let dx = 0; dx < step; dx++) acc += y[r + dx];
      }
      small[sy * sw + sx] = (acc * inv) | 0;
    }
  }
  if (rotate === 0) return { gray: small, w: sw, h: sh };
  const rw = rotate === 180 ? sw : sh;
  const rh = rotate === 180 ? sh : sw;
  const out = new Uint8Array(rw * rh);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      let nx: number;
      let ny: number;
      if (rotate === 90) {
        nx = sh - 1 - y;
        ny = x;
      } else if (rotate === 180) {
        nx = sw - 1 - x;
        ny = sh - 1 - y;
      } else {
        nx = y;
        ny = sw - 1 - x;
      }
      out[ny * rw + nx] = small[y * sw + x];
    }
  }
  return { gray: out, w: rw, h: rh };
}
