package expo.modules.pagedetector

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Page (document) edge detection on a small grayscale image: the native copy of
 * utils/pageDetector.ts, step for step, so live outline and crop frame agree with the JS
 * fallback. Pure Kotlin (no Android types), so it also runs in plain JVM tests.
 *
 * Pipeline (on a ~200-320px image):
 *  1. Light blur, Sobel gradients, Canny-style thin edges with thresholds from this image's
 *     own gradient histogram.
 *  2. Candidates: each large connected edge component, plus the largest bright region,
 *     reduced to its convex hull.
 *  3. Each hull becomes the 4-corner polygon with the largest area, and the quad of its 4
 *     longest sides (for a corner hidden by a finger).
 *  4. A candidate counts only if its sides lie on edges (or the image border), its angles
 *     look like a sheet in perspective and it is big enough. The best score wins.
 */
object PageDetector {
  class Result(
    /** Corners normalized to 0..1: top-left, top-right, bottom-right, bottom-left (x, y pairs). */
    val points: DoubleArray,
    val score: Double,
  )

  internal class Gradients(val gx: IntArray, val gy: IntArray, val mag: IntArray)

  /** Box blur (radius 1), separable, edges clamped. */
  private fun blur3(src: IntArray, w: Int, h: Int): IntArray {
    val tmp = IntArray(w * h)
    val out = IntArray(w * h)
    for (y in 0 until h) {
      val r = y * w
      for (x in 0 until w) {
        val a = src[r + (if (x > 0) x - 1 else 0)]
        val c = src[r + (if (x < w - 1) x + 1 else w - 1)]
        tmp[r + x] = a + src[r + x] + c
      }
    }
    for (y in 0 until h) {
      val up = (if (y > 0) y - 1 else 0) * w
      val dn = (if (y < h - 1) y + 1 else h - 1) * w
      val r = y * w
      for (x in 0 until w) out[r + x] = (tmp[up + x] + tmp[r + x] + tmp[dn + x]) / 9
    }
    return out
  }

  /** Sobel gradients (x, y and |gx| + |gy|). */
  private fun gradients(g: IntArray, w: Int, h: Int): Gradients {
    val n = w * h
    val gx = IntArray(n)
    val gy = IntArray(n)
    val mag = IntArray(n)
    for (y in 1 until h - 1) {
      for (x in 1 until w - 1) {
        val i = y * w + x
        val a = g[i - w - 1]
        val b = g[i - w]
        val c = g[i - w + 1]
        val d = g[i - 1]
        val f = g[i + 1]
        val p = g[i + w - 1]
        val q = g[i + w]
        val r = g[i + w + 1]
        val sx = c + 2 * f + r - a - 2 * d - p
        val sy = p + 2 * q + r - a - 2 * b - c
        gx[i] = sx
        gy[i] = sy
        mag[i] = abs(sx) + abs(sy)
      }
    }
    return Gradients(gx, gy, mag)
  }

  /** Thin edges (Canny-style). 1 for edge pixels. */
  private fun edges(gr: Gradients, w: Int, h: Int): ByteArray {
    val n = w * h
    val gx = gr.gx
    val gy = gr.gy
    val mag = gr.mag
    val hist = IntArray(1024)
    var counted = 0
    for (y in 1 until h - 1)
      for (x in 1 until w - 1) {
        val m = mag[y * w + x]
        hist[if (m > 1023) 1023 else m]++
        counted++
      }
    // Strong edges: the top ~10% of gradients, never below a contrast a page border has.
    var acc = 0
    var high = 1023
    val target = counted * 0.9
    for (v in 0 until 1024) {
      acc += hist[v]
      if (acc >= target) {
        high = v
        break
      }
    }
    if (high < 40) high = 40
    val low = high * 0.45

    // Non-maximum suppression along the gradient direction. 2 strong, 1 weak.
    val nms = ByteArray(n)
    for (y in 1 until h - 1) {
      for (x in 1 until w - 1) {
        val i = y * w + x
        val m = mag[i]
        if (m < low) continue
        val ax = abs(gx[i])
        val ay = abs(gy[i])
        val n1: Int
        val n2: Int
        if (ay * 2.414 < ax) {
          n1 = mag[i - 1]
          n2 = mag[i + 1]
        } else if (ax * 2.414 < ay) {
          n1 = mag[i - w]
          n2 = mag[i + w]
        } else if ((gx[i] > 0) == (gy[i] > 0)) {
          n1 = mag[i - w - 1]
          n2 = mag[i + w + 1]
        } else {
          n1 = mag[i - w + 1]
          n2 = mag[i + w - 1]
        }
        if (m >= n1 && m >= n2) nms[i] = if (m >= high) 2 else 1
      }
    }
    // Hysteresis: weak edges survive only when connected to strong ones.
    val out = ByteArray(n)
    val stack = IntArray(n)
    var sp = 0
    for (i in 0 until n) {
      if (nms[i].toInt() == 2) {
        out[i] = 1
        stack[sp++] = i
      }
    }
    while (sp > 0) {
      val i = stack[--sp]
      val x = i % w
      val y = i / w
      for (dy in -1..1) {
        val yy = y + dy
        if (yy < 0 || yy >= h) continue
        for (dx in -1..1) {
          val xx = x + dx
          if (xx < 0 || xx >= w) continue
          val j = yy * w + xx
          if (nms[j].toInt() == 1 && out[j].toInt() == 0) {
            out[j] = 1
            stack[sp++] = j
          }
        }
      }
    }
    return out
  }

  /** 3x3 dilation (closes 1px gaps in page borders). */
  private fun dilate1(m: ByteArray, w: Int, h: Int): ByteArray {
    val out = ByteArray(w * h)
    for (y in 0 until h) {
      for (x in 0 until w) {
        if (m[y * w + x].toInt() == 0) continue
        for (dy in -1..1) {
          val yy = y + dy
          if (yy < 0 || yy >= h) continue
          for (dx in -1..1) {
            val xx = x + dx
            if (xx in 0 until w) out[yy * w + xx] = 1
          }
        }
      }
    }
    return out
  }

  /**
   * Connected components (8-connected). For each component big enough to be a page, the
   * leftmost and rightmost pixel of every row it covers (all a convex hull needs).
   */
  private fun componentOutlines(m: ByteArray, w: Int, h: Int, minSpan: Double): List<DoubleArray> {
    val n = w * h
    val label = IntArray(n)
    val stack = IntArray(n)
    val rowMin = IntArray(h)
    val rowMax = IntArray(h)
    val outlines = ArrayList<DoubleArray>()
    var next = 0
    for (s in 0 until n) {
      if (m[s].toInt() == 0 || label[s] != 0) continue
      next++
      rowMin.fill(w)
      rowMax.fill(-1)
      var minX = w
      var maxX = -1
      var minY = h
      var maxY = -1
      var sp = 0
      stack[sp++] = s
      label[s] = next
      while (sp > 0) {
        val i = stack[--sp]
        val x = i % w
        val y = i / w
        if (x < rowMin[y]) rowMin[y] = x
        if (x > rowMax[y]) rowMax[y] = x
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
        for (dy in -1..1) {
          val yy = y + dy
          if (yy < 0 || yy >= h) continue
          for (dx in -1..1) {
            val xx = x + dx
            if (xx < 0 || xx >= w) continue
            val j = yy * w + xx
            if (m[j].toInt() != 0 && label[j] == 0) {
              label[j] = next
              stack[sp++] = j
            }
          }
        }
      }
      if (maxX - minX < minSpan || maxY - minY < minSpan) continue
      val pts = ArrayList<Double>()
      for (y in minY..maxY) {
        if (rowMax[y] < 0) continue
        pts.add(rowMin[y].toDouble())
        pts.add(y.toDouble())
        if (rowMax[y] != rowMin[y]) {
          pts.add(rowMax[y].toDouble())
          pts.add(y.toDouble())
        }
      }
      outlines.add(pts.toDoubleArray())
    }
    return outlines
  }

  /** Convex hull (Andrew's monotone chain) of flat x, y pairs, counter-clockwise. */
  private fun convexHull(flat: DoubleArray): DoubleArray {
    val count = flat.size / 2
    if (count < 3) return flat.copyOf()
    val idx = (0 until count).sortedWith { a, b ->
      val c = flat[a * 2].compareTo(flat[b * 2])
      if (c != 0) c else flat[a * 2 + 1].compareTo(flat[b * 2 + 1])
    }
    fun cross(o: Int, a: Int, b: Int) =
      (flat[a * 2] - flat[o * 2]) * (flat[b * 2 + 1] - flat[o * 2 + 1]) -
        (flat[a * 2 + 1] - flat[o * 2 + 1]) * (flat[b * 2] - flat[o * 2])
    val lower = ArrayList<Int>()
    for (i in idx) {
      while (lower.size >= 2 && cross(lower[lower.size - 2], lower[lower.size - 1], i) <= 0) lower.removeAt(lower.size - 1)
      lower.add(i)
    }
    val upper = ArrayList<Int>()
    for (k in idx.indices.reversed()) {
      val i = idx[k]
      while (upper.size >= 2 && cross(upper[upper.size - 2], upper[upper.size - 1], i) <= 0) upper.removeAt(upper.size - 1)
      upper.add(i)
    }
    lower.removeAt(lower.size - 1)
    upper.removeAt(upper.size - 1)
    val hull = lower + upper
    val out = DoubleArray(hull.size * 2)
    hull.forEachIndexed { k, i ->
      out[k * 2] = flat[i * 2]
      out[k * 2 + 1] = flat[i * 2 + 1]
    }
    return out
  }

  /** Drops hull vertices that barely change the outline, until at most `max` remain. */
  private fun simplifyHull(hull: DoubleArray, maxPts: Int): DoubleArray {
    val pts = hull.toMutableList()
    while (pts.size / 2 > maxPts) {
      // Remove the vertex whose triangle with its neighbours has the smallest area.
      val k = pts.size / 2
      var best = -1
      var bestArea = Double.POSITIVE_INFINITY
      for (i in 0 until k) {
        val a = (i + k - 1) % k
        val c = (i + 1) % k
        val area = abs(
          (pts[i * 2] - pts[a * 2]) * (pts[c * 2 + 1] - pts[a * 2 + 1]) -
            (pts[i * 2 + 1] - pts[a * 2 + 1]) * (pts[c * 2] - pts[a * 2]),
        )
        if (area < bestArea) {
          bestArea = area
          best = i
        }
      }
      pts.removeAt(best * 2)
      pts.removeAt(best * 2)
    }
    return pts.toDoubleArray()
  }

  private fun polyArea(p: DoubleArray): Double {
    var a = 0.0
    val k = p.size / 2
    for (i in 0 until k) {
      val j = (i + 1) % k
      a += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]
    }
    return abs(a) / 2
  }

  /** The 4 hull vertices enclosing the largest area (hull is convex, so any 4 in order are). */
  private fun bestQuad(hull: DoubleArray): DoubleArray? {
    val k = hull.size / 2
    if (k < 4) return null
    var best: DoubleArray? = null
    var bestArea = -1.0
    for (a in 0 until k - 3)
      for (b in a + 1 until k - 2)
        for (c in b + 1 until k - 1)
          for (d in c + 1 until k) {
            val q = doubleArrayOf(
              hull[a * 2], hull[a * 2 + 1], hull[b * 2], hull[b * 2 + 1],
              hull[c * 2], hull[c * 2 + 1], hull[d * 2], hull[d * 2 + 1],
            )
            val area = polyArea(q)
            if (area > bestArea) {
              bestArea = area
              best = q
            }
          }
    return best
  }

  /**
   * Quad from the 4 longest edges of a convex outline, each extended to a full line and
   * intersected with its neighbour. Null when that lands well outside the image.
   */
  private fun longestSidesQuad(hull: DoubleArray, w: Int, h: Int): DoubleArray? {
    val k = hull.size / 2
    if (k < 5) return null
    val lens = DoubleArray(k) { i ->
      val j = (i + 1) % k
      hypot(hull[j * 2] - hull[i * 2], hull[j * 2 + 1] - hull[i * 2 + 1])
    }
    val top = (0 until k).sortedByDescending { lens[it] }.take(4).sorted()
    val out = DoubleArray(8)
    for (n in 0 until 4) {
      val a = top[n]
      val b = top[(n + 1) % 4]
      val ax = hull[a * 2]
      val ay = hull[a * 2 + 1]
      val adx = hull[((a + 1) % k) * 2] - ax
      val ady = hull[((a + 1) % k) * 2 + 1] - ay
      val bx = hull[b * 2]
      val by = hull[b * 2 + 1]
      val bdx = hull[((b + 1) % k) * 2] - bx
      val bdy = hull[((b + 1) % k) * 2 + 1] - by
      val det = adx * bdy - ady * bdx
      if (abs(det) < 1e-6) return null
      val t = ((bx - ax) * bdy - (by - ay) * bdx) / det
      val x = ax + adx * t
      val y = ay + ady * t
      if (x < -w * 0.15 || y < -h * 0.15 || x > w * 1.15 || y > h * 1.15) return null
      out[n * 2] = min(w.toDouble(), max(0.0, x))
      out[n * 2 + 1] = min(h.toDouble(), max(0.0, y))
    }
    return out
  }

  /** Orders 4 points as top-left, top-right, bottom-right, bottom-left. */
  private fun orderQuad(q: DoubleArray): DoubleArray {
    val cx = (q[0] + q[2] + q[4] + q[6]) / 4
    val cy = (q[1] + q[3] + q[5] + q[7]) / 4
    // Clockwise from the left (angles from -pi), then start at the smallest x + y.
    val pts = (0 until 4).sortedBy { atan2(q[it * 2 + 1] - cy, q[it * 2] - cx) }
    var start = 0
    for (i in 1 until 4) if (q[pts[i] * 2] + q[pts[i] * 2 + 1] < q[pts[start] * 2] + q[pts[start] * 2 + 1]) start = i
    val out = DoubleArray(8)
    for (i in 0 until 4) {
      val p = pts[(start + i) % 4]
      out[i * 2] = q[p * 2]
      out[i * 2 + 1] = q[p * 2 + 1]
    }
    return out
  }

  /**
   * How much of a side is a real border: the share of points along it with a contrast step
   * facing across the side within 2px, all with the same light/dark direction. Points on
   * the image border count as supported (pages larger than the view).
   */
  private fun sideSupport(gr: Gradients, w: Int, h: Int, x0: Double, y0: Double, x1: Double, y1: Double): Double {
    val len = hypot(x1 - x0, y1 - y0).let { if (it == 0.0) 1.0 else it }
    val nx = -(y1 - y0) / len
    val ny = (x1 - x0) / len
    val samples = 28
    var pos = 0
    var neg = 0
    var border = 0
    for (s in 0 until samples) {
      val t = 0.08 + (0.84 * s) / (samples - 1)
      val x = x0 + (x1 - x0) * t
      val y = y0 + (y1 - y0) * t
      if (x <= 2 || y <= 2 || x >= w - 3 || y >= h - 3) {
        border++
        continue
      }
      var bestDot = 0.0
      for (d in -2..2) {
        val xi = Math.round(x + nx * d).toInt()
        val yi = Math.round(y + ny * d).toInt()
        if (xi < 1 || yi < 1 || xi >= w - 1 || yi >= h - 1) continue
        val i = yi * w + xi
        if (gr.mag[i] < 14) continue
        val gxv = gr.gx[i].toDouble()
        val gyv = gr.gy[i].toDouble()
        val norm = hypot(gxv, gyv)
        val dot = (gxv * nx + gyv * ny) / norm
        // Gradient must face across the side (within ~37 degrees).
        if (abs(dot) >= 0.8 && abs(dot) * norm > abs(bestDot)) bestDot = dot * norm
      }
      if (bestDot > 0) pos++ else if (bestDot < 0) neg++
    }
    return (max(pos, neg) + border).toDouble() / samples
  }

  /** Interior angles (degrees) of an ordered quad. */
  private fun angles(q: DoubleArray): DoubleArray = DoubleArray(4) { i ->
    val a = (i + 3) % 4
    val c = (i + 1) % 4
    val v1x = q[a * 2] - q[i * 2]
    val v1y = q[a * 2 + 1] - q[i * 2 + 1]
    val v2x = q[c * 2] - q[i * 2]
    val v2y = q[c * 2 + 1] - q[i * 2 + 1]
    val cs = (v1x * v2x + v1y * v2y) / (hypot(v1x, v1y) * hypot(v2x, v2y) + 1e-9)
    acos(max(-1.0, min(1.0, cs))) * 180 / PI
  }

  /** Scores a candidate quad; 0 when it doesn't look like a page. */
  private fun scoreQuad(
    q: DoubleArray,
    gr: Gradients,
    w: Int,
    h: Int,
    minWorst: Double = 0.5,
    minSupport: Double = 0.68,
  ): Double {
    val areaFrac = polyArea(q) / (w.toDouble() * h)
    if (areaFrac < 0.04 || areaFrac > 0.995) return 0.0
    for (a in angles(q)) if (a < 50 || a > 130) return 0.0
    var minSide = Double.POSITIVE_INFINITY
    var support = 0.0
    var worst = 1.0
    for (i in 0 until 4) {
      val j = (i + 1) % 4
      val len = hypot(q[j * 2] - q[i * 2], q[j * 2 + 1] - q[i * 2 + 1])
      if (len < minSide) minSide = len
      val s = sideSupport(gr, w, h, q[i * 2], q[i * 2 + 1], q[j * 2], q[j * 2 + 1])
      support += s / 4
      if (s < worst) worst = s
    }
    if (minSide < min(w, h) * 0.12) return 0.0
    // Every side must sit on an edge for most of its length.
    if (worst < minWorst || support < minSupport) return 0.0
    // A quad that only follows the image border is the view itself, not a page.
    var borderSides = 0
    for (i in 0 until 4) {
      val j = (i + 1) % 4
      val mx = (q[i * 2] + q[j * 2]) / 2
      val my = (q[i * 2 + 1] + q[j * 2 + 1]) / 2
      if (mx <= 3 || my <= 3 || mx >= w - 4 || my >= h - 4) borderSides++
    }
    if (borderSides >= 3) return 0.0
    return sqrt(areaFrac) * support
  }

  /**
   * Sharpens the corners: fits a line to the edge pixels along each side (total least
   * squares) and intersects neighbouring lines.
   */
  private fun refineQuad(q: DoubleArray, e: ByteArray, w: Int, h: Int): DoubleArray {
    val lines = Array(4) { DoubleArray(4) }
    for (i in 0 until 4) {
      val j = (i + 1) % 4
      val x0 = q[i * 2]
      val y0 = q[i * 2 + 1]
      val x1 = q[j * 2]
      val y1 = q[j * 2 + 1]
      val len = hypot(x1 - x0, y1 - y0)
      val nx = -(y1 - y0) / len
      val ny = (x1 - x0) / len
      // Edge pixels within 2px of the side, away from the corners.
      var sx = 0.0
      var sy = 0.0
      var n = 0
      val px = ArrayList<Int>()
      val minX = max(0, floor(min(x0, x1) - 3).toInt())
      val maxX = min(w - 1, ceil(max(x0, x1) + 3).toInt())
      val minY = max(0, floor(min(y0, y1) - 3).toInt())
      val maxY = min(h - 1, ceil(max(y0, y1) + 3).toInt())
      for (y in minY..maxY)
        for (x in minX..maxX) {
          if (e[y * w + x].toInt() == 0) continue
          val d = (x - x0) * nx + (y - y0) * ny
          if (d < -2 || d > 2) continue
          val t = ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / (len * len)
          if (t < 0.1 || t > 0.9) continue
          px.add(x)
          px.add(y)
          sx += x
          sy += y
          n++
        }
      if (n < max(8.0, len * 0.3)) {
        lines[i] = doubleArrayOf(x0, y0, x1 - x0, y1 - y0)
        continue
      }
      val mx = sx / n
      val my = sy / n
      var cxx = 0.0
      var cxy = 0.0
      var cyy = 0.0
      var k = 0
      while (k < px.size) {
        val dx = px[k] - mx
        val dy = px[k + 1] - my
        cxx += dx * dx
        cxy += dx * dy
        cyy += dy * dy
        k += 2
      }
      // Direction = principal axis of the point cloud.
      val angle = 0.5 * atan2(2 * cxy, cxx - cyy)
      lines[i] = doubleArrayOf(mx, my, cos(angle), sin(angle))
    }
    val out = DoubleArray(8)
    for (i in 0 until 4) {
      val a = lines[(i + 3) % 4]
      val b = lines[i]
      val det = a[2] * b[3] - a[3] * b[2]
      if (abs(det) < 1e-6) {
        out[i * 2] = q[i * 2]
        out[i * 2 + 1] = q[i * 2 + 1]
        continue
      }
      val t = ((b[0] - a[0]) * b[3] - (b[1] - a[1]) * b[2]) / det
      val x = a[0] + a[2] * t
      val y = a[1] + a[3] * t
      // A refined corner far from the original means a bad fit (e.g. text next to the edge).
      if (hypot(x - q[i * 2], y - q[i * 2 + 1]) > max(4.0, min(w, h) * 0.04)) {
        out[i * 2] = q[i * 2]
        out[i * 2 + 1] = q[i * 2 + 1]
      } else {
        out[i * 2] = min(w.toDouble(), max(0.0, x))
        out[i * 2 + 1] = min(h.toDouble(), max(0.0, y))
      }
    }
    return out
  }

  /** Largest bright region (paper on a darker surface), as a mask: Otsu split. */
  private fun brightRegion(g: IntArray): ByteArray {
    val hist = LongArray(256)
    for (v in g) hist[v]++
    var sum = 0.0
    for (v in 0 until 256) sum += v * hist[v].toDouble()
    var wB = 0.0
    var sumB = 0.0
    var best = -1.0
    var split = 128
    for (v in 0 until 256) {
      wB += hist[v]
      if (wB == 0.0) continue
      val wF = g.size - wB
      if (wF == 0.0) break
      sumB += v * hist[v].toDouble()
      val mB = sumB / wB
      val mF = (sum - sumB) / wF
      val between = wB * wF * (mB - mF) * (mB - mF)
      if (between > best) {
        best = between
        split = v
      }
    }
    return ByteArray(g.size) { if (g[it] > split) 1 else 0 }
  }

  /**
   * Finds the page in a grayscale image (row-major `w` x `h`, values 0..255, ideally
   * ~160-320px on the long side). Null when there is no confident page.
   */
  /** Blurred image, gradients and thin edges of one image, shared by the checks below. */
  class Analysis internal constructor(
    internal val g: IntArray,
    internal val gr: Gradients,
    internal val e: ByteArray,
    val w: Int,
    val h: Int,
  )

  fun analyze(gray: IntArray, w: Int, h: Int): Analysis {
    val g = blur3(blur3(gray, w, h), w, h)
    val gr = gradients(g, w, h)
    return Analysis(g, gr, edges(gr, w, h), w, h)
  }

  /**
   * A page outline suggested by someone else (the ML corner model), checked like our own
   * candidates: snapped onto the real edges, then it must look like a sheet and its sides
   * must mostly lie on edges (a little more leniently: it is a second opinion, used only
   * when our own search found nothing). `corners` are normalized TL, TR, BR, BL pairs.
   */
  fun confirm(a: Analysis, corners: DoubleArray): Result? {
    val w = a.w
    val h = a.h
    val gr = a.gr
    val px = DoubleArray(8) { i -> corners[i] * (if (i % 2 == 0) w else h) - 0.5 }
    val q = refineQuad(orderQuad(px), a.e, w, h)
    val score = scoreQuad(q, gr, w, h, minWorst = CONFIRM_MIN_WORST, minSupport = CONFIRM_MIN_SUPPORT)
    if (score <= 0) return null
    return Result(DoubleArray(8) { i -> (q[i] + 0.5) / (if (i % 2 == 0) w else h) }, score)
  }

  /** Leniency for confirming a suggested outline (see [confirm]). */
  var CONFIRM_MIN_WORST = 0.4
  var CONFIRM_MIN_SUPPORT = 0.58

  fun detect(gray: IntArray, w: Int, h: Int): Result? {
    if (w < 32 || h < 32) return null
    return detect(analyze(gray, w, h))
  }

  fun detect(a: Analysis): Result? {
    val w = a.w
    val h = a.h
    if (w < 32 || h < 32) return null
    val g = a.g
    val gr = a.gr
    val e = a.e
    val ed = dilate1(e, w, h)
    val minSpan = min(w, h) * 0.14

    val candidates = ArrayList<DoubleArray>()
    val outlines = componentOutlines(ed, w, h, minSpan) + componentOutlines(brightRegion(g), w, h, minSpan)
    for (o in outlines) {
      val q = bestQuad(simplifyHull(convexHull(o), 14))
      if (q != null) candidates.add(refineQuad(orderQuad(q), e, w, h))
      // A finger or the frame edge hiding a corner chamfers the outline; the 4 longest
      // straight sides, extended, meet where the hidden corner is.
      val sides = longestSidesQuad(simplifyHull(convexHull(o), 10), w, h)
      if (sides != null) candidates.add(refineQuad(orderQuad(sides), e, w, h))
    }

    var best: DoubleArray? = null
    var bestScore = 0.0
    for (q in candidates) {
      val s = scoreQuad(q, gr, w, h)
      if (s > bestScore) {
        bestScore = s
        best = q
      }
    }
    val b = best ?: return null
    val points = DoubleArray(8) { i -> (b[i] + 0.5) / (if (i % 2 == 0) w else h) }
    return Result(points, bestScore)
  }

  /**
   * Grey copy of packed 8-bit pixels (RGBA, BGRA, ARGB, RGB…), box-shrunk so the long side
   * is about `target` px.
   */
  fun grayFromPixels(px: ByteArray, w: Int, h: Int, format: String, target: Int): Triple<IntArray, Int, Int> {
    val step = if (format == "RGB" || format == "BGR") 3 else if (format == "GRAY" || format == "L") 1 else 4
    // Byte offsets of R, G, B within one pixel.
    val (r, g, b) = when (format) {
      "BGRA", "BGRX", "BGR" -> Triple(2, 1, 0)
      "ARGB", "XRGB" -> Triple(1, 2, 3)
      "ABGR", "XBGR" -> Triple(3, 2, 1)
      "GRAY", "L" -> Triple(0, 0, 0)
      else -> Triple(0, 1, 2)
    }
    val shrink = max(1, Math.round(max(w, h).toDouble() / target).toInt())
    val sw = w / shrink
    val sh = h / shrink
    val out = IntArray(sw * sh)
    val area = shrink * shrink
    for (sy in 0 until sh) {
      for (sx in 0 until sw) {
        var acc = 0
        for (dy in 0 until shrink) {
          var j = ((sy * shrink + dy) * w + sx * shrink) * step
          for (dx in 0 until shrink) {
            val rv = px[j + r].toInt() and 0xFF
            val gv = px[j + g].toInt() and 0xFF
            val bv = px[j + b].toInt() and 0xFF
            acc += (rv * 77 + gv * 150 + bv * 29) shr 8
            j += step
          }
        }
        out[sy * sw + sx] = acc / area
      }
    }
    return Triple(out, sw, sh)
  }
}
