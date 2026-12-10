package expo.modules.mediatools

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.provider.OpenableColumns
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.ChannelMixingAudioProcessor
import androidx.media3.common.audio.ChannelMixingMatrix
import androidx.media3.common.audio.SonicAudioProcessor
import androidx.media3.common.audio.SpeedChangingAudioProcessor
import androidx.media3.common.audio.SpeedProvider
import androidx.media3.common.audio.ToInt16PcmAudioProcessor
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.effect.ScaleAndRotateTransformation
import androidx.media3.effect.SpeedChangeEffect
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class TransformOptions : Record {
  @Field val jobId: String = ""
  @Field val input: String = ""
  @Field val output: String = ""
  @Field val startMs: Double? = null
  @Field val endMs: Double? = null
  @Field val removeAudio: Boolean = false
  @Field val mute: Boolean = false
  @Field val audioOnly: Boolean = false
  @Field val rotateDegrees: Int = 0
  @Field val speed: Double = 1.0
  @Field val targetHeight: Int = 0
  @Field val videoBitrate: Int = 0
}

class MergeOptions : Record {
  @Field val jobId: String = ""
  @Field val inputs: List<String> = emptyList()
  @Field val output: String = ""
  @Field val audioOnly: Boolean = false
  /** Longest side of the joined video (0 = the first video's size, at most 1920). */
  @Field val maxSize: Int = 0
}

class Range : Record {
  @Field val startMs: Double = 0.0
  @Field val endMs: Double = 0.0
}

class CutOptions : Record {
  @Field val jobId: String = ""
  @Field val input: String = ""
  @Field val output: String = ""
  @Field val keepRanges: List<Range> = emptyList()
  @Field val audioOnly: Boolean = false
}

class ThumbnailOptions : Record {
  @Field val jobId: String = ""
  @Field val input: String = ""
  @Field val output: String = ""
  @Field val timeMs: Double = 0.0
  @Field val maxSize: Int = 0
}

class GifOptions : Record {
  @Field val jobId: String = ""
  @Field val input: String = ""
  @Field val output: String = ""
  @Field val startMs: Double = 0.0
  @Field val endMs: Double = 0.0
  @Field val fps: Int = 10
  @Field val width: Int = 320
}

private class CancelledException : CodedException("ERR_CANCELLED", "cancelled", null)

private class ToolException(message: String, cause: Throwable? = null) : CodedException("ERR_MEDIA_TOOLS", message, cause)

/** What a source holds (from MediaExtractor; cheap). */
private data class Probe(
  val hasVideo: Boolean,
  val hasAudio: Boolean,
  val width: Int,
  val height: Int,
  val rotation: Int,
  val durationMs: Long,
) {
  val displayWidth get() = if (rotation % 180 != 0) height else width
  val displayHeight get() = if (rotation % 180 != 0) width else height
}

private class Job(val id: String, val output: File, val promise: Promise) {
  val cancelled = AtomicBoolean(false)
  val settled = AtomicBoolean(false)
  /** Only touched on the transformer thread. */
  var transformer: Transformer? = null
}

private class ConstantSpeed(private val speed: Float) : SpeedProvider {
  override fun getSpeed(timeUs: Long) = speed
  override fun getNextSpeedChangeTimeUs(timeUs: Long) = C.TIME_UNSET
}

/**
 * Video and audio editing on the device, with AndroidX Media3 Transformer (hardware codecs),
 * plus frames (thumbnail, GIF) with MediaMetadataRetriever.
 *
 * Every long call takes a job id: progress (0..1) arrives as `onProgress` events with that id,
 * and `cancel(jobId)` stops the work, deletes the partial output and rejects with ERR_CANCELLED.
 * Transformer must be built, started, polled and cancelled on one Looper thread: all of that
 * happens on [transformerThread].
 */
@OptIn(UnstableApi::class)
class MediaToolsModule : Module() {
  private val jobs = ConcurrentHashMap<String, Job>()
  private val workers = Executors.newCachedThreadPool()
  private val threadLazy = lazy { HandlerThread("MediaTools").apply { start() } }
  private val transformerThread by threadLazy
  private val handler by lazy { Handler(transformerThread.looper) }

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("MediaTools")
    Events("onProgress")

    AsyncFunction("getInfo") { uri: String -> info(uri) }

    AsyncFunction("transform") { o: TransformOptions, promise: Promise ->
      val job = newJob(o.jobId, o.output, promise)
      guarded(job) { transform(job, o) }
    }

    AsyncFunction("merge") { o: MergeOptions, promise: Promise ->
      val job = newJob(o.jobId, o.output, promise)
      guarded(job) { merge(job, o) }
    }

    AsyncFunction("cut") { o: CutOptions, promise: Promise ->
      val job = newJob(o.jobId, o.output, promise)
      guarded(job) { cut(job, o) }
    }

    AsyncFunction("thumbnail") { o: ThumbnailOptions, promise: Promise ->
      val job = newJob(o.jobId, o.output, promise)
      workers.execute { guarded(job) { thumbnail(job, o) } }
    }

    AsyncFunction("toGif") { o: GifOptions, promise: Promise ->
      val job = newJob(o.jobId, o.output, promise)
      workers.execute { guarded(job) { gif(job, o) } }
    }

    // Synchronous, so it is never queued behind a long async call.
    Function("cancel") { jobId: String ->
      val job = jobs[jobId] ?: return@Function false
      job.cancelled.set(true)
      handler.post {
        job.transformer?.let {
          try {
            it.cancel()
          } catch (_: Exception) {
          }
        }
        job.transformer = null
        job.output.delete()
      }
      fail(job, CancelledException())
      true
    }

    OnDestroy {
      val running = jobs.values.toList()
      jobs.clear()
      for (job in running) job.cancelled.set(true)
      if (threadLazy.isInitialized()) {
        handler.post {
          for (job in running) {
            try {
              job.transformer?.cancel()
            } catch (_: Exception) {
            }
            job.output.delete()
          }
        }
        transformerThread.quitSafely()
      }
      workers.shutdownNow()
    }
  }

  // ---- Jobs -----------------------------------------------------------------------------

  private fun newJob(id: String, output: String, promise: Promise): Job {
    val file = fileOf(output)
    file.parentFile?.mkdirs()
    if (file.exists()) file.delete()
    val job = Job(id.ifEmpty { "job-${System.nanoTime()}" }, file, promise)
    jobs[job.id] = job
    return job
  }

  private inline fun guarded(job: Job, block: () -> Unit) {
    try {
      block()
    } catch (e: CodedException) {
      fail(job, e)
    } catch (e: Throwable) {
      fail(job, ToolException(e.message ?: "Could not process this file.", e))
    }
  }

  private fun finish(job: Job, result: Map<String, Any?>) {
    if (!job.settled.compareAndSet(false, true)) return
    jobs.remove(job.id)
    job.promise.resolve(result)
  }

  private fun fail(job: Job, error: CodedException) {
    if (!job.settled.compareAndSet(false, true)) return
    jobs.remove(job.id)
    job.output.delete()
    job.promise.reject(error)
  }

  private fun progress(job: Job, value: Float) {
    if (job.settled.get()) return
    try {
      sendEvent("onProgress", mapOf("jobId" to job.id, "progress" to value.coerceIn(0f, 1f).toDouble()))
    } catch (_: Exception) {
      // The JS side is gone; the job finishes anyway.
    }
  }

  private fun resultOf(job: Job, extra: Map<String, Any?> = emptyMap()): Map<String, Any?> =
    mapOf("uri" to Uri.fromFile(job.output).toString(), "size" to job.output.length().toDouble()) + extra

  // ---- Transformer ----------------------------------------------------------------------

  private fun export(job: Job, composition: Composition, audioOnly: Boolean, videoBitrate: Int, notes: List<String>) {
    handler.post {
      if (job.cancelled.get() || job.settled.get()) return@post
      try {
        val builder = Transformer.Builder(context)
          .setLooper(transformerThread.looper)
          .setAudioMimeType(MimeTypes.AUDIO_AAC)
        if (!audioOnly) builder.setVideoMimeType(MimeTypes.VIDEO_H264)
        if (videoBitrate > 0) {
          builder.setEncoderFactory(
            DefaultEncoderFactory.Builder(context)
              .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(videoBitrate).build())
              .setEnableFallback(true)
              .build(),
          )
        }
        builder.addListener(object : Transformer.Listener {
          override fun onCompleted(composition: Composition, exportResult: ExportResult) {
            job.transformer = null
            if (job.cancelled.get()) {
              job.output.delete()
              return
            }
            progress(job, 1f)
            finish(
              job,
              resultOf(
                job,
                mapOf(
                  "durationMs" to exportResult.approximateDurationMs.toDouble(),
                  "width" to exportResult.width,
                  "height" to exportResult.height,
                  "notes" to notes,
                ),
              ),
            )
          }

          override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
            job.transformer = null
            fail(job, ToolException(describe(exportException), exportException))
          }
        })
        val transformer = builder.build()
        job.transformer = transformer
        transformer.start(composition, job.output.absolutePath)
        poll(job)
      } catch (e: Throwable) {
        job.transformer = null
        fail(job, ToolException(e.message ?: "Could not start processing.", e))
      }
    }
  }

  private fun poll(job: Job) {
    val holder = ProgressHolder()
    val tick = object : Runnable {
      override fun run() {
        val t = job.transformer ?: return
        if (job.settled.get()) return
        if (t.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) progress(job, holder.progress / 100f)
        handler.postDelayed(this, 300)
      }
    }
    handler.postDelayed(tick, 300)
  }

  private fun describe(e: ExportException): String {
    val code = e.errorCode
    return when {
      code == ExportException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED ->
        "This phone cannot read this file's format."
      code == ExportException.ERROR_CODE_ENCODING_FORMAT_UNSUPPORTED ->
        "This phone cannot write video at this size. Try a smaller resolution."
      code in 2000..2999 -> "Could not read or write the file (${e.errorCodeName})."
      code in 3000..3999 -> "This phone could not decode this file (${e.errorCodeName})."
      code in 4000..4999 -> "This phone's encoder failed (${e.errorCodeName}). Try a smaller resolution."
      code in 5000..5999 -> "Could not process the video frames (${e.errorCodeName})."
      code in 6000..6999 -> "Could not process the sound (${e.errorCodeName})."
      code in 7000..7999 -> "Could not write the output file (${e.errorCodeName})."
      else -> e.message ?: "Could not process this file (${e.errorCodeName})."
    }
  }

  private fun mediaItem(uri: String, startMs: Long? = null, endMs: Long? = null): MediaItem {
    val builder = MediaItem.Builder().setUri(uriOf(uri))
    if ((startMs != null && startMs > 0) || endMs != null) {
      builder.setClippingConfiguration(
        MediaItem.ClippingConfiguration.Builder()
          .setStartPositionMs(max(0L, startMs ?: 0L))
          .setEndPositionMs(endMs ?: C.TIME_END_OF_SOURCE)
          .build(),
      )
    }
    return builder.build()
  }

  private fun sequence(items: List<EditedMediaItem>, audio: Boolean, video: Boolean): EditedMediaItemSequence {
    val types = mutableSetOf<Int>()
    if (audio) types.add(C.TRACK_TYPE_AUDIO)
    if (video) types.add(C.TRACK_TYPE_VIDEO)
    return EditedMediaItemSequence.Builder(types).addItems(items).build()
  }

  /** Undoes the pitch change of a speed change by `speed` (same length). */
  private fun pitchBack(speed: Float) = SonicAudioProcessor().apply {
    setSpeed(1f)
    setPitch(1f / speed)
  }

  /** Audio processors that make every item 16-bit stereo 44.1 kHz, so items can follow each other. */
  private fun uniformAudio(): List<AudioProcessor> {
    val mixer = ChannelMixingAudioProcessor()
    mixer.putChannelMixingMatrix(ChannelMixingMatrix.createForConstantGain(1, 2))
    mixer.putChannelMixingMatrix(ChannelMixingMatrix.createForConstantGain(2, 2))
    val sonic = SonicAudioProcessor()
    sonic.setOutputSampleRateHz(44100)
    return listOf(ToInt16PcmAudioProcessor(), mixer, sonic)
  }

  private fun transform(job: Job, o: TransformOptions) {
    val p = probe(o.input)
    val audioOnly = o.audioOnly || !p.hasVideo
    val removeAudio = !audioOnly && (o.removeAudio || o.mute)
    if (audioOnly && !p.hasAudio) throw ToolException("This file has no sound to keep.")
    if (!p.hasVideo && !p.hasAudio) throw ToolException("This file has no video or sound this phone can read.")
    val keepAudio = p.hasAudio && !removeAudio

    val start = o.startMs?.toLong()
    var end = o.endMs?.toLong()
    if (end != null && p.durationMs > 0 && end >= p.durationMs) end = null
    if (start != null && end != null && end - start < 100) throw ToolException("The part to keep is too short.")

    val audioEffects = mutableListOf<AudioProcessor>()
    val videoEffects = mutableListOf<Effect>()
    val notes = mutableListOf<String>()
    val speed = o.speed.coerceIn(0.25, 4.0).toFloat()
    // With sound, Transformer links the sound's speed change to the video timestamps itself
    // (setSpeed). Media3's speed processor resamples, so the pitch moves with the speed
    // (2x sounds an octave up); a Sonic stage after it shifts the pitch back to normal
    // without changing the length. Without sound, only the frame times change.
    var itemSpeed: SpeedProvider? = null
    if (abs(speed - 1f) > 0.001f) {
      when {
        audioOnly -> {
          audioEffects.add(SpeedChangingAudioProcessor(ConstantSpeed(speed)))
          audioEffects.add(pitchBack(speed))
        }
        !keepAudio -> videoEffects.add(SpeedChangeEffect(speed))
        else -> {
          itemSpeed = ConstantSpeed(speed)
          audioEffects.add(pitchBack(speed))
        }
      }
    }
    if (!audioOnly) {
      val rotate = ((o.rotateDegrees % 360) + 360) % 360
      if (rotate != 0) {
        // Media3 rotates counter-clockwise; the option is clockwise.
        videoEffects.add(ScaleAndRotateTransformation.Builder().setRotationDegrees((360 - rotate).toFloat()).build())
      }
      if (o.targetHeight > 0) {
        // "720" means 720p whichever way the video is turned: the short side.
        videoEffects.add(Presentation.createForShortSide(o.targetHeight / 2 * 2))
      }
    }

    val edited = EditedMediaItem.Builder(mediaItem(o.input, start, end))
      .setRemoveAudio(!keepAudio)
      .setRemoveVideo(audioOnly)
      .setEffects(Effects(audioEffects, videoEffects))
      .apply { itemSpeed?.let { setSpeed(it) } }
      .build()
    val seq = sequence(listOf(edited), audio = keepAudio, video = !audioOnly)
    export(job, Composition.Builder(seq).build(), audioOnly, if (audioOnly) 0 else max(0, o.videoBitrate), notes)
  }

  private fun cut(job: Job, o: CutOptions) {
    val p = probe(o.input)
    val audioOnly = o.audioOnly || !p.hasVideo
    if (audioOnly && !p.hasAudio) throw ToolException("This file has no sound.")
    val ranges = o.keepRanges.filter { it.endMs - it.startMs >= 100 }
    if (ranges.isEmpty()) throw ToolException("Nothing would be left. Keep a longer part.")
    val items = ranges.map { r ->
      val end = r.endMs.toLong().takeIf { p.durationMs <= 0 || it < p.durationMs }
      EditedMediaItem.Builder(mediaItem(o.input, r.startMs.toLong(), end))
        .setRemoveVideo(audioOnly)
        .setRemoveAudio(!p.hasAudio)
        .build()
    }
    val seq = sequence(items, audio = p.hasAudio, video = !audioOnly)
    export(job, Composition.Builder(seq).build(), audioOnly, 0, emptyList())
  }

  private fun merge(job: Job, o: MergeOptions) {
    if (o.inputs.size < 2) throw ToolException("Pick at least two files to join.")
    val probes = o.inputs.map { probe(it) }
    val audioOnly = o.audioOnly || probes.none { it.hasVideo }
    if (audioOnly && probes.any { !it.hasAudio }) throw ToolException("One of the files has no sound.")
    if (!audioOnly && probes.any { !it.hasVideo }) throw ToolException("One of the files is not a video. Join videos with videos.")
    val anyAudio = probes.any { it.hasAudio }

    var effects: List<Effect> = emptyList()
    val notes = mutableListOf<String>()
    if (!audioOnly) {
      // Every clip is fitted (letterboxed) into the first clip's frame.
      val first = probes.first()
      var w = first.displayWidth.toDouble()
      var h = first.displayHeight.toDouble()
      val limit = if (o.maxSize > 0) o.maxSize else 1920
      val scale = min(1.0, limit / max(w, h))
      w *= scale
      h *= scale
      val outW = max(2, (w / 2).roundToInt() * 2)
      val outH = max(2, (h / 2).roundToInt() * 2)
      effects = listOf(Presentation.createForWidthAndHeight(outW, outH, Presentation.LAYOUT_SCALE_TO_FIT))
      if (probes.any { it.displayWidth * outH != it.displayHeight * outW }) {
        notes.add("Clips with a different shape got black bars to fit ${outW}x$outH.")
      }
      if (anyAudio && probes.any { !it.hasAudio }) notes.add("Clips without sound are silent in the joined video.")
    }
    val items = o.inputs.mapIndexed { i, uri ->
      EditedMediaItem.Builder(mediaItem(uri))
        // A clip without sound gets silence (the sequence declares an audio track).
        .setRemoveVideo(audioOnly)
        .setEffects(Effects(if (probes[i].hasAudio) uniformAudio() else emptyList(), effects))
        .build()
    }
    val seq = sequence(items, audio = anyAudio, video = !audioOnly)
    export(job, Composition.Builder(seq).build(), audioOnly, 0, notes)
  }

  // ---- Frames ---------------------------------------------------------------------------

  private fun retriever(uri: String): MediaMetadataRetriever {
    val mmr = MediaMetadataRetriever()
    try {
      val u = uriOf(uri)
      if (u.scheme == "file") mmr.setDataSource(u.path) else mmr.setDataSource(context, u)
    } catch (e: Exception) {
      mmr.release()
      throw ToolException("Could not open this file.", e)
    }
    return mmr
  }

  /** A frame near `timeUs`, fitting inside `maxW x maxH` (0 = full size). */
  private fun frameAt(mmr: MediaMetadataRetriever, timeUs: Long, maxW: Int, maxH: Int, exact: Boolean): Bitmap? {
    val option = if (exact) MediaMetadataRetriever.OPTION_CLOSEST else MediaMetadataRetriever.OPTION_CLOSEST_SYNC
    if (maxW > 0 && maxH > 0 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      mmr.getScaledFrameAtTime(timeUs, option, maxW, maxH)?.let { return it }
    }
    val full = mmr.getFrameAtTime(timeUs, option) ?: return null
    if (maxW <= 0 || maxH <= 0 || (full.width <= maxW && full.height <= maxH)) return full
    val s = min(maxW.toFloat() / full.width, maxH.toFloat() / full.height)
    val scaled = Bitmap.createScaledBitmap(full, max(1, (full.width * s).roundToInt()), max(1, (full.height * s).roundToInt()), true)
    if (scaled !== full) full.recycle()
    return scaled
  }

  private fun thumbnail(job: Job, o: ThumbnailOptions) {
    val mmr = retriever(o.input)
    try {
      val size = if (o.maxSize > 0) o.maxSize else 0
      val bmp = frameAt(mmr, (max(0.0, o.timeMs) * 1000).toLong(), size, size, true)
        ?: frameAt(mmr, (max(0.0, o.timeMs) * 1000).toLong(), size, size, false)
        ?: throw ToolException("Could not read a frame at this time.")
      if (job.cancelled.get()) return
      FileOutputStream(job.output).use { bmp.compress(Bitmap.CompressFormat.JPEG, 92, it) }
      val w = bmp.width
      val h = bmp.height
      bmp.recycle()
      finish(job, resultOf(job, mapOf("width" to w, "height" to h)))
    } finally {
      mmr.release()
    }
  }

  private fun gif(job: Job, o: GifOptions) {
    val startMs = max(0.0, o.startMs).toLong()
    val durationMs = min(MAX_GIF_MS, (o.endMs - o.startMs).toLong())
    if (durationMs < 200) throw ToolException("Pick at least a fifth of a second for the GIF.")
    val fps = o.fps.coerceIn(1, MAX_GIF_FPS)
    val maxSide = o.width.coerceIn(64, MAX_GIF_SIDE)
    val count = max(1, (durationMs * fps / 1000).toInt())
    val delayMs = 1000 / fps

    val mmr = retriever(o.input)
    var encoder: GifEncoder? = null
    try {
      var gw = 0
      var gh = 0
      var pixels = IntArray(0)
      var last: Bitmap? = null
      for (i in 0 until count) {
        if (job.cancelled.get()) {
          encoder?.close()
          job.output.delete()
          return
        }
        val tUs = (startMs + i * 1000L / fps) * 1000
        val frame = frameAt(mmr, tUs, maxSide, maxSide, true) ?: last?.let { Bitmap.createBitmap(it) } ?: continue
        if (encoder == null) {
          // The first frame fixes the GIF's size: fitted inside maxSide x maxSide.
          val s = min(1f, min(maxSide.toFloat() / frame.width, maxSide.toFloat() / frame.height))
          gw = max(1, (frame.width * s).roundToInt())
          gh = max(1, (frame.height * s).roundToInt())
          pixels = IntArray(gw * gh)
          encoder = GifEncoder(job.output, gw, gh, delayMs)
        }
        val sized = if (frame.width == gw && frame.height == gh) frame else Bitmap.createScaledBitmap(frame, gw, gh, true)
        sized.getPixels(pixels, 0, gw, 0, 0, gw, gh)
        encoder.addFrame(pixels)
        if (sized !== frame) sized.recycle()
        last?.recycle()
        last = frame
        progress(job, (i + 1f) / count)
      }
      last?.recycle()
      if (encoder == null) throw ToolException("Could not read frames from this video.")
      encoder.close()
      encoder = null
      finish(job, resultOf(job, mapOf("width" to gw, "height" to gh, "frames" to count, "durationMs" to durationMs.toDouble())))
    } finally {
      try {
        encoder?.close()
      } catch (_: Exception) {
      }
      mmr.release()
    }
  }

  // ---- Info -----------------------------------------------------------------------------

  private fun probe(uri: String): Probe {
    val ex = MediaExtractor()
    try {
      ex.setDataSource(context, uriOf(uri), null)
    } catch (e: Exception) {
      ex.release()
      throw ToolException("Could not open this file. It may be damaged or in a format this phone cannot read.", e)
    }
    try {
      var hasVideo = false
      var hasAudio = false
      var w = 0
      var h = 0
      var rotation = 0
      var dur = 0L
      for (i in 0 until ex.trackCount) {
        val f = ex.getTrackFormat(i)
        val mime = f.getString(MediaFormat.KEY_MIME) ?: continue
        if (f.containsKey(MediaFormat.KEY_DURATION)) dur = max(dur, f.getLong(MediaFormat.KEY_DURATION) / 1000)
        if (mime.startsWith("video/") && !hasVideo) {
          hasVideo = true
          w = f.intOr(MediaFormat.KEY_WIDTH)
          h = f.intOr(MediaFormat.KEY_HEIGHT)
          rotation = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) f.intOr(MediaFormat.KEY_ROTATION) else f.intOr("rotation-degrees")
        } else if (mime.startsWith("audio/")) {
          hasAudio = true
        }
      }
      if (hasVideo && (rotation == 0 || w == 0)) {
        // Some containers keep rotation only in the metadata the retriever reads.
        val mmr = MediaMetadataRetriever()
        try {
          val u = uriOf(uri)
          if (u.scheme == "file") mmr.setDataSource(u.path) else mmr.setDataSource(context, u)
          rotation = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: rotation
          if (w == 0) w = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
          if (h == 0) h = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
        } catch (_: Exception) {
        } finally {
          mmr.release()
        }
      }
      return Probe(hasVideo, hasAudio, w, h, rotation, dur)
    } finally {
      ex.release()
    }
  }

  private fun info(uri: String): Map<String, Any?> {
    val out = mutableMapOf<String, Any?>()
    val u = uriOf(uri)
    out["size"] = sizeOf(u)?.toDouble()

    val mmr = MediaMetadataRetriever()
    try {
      if (u.scheme == "file") mmr.setDataSource(u.path) else mmr.setDataSource(context, u)
      fun m(key: Int) = try {
        mmr.extractMetadata(key)?.takeIf { it.isNotBlank() }
      } catch (_: Exception) {
        null
      }
      out["durationMs"] = m(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toDoubleOrNull()
      out["width"] = m(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull()
      out["height"] = m(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull()
      out["rotation"] = m(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
      out["bitrate"] = m(MediaMetadataRetriever.METADATA_KEY_BITRATE)?.toDoubleOrNull()
      out["container"] = m(MediaMetadataRetriever.METADATA_KEY_MIMETYPE)
      out["hasVideo"] = m(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO) == "yes"
      out["hasAudio"] = m(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO) == "yes"
      out["title"] = m(MediaMetadataRetriever.METADATA_KEY_TITLE)
      out["artist"] = m(MediaMetadataRetriever.METADATA_KEY_ARTIST)
      out["album"] = m(MediaMetadataRetriever.METADATA_KEY_ALBUM)
      out["genre"] = m(MediaMetadataRetriever.METADATA_KEY_GENRE)
      out["year"] = m(MediaMetadataRetriever.METADATA_KEY_YEAR)
      out["location"] = m(MediaMetadataRetriever.METADATA_KEY_LOCATION)
      m(MediaMetadataRetriever.METADATA_KEY_CAPTURE_FRAMERATE)?.toDoubleOrNull()?.let { out["captureFrameRate"] = it }
      out["creationDate"] = m(MediaMetadataRetriever.METADATA_KEY_DATE)?.let { parseDate(it) }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        val frames = m(MediaMetadataRetriever.METADATA_KEY_VIDEO_FRAME_COUNT)?.toDoubleOrNull()
        val d = out["durationMs"] as Double?
        if (frames != null && d != null && d > 0) out["frameRate"] = frames * 1000 / d
      }
    } catch (e: Exception) {
      throw ToolException("Could not read this file's details.", e)
    } finally {
      mmr.release()
    }

    // Codecs (and a frame rate the container states) from the tracks.
    val ex = MediaExtractor()
    try {
      ex.setDataSource(context, u, null)
      for (i in 0 until ex.trackCount) {
        val f = ex.getTrackFormat(i)
        val mime = f.getString(MediaFormat.KEY_MIME) ?: continue
        if (mime.startsWith("video/") && out["videoCodec"] == null) {
          out["videoCodec"] = mime
          if (f.containsKey(MediaFormat.KEY_FRAME_RATE)) {
            val fr = try {
              f.getInteger(MediaFormat.KEY_FRAME_RATE).toDouble()
            } catch (_: Exception) {
              f.getFloat(MediaFormat.KEY_FRAME_RATE).toDouble()
            }
            if (fr > 0) out["frameRate"] = fr
          }
          out["hasVideo"] = true
        } else if (mime.startsWith("audio/") && out["audioCodec"] == null) {
          out["audioCodec"] = mime
          out["sampleRate"] = f.intOr(MediaFormat.KEY_SAMPLE_RATE).takeIf { it > 0 }
          out["channels"] = f.intOr(MediaFormat.KEY_CHANNEL_COUNT).takeIf { it > 0 }
          if (f.containsKey(MediaFormat.KEY_BIT_RATE)) out["audioBitrate"] = f.intOr(MediaFormat.KEY_BIT_RATE).toDouble()
          out["hasAudio"] = true
        }
      }
    } catch (_: Exception) {
      // The retriever's details are enough.
    } finally {
      ex.release()
    }
    return out
  }

  private fun parseDate(raw: String): Double? {
    for (pattern in listOf("yyyyMMdd'T'HHmmss.SSS'Z'", "yyyyMMdd'T'HHmmss'Z'", "yyyyMMdd'T'HHmmss")) {
      try {
        val fmt = SimpleDateFormat(pattern, Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        val date = fmt.parse(raw) ?: continue
        // 1904-01-01 is MP4's "no date".
        if (date.time <= -2082844800000L + 86400000L) return null
        return date.time.toDouble()
      } catch (_: Exception) {
      }
    }
    return null
  }

  // ---- Files ----------------------------------------------------------------------------

  private fun uriOf(uri: String): Uri = if (uri.startsWith("/")) Uri.fromFile(File(uri)) else Uri.parse(uri)

  private fun fileOf(uri: String): File {
    if (uri.isEmpty()) throw ToolException("No output file given.")
    val u = uriOf(uri)
    if (u.scheme != "file" || u.path == null) throw ToolException("The output must be a file path.")
    return File(u.path!!)
  }

  private fun sizeOf(u: Uri): Long? {
    if (u.scheme == "file") return u.path?.let { File(it).length() }
    return try {
      context.contentResolver.query(u, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
        if (c.moveToFirst() && !c.isNull(0)) c.getLong(0) else null
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun MediaFormat.intOr(key: String): Int = try {
    if (containsKey(key)) getInteger(key) else 0
  } catch (_: Exception) {
    0
  }

  companion object {
    const val MAX_GIF_MS = 10_000L
    const val MAX_GIF_FPS = 15
    const val MAX_GIF_SIDE = 480
  }
}
