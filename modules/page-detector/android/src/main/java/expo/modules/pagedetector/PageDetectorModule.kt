package expo.modules.pagedetector

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Log
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Native page finder for the camera's live outline and the crop frame: our edge search
 * (PageDetector.kt, the same algorithm as utils/pageDetector.ts), backed by the ML corner
 * model (CornerModel.kt) when the edge search finds nothing. See PageFinder.kt.
 */
class PageDetectorModule : Module() {
  /** Loaded on first use; null if the model can't be loaded (the edge search still works). */
  private var model: CornerModel? = null
  private var modelTried = false

  @Synchronized
  private fun model(): CornerModel? {
    if (!modelTried) {
      modelTried = true
      model = try {
        val bytes = appContext.reactContext!!.assets.open(MODEL_ASSET).use { it.readBytes() }
        CornerModel(bytes)
      } catch (e: Throwable) {
        Log.w("PageDetector", "Corner model unavailable: ${e.message}")
        null
      }
    }
    return model
  }

  override fun definition() = ModuleDefinition {
    Name("PageDetector")

    // Live: packed pixels from a preview snapshot. `pixels` arrives as a ByteArray: Expo
    // copies the JS typed array on the JS thread, so this background work never touches JS
    // memory (reading a Uint8Array off the JS thread crashed Hermes).
    AsyncFunction("detectPixels") { pixels: ByteArray, width: Int, height: Int, format: String, target: Int ->
      toJs(PageFinder.find(pixels, width, height, format, target, model()))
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
      // ARGB ints -> packed bytes, so the photo goes through the same finder as live frames.
      val buf = ByteBuffer.allocate(w * h * 4).order(ByteOrder.BIG_ENDIAN)
      buf.asIntBuffer().put(argb)
      toJs(PageFinder.find(buf.array(), w, h, "ARGB", target, model()))
    }

    OnDestroy {
      model?.close()
    }
  }

  private fun toJs(found: PageFinder.Found?): Map<String, Any>? = found?.let {
    mapOf("points" to it.result.points.toList(), "score" to it.result.score, "byModel" to it.byModel)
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

  companion object {
    const val MODEL_ASSET = "doccornernet_lean.ort"
  }
}
