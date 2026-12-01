package expo.modules.pagedetector

import java.io.File
import kotlin.math.hypot
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PageDetectorTest {
  /** A light page (tilted quad) on a darker, slightly noisy surface. */
  private fun scene(w: Int, h: Int, quad: DoubleArray?, bg: Int = 70, page: Int = 235): IntArray {
    var seed = 7L
    fun rnd(): Int {
      seed = (seed * 16807) % 2147483647
      return (seed % 9).toInt() - 4
    }
    fun inside(x: Double, y: Double): Boolean {
      if (quad == null) return false
      var sign = 0
      for (i in 0 until 4) {
        val j = (i + 1) % 4
        val c = (quad[j * 2] - quad[i * 2]) * (y - quad[i * 2 + 1]) - (quad[j * 2 + 1] - quad[i * 2 + 1]) * (x - quad[i * 2])
        val s = if (c > 0) 1 else -1
        if (sign == 0) sign = s else if (s != sign) return false
      }
      return true
    }
    return IntArray(w * h) { i ->
      val x = i % w + 0.5
      val y = i / w + 0.5
      ((if (inside(x, y)) page else bg) + rnd()).coerceIn(0, 255)
    }
  }

  @Test
  fun findsTiltedPage() {
    val w = 240
    val h = 320
    val quad = doubleArrayOf(40.0, 50.0, 200.0, 40.0, 215.0, 280.0, 30.0, 270.0)
    val found = PageDetector.detect(scene(w, h, quad), w, h)
    assertNotNull(found)
    for (i in 0 until 4) {
      val err = hypot(found!!.points[i * 2] * w - quad[i * 2], found.points[i * 2 + 1] * h - quad[i * 2 + 1])
      assertTrue("corner $i off by $err px", err < 3)
    }
  }

  @Test
  fun noPageOnPlainSurface() {
    assertNull(PageDetector.detect(scene(240, 320, null), 240, 320))
  }

  @Test
  fun grayFromPixelsReadsChannelOrderAndShrinks() {
    // 4x2 RGBA, pure red: grey = 255 * 77 >> 8 = 76. Shrunk to 2x1.
    val px = ByteArray(4 * 2 * 4) { if (it % 4 == 0 || it % 4 == 3) 255.toByte() else 0 }
    val (g, w, h) = PageDetector.grayFromPixels(px, 4, 2, "RGBA", 2)
    assertEquals(2, w)
    assertEquals(1, h)
    assertEquals(76, g[0])
    // Same bytes read as BGRA: the 255 is blue -> 255 * 29 >> 8 = 28.
    assertEquals(28, PageDetector.grayFromPixels(px, 4, 2, "BGRA", 4).first[0])
  }

  /** The model loads, reads a page-free image as "no page", and keeps corners in 0..1. */
  @Test
  fun cornerModelRuns() {
    val bytes = File("src/main/assets/doccornernet_lean.ort").readBytes()
    CornerModel(bytes).use { m ->
      val w = 240
      val h = 320
      val g = scene(w, h, doubleArrayOf(40.0, 50.0, 200.0, 40.0, 215.0, 280.0, 30.0, 270.0))
      val px = ByteArray(w * h * 3) { g[it / 3].toByte() }
      val guess = m.guess(px, w, h, "RGB")
      assertTrue("confidence ${guess.confidence}", guess.confidence > 0.5)
      assertTrue(guess.corners.all { it in -0.05..1.05 })
      val plain = scene(w, h, null)
      val none = m.guess(ByteArray(w * h * 3) { plain[it / 3].toByte() }, w, h, "RGB")
      assertTrue("plain surface confidence ${none.confidence}", none.confidence < 0.6)
    }
  }

  /**
   * Optional: PAGE_DETECTOR_RGB=<dir of name.WxH.rgb files> runs the app's finder (edge
   * search, then the model) on each and writes finder.json there.
   */
  @Test
  fun dumpFinderFixtures() {
    val dir = System.getenv("PAGE_DETECTOR_RGB") ?: return
    val model = CornerModel(File("src/main/assets/doccornernet_lean.ort").readBytes())
    val out = StringBuilder("{")
    File(dir).listFiles { f -> f.name.endsWith(".rgb") }!!.sortedBy { it.name }.forEach { f ->
      val (name, ws, hs) = Regex("^(.*)\\.(\\d+)x(\\d+)\\.rgb$").find(f.name)!!.destructured
      val px = f.readBytes()
      val w = ws.toInt()
      val h = hs.toInt()
      val guess = model.guess(px, w, h, "RGB")
      val found = PageFinder.find(px, w, h, "RGB", 320, model)
      if (out.length > 1) out.append(',')
      out.append("\"$name\":{\"model\":${guess.confidence},\"found\":")
      if (found == null) out.append("null") else out.append("{\"points\":[${found.result.points.joinToString(",")}],\"byModel\":${found.byModel}}")
      out.append('}')
    }
    model.close()
    File(dir, "finder.json").writeText(out.append('}').toString())
  }

  /**
   * Optional: PAGE_DETECTOR_FIXTURES=<dir of name.WxH.gray files> writes native.json there,
   * for comparing against the JS detector on the same images.
   */
  @Test
  fun dumpFixtures() {
    val dir = System.getenv("PAGE_DETECTOR_FIXTURES") ?: return
    val out = StringBuilder("{")
    File(dir).listFiles { f -> f.name.endsWith(".gray") }!!.sortedBy { it.name }.forEach { f ->
      val m = Regex("^(.*)\\.(\\d+)x(\\d+)\\.gray$").find(f.name)!!
      val (name, ws, hs) = m.destructured
      val bytes = f.readBytes()
      val gray = IntArray(bytes.size) { bytes[it].toInt() and 0xFF }
      // Warm up first, so the time is the steady per-frame cost.
      repeat(15) { PageDetector.detect(gray, ws.toInt(), hs.toInt()) }
      val t0 = System.nanoTime()
      val r = PageDetector.detect(gray, ws.toInt(), hs.toInt())
      val ms = (System.nanoTime() - t0) / 1e6
      if (out.length > 1) out.append(',')
      out.append("\"$name\":")
      if (r == null) out.append("null") else out.append("{\"points\":[${r.points.joinToString(",")}],\"score\":${r.score},\"ms\":$ms}")
    }
    File(dir, "native.json").writeText(out.append('}').toString())
  }
}
