package expo.modules.pagedetector

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import java.nio.FloatBuffer
import kotlin.math.exp

/**
 * The page-corner neural network (DocCornerNet LEAN, MIT, from the scanic-ml package /
 * mapo80/DocCornerNet-CoordClass): a 224x224 RGB image in, the four corners (TL, TR, BR,
 * BL, normalized) and how sure it is that a page is there out. About 2 MB, a few ms.
 *
 * It finds pages our edge search misses (busy backgrounds, low contrast), but its corners
 * are a few pixels off and it can be fooled, so its answer is only a suggestion that
 * [PageDetector.confirm] snaps onto the real edges and checks.
 */
class CornerModel(modelBytes: ByteArray) : AutoCloseable {
  private val env = OrtEnvironment.getEnvironment()
  private val session: OrtSession = env.createSession(
    modelBytes,
    OrtSession.SessionOptions().apply {
      setIntraOpNumThreads(2)
    },
  )
  private val inputName = session.inputNames.first()

  class Guess(val corners: DoubleArray, val confidence: Double)

  /** Corners in the image the pixels came from (the model sees it squeezed to 224x224). */
  fun guess(px: ByteArray, width: Int, height: Int, format: String): Guess {
    val input = toInput(px, width, height, format)
    OnnxTensor.createTensor(env, FloatBuffer.wrap(input), longArrayOf(1, SIZE.toLong(), SIZE.toLong(), 3)).use { tensor ->
      session.run(mapOf(inputName to tensor)).use { out ->
        @Suppress("UNCHECKED_CAST")
        val coords = (out.get("coords").get().value as Array<FloatArray>)[0]
        @Suppress("UNCHECKED_CAST")
        val logit = (out.get("score_logit").get().value as Array<FloatArray>)[0][0]
        return Guess(DoubleArray(8) { coords[it].toDouble() }, 1 / (1 + exp(-logit.toDouble())))
      }
    }
  }

  override fun close() {
    session.close()
  }

  companion object {
    const val SIZE = 224
    private val MEAN = floatArrayOf(0.485f, 0.456f, 0.406f)
    private val STD = floatArrayOf(0.229f, 0.224f, 0.225f)

    /**
     * Packed 8-bit pixels -> 224x224 RGB floats (NHWC), ImageNet-normalized, by averaging
     * each source block (the image is stretched to the square, as the model was trained).
     */
    fun toInput(px: ByteArray, width: Int, height: Int, format: String): FloatArray {
      val step = when (format) {
        "RGB", "BGR" -> 3
        else -> 4
      }
      val (ro, go, bo) = when (format) {
        "BGRA", "BGRX", "BGR" -> Triple(2, 1, 0)
        "ARGB", "XRGB" -> Triple(1, 2, 3)
        "ABGR", "XBGR" -> Triple(3, 2, 1)
        else -> Triple(0, 1, 2)
      }
      val out = FloatArray(SIZE * SIZE * 3)
      for (oy in 0 until SIZE) {
        val y0 = oy * height / SIZE
        val y1 = maxOf(y0 + 1, (oy + 1) * height / SIZE)
        for (ox in 0 until SIZE) {
          val x0 = ox * width / SIZE
          val x1 = maxOf(x0 + 1, (ox + 1) * width / SIZE)
          var r = 0
          var g = 0
          var b = 0
          var n = 0
          for (y in y0 until y1) {
            var j = (y * width + x0) * step
            for (x in x0 until x1) {
              r += px[j + ro].toInt() and 0xFF
              g += px[j + go].toInt() and 0xFF
              b += px[j + bo].toInt() and 0xFF
              n++
              j += step
            }
          }
          val k = (oy * SIZE + ox) * 3
          out[k] = (r / (255f * n) - MEAN[0]) / STD[0]
          out[k + 1] = (g / (255f * n) - MEAN[1]) / STD[1]
          out[k + 2] = (b / (255f * n) - MEAN[2]) / STD[2]
        }
      }
      return out
    }
  }
}
