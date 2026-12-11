package expo.modules.videofetch

import android.content.Context
import android.content.Intent
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

private class CancelledException : CodedException("ERR_CANCELLED", "cancelled", null)

private class FetchException(message: String, cause: Throwable? = null) : CodedException("ERR_VIDEO_FETCH", message, cause)

/**
 * Video links from sites such as YouTube, through yt-dlp (youtubedl-android: yt-dlp with its own
 * Python, and ffmpeg to join separate video and audio streams). Runs on the phone; yt-dlp
 * updates itself with `update()` when sites change.
 *
 * No cookies or logins are passed: only what a site shows to anyone without signing in.
 */
class VideoFetchModule : Module() {
  private val workers = Executors.newCachedThreadPool()
  private val cancelled = ConcurrentHashMap.newKeySet<String>()

  @Volatile private var ready = false

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("VideoFetch")
    Events("onProgress", "onShare")

    // Text shared to the app ("Share → Toolyfy" from YouTube, Instagram, a browser…).
    OnNewIntent { intent ->
      sharedText(intent)?.let { text ->
        try {
          sendEvent("onShare", mapOf("text" to text))
        } catch (_: Exception) {
        }
      }
    }

    /** Text the app was opened with by "Share", once (null when there is none). */
    Function("takeSharedText") {
      val activity = appContext.currentActivity ?: return@Function null
      val text = sharedText(activity.intent) ?: return@Function null
      activity.intent = Intent(Intent.ACTION_MAIN)
      text
    }

    AsyncFunction("version") { promise: Promise ->
      run(promise) {
        ensureReady()
        YoutubeDL.getInstance().versionName(context) ?: YoutubeDL.getInstance().version(context)
      }
    }

    AsyncFunction("update") { nightly: Boolean, promise: Promise ->
      run(promise) {
        ensureReady()
        val channel = if (nightly) YoutubeDL.UpdateChannel._NIGHTLY else YoutubeDL.UpdateChannel._STABLE
        when (YoutubeDL.getInstance().updateYoutubeDL(context, channel)) {
          YoutubeDL.UpdateStatus.DONE -> "updated"
          else -> "up-to-date"
        }
      }
    }

    AsyncFunction("getInfo") { url: String, promise: Promise ->
      run(promise) {
        ensureReady()
        val request = YoutubeDLRequest(url)
          .addOption("--no-playlist")
          .addOption("--playlist-items", "1")
        val info = YoutubeDL.getInstance().getInfo(request)
        mapOf(
          "id" to info.id,
          "title" to (info.title ?: info.fulltitle),
          "thumbnail" to info.thumbnail,
          "duration" to info.duration,
          "uploader" to info.uploader,
          "extractor" to (info.extractorKey ?: info.extractor),
          "webpageUrl" to (info.webpageUrl ?: url),
          "formats" to (info.formats ?: arrayListOf()).map { f ->
            mapOf(
              "id" to f.formatId,
              "ext" to f.ext,
              "height" to f.height,
              "width" to f.width,
              "fps" to f.fps,
              "vcodec" to f.vcodec,
              "acodec" to f.acodec,
              "abr" to f.abr,
              "tbr" to f.tbr,
              "size" to (if (f.fileSize > 0) f.fileSize else f.fileSizeApproximate),
              "note" to f.formatNote,
              "protocol" to null,
            )
          },
        )
      }
    }

    /**
     * The direct address to play `url` (a link or a "ytsearch1:…" search) in format `format`,
     * without downloading: the stream's URL and the headers it needs, plus title, length, picture.
     */
    AsyncFunction("stream") { url: String, format: String, promise: Promise ->
      run(promise) {
        ensureReady()
        val request = YoutubeDLRequest(url)
          .addOption("--no-playlist")
          .addOption("--playlist-items", "1")
          .addOption("-f", format)
        val info = YoutubeDL.getInstance().getInfo(request)
        val chosen = info.requestedFormats?.firstOrNull()
        mapOf(
          "url" to (info.url ?: chosen?.url),
          "headers" to (info.httpHeaders ?: chosen?.httpHeaders ?: emptyMap<String, String>()),
          "title" to (info.title ?: info.fulltitle),
          "duration" to info.duration,
          "thumbnail" to info.thumbnail,
          "uploader" to info.uploader,
        )
      }
    }

    /**
     * Searches YouTube ("youtube") or SoundCloud ("soundcloud") for `query` and resolves with
     * yt-dlp's JSON for the result list (one level deep: titles, links, lengths, pictures).
     */
    AsyncFunction("search") { query: String, limit: Int, source: String, promise: Promise ->
      run(promise) {
        ensureReady()
        val prefix = if (source == "soundcloud") "scsearch" else "ytsearch"
        val request = YoutubeDLRequest("$prefix${limit.coerceIn(1, 30)}:$query")
          .addOption("--flat-playlist")
          .addOption("--dump-single-json")
          .addOption("--no-warnings")
        val response = YoutubeDL.getInstance().execute(request, "search-${System.nanoTime()}")
        response.out
      }
    }

    /**
     * Downloads `url` with the yt-dlp format selector `format` into a folder of its own in the
     * cache and resolves with the file. `audio` ("m4a" or "mp3") turns the result into audio.
     */
    AsyncFunction("download") { jobId: String, url: String, format: String, audio: String?, promise: Promise ->
      workers.execute {
        val dir = File(context.cacheDir, "video-fetch/$jobId")
        try {
          ensureReady()
          dir.deleteRecursively()
          dir.mkdirs()
          val request = YoutubeDLRequest(url)
            .addOption("--no-playlist")
            .addOption("--playlist-items", "1")
            .addOption("--no-mtime")
            .addOption("--newline")
            .addOption("--concurrent-fragments", 4)
            .addOption("-f", format)
            .addOption("-o", "${dir.absolutePath}/media.%(ext)s") // a plain name; the app names it from the title
          if (audio != null) {
            request.addOption("-x").addOption("--audio-format", audio)
          } else {
            request.addOption("--merge-output-format", "mp4")
          }
          val response = YoutubeDL.getInstance().execute(request, jobId) { progress, eta, line ->
            val stage = when {
              line.startsWith("[Merger]") -> "merging"
              line.startsWith("[ExtractAudio]") -> "converting"
              else -> "downloading"
            }
            emit(jobId, progress, eta, stage)
          }
          if (cancelled.remove(jobId)) throw CancelledException()
          val file = dir.listFiles()
            ?.filter { it.isFile && !it.name.endsWith(".part") && !it.name.endsWith(".ytdl") && !it.name.contains(".temp.") }
            ?.maxByOrNull { it.length() }
            ?: throw FetchException(errorLine(response.err) ?: "The download finished but no file was saved.")
          promise.resolve(mapOf("uri" to android.net.Uri.fromFile(file).toString(), "name" to file.name, "size" to file.length()))
        } catch (e: Throwable) {
          val wasCancelled = cancelled.remove(jobId) || e is YoutubeDL.CanceledException
          dir.deleteRecursively()
          promise.reject(if (wasCancelled) CancelledException() else asCoded(e))
        }
      }
    }

    Function("cancel") { jobId: String ->
      cancelled.add(jobId)
      YoutubeDL.getInstance().destroyProcessById(jobId)
    }

    OnDestroy {
      workers.shutdownNow()
    }
  }

  private fun sharedText(intent: Intent?): String? {
    if (intent?.action != Intent.ACTION_SEND) return null
    if (intent.type?.startsWith("text/") != true) return null
    return intent.getStringExtra(Intent.EXTRA_TEXT)?.takeIf { it.isNotBlank() }
  }

  @Synchronized
  private fun ensureReady() {
    if (ready) return
    try {
      YoutubeDL.getInstance().init(context)
      FFmpeg.getInstance().init(context)
      ready = true
    } catch (e: Throwable) {
      throw FetchException("The video downloader could not start on this phone: ${e.message ?: e}", e)
    }
  }

  private fun run(promise: Promise, block: () -> Any?) {
    workers.execute {
      try {
        promise.resolve(block())
      } catch (e: Throwable) {
        promise.reject(asCoded(e))
      }
    }
  }

  private fun emit(jobId: String, percent: Float, eta: Long, stage: String) {
    try {
      sendEvent(
        "onProgress",
        mapOf("jobId" to jobId, "progress" to (if (percent < 0f) -1.0 else (percent / 100f).coerceIn(0f, 1f).toDouble()), "eta" to eta, "stage" to stage),
      )
    } catch (_: Exception) {
      // JS is gone; the download carries on.
    }
  }

  private fun asCoded(e: Throwable): CodedException =
    e as? CodedException ?: FetchException(errorLine(e.message) ?: e.message ?: "The download failed.", e)

  /** yt-dlp's own "ERROR: ..." line, which says what went wrong in a sentence. */
  private fun errorLine(text: String?): String? =
    text?.lineSequence()?.map { it.trim() }?.lastOrNull { it.startsWith("ERROR:") }?.removePrefix("ERROR:")?.trim()
}
