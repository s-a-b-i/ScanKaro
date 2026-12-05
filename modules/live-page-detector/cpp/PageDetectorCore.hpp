// Native port of utils/pageDetector.ts (same algorithm, same numbers), so live page
// detection runs in a few milliseconds on the camera thread instead of ~1.5 s of
// interpreted JavaScript on low-end phones. Keep the two in sync: the TypeScript version is
// still used for photos (crop screen) and as the reference.
//
// Pure C++17, no dependencies.
#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <limits>
#include <vector>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

namespace pagedetector {

using Quad = std::vector<double>; // x0,y0,x1,y1,x2,y2,x3,y3 (TL, TR, BR, BL)

// JavaScript's Math.round (halves go up, also for negatives).
inline double jsRound(double v) { return std::floor(v + 0.5); }

struct Gradients {
  std::vector<int16_t> gx, gy;
  std::vector<uint16_t> mag;
};

inline std::vector<uint8_t> blur3(const std::vector<uint8_t>& src, int w, int h) {
  std::vector<uint16_t> tmp(w * h);
  std::vector<uint8_t> out(w * h);
  for (int y = 0; y < h; y++) {
    int r = y * w;
    for (int x = 0; x < w; x++) {
      int a = src[r + (x > 0 ? x - 1 : 0)];
      int c = src[r + (x < w - 1 ? x + 1 : w - 1)];
      tmp[r + x] = (uint16_t)(a + src[r + x] + c);
    }
  }
  for (int y = 0; y < h; y++) {
    int up = (y > 0 ? y - 1 : 0) * w;
    int dn = (y < h - 1 ? y + 1 : h - 1) * w;
    int r = y * w;
    for (int x = 0; x < w; x++) out[r + x] = (uint8_t)((tmp[up + x] + tmp[r + x] + tmp[dn + x]) / 9);
  }
  return out;
}

inline Gradients gradients(const std::vector<uint8_t>& g, int w, int h) {
  int n = w * h;
  Gradients gr{std::vector<int16_t>(n), std::vector<int16_t>(n), std::vector<uint16_t>(n)};
  for (int y = 1; y < h - 1; y++)
    for (int x = 1; x < w - 1; x++) {
      int i = y * w + x;
      int a = g[i - w - 1], b = g[i - w], c = g[i - w + 1], d = g[i - 1], f = g[i + 1], p = g[i + w - 1], q = g[i + w], r = g[i + w + 1];
      int sx = c + 2 * f + r - a - 2 * d - p;
      int sy = p + 2 * q + r - a - 2 * b - c;
      gr.gx[i] = (int16_t)sx;
      gr.gy[i] = (int16_t)sy;
      gr.mag[i] = (uint16_t)(std::abs(sx) + std::abs(sy));
    }
  return gr;
}

inline std::vector<float> textureMap(const std::vector<uint16_t>& mag, int w, int h, int R) {
  int W1 = w + 1;
  std::vector<double> sat((size_t)W1 * (h + 1), 0.0);
  for (int y = 0; y < h; y++) {
    double row = 0;
    for (int x = 0; x < w; x++) {
      row += mag[y * w + x];
      sat[(y + 1) * W1 + x + 1] = sat[y * W1 + x + 1] + row;
    }
  }
  std::vector<float> out(w * h);
  for (int y = 0; y < h; y++) {
    int y0 = std::max(0, y - R), y1 = std::min(h, y + R + 1);
    for (int x = 0; x < w; x++) {
      int x0 = std::max(0, x - R), x1 = std::min(w, x + R + 1);
      double s = sat[y1 * W1 + x1] - sat[y0 * W1 + x1] - sat[y1 * W1 + x0] + sat[y0 * W1 + x0];
      out[y * w + x] = (float)(s / ((x1 - x0) * (y1 - y0)));
    }
  }
  return out;
}

inline double stripTexture(const std::vector<float>& tex, int w, int h, double x0, double y0, double x1, double y1, double nx, double ny, double d) {
  double s = 0;
  int n = 0;
  for (int k = 1; k <= 10; k++) {
    double t = 0.05 + (0.9 * k) / 11;
    int x = (int)jsRound(x0 + (x1 - x0) * t + nx * d);
    int y = (int)jsRound(y0 + (y1 - y0) * t + ny * d);
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    s += tex[y * w + x];
    n++;
  }
  return n >= 4 ? s / n : -1;
}

inline double smoothness(double t) {
  if (t < 0) return 1;
  return std::max(0.0, std::min(1.0, (40 - t) / 24));
}

inline std::vector<uint8_t> edges(const Gradients& gr, int w, int h) {
  int n = w * h;
  const auto& gx = gr.gx;
  const auto& gy = gr.gy;
  const auto& mag = gr.mag;
  std::vector<uint32_t> hist(1024, 0);
  int counted = 0;
  for (int y = 1; y < h - 1; y++)
    for (int x = 1; x < w - 1; x++) {
      int m = mag[y * w + x];
      hist[m > 1023 ? 1023 : m]++;
      counted++;
    }
  double acc = 0;
  int high = 1023;
  double target = counted * 0.9;
  for (int v = 0; v < 1024; v++) {
    acc += hist[v];
    if (acc >= target) {
      high = v;
      break;
    }
  }
  if (high < 40) high = 40;
  double low = high * 0.45;
  std::vector<uint8_t> nms(n, 0);
  for (int y = 1; y < h - 1; y++)
    for (int x = 1; x < w - 1; x++) {
      int i = y * w + x;
      int m = mag[i];
      if (m < low) continue;
      int ax = std::abs(gx[i]), ay = std::abs(gy[i]);
      int n1, n2;
      if (ay * 2.414 < ax) {
        n1 = mag[i - 1];
        n2 = mag[i + 1];
      } else if (ax * 2.414 < ay) {
        n1 = mag[i - w];
        n2 = mag[i + w];
      } else if ((gx[i] > 0) == (gy[i] > 0)) {
        n1 = mag[i - w - 1];
        n2 = mag[i + w + 1];
      } else {
        n1 = mag[i - w + 1];
        n2 = mag[i + w - 1];
      }
      if (m >= n1 && m >= n2) nms[i] = m >= high ? 2 : 1;
    }
  std::vector<uint8_t> out(n, 0);
  std::vector<int32_t> stack(n);
  int sp = 0;
  for (int i = 0; i < n; i++)
    if (nms[i] == 2) {
      out[i] = 1;
      stack[sp++] = i;
    }
  while (sp > 0) {
    int i = stack[--sp];
    int x = i % w, y = i / w;
    for (int dy = -1; dy <= 1; dy++) {
      int yy = y + dy;
      if (yy < 0 || yy >= h) continue;
      for (int dx = -1; dx <= 1; dx++) {
        int xx = x + dx;
        if (xx < 0 || xx >= w) continue;
        int j = yy * w + xx;
        if (nms[j] == 1 && out[j] == 0) {
          out[j] = 1;
          stack[sp++] = j;
        }
      }
    }
  }
  return out;
}

inline std::vector<uint8_t> dilate1(const std::vector<uint8_t>& m, int w, int h) {
  std::vector<uint8_t> out(w * h, 0);
  for (int y = 0; y < h; y++)
    for (int x = 0; x < w; x++) {
      if (!m[y * w + x]) continue;
      for (int dy = -1; dy <= 1; dy++) {
        int yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (int dx = -1; dx <= 1; dx++) {
          int xx = x + dx;
          if (xx >= 0 && xx < w) out[yy * w + xx] = 1;
        }
      }
    }
  return out;
}

inline std::vector<std::vector<double>> componentOutlines(const std::vector<uint8_t>& m, int w, int h, double minSpan) {
  int n = w * h;
  std::vector<int32_t> label(n, 0), stack(n);
  std::vector<int32_t> rowMin(h), rowMax(h);
  std::vector<std::vector<double>> outlines;
  int next = 0;
  for (int s = 0; s < n; s++) {
    if (!m[s] || label[s]) continue;
    next++;
    std::fill(rowMin.begin(), rowMin.end(), w);
    std::fill(rowMax.begin(), rowMax.end(), -1);
    int minX = w, maxX = -1, minY = h, maxY = -1;
    int sp = 0;
    stack[sp++] = s;
    label[s] = next;
    while (sp > 0) {
      int i = stack[--sp];
      int x = i % w, y = i / w;
      if (x < rowMin[y]) rowMin[y] = x;
      if (x > rowMax[y]) rowMax[y] = x;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (int dy = -1; dy <= 1; dy++) {
        int yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (int dx = -1; dx <= 1; dx++) {
          int xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          int j = yy * w + xx;
          if (m[j] && !label[j]) {
            label[j] = next;
            stack[sp++] = j;
          }
        }
      }
    }
    if (maxX - minX < minSpan || maxY - minY < minSpan) continue;
    std::vector<double> pts;
    for (int y = minY; y <= maxY; y++) {
      if (rowMax[y] < 0) continue;
      pts.push_back(rowMin[y]);
      pts.push_back(y);
      if (rowMax[y] != rowMin[y]) {
        pts.push_back(rowMax[y]);
        pts.push_back(y);
      }
    }
    outlines.push_back(std::move(pts));
  }
  return outlines;
}

inline std::vector<double> convexHull(const std::vector<double>& flat) {
  int count = (int)flat.size() / 2;
  if (count < 3) return flat;
  std::vector<int> idx(count);
  for (int i = 0; i < count; i++) idx[i] = i;
  std::stable_sort(idx.begin(), idx.end(), [&](int a, int b) {
    double dx = flat[a * 2] - flat[b * 2];
    if (dx != 0) return dx < 0;
    return flat[a * 2 + 1] - flat[b * 2 + 1] < 0;
  });
  auto cross = [&](int o, int a, int b) {
    return (flat[a * 2] - flat[o * 2]) * (flat[b * 2 + 1] - flat[o * 2 + 1]) - (flat[a * 2 + 1] - flat[o * 2 + 1]) * (flat[b * 2] - flat[o * 2]);
  };
  std::vector<int> lower, upper;
  for (int i : idx) {
    while (lower.size() >= 2 && cross(lower[lower.size() - 2], lower[lower.size() - 1], i) <= 0) lower.pop_back();
    lower.push_back(i);
  }
  for (int k = (int)idx.size() - 1; k >= 0; k--) {
    int i = idx[k];
    while (upper.size() >= 2 && cross(upper[upper.size() - 2], upper[upper.size() - 1], i) <= 0) upper.pop_back();
    upper.push_back(i);
  }
  lower.pop_back();
  upper.pop_back();
  std::vector<double> out;
  for (int i : lower) {
    out.push_back(flat[i * 2]);
    out.push_back(flat[i * 2 + 1]);
  }
  for (int i : upper) {
    out.push_back(flat[i * 2]);
    out.push_back(flat[i * 2 + 1]);
  }
  return out;
}

inline std::vector<double> simplifyHull(const std::vector<double>& hull, int max) {
  std::vector<double> pts = hull;
  while ((int)pts.size() / 2 > max) {
    int k = (int)pts.size() / 2;
    int best = -1;
    double bestArea = std::numeric_limits<double>::infinity();
    for (int i = 0; i < k; i++) {
      int a = (i + k - 1) % k, c = (i + 1) % k;
      double area = std::abs((pts[i * 2] - pts[a * 2]) * (pts[c * 2 + 1] - pts[a * 2 + 1]) - (pts[i * 2 + 1] - pts[a * 2 + 1]) * (pts[c * 2] - pts[a * 2]));
      if (area < bestArea) {
        bestArea = area;
        best = i;
      }
    }
    pts.erase(pts.begin() + best * 2, pts.begin() + best * 2 + 2);
  }
  return pts;
}

inline double polyArea(const std::vector<double>& p) {
  double a = 0;
  int k = (int)p.size() / 2;
  for (int i = 0; i < k; i++) {
    int j = (i + 1) % k;
    a += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1];
  }
  return std::abs(a) / 2;
}

inline bool bestQuad(const std::vector<double>& hull, Quad& best) {
  int k = (int)hull.size() / 2;
  if (k < 4) return false;
  double bestArea = -1;
  bool found = false;
  Quad q(8);
  for (int a = 0; a < k - 3; a++)
    for (int b = a + 1; b < k - 2; b++)
      for (int c = b + 1; c < k - 1; c++)
        for (int d = c + 1; d < k; d++) {
          q = {hull[a * 2], hull[a * 2 + 1], hull[b * 2], hull[b * 2 + 1], hull[c * 2], hull[c * 2 + 1], hull[d * 2], hull[d * 2 + 1]};
          double area = polyArea(q);
          if (area > bestArea) {
            bestArea = area;
            best = q;
            found = true;
          }
        }
  return found;
}

inline bool longestSidesQuad(const std::vector<double>& hull, int w, int h, Quad& out) {
  int k = (int)hull.size() / 2;
  if (k < 5) return false;
  std::vector<std::pair<int, double>> e;
  for (int i = 0; i < k; i++) {
    int j = (i + 1) % k;
    e.push_back({i, std::hypot(hull[j * 2] - hull[i * 2], hull[j * 2 + 1] - hull[i * 2 + 1])});
  }
  std::stable_sort(e.begin(), e.end(), [](const auto& a, const auto& b) { return b.second < a.second; });
  std::vector<int> top;
  for (int i = 0; i < 4; i++) top.push_back(e[i].first);
  std::stable_sort(top.begin(), top.end());
  out.clear();
  for (int n = 0; n < 4; n++) {
    int a = top[n], b = top[(n + 1) % 4];
    double ax = hull[a * 2], ay = hull[a * 2 + 1];
    double adx = hull[((a + 1) % k) * 2] - ax, ady = hull[((a + 1) % k) * 2 + 1] - ay;
    double bx = hull[b * 2], by = hull[b * 2 + 1];
    double bdx = hull[((b + 1) % k) * 2] - bx, bdy = hull[((b + 1) % k) * 2 + 1] - by;
    double det = adx * bdy - ady * bdx;
    if (std::abs(det) < 1e-6) return false;
    double t = ((bx - ax) * bdy - (by - ay) * bdx) / det;
    double x = ax + adx * t, y = ay + ady * t;
    if (x < -w * 0.15 || y < -h * 0.15 || x > w * 1.15 || y > h * 1.15) return false;
    out.push_back(std::min((double)w, std::max(0.0, x)));
    out.push_back(std::min((double)h, std::max(0.0, y)));
  }
  return true;
}

inline Quad orderQuad(const Quad& q) {
  double cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  struct P {
    double x, y, a;
  };
  std::vector<P> pts;
  for (int i = 0; i < 4; i++) pts.push_back({q[i * 2], q[i * 2 + 1], std::atan2(q[i * 2 + 1] - cy, q[i * 2] - cx)});
  std::stable_sort(pts.begin(), pts.end(), [](const P& p, const P& r) { return p.a < r.a; });
  int start = 0;
  for (int i = 1; i < 4; i++)
    if (pts[i].x + pts[i].y < pts[start].x + pts[start].y) start = i;
  Quad out;
  for (int i = 0; i < 4; i++) {
    const P& p = pts[(start + i) % 4];
    out.push_back(p.x);
    out.push_back(p.y);
  }
  return out;
}

inline double sideSupport(const Gradients& gr, int w, int h, double x0, double y0, double x1, double y1) {
  double len = std::hypot(x1 - x0, y1 - y0);
  if (len == 0) len = 1;
  double nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
  const int samples = 28;
  int pos = 0, neg = 0, border = 0;
  for (int s = 0; s < samples; s++) {
    double t = 0.08 + (0.84 * s) / (samples - 1);
    double x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
    if (x <= 2 || y <= 2 || x >= w - 3 || y >= h - 3) {
      border++;
      continue;
    }
    double bestDot = 0;
    for (int d = -2; d <= 2; d++) {
      int xi = (int)jsRound(x + nx * d), yi = (int)jsRound(y + ny * d);
      if (xi < 1 || yi < 1 || xi >= w - 1 || yi >= h - 1) continue;
      int i = yi * w + xi;
      if (gr.mag[i] < 14) continue;
      double gxv = gr.gx[i], gyv = gr.gy[i];
      double norm = std::hypot(gxv, gyv);
      double dot = (gxv * nx + gyv * ny) / norm;
      if (std::abs(dot) >= 0.8 && std::abs(dot) * norm > std::abs(bestDot)) bestDot = dot * norm;
    }
    if (bestDot > 0) pos++;
    else if (bestDot < 0) neg++;
  }
  return (std::max(pos, neg) + border * 0.6) / samples;
}

inline void angles(const Quad& q, double out[4]) {
  for (int i = 0; i < 4; i++) {
    int a = (i + 3) % 4, c = (i + 1) % 4;
    double v1x = q[a * 2] - q[i * 2], v1y = q[a * 2 + 1] - q[i * 2 + 1];
    double v2x = q[c * 2] - q[i * 2], v2y = q[c * 2 + 1] - q[i * 2 + 1];
    double cs = (v1x * v2x + v1y * v2y) / (std::hypot(v1x, v1y) * std::hypot(v2x, v2y) + 1e-9);
    out[i] = (std::acos(std::max(-1.0, std::min(1.0, cs))) * 180) / M_PI;
  }
}

// [minArea, maxArea, minAspect, maxAspect, idealAspect (0 = none)]
struct Profile {
  double p[5];
};

inline Profile profileParams(int profile) {
  switch (profile) {
    case 1: return {{0.04, 0.9, 1.2, 2.1, 1.586}};  // card
    case 2: return {{0.06, 0.97, 1.6, 9, 0}};       // receipt
    case 3: return {{0.15, 0.99, 1.0, 2.3, 0}};     // board
    case 4: return {{0.15, 0.99, 1.0, 2.2, 0}};     // book
    default: return {{0.06, 0.97, 1.0, 2.7, 0}};    // page (a page held at arm's length fills only ~6-10% of the frame)
  }
}

inline double quadAspect(const Quad& q) {
  auto side = [&](int i) {
    int j = (i + 1) % 4;
    return std::hypot(q[j * 2] - q[i * 2], q[j * 2 + 1] - q[i * 2 + 1]);
  };
  double a = (side(0) + side(2)) / 2, b = (side(1) + side(3)) / 2;
  return std::max(a, b) / std::max(1.0, std::min(a, b));
}

inline bool aspectOk(const Quad& q, const Profile& P) {
  double r = quadAspect(q);
  return r >= P.p[2] * 0.92 && r <= P.p[3] * 1.08;
}

inline double scoreQuad(const Quad& q, const Gradients& gr, int w, int h, const Profile& P) {
  double areaFrac = polyArea(q) / (w * h);
  if (areaFrac < P.p[0] || areaFrac > 0.995 || !aspectOk(q, P)) return 0;
  double ang[4];
  angles(q, ang);
  for (double a : ang)
    if (a < 50 || a > 130) return 0;
  double minSide = std::numeric_limits<double>::infinity(), support = 0, worst = 1;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    double len = std::hypot(q[j * 2] - q[i * 2], q[j * 2 + 1] - q[i * 2 + 1]);
    if (len < minSide) minSide = len;
    double s = sideSupport(gr, w, h, q[i * 2], q[i * 2 + 1], q[j * 2], q[j * 2 + 1]);
    support += s / 4;
    if (s < worst) worst = s;
  }
  if (minSide < std::min(w, h) * 0.12) return 0;
  if (worst < 0.5 || support < 0.68) return 0;
  int borderSides = 0;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    double mx = (q[i * 2] + q[j * 2]) / 2, my = (q[i * 2 + 1] + q[j * 2 + 1]) / 2;
    if (mx <= 3 || my <= 3 || mx >= w - 4 || my >= h - 4) borderSides++;
  }
  if (borderSides >= 2) return 0;
  return std::sqrt(areaFrac) * support;
}

inline Quad refineQuad(const Quad& q, const std::vector<uint8_t>& e, int w, int h) {
  std::vector<std::array<double, 4>> lines;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    double x0 = q[i * 2], y0 = q[i * 2 + 1], x1 = q[j * 2], y1 = q[j * 2 + 1];
    double len = std::hypot(x1 - x0, y1 - y0);
    double nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
    double sx = 0, sy = 0;
    int n = 0;
    std::vector<int> px;
    int minX = std::max(0, (int)std::floor(std::min(x0, x1) - 3));
    int maxX = std::min(w - 1, (int)std::ceil(std::max(x0, x1) + 3));
    int minY = std::max(0, (int)std::floor(std::min(y0, y1) - 3));
    int maxY = std::min(h - 1, (int)std::ceil(std::max(y0, y1) + 3));
    for (int y = minY; y <= maxY; y++)
      for (int x = minX; x <= maxX; x++) {
        if (!e[y * w + x]) continue;
        double d = (x - x0) * nx + (y - y0) * ny;
        if (d < -2 || d > 2) continue;
        double t = ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / (len * len);
        if (t < 0.1 || t > 0.9) continue;
        px.push_back(x);
        px.push_back(y);
        sx += x;
        sy += y;
        n++;
      }
    if (n < std::max(8.0, len * 0.3)) {
      lines.push_back({x0, y0, x1 - x0, y1 - y0});
      continue;
    }
    double mx = sx / n, my = sy / n, cxx = 0, cxy = 0, cyy = 0;
    for (size_t k = 0; k < px.size(); k += 2) {
      double dx = px[k] - mx, dy = px[k + 1] - my;
      cxx += dx * dx;
      cxy += dx * dy;
      cyy += dy * dy;
    }
    double angle = 0.5 * std::atan2(2 * cxy, cxx - cyy);
    lines.push_back({mx, my, std::cos(angle), std::sin(angle)});
  }
  Quad out;
  for (int i = 0; i < 4; i++) {
    const auto& a = lines[(i + 3) % 4];
    const auto& b = lines[i];
    double det = a[2] * b[3] - a[3] * b[2];
    if (std::abs(det) < 1e-6) {
      out.push_back(q[i * 2]);
      out.push_back(q[i * 2 + 1]);
      continue;
    }
    double t = ((b[0] - a[0]) * b[3] - (b[1] - a[1]) * b[2]) / det;
    double x = a[0] + a[2] * t, y = a[1] + a[3] * t;
    if (std::hypot(x - q[i * 2], y - q[i * 2 + 1]) > std::max(4.0, std::min(w, h) * 0.04)) {
      out.push_back(q[i * 2]);
      out.push_back(q[i * 2 + 1]);
    } else {
      out.push_back(std::min((double)w, std::max(0.0, x)));
      out.push_back(std::min((double)h, std::max(0.0, y)));
    }
  }
  return out;
}

inline std::vector<uint8_t> erode1(const std::vector<uint8_t>& m, int w, int h) {
  std::vector<uint8_t> out(m.size(), 0);
  for (int y = 1; y < h - 1; y++)
    for (int x = 1; x < w - 1; x++) {
      int i = y * w + x;
      if (m[i] && m[i - 1] && m[i + 1] && m[i - w] && m[i + w] && m[i - w - 1] && m[i - w + 1] && m[i + w - 1] && m[i + w + 1]) out[i] = 1;
    }
  return out;
}

inline std::vector<int> brightThresholds(const std::vector<uint8_t>& g) {
  std::vector<uint32_t> hist(256, 0);
  for (uint8_t v : g) hist[v]++;
  double sum = 0;
  for (int v = 0; v < 256; v++) sum += (double)v * hist[v];
  double wB = 0, sumB = 0, best = -1;
  int otsu = 128;
  double total = (double)g.size();
  for (int v = 0; v < 256; v++) {
    wB += hist[v];
    if (!wB) continue;
    double wF = total - wB;
    if (!wF) break;
    sumB += (double)v * hist[v];
    double diff = sumB / wB - (sum - sumB) / wF;
    double between = wB * wF * diff * diff;
    if (between > best) {
      best = between;
      otsu = v;
    }
  }
  auto pct = [&](double p) {
    double acc = 0, target = total * p;
    for (int v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= target) return v;
    }
    return 255;
  };
  int list[7] = {otsu, (int)jsRound(otsu + (255 - otsu) * 0.25), (int)jsRound(otsu + (255 - otsu) * 0.45), pct(0.5), pct(0.62), pct(0.74), pct(0.84)};
  std::vector<int> out;
  for (int t : list) {
    if (t <= 20 || t >= 245) continue;
    bool near = false;
    for (int o : out)
      if (std::abs(o - t) < 6) near = true;
    if (!near) out.push_back(t);
  }
  return out;
}

inline double meanAt(const std::vector<uint8_t>& g, int w, int h, const std::vector<double>& pts) {
  double s = 0;
  int n = 0;
  for (size_t k = 0; k < pts.size(); k += 2) {
    int x = (int)jsRound(pts[k]), y = (int)jsRound(pts[k + 1]);
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    s += g[y * w + x];
    n++;
  }
  return n ? s / n : -1;
}

inline double scoreRegionQuad(const Quad& q, double pixels, const std::vector<uint8_t>& g, const Gradients& gr, int w, int h, const Profile& P) {
  double area = polyArea(q);
  double areaFrac = area / (w * h);
  if (areaFrac < std::min(0.06, P.p[0]) || areaFrac > 0.92) return 0;
  double fill = pixels / area;
  if (fill < 0.8) return 0;
  double ang[4];
  angles(q, ang);
  for (double a : ang)
    if (a < 55 || a > 125) return 0;
  double minSide = std::numeric_limits<double>::infinity();
  int borderSides = 0;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    minSide = std::min(minSide, std::hypot(q[j * 2] - q[i * 2], q[j * 2 + 1] - q[i * 2 + 1]));
    double mx = (q[i * 2] + q[j * 2]) / 2, my = (q[i * 2 + 1] + q[j * 2 + 1]) / 2;
    if (mx <= 3 || my <= 3 || mx >= w - 4 || my >= h - 4) borderSides++;
  }
  if (minSide < std::min(w, h) * 0.15 || borderSides >= 2) return 0;
  double cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  std::vector<double> inside, outside;
  for (int a = 1; a <= 5; a++)
    for (int b = 1; b <= 5; b++) {
      double u = a / 6.0, v = b / 6.0;
      double tx = q[0] + (q[2] - q[0]) * u, ty = q[1] + (q[3] - q[1]) * u;
      double bx = q[6] + (q[4] - q[6]) * u, by = q[7] + (q[5] - q[7]) * u;
      inside.push_back(tx + (bx - tx) * v);
      inside.push_back(ty + (by - ty) * v);
    }
  double off = std::min(w, h) * 0.05;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    for (int s = 1; s <= 4; s++) {
      double t = s / 5.0;
      double px = q[i * 2] + (q[j * 2] - q[i * 2]) * t, py = q[i * 2 + 1] + (q[j * 2 + 1] - q[i * 2 + 1]) * t;
      double dx = px - cx, dy = py - cy;
      double d = std::hypot(dx, dy);
      if (d == 0) d = 1;
      outside.push_back(px + (dx / d) * off);
      outside.push_back(py + (dy / d) * off);
    }
  }
  double mIn = meanAt(g, w, h, inside), mOut = meanAt(g, w, h, outside);
  double contrast = mOut < 0 ? 40 : mIn - mOut;
  if (contrast < 14) return 0;
  double support = 0, worst = 1;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    double s = sideSupport(gr, w, h, q[i * 2], q[i * 2 + 1], q[j * 2], q[j * 2 + 1]);
    support += s / 4;
    if (s < worst) worst = s;
  }
  if (worst < 0.35 || support < 0.55) return 0;
  double centre = 1 - std::min(1.0, std::hypot(cx / w - 0.5, cy / h - 0.5) * 1.4);
  return std::sqrt(areaFrac) * fill * std::min(1.0, contrast / 50) * support * (0.75 + 0.25 * centre) * (borderSides ? 0.8 : 1);
}

inline Quad snapSides(const Quad& q, const std::vector<uint8_t>& g, const Gradients& gr, const std::vector<float>& tex, int w, int h) {
  double cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  double reach = jsRound(std::min(w, h) * 0.16);
  double inward = jsRound(std::min(w, h) * 0.32);
  const double probe = 2.5;
  std::vector<std::array<double, 4>> lines;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    double ax = q[i * 2], ay = q[i * 2 + 1], bx = q[j * 2], by = q[j * 2 + 1];
    double len = std::hypot(bx - ax, by - ay);
    if (len == 0) len = 1;
    double nx = -(by - ay) / len, ny = (bx - ax) / len;
    if (nx * ((ax + bx) / 2 - cx) + ny * ((ay + by) / 2 - cy) < 0) {
      nx = -nx;
      ny = -ny;
    }
    double maxIn = std::min(inward, std::abs(nx * (cx - (ax + bx) / 2) + ny * (cy - (ay + by) / 2)) * 0.66);
    auto lineScore = [&](double da, double db) {
      double x0 = ax + nx * da, y0 = ay + ny * da, x1 = bx + nx * db, y1 = by + ny * db;
      double inS = 0, outS = 0;
      int n = 0;
      for (int s = 1; s <= 10; s++) {
        double t = s / 11.0;
        double px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t;
        int ix = (int)jsRound(px - nx * probe), iy = (int)jsRound(py - ny * probe);
        int ox = (int)jsRound(px + nx * probe), oy = (int)jsRound(py + ny * probe);
        if (ix < 0 || iy < 0 || ix >= w || iy >= h || ox < 0 || oy < 0 || ox >= w || oy >= h) continue;
        inS += g[iy * w + ix];
        outS += g[oy * w + ox];
        n++;
      }
      double contrast = n >= 5 ? (inS - outS) / n : 0;
      if (contrast <= 4) return -1.0;
      double support = sideSupport(gr, w, h, x0, y0, x1, y1);
      double smooth = std::max(smoothness(stripTexture(tex, w, h, x0, y0, x1, y1, -nx, -ny, 5)), smoothness(stripTexture(tex, w, h, x0, y0, x1, y1, -nx, -ny, 8)));
      return support * std::min(1.0, contrast / 40) * (0.3 + 0.7 * smooth) - (std::abs(da) + std::abs(db)) * 0.0015;
    };
    double best = -1, bestA = 0, bestB = 0;
    for (double da = -maxIn; da <= reach; da += 4)
      for (double db = -maxIn; db <= reach; db += 4) {
        double s = lineScore(da, db);
        if (s > best) {
          best = s;
          bestA = da;
          bestB = db;
        }
      }
    if (best > 0) {
      double ca = bestA, cb = bestB;
      for (double da = ca - 3; da <= ca + 3; da++)
        for (double db = cb - 3; db <= cb + 3; db++) {
          double s = lineScore(da, db);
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
    lines.push_back({ax + nx * bestA, ay + ny * bestA, bx + nx * bestB - (ax + nx * bestA), by + ny * bestB - (ay + ny * bestA)});
  }
  Quad out;
  double limit = std::max(reach, inward) * 1.6;
  for (int i = 0; i < 4; i++) {
    const auto& a = lines[(i + 3) % 4];
    const auto& b = lines[i];
    double det = a[2] * b[3] - a[3] * b[2];
    if (std::abs(det) < 1e-6) {
      out.push_back(q[i * 2]);
      out.push_back(q[i * 2 + 1]);
      continue;
    }
    double t = ((b[0] - a[0]) * b[3] - (b[1] - a[1]) * b[2]) / det;
    double x = a[0] + a[2] * t, y = a[1] + a[3] * t;
    if (std::hypot(x - q[i * 2], y - q[i * 2 + 1]) > limit) {
      out.push_back(q[i * 2]);
      out.push_back(q[i * 2 + 1]);
    } else {
      out.push_back(std::min((double)w, std::max(0.0, x)));
      out.push_back(std::min((double)h, std::max(0.0, y)));
    }
  }
  return out;
}

inline double borderSmoothness(const Quad& q, const std::vector<float>& tex, int w, int h) {
  double cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  double worst = 1, sum = 0;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    double ax = q[i * 2], ay = q[i * 2 + 1], bx = q[j * 2], by = q[j * 2 + 1];
    double len = std::hypot(bx - ax, by - ay);
    if (len == 0) len = 1;
    double nx = -(by - ay) / len, ny = (bx - ax) / len;
    if (nx * (cx - (ax + bx) / 2) + ny * (cy - (ay + by) / 2) < 0) {
      nx = -nx;
      ny = -ny;
    }
    double s = std::max(smoothness(stripTexture(tex, w, h, ax, ay, bx, by, nx, ny, 5)), smoothness(stripTexture(tex, w, h, ax, ay, bx, by, nx, ny, 8)));
    sum += s / 4;
    if (s < worst) worst = s;
  }
  return 0.5 * worst + 0.5 * sum;
}

struct Candidate {
  Quad q;
  double score;
};

inline std::vector<Candidate> regionCandidates(const std::vector<uint8_t>& g, const Gradients& gr, int w, int h, double minSpan, const Profile& P) {
  std::vector<Candidate> out;
  for (int t : brightThresholds(g)) {
    std::vector<uint8_t> m(g.size());
    for (size_t i = 0; i < g.size(); i++) m[i] = g[i] > t ? 1 : 0;
    auto er = erode1(m, w, h);
    for (const auto& o : componentOutlines(er, w, h, minSpan)) {
      double pixels = 0;
      for (size_t k = 0; k < o.size();) {
        double y = o[k + 1];
        if (k + 2 < o.size() && o[k + 3] == y) {
          pixels += o[k + 2] - o[k] + 1;
          k += 4;
        } else {
          pixels += 1;
          k += 2;
        }
      }
      auto hull = simplifyHull(convexHull(o), 14);
      Quad q;
      if (!bestQuad(hull, q)) continue;
      Quad oq = orderQuad(q);
      double qx = (oq[0] + oq[2] + oq[4] + oq[6]) / 4, qy = (oq[1] + oq[3] + oq[5] + oq[7]) / 4;
      Quad grown;
      for (int i = 0; i < 4; i++) {
        double dx = oq[i * 2] - qx, dy = oq[i * 2 + 1] - qy;
        double d = std::hypot(dx, dy);
        if (d == 0) d = 1;
        grown.push_back(std::min((double)w, std::max(0.0, oq[i * 2] + (dx / d) * 1.4)));
        grown.push_back(std::min((double)h, std::max(0.0, oq[i * 2 + 1] + (dy / d) * 1.4)));
      }
      double s = scoreRegionQuad(grown, pixels, g, gr, w, h, P);
      if (s > 0) out.push_back({grown, s});
    }
  }
  return out;
}

inline double sideSharpness(const std::vector<uint8_t>& g, int w, int h, double ax, double ay, double bx, double by) {
  double len = std::hypot(bx - ax, by - ay);
  if (len == 0) len = 1;
  double nx = -(by - ay) / len, ny = (bx - ax) / len;
  double prof[17];
  for (int d = -8; d <= 8; d++) {
    double s = 0;
    int n = 0;
    for (int k = 1; k <= 12; k++) {
      double t = k / 13.0;
      int x = (int)jsRound(ax + (bx - ax) * t + nx * d), y = (int)jsRound(ay + (by - ay) * t + ny * d);
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      s += g[y * w + x];
      n++;
    }
    if (n < 4) return 1;
    prof[d + 8] = (float)(s / n);
  }
  double total = std::abs(prof[16] - prof[0]);
  double step = 0;
  for (int c = -2; c <= 2; c++) step = std::max(step, std::abs(prof[c + 10] - prof[c + 6]));
  return std::min(1.0, step / std::max(std::max(total, step), 1.0));
}

inline double sideContrast(const std::vector<uint8_t>& g, int w, int h, double ax, double ay, double bx, double by, double cx, double cy) {
  double len = std::hypot(bx - ax, by - ay);
  if (len == 0) len = 1;
  double nx = -(by - ay) / len, ny = (bx - ax) / len;
  if (nx * (cx - (ax + bx) / 2) + ny * (cy - (ay + by) / 2) < 0) {
    nx = -nx;
    ny = -ny;
  }
  double s = 0;
  int n = 0;
  for (int k = 1; k <= 12; k++) {
    double t = k / 13.0;
    double px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
    int ix = (int)jsRound(px + nx * 3), iy = (int)jsRound(py + ny * 3);
    int ox = (int)jsRound(px - nx * 3), oy = (int)jsRound(py - ny * 3);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h || ox < 0 || oy < 0 || ox >= w || oy >= h) continue;
    s += (double)g[iy * w + ix] - g[oy * w + ox];
    n++;
  }
  return n >= 4 ? s / n : 20;
}

inline double finalScore(const Quad& q, const std::vector<uint8_t>& g, const Gradients& gr, const std::vector<float>& tex, int w, int h, const Profile& P,
                         bool paperChecked = false) {
  double areaFrac = polyArea(q) / (w * h);
  if (areaFrac < P.p[0] || areaFrac > P.p[1] || !aspectOk(q, P)) return 0;
  double ang[4];
  angles(q, ang);
  for (double a : ang)
    if (a < 50 || a > 130) return 0;
  for (int i = 0; i < 4; i++) {
    double x = q[i * 2], y = q[i * 2 + 1];
    if (x < -w * 0.08 || y < -h * 0.08 || x > w * 1.08 || y > h * 1.08) return 0;
  }
  double cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  // Cheapest test first: every side lighter inside (most line combinations fail here).
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    if (sideContrast(g, w, h, q[i * 2], q[i * 2 + 1], q[j * 2], q[j * 2 + 1], cx, cy) < 3) return 0;
  }
  double sup = 0, worst = 1, con = 0, minSide = std::numeric_limits<double>::infinity(), sharp = 1, minContrast = 1e9;
  int borderSides = 0;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    double ax = q[i * 2], ay = q[i * 2 + 1], bx = q[j * 2], by = q[j * 2 + 1];
    minSide = std::min(minSide, std::hypot(bx - ax, by - ay));
    double mx = (ax + bx) / 2, my = (ay + by) / 2;
    if (mx <= 3 || my <= 3 || mx >= w - 4 || my >= h - 4) borderSides++;
    double s = sideSupport(gr, w, h, ax, ay, bx, by);
    sup += s / 4;
    if (s < worst) worst = s;
    double c = sideContrast(g, w, h, ax, ay, bx, by, cx, cy);
    if (c < 3) return 0;
    minContrast = std::min(minContrast, c);
    con += std::min(1.0, c / 25) / 4;
    {
      double len = std::hypot(bx - ax, by - ay);
      if (len == 0) len = 1;
      double nx = -(by - ay) / len, ny = (bx - ax) / len;
      if (nx * (cx - (ax + bx) / 2) + ny * (cy - (ay + by) / 2) > 0) {
        nx = -nx;
        ny = -ny;
      }
      double outside = std::min(smoothness(stripTexture(tex, w, h, ax, ay, bx, by, nx, ny, 5)), smoothness(stripTexture(tex, w, h, ax, ay, bx, by, nx, ny, 9)));
      if (outside > 0.6 && c < 22) return 0;
    }
    double sh = sideSharpness(g, w, h, ax, ay, bx, by);
    if (sh < 0.33) return 0;
    sharp = std::min(sharp, std::max(0.0, std::min(1.0, (sh - 0.3) / 0.3)));
  }
  if (minSide < std::min(w, h) * 0.12 || borderSides >= 2) return 0;
  if (worst < 0.4 || sup < 0.6) return 0;
  double smooth = borderSmoothness(q, tex, w, h);
  // Grown to the paper's edge: the strip inside was already checked to be paper (a printed
  // line in it is not texture).
  if (paperChecked) smooth = std::max(smooth, 0.7);
  // Cards are printed right up to their edges (logo, chip, text), so "blank margin inside"
  // does not apply; four strong, clean edges say the same thing (background texture does
  // not give a steady step of this size all the way round).
  if (P.p[4] > 0 && minContrast >= 30) smooth = std::max(smooth, 0.6);
  if (smooth < 0.35) return 0;
  double fit = P.p[4] > 0 ? std::max(0.5, 1 - std::abs(std::log(quadAspect(q) / P.p[4]))) : 1;
  return std::sqrt(areaFrac) * sup * (0.5 + 0.5 * worst) * (0.4 + 0.6 * smooth) * (0.5 + 0.5 * con) * (0.25 + 0.75 * sharp) * fit;
}

struct Line {
  double c, s, r;
};

inline std::vector<Line> houghLines(const std::vector<uint8_t>& e, const Gradients& gr, int w, int h, int maxLines, bool spread = false) {
  const int NT = 90;
  int diag = (int)std::ceil(std::hypot(w, h));
  int NR = diag * 2 + 1;
  std::vector<uint16_t> acc((size_t)NT * NR, 0);
  float cs[NT], sn[NT];
  for (int t = 0; t < NT; t++) {
    cs[t] = (float)std::cos((t * M_PI) / NT);
    sn[t] = (float)std::sin((t * M_PI) / NT);
  }
  for (int y = 1; y < h - 1; y++)
    for (int x = 1; x < w - 1; x++) {
      int i = y * w + x;
      if (!e[i]) continue;
      double phi = std::atan2((double)gr.gy[i], (double)gr.gx[i]);
      if (phi < 0) phi += M_PI;
      int t0 = (int)jsRound((phi / M_PI) * NT);
      for (int dt = -3; dt <= 3; dt++) {
        int t = (((t0 + dt) % NT) + NT) % NT;
        int r = (int)jsRound(x * (double)cs[t] + y * (double)sn[t]) + diag;
        acc[(size_t)t * NR + r]++;
      }
    }
  if (spread) {
    // A short, slightly tilted edge splits its votes between neighbouring distances (e.g. 14 +
    // 10 for a card's top edge), and neither reached the minimum: count each with its
    // neighbours so the edge is kept.
    std::vector<uint16_t> sum(acc.size(), 0);
    for (int t = 0; t < NT; t++)
      for (int r = 1; r < NR - 1; r++) {
        size_t i = (size_t)t * NR + r;
        sum[i] = (uint16_t)std::min(65535, acc[i] + acc[i - 1] + acc[i + 1]);
      }
    acc.swap(sum);
  }
  int minVotes = std::max(10, (int)jsRound(std::min(w, h) * 0.14));
  struct Peak {
    int v, t, r;
  };
  std::vector<Peak> peaks;
  for (int t = 0; t < NT; t++)
    for (int r = 1; r < NR - 1; r++) {
      int v = acc[(size_t)t * NR + r];
      if (v < minVotes) continue;
      bool isMax = true;
      for (int dt = -2; dt <= 2 && isMax; dt++) {
        int tt = (((t + dt) % NT) + NT) % NT;
        bool flip = t + dt < 0 || t + dt >= NT;
        for (int dr = -2; dr <= 2; dr++) {
          if (!dt && !dr) continue;
          int rr = flip ? NR - 1 - (r + dr) : r + dr;
          if (rr < 0 || rr >= NR) continue;
          int o = acc[(size_t)tt * NR + rr];
          if (o > v || (o == v && (dt < 0 || (dt == 0 && dr < 0)))) {
            isMax = false;
            break;
          }
        }
      }
      if (isMax) peaks.push_back({v, t, r - diag});
    }
  std::stable_sort(peaks.begin(), peaks.end(), [](const Peak& a, const Peak& b) { return b.v < a.v; });
  std::vector<Line> out;
  for (const auto& p : peaks) {
    if ((int)out.size() >= maxLines) break;
    double c = cs[p.t], s = sn[p.t];
    bool dup = false;
    for (const auto& l : out) {
      double dot = c * l.c + s * l.s;
      double sg = dot > 0 ? 1 : dot < 0 ? -1 : 0;
      if (std::abs(dot) > 0.985 && std::abs(p.r - sg * l.r) < 4) {
        dup = true;
        break;
      }
    }
    if (!dup) out.push_back({c, s, (double)p.r});
  }
  return out;
}

inline bool crossLines(const Line& a, const Line& b, double& x, double& y) {
  double det = a.c * b.s - a.s * b.c;
  if (std::abs(det) < 0.2) return false;
  x = (a.r * b.s - a.s * b.r) / det;
  y = (a.c * b.r - a.r * b.c) / det;
  return true;
}

inline bool lineQuad(const std::vector<uint8_t>& e, const std::vector<uint8_t>& g, const Gradients& gr, const std::vector<float>& tex, int w, int h, const Profile& P, Quad& best, double& bestScore) {
  // Enough lines that a page's fainter (blurred) edges aren't crowded out by background stripes.
  // Cards: more, since a card's short edges are easily outranked by long lines around it.
  auto lines = houghLines(e, gr, w, h, P.p[4] > 0 ? 36 : 30, P.p[4] > 0);
  int n = (int)lines.size();
  std::vector<std::pair<int, int>> pairs;
  double minGap = std::min(w, h) * 0.15;
  for (int i = 0; i < n; i++)
    for (int j = i + 1; j < n; j++) {
      double dot = lines[i].c * lines[j].c + lines[i].s * lines[j].s;
      if (std::abs(dot) < 0.866) continue;
      double di = lines[i].c * (w / 2.0) + lines[i].s * (h / 2.0) - lines[i].r;
      double dj = lines[j].c * (w / 2.0) + lines[j].s * (h / 2.0) - lines[j].r;
      double sg = dot > 0 ? 1 : dot < 0 ? -1 : 0;
      if (std::abs(di - sg * dj) < minGap) continue;
      pairs.push_back({i, j});
    }
  bool found = false;
  bestScore = 0;
  for (size_t p = 0; p < pairs.size(); p++)
    for (size_t r = p + 1; r < pairs.size(); r++) {
      auto A = pairs[p], B = pairs[r];
      if (A.first == B.first || A.first == B.second || A.second == B.first || A.second == B.second) continue;
      double dot = lines[A.first].c * lines[B.first].c + lines[A.first].s * lines[B.first].s;
      if (std::abs(dot) > 0.6) continue;
      double x1, y1, x2, y2, x3, y3, x4, y4;
      if (!crossLines(lines[A.first], lines[B.first], x1, y1) || !crossLines(lines[A.first], lines[B.second], x2, y2) ||
          !crossLines(lines[A.second], lines[B.second], x3, y3) || !crossLines(lines[A.second], lines[B.first], x4, y4))
        continue;
      Quad q = orderQuad({x1, y1, x2, y2, x3, y3, x4, y4});
      double s = finalScore(q, g, gr, tex, w, h, P);
      if (s > bestScore) {
        bestScore = s;
        best = q;
        found = true;
      }
    }
  return found;
}

/**
 * Finds the page. Returns {} when there is none, else 10 numbers: the 4 corners (TL, TR, BR,
 * BL) as normalized x, y pairs (0..1), a 0..1 score, and 1 if it came only from tracking
 * last frame's page (0 if found from scratch).
 */
/**
 * Bonus for continuing the previous outline (`prev`: normalized corners, or empty): up to
 * +15% for a candidate whose corners are within ~8% of the view of last frame's. Keeps the
 * same page from frame to frame while the phone moves or tilts, instead of alternating
 * between two similar candidates; a clearly better page elsewhere still wins.
 */
inline double continuity(const Quad& q, int w, int h, const std::vector<double>& prev) {
  if (prev.size() != 8) return 1;
  double d = 0;
  for (int i = 0; i < 4; i++) d += std::hypot(q[i * 2] / w - prev[i * 2], q[i * 2 + 1] / h - prev[i * 2 + 1]) / 4;
  return 1 + 0.15 * std::max(0.0, 1 - d / 0.08);
}

/**
 * Grows a found outline out to the paper's own edge. A dark printed border, a table or a ruled
 * line near the edge of the page makes a strong rectangle inside the paper, and the detector
 * locked onto it (the outline stopped short of the page's corners). For each side this looks
 * outward for a parallel brightness step (lighter inside) where the band crossed on the way
 * is still the same paper, and moves the side to the outermost such step. Background beyond
 * the page (a table, the floor) is darker than the paper, so it does not pass as paper.
 */
inline Quad growToPaperEdge(const Quad& q, const std::vector<uint8_t>& g, int w, int h) {
  double cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  auto px = [&](double x, double y) -> int {
    int ix = (int)jsRound(x), iy = (int)jsRound(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return -1;
    return g[iy * w + ix];
  };
  int reach = (int)jsRound(std::min(w, h) * 0.18);
  std::array<std::array<double, 4>, 4> lines;
  bool moved = false;
  for (int i = 0; i < 4; i++) {
    int j = (i + 1) % 4;
    double ax = q[i * 2], ay = q[i * 2 + 1], bx = q[j * 2], by = q[j * 2 + 1];
    double len = std::hypot(bx - ax, by - ay);
    lines[i] = {ax, ay, bx - ax, by - ay};
    if (len < 8) continue;
    double nx = -(by - ay) / len, ny = (bx - ax) / len;
    if (nx * ((ax + bx) / 2 - cx) + ny * ((ay + by) / 2 - cy) < 0) {
      nx = -nx;
      ny = -ny;
    }
    // Paper brightness just inside this side (median of a band 3-8 px in).
    std::vector<int> in;
    for (int s = 1; s <= 15; s++) {
      double t = s / 16.0;
      for (int d = 3; d <= 8; d++) {
        int v = px(ax + (bx - ax) * t - nx * d, ay + (by - ay) * t - ny * d);
        if (v >= 0) in.push_back(v);
      }
    }
    if (in.size() < 30) continue;
    std::nth_element(in.begin(), in.begin() + in.size() / 2, in.end());
    double paper = in[in.size() / 2];
    // Edge strength of the line at outward offsets (da at A, db at B): mean step across it.
    auto step = [&](double da, double db, int& n) {
      double s = 0;
      n = 0;
      for (int k = 1; k <= 15; k++) {
        double t = k / 16.0, d = da + (db - da) * t;
        double x = ax + (bx - ax) * t + nx * d, y = ay + (by - ay) * t + ny * d;
        int a = px(x - nx * 2, y - ny * 2), b = px(x + nx * 2, y + ny * 2);
        if (a < 0 || b < 0) continue;
        s += a - b;
        n++;
      }
      return n ? s / n : 0;
    };
    // How strong the current side is. A printed line inside the page is a strong, dark step;
    // the band past it is paper again. If this side is already the paper's edge, the band past
    // it is the background, darker by about this step, so it must not count as paper.
    double oldStep = 0;
    for (int d = -2; d <= 2; d++) {
      int n;
      oldStep = std::max(oldStep, step(d, d, n));
    }
    double paperMin = paper - std::max(8.0, std::min(28.0, oldStep * 0.5));
    // Share of the band between the side (offset 0) and the line that is still paper.
    auto paperBand = [&](double da, double db) {
      int ok = 0, all = 0;
      for (int k = 1; k <= 15; k++) {
        double t = k / 16.0, d = da + (db - da) * t;
        double x0 = ax + (bx - ax) * t, y0 = ay + (by - ay) * t;
        // From 3 px out: the inner line itself (blurred) is not part of the band.
        for (double o = 3; o <= d - 2.5; o += 1) {
          int v = px(x0 + nx * o, y0 + ny * o);
          if (v < 0) continue;
          all++;
          ok += v >= paperMin;
        }
      }
      // A narrow margin has no band to check: the full outline must still pass the score.
      return all ? (double)ok / all : 1.0;
    };
    double bestA = 0, bestB = 0, bestOut = 0, bestStep = 0;
    for (int d = 4; d <= reach; d++)
      for (int tilt = -2; tilt <= 2; tilt++) {
        double da = d - tilt, db = d + tilt;
        if (da < 3 || db < 3) continue;
        int n;
        double st = step(da, db, n);
        if (n < 9 || st < 10) continue;
        // A real edge here: stronger than its neighbours across the side.
        int n1, n2;
        if (st < step(da - 1, db - 1, n1) || st < step(da + 1, db + 1, n2)) continue;
        if (paperBand(da, db) < 0.7) continue;
        double out = (da + db) / 2;
        if (out > bestOut + 0.5 || (std::abs(out - bestOut) <= 0.5 && st > bestStep)) {
          bestOut = out;
          bestStep = st;
          bestA = da;
          bestB = db;
        }
      }
    if (bestOut <= 0) continue;
    moved = true;
    lines[i] = {ax + nx * bestA, ay + ny * bestA, bx + nx * bestB - (ax + nx * bestA), by + ny * bestB - (ay + ny * bestA)};
  }
  if (!moved) return q;
  Quad out;
  for (int i = 0; i < 4; i++) {
    const auto& a = lines[(i + 3) % 4];
    const auto& b = lines[i];
    double det = a[2] * b[3] - a[3] * b[2];
    if (std::abs(det) < 1e-6) return q;
    double t = ((b[0] - a[0]) * b[3] - (b[1] - a[1]) * b[2]) / det;
    out.push_back(a[0] + a[2] * t);
    out.push_back(a[1] + a[3] * t);
  }
  return out;
}

inline std::vector<double> detectPageQuadOnce(const std::vector<uint8_t>& gray, int w, int h, int profile, const std::vector<double>& prev = {},
                                              const std::vector<double>& hint = {}) {
  Profile P = profileParams(profile);
  if (w < 32 || h < 32) return {};
  auto g = blur3(blur3(gray, w, h), w, h);
  auto gr = gradients(g, w, h);
  auto e = edges(gr, w, h);
  auto ed = dilate1(e, w, h);
  double minSpan = std::min(w, h) * 0.14;
  auto tex = textureMap(gr.mag, w, h, 3);

  Quad best;
  double bestScore = 0;
  bool bestTracked = false;
  auto consider = [&](const Quad& q, bool tracked) {
    double s = finalScore(q, g, gr, tex, w, h, P) * continuity(q, w, h, prev);
    if (s > bestScore) {
      bestScore = s;
      best = q;
      bestTracked = tracked;
    }
  };

  Quad fromLines;
  double lineScore = 0;
  if (lineQuad(e, g, gr, tex, w, h, P, fromLines, lineScore)) consider(refineQuad(fromLines, e, w, h), false);

  // Tracking: last frame's page snapped onto this frame's edges (keeps it through motion blur).
  if (prev.size() == 8) {
    Quad seed;
    for (int i = 0; i < 4; i++) {
      seed.push_back(prev[i * 2] * w - 0.5);
      seed.push_back(prev[i * 2 + 1] * h - 0.5);
    }
    consider(refineQuad(snapSides(seed, g, gr, tex, w, h), e, w, h), true);
  }

  // Hint from the page-corner model (independent of last frame, so it counts as found fresh):
  // where the page is, snapped here onto its exact edges.
  if (hint.size() == 8) {
    Quad seed;
    for (int i = 0; i < 4; i++) {
      seed.push_back(hint[i * 2] * w - 0.5);
      seed.push_back(hint[i * 2 + 1] * h - 0.5);
    }
    consider(refineQuad(snapSides(seed, g, gr, tex, w, h), e, w, h), false);
  }

  auto regions = regionCandidates(g, gr, w, h, minSpan, P);
  std::stable_sort(regions.begin(), regions.end(), [](const Candidate& a, const Candidate& b) { return b.score < a.score; });
  for (size_t k = 0; k < regions.size() && k < 3; k++) consider(refineQuad(snapSides(regions[k].q, g, gr, tex, w, h), e, w, h), false);

  // Out to the paper's own edge when the outline sits on a printed frame inside the page.
  if (!best.empty()) {
    Quad grown = refineQuad(growToPaperEdge(best, g, w, h), e, w, h);
    if (grown != best) {
      double before = finalScore(best, g, gr, tex, w, h, P);
      double after = finalScore(grown, g, gr, tex, w, h, P, true);
      if (after > 0 && after >= before * 0.8) {
        bestScore = after * continuity(grown, w, h, prev);
        best = grown;
      }
    }
  }

  if (!best.empty()) {
    std::vector<double> out;
    for (int i = 0; i < 4; i++) {
      out.push_back(std::min(1.0, std::max(0.0, (best[i * 2] + 0.5) / w)));
      out.push_back(std::min(1.0, std::max(0.0, (best[i * 2 + 1] + 0.5) / h)));
    }
    out.push_back(std::min(1.0, 0.4 + bestScore / continuity(best, w, h, prev)));
    out.push_back(bestTracked ? 1 : 0);
    return out;
  }

  // Fallback for low contrast (white page on a white table): edge outlines.
  std::vector<Quad> candidates;
  for (const auto& o : componentOutlines(ed, w, h, minSpan)) {
    Quad q;
    if (bestQuad(simplifyHull(convexHull(o), 14), q)) candidates.push_back(refineQuad(orderQuad(q), e, w, h));
    Quad sides;
    if (longestSidesQuad(simplifyHull(convexHull(o), 10), w, h, sides)) candidates.push_back(refineQuad(orderQuad(sides), e, w, h));
  }
  for (const auto& q : candidates) {
    double smooth = borderSmoothness(q, tex, w, h);
    if (smooth < 0.5) continue;
    double s = scoreQuad(q, gr, w, h, P) * smooth * continuity(q, w, h, prev);
    if (s > bestScore) {
      bestScore = s;
      best = q;
    }
  }
  if (best.empty()) return {};
  std::vector<double> out;
  for (int i = 0; i < 4; i++) {
    out.push_back((best[i * 2] + 0.5) / w);
    out.push_back((best[i * 2 + 1] + 0.5) / h);
  }
  out.push_back(bestScore);
  out.push_back(0);
  return out;
}

/**
 * Finds the page (see detectPageQuadOnce). Cards are often darker than what they lie on (a
 * black or green bank card on a white sheet) while the rules expect the page to be the lighter
 * side, so for cards the inverted image is searched too and the better result kept.
 */
inline std::vector<double> detectPageQuad(const std::vector<uint8_t>& gray, int w, int h, int profile, const std::vector<double>& prev = {},
                                          const std::vector<double>& hint = {}) {
  // Too dark to see a page (lens covered, phone face down): report nothing. Inverted, the dark
  // turned into a "bright card" outline over nothing.
  double mean = 0;
  for (uint8_t v : gray) mean += v;
  mean /= std::max<size_t>(1, gray.size());
  if (mean < 28) return {};
  auto r = detectPageQuadOnce(gray, w, h, profile, prev, hint);
  if (profile != 1) return r;
  std::vector<uint8_t> inv(gray.size());
  for (size_t i = 0; i < gray.size(); i++) inv[i] = (uint8_t)(255 - gray[i]);
  auto d = detectPageQuadOnce(inv, w, h, profile, prev, hint);
  if (d.size() < 9) return r;
  if (r.size() < 9 || d[8] > r[8] * 1.05) return d;
  return r;
}

/**
 * Input for the page-corner model: `size` x `size` RGB stretched over the whole YUV 4:2:0
 * frame, planar (all R, then G, then B), float 0..1. Chroma comes as separate U/V planes or
 * one interleaved plane (pass the same buffer offset by one byte as V); the byte step between
 * chroma samples is derived from the plane size.
 */
inline void yuvToModelInput(const uint8_t* y, size_t yLen, int yStride, const uint8_t* u, size_t uLen, const uint8_t* v, size_t vLen,
                            int uvStride, int uvW, int uvH, int W, int H, int size, float* out, double cx0 = 0, double cy0 = 0,
                            double cx1 = 1, double cy1 = 1) {
  int ps = uvW > 1 ? std::max(1, std::min(2, (int)jsRound((double)(uLen - (size_t)uvStride * (uvH - 1) - 1) / (uvW - 1)))) : 1;
  int plane = size * size;
  // Only the crop [cx0, cy0]-[cx1, cy1] (normalized) of the frame is stretched over the input.
  double x0 = cx0 * W, y0 = cy0 * H;
  double sx = (cx1 - cx0) * W / size, sy = (cy1 - cy0) * H / size;
  for (int oy = 0; oy < size; oy++) {
    int fy = std::max(0, std::min(H - 2, (int)(y0 + (oy + 0.5) * sy)));
    int cy = std::min(uvH - 1, fy >> 1);
    for (int ox = 0; ox < size; ox++) {
      int fx = std::max(0, std::min(W - 2, (int)(x0 + (ox + 0.5) * sx)));
      size_t r0 = (size_t)fy * yStride + fx;
      double Y = r0 + yStride + 1 < yLen ? (y[r0] + y[r0 + 1] + y[r0 + yStride] + y[r0 + yStride + 1]) * 0.25 : 128;
      size_t ci = (size_t)cy * uvStride + (size_t)std::min(uvW - 1, fx >> 1) * ps;
      double U = (ci < uLen ? u[ci] : 128) - 128.0, V = (ci < vLen ? v[ci] : 128) - 128.0;
      int i = oy * size + ox;
      out[i] = (float)(std::max(0.0, std::min(255.0, Y + 1.402 * V)) / 255.0);
      out[plane + i] = (float)(std::max(0.0, std::min(255.0, Y - 0.344 * U - 0.714 * V)) / 255.0);
      out[plane * 2 + i] = (float)(std::max(0.0, std::min(255.0, Y + 1.772 * U)) / 255.0);
    }
  }
}

/** Bilinear sample of a luma plane (clamped to the image). */
inline double sampleLuma(const uint8_t* Y, size_t len, int W, int H, int stride, double x, double y) {
  x = std::max(0.0, std::min(W - 1.001, x));
  y = std::max(0.0, std::min(H - 1.001, y));
  int x0 = (int)x, y0 = (int)y;
  double fx = x - x0, fy = y - y0;
  size_t i = (size_t)y0 * stride + x0;
  if (i + stride + 1 >= len) return Y[std::min(i, len - 1)];
  double a = Y[i], b = Y[i + 1], c = Y[i + stride], d = Y[i + stride + 1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

/**
 * Sub-pixel corner refinement on the full-resolution luma plane. The coarse detector works on
 * a ~200 px copy, so its corners can be a few screen pixels off. Here, along each side, ~40
 * points search across the side (a few px each way) for the strongest brightness step with
 * the page's polarity, peak located to a fraction of a pixel; a straight line is fitted to them
 * with outliers (text, holes, a finger) dropped; corners are where neighbouring lines cross.
 * Sides without enough clean edge points keep the coarse line. `nq` and the result are
 * normalized corners (TL, TR, BR, BL).
 */
inline std::vector<double> refineFullRes(const uint8_t* Y, size_t len, int W, int H, int stride, const std::vector<double>& nq) {
  double q[8];
  for (int i = 0; i < 4; i++) {
    q[i * 2] = nq[i * 2] * W;
    q[i * 2 + 1] = nq[i * 2 + 1] * H;
  }
  double cx = (q[0] + q[2] + q[4] + q[6]) / 4, cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  const double R = std::max(6.0, std::max(W, H) * 0.016);
  struct L {
    double px, py, dx, dy;
  };
  L lines[4];
  for (int s = 0; s < 4; s++) {
    int e = (s + 1) % 4;
    double ax = q[s * 2], ay = q[s * 2 + 1], bx = q[e * 2], by = q[e * 2 + 1];
    double len2 = std::hypot(bx - ax, by - ay);
    lines[s] = {ax, ay, bx - ax, by - ay};
    if (len2 < 20) continue;
    double ux = (bx - ax) / len2, uy = (by - ay) / len2;
    // Outward normal.
    double nx = -uy, ny = ux;
    if (nx * ((ax + bx) / 2 - cx) + ny * ((ay + by) / 2 - cy) < 0) {
      nx = -nx;
      ny = -ny;
    }
    const int N = 40;
    int steps = (int)std::ceil(R);
    // Every clear brightness step across the side, not just the strongest: a printed border,
    // a ruled line or a shadow just inside the paper is often stronger than the paper's own
    // edge, and snapping to it cut the page short. The edge is chosen below as a straight line.
    struct Peak {
      int k;
      double d, x, y, str;
      int sign;
    };
    std::vector<Peak> peaks;
    int negVotes = 0, posVotes = 0;
    for (int k = 0; k < N; k++) {
      double t = 0.08 + 0.84 * k / (N - 1);
      double sx = ax + (bx - ax) * t, sy = ay + (by - ay) * t;
      // Profile across the side (averaged over 3 px along it against noise).
      std::vector<double> prof(2 * steps + 3);
      for (int d = -steps - 1; d <= steps + 1; d++) {
        double v = 0;
        for (int a = -1; a <= 1; a++) v += sampleLuma(Y, len, W, H, stride, sx + nx * d + ux * a * 1.5, sy + ny * d + uy * a * 1.5);
        prof[d + steps + 1] = v / 3;
      }
      // Outward derivative; page lighter inside -> negative.
      std::vector<double> gd(2 * steps + 1);
      double strongest = 0;
      for (int d = -steps; d <= steps; d++) {
        gd[d + steps] = (prof[d + steps + 2] - prof[d + steps]) / 2;
        if (std::abs(gd[d + steps]) > std::abs(strongest)) strongest = gd[d + steps];
      }
      if (std::abs(strongest) < 6) continue;
      if (strongest < 0) negVotes++;
      else posVotes++;
      double floor = std::max(6.0, std::abs(strongest) * 0.3);
      for (int d = -steps + 1; d <= steps - 1; d++) {
        double g = gd[d + steps];
        if (std::abs(g) < floor || std::abs(g) < std::abs(gd[d + steps - 1]) || std::abs(g) < std::abs(gd[d + steps + 1])) continue;
        // Parabola through the peak and its neighbours for sub-pixel position.
        double gm = gd[d + steps - 1], gp = gd[d + steps + 1];
        double denom = gm - 2 * g + gp;
        double off = std::abs(denom) > 1e-6 ? 0.5 * (gm - gp) / denom : 0;
        off = std::max(-0.5, std::min(0.5, off));
        double dd = d + off;
        peaks.push_back({k, dd, sx + nx * dd, sy + ny * dd, std::abs(g), g < 0 ? -1 : 1});
      }
    }
    if (negVotes + posVotes < 12) continue;
    // Keep the dominant polarity (page lighter or darker all along).
    int keepSign = negVotes >= posVotes ? -1 : 1;
    std::vector<Peak> pk;
    for (const auto& p : peaks)
      if (p.sign == keepSign) pk.push_back(p);
    // Straight lines through the peaks (offset across the side varies linearly along it). Each
    // pair of peaks far apart proposes one; it counts the samples with a peak on it.
    struct Cand {
      double a, b;  // offset = a + b * k
      int votes;
      double strength;
    };
    std::vector<Cand> cands;
    const double tol = 1.2;
    const double maxSlope = 0.12 * len2 * 0.84 / (N - 1);  // ~7 degrees off the coarse side
    for (size_t i = 0; i < pk.size(); i++)
      for (size_t j = i + 1; j < pk.size(); j++) {
        if (std::abs(pk[j].k - pk[i].k) < N / 3) continue;
        double b = (pk[j].d - pk[i].d) / (pk[j].k - pk[i].k);
        if (std::abs(b) > maxSlope) continue;
        double a = pk[i].d - b * pk[i].k;
        int votes = 0, lastK = -1;
        double str = 0;
        for (const auto& p : pk) {
          if (std::abs(p.d - (a + b * p.k)) > tol) continue;
          str += p.str;
          if (p.k != lastK) votes++;
          lastK = p.k;
        }
        cands.push_back({a, b, votes, str});
      }
    if (cands.empty()) continue;
    int bestVotes = 0;
    for (const auto& c : cands) bestVotes = std::max(bestVotes, c.votes);
    if (bestVotes < 12 || bestVotes < (int)(N * 0.35)) continue;
    // The paper's edge is the outermost well-supported line; lines further in (a printed
    // frame, a table, a shadow) have paper on both sides. Among near-equal positions, the
    // stronger one.
    const Cand* pick = nullptr;
    double pickOut = -1e9;
    for (const auto& c : cands) {
      if (c.votes < std::max(12, (int)(bestVotes * 0.6))) continue;
      double outward = c.a + c.b * (N - 1) / 2.0;
      bool further = outward > pickOut + 1.0;
      bool sameButStronger = std::abs(outward - pickOut) <= 1.0 && pick && c.strength > pick->strength;
      if (!pick || further || sameButStronger) {
        pick = &c;
        pickOut = outward;
      }
    }
    if (!pick) continue;
    std::vector<double> ptsX, ptsY, strength;
    std::vector<int> idx;
    {
      int lastK = -1;
      for (const auto& p : pk) {
        if (std::abs(p.d - (pick->a + pick->b * p.k)) > tol || p.k == lastK) continue;
        lastK = p.k;
        idx.push_back((int)ptsX.size());
        ptsX.push_back(p.x);
        ptsY.push_back(p.y);
        strength.push_back(p.str);
      }
    }
    // Iteratively re-weighted line fit: drop points far from the current line.
    double mx = 0, my = 0, dx = ux, dy = uy;
    for (int iter = 0; iter < 3 && idx.size() >= 12; iter++) {
      double sw = 0;
      mx = my = 0;
      for (int i : idx) {
        mx += ptsX[i] * strength[i];
        my += ptsY[i] * strength[i];
        sw += strength[i];
      }
      mx /= sw;
      my /= sw;
      double cxx = 0, cxy = 0, cyy = 0;
      for (int i : idx) {
        double ex = ptsX[i] - mx, ey = ptsY[i] - my;
        cxx += ex * ex * strength[i];
        cxy += ex * ey * strength[i];
        cyy += ey * ey * strength[i];
      }
      double ang = 0.5 * std::atan2(2 * cxy, cxx - cyy);
      dx = std::cos(ang);
      dy = std::sin(ang);
      double tol = iter == 0 ? 2.5 : 1.5;
      std::vector<int> kept;
      for (int i : idx) {
        double res = std::abs((ptsX[i] - mx) * -dy + (ptsY[i] - my) * dx);
        if (res <= tol) kept.push_back(i);
      }
      if (kept.size() < 12) break;
      idx.swap(kept);
    }
    if (idx.size() < 12 || idx.size() < (size_t)(N * 0.35)) continue;
    // The fitted line must stay close to the coarse side (else keep the coarse line).
    if (std::abs(dx * uy - dy * ux) > 0.12) continue;
    lines[s] = {mx, my, dx, dy};
  }
  std::vector<double> out(8);
  double maxMove = std::max(W, H) * 0.03;
  for (int i = 0; i < 4; i++) {
    const L& a = lines[(i + 3) % 4];
    const L& b = lines[i];
    double det = a.dx * b.dy - a.dy * b.dx;
    double x = q[i * 2], y = q[i * 2 + 1];
    if (std::abs(det) > 1e-6) {
      double t = ((b.px - a.px) * b.dy - (b.py - a.py) * b.dx) / det;
      double rx = a.px + a.dx * t, ry = a.py + a.dy * t;
      if (std::hypot(rx - x, ry - y) <= maxMove) {
        x = rx;
        y = ry;
      }
    }
    out[i * 2] = std::min(1.0, std::max(0.0, x / W));
    out[i * 2 + 1] = std::min(1.0, std::max(0.0, y / H));
  }
  return out;
}

/** Box-averaged downscale of a luma plane so the long side is about `target` px. */
inline std::vector<uint8_t> lumaToGray(const uint8_t* y, size_t len, int frameW, int frameH, int rowStride, int target, int& sw, int& sh) {
  int step = std::max(1, (int)jsRound(std::max(frameW, frameH) / (double)target));
  sw = frameW / step;
  sh = frameH / step;
  std::vector<uint8_t> small((size_t)sw * sh);
  double inv = 1.0 / (step * step);
  for (int sy = 0; sy < sh; sy++)
    for (int sx = 0; sx < sw; sx++) {
      unsigned acc = 0;
      int x0 = sx * step, y0 = sy * step;
      for (int dy = 0; dy < step; dy++) {
        size_t r = (size_t)(y0 + dy) * rowStride + x0;
        if (r + step > len) continue;
        for (int dx = 0; dx < step; dx++) acc += y[r + dx];
      }
      small[(size_t)sy * sw + sx] = (uint8_t)(int)(acc * inv);
    }
  return small;
}

} // namespace pagedetector
