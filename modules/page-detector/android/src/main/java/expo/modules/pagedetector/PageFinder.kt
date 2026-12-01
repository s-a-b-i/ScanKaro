package expo.modules.pagedetector

/**
 * The page finder the app uses: our edge search first (corners within a pixel), and when
 * it finds nothing, the ML corner model's guess, snapped onto the real edges and checked
 * ([PageDetector.confirm]). Each one covers the other's weak spot: the edge search misses
 * pages on busy or low-contrast backgrounds; the model is less exact and can be fooled.
 */
object PageFinder {
  /** How sure the model must be that a page is there before its guess is checked. */
  var MIN_MODEL_CONFIDENCE = 0.6

  class Found(val result: PageDetector.Result, val byModel: Boolean)

  fun find(px: ByteArray, width: Int, height: Int, format: String, target: Int, model: CornerModel?): Found? {
    val (gray, w, h) = PageDetector.grayFromPixels(px, width, height, format, target)
    if (w < 32 || h < 32) return null
    val analysis = PageDetector.analyze(gray, w, h)
    PageDetector.detect(analysis)?.let { return Found(it, byModel = false) }
    if (model == null) return null
    val guess = model.guess(px, width, height, format)
    if (guess.confidence < MIN_MODEL_CONFIDENCE) return null
    return PageDetector.confirm(analysis, guess.corners)?.let { Found(it, byModel = true) }
  }
}
