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
  // One consistent direction (page lighter or darker than its surroundings all along).
  return (Math.max(pos, neg) + border) / samples;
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
function scoreQuad(q: number[], gr: Gradients, w: number, h: number): number {
  'worklet';
  const areaFrac = polyArea(q) / (w * h);
  if (areaFrac < 0.04 || areaFrac > 0.995) return 0;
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
  if (borderSides >= 3) return 0;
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

/** Largest bright region (paper on a darker surface), as a mask. Otsu split on the blurred image. */
function brightRegion(g: Uint8Array, w: number, h: number): Uint8Array {
  'worklet';
  const hist = new Uint32Array(256);
  for (let i = 0; i < g.length; i++) hist[g[i]]++;
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * hist[v];
  let wB = 0;
  let sumB = 0;
  let best = -1;
  let split = 128;
  for (let v = 0; v < 256; v++) {
    wB += hist[v];
    if (!wB) continue;
    const wF = g.length - wB;
    if (!wF) break;
    sumB += v * hist[v];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      split = v;
    }
  }
  const m = new Uint8Array(g.length);
  for (let i = 0; i < g.length; i++) m[i] = g[i] > split ? 1 : 0;
  return m;
}

/**
 * Finds the page in a grayscale image (row-major, `w` x `h`, ideally ~160-320px on the
 * long side). Returns null when there is no confident page.
 */
export function detectPageQuad(gray: Uint8Array, w: number, h: number): PageQuad | null {
  'worklet';
  if (w < 32 || h < 32) return null;
  const g = blur3(blur3(gray, w, h), w, h);
  const gr = gradients(g, w, h);
  const e = edges(gr, w, h);
  const ed = dilate1(e, w, h);
  const minSpan = Math.min(w, h) * 0.14;

  const candidates: number[][] = [];
  const outlines = componentOutlines(ed, w, h, minSpan);
  // Bright paper region: its outline is a candidate even when the border edge is broken.
  const bright = componentOutlines(brightRegion(g, w, h), w, h, minSpan);
  for (const o of outlines.concat(bright)) {
    const hull = simplifyHull(convexHull(o), 14);
    const q = bestQuad(hull);
    if (q) candidates.push(refineQuad(orderQuad(q), e, w, h));
    // A finger or the frame edge hiding a corner chamfers the outline; the 4 longest
    // straight sides, extended, meet where the hidden corner is.
    const sides = longestSidesQuad(simplifyHull(convexHull(o), 10), w, h);
    if (sides) candidates.push(refineQuad(orderQuad(sides), e, w, h));
  }

  let best: number[] | null = null;
  let bestScore = 0;
  for (const q of candidates) {
    const s = scoreQuad(q, gr, w, h);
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
