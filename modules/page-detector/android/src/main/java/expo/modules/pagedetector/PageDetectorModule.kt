package expo.modules.pagedetector

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.typedarray.Uint8Array
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Native page finder for the camera's live outline and the crop frame. Same algorithm as
 * utils/pageDetector.ts (see PageDetector.kt), many times faster than running it in JS.
 */
class PageDetectorModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PageDetector")

    // Live: packed pixels from a preview snapshot. Runs on the calling (JS) thread; ~2-6 ms.
    Function("detectPixels") { pixels: Uint8Array, width: Int, height: Int, format: String, target: Int ->
      val bytes = ByteArray(pixels.byteLength)
      pixels.read(bytes, 0, bytes.size)
      val (gray, w, h) = PageDetector.grayFromPixels(bytes, width, height, format, target)
      toJs(PageDetector.detect(gray, w, h))
    }

    // Still: a photo file. Corners are normalized (0..1) to the decoded image.
    AsyncFunction("detectFile") { uri: String, target: Int ->
      // Unreadable file: an error, so the caller tries its JS fallback instead of "no page".
      val bitmap = decodeSmall(uri, target)
        ?: throw CodedException("ERR_DECODE", "Could not read the photo.", null)
      val w = bitmap.width
      val h = bitmap.height
      val argb = IntArray(w * h)
      bitmap.getPixels(argb, 0, w, 0, 0, w, h)
      bitmap.recycle()
      val gray = IntArray(w * h) { i ->
        val c = argb[i]
        (((c shr 16) and 0xFF) * 77 + ((c shr 8) and 0xFF) * 150 + (c and 0xFF) * 29) shr 8
      }
      toJs(PageDetector.detect(gray, w, h))
    }
  }

  private fun toJs(found: PageDetector.Result?): Map<String, Any>? = found?.let {
    mapOf("points" to it.points.toList(), "score" to it.score)
  }

  /** Decodes the photo with its long side about `target` px (no EXIF rotation: app photos are written upright). */
  private fun decodeSmall(uri: String, target: Int): Bitmap? {
    val path = Uri.parse(uri).path ?: uri
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(path, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    var sample = 1
    while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= target * 2) sample *= 2
    val decoded = BitmapFactory.decodeFile(path, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
    val scale = target.toDouble() / max(decoded.width, decoded.height)
    if (scale >= 1) return decoded
    val small = Bitmap.createScaledBitmap(
      decoded,
      max(1, (decoded.width * scale).roundToInt()),
      max(1, (decoded.height * scale).roundToInt()),
      true,
    )
    if (small != decoded) decoded.recycle()
    return small
  }
}
