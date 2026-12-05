package com.bytegens.ScanKaro

import android.content.Context
import android.content.res.Configuration
import kotlin.math.min

/**
 * Keeps every screen laid out as designed on any phone.
 *
 * Some phones (Redmi / Xiaomi in particular) ship with a large default font size, and many people
 * also raise "Display size". Both scale the whole app: text then wraps or is cut off, and buttons
 * and the camera frame no longer fit. Here the font scale is capped and the display size is
 * limited so the screen is always at least [MIN_WIDTH_DP] wide, the narrowest width the layouts
 * are made for. A smaller font or display size is kept as it is.
 */
object ScreenFit {
  private const val MAX_FONT_SCALE = 1.1f
  private const val MIN_WIDTH_DP = 360

  /** The settings to apply on top of the system's, or null when nothing needs changing. */
  fun override(base: Context): Configuration? {
    val config = base.resources.configuration
    val metrics = base.resources.displayMetrics
    val out = Configuration()
    var changed = false

    if (config.fontScale > MAX_FONT_SCALE) {
      out.fontScale = MAX_FONT_SCALE
      changed = true
    }
    val shortSidePx = min(metrics.widthPixels, metrics.heightPixels)
    if (shortSidePx > 0 && config.densityDpi > 0) {
      val maxDpi = shortSidePx * 160 / MIN_WIDTH_DP
      if (config.densityDpi > maxDpi) {
        out.densityDpi = maxDpi
        changed = true
      }
    }
    return if (changed) out else null
  }

  /** A context with the override applied (for the Application, which cannot take an override). */
  fun wrap(base: Context): Context {
    val o = override(base) ?: return base
    val merged = Configuration(base.resources.configuration)
    if (o.fontScale != 0f) merged.fontScale = o.fontScale
    if (o.densityDpi != Configuration.DENSITY_DPI_UNDEFINED) merged.densityDpi = o.densityDpi
    return base.createConfigurationContext(merged)
  }
}
