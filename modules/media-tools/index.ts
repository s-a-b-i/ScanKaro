/**
 * On-device video and audio editing (Android: AndroidX Media3 Transformer and
 * MediaMetadataRetriever). Not available on iOS, web, or in builds made before this module was
 * added: `isAvailable` is false and the video / audio tools say so instead of offering buttons.
 *
 * Long calls take a `jobId`; progress (0..1) arrives through `addProgressListener`, and
 * `cancel(jobId)` stops the work, deletes the partial file and rejects with code ERR_CANCELLED.
 * Inputs may be file:// or content:// URIs; outputs must be file:// URIs (or plain paths).
 */
import { NativeModule, requireOptionalNativeModule } from 'expo';

export type MediaInfo = {
  durationMs?: number | null;
  /** Stored frame size; turn it by `rotation` for how it is shown. */
  width?: number | null;
  height?: number | null;
  rotation: number;
  frameRate?: number | null;
  captureFrameRate?: number | null;
  /** Overall bits per second. */
  bitrate?: number | null;
  audioBitrate?: number | null;
  videoCodec?: string | null;
  audioCodec?: string | null;
  sampleRate?: number | null;
  channels?: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
  size?: number | null;
  /** Container MIME type, e.g. video/mp4. */
  container?: string | null;
  /** Milliseconds since 1970, when the file says when it was recorded. */
  creationDate?: number | null;
  title?: string | null;
  artist?: string | null;
  album?: string | null;
  genre?: string | null;
  year?: string | null;
  /** ISO-6709 location string, e.g. "+51.5074-000.1278/". */
  location?: string | null;
};

export type MediaResult = {
  uri: string;
  size: number;
  durationMs?: number;
  width?: number;
  height?: number;
  frames?: number;
  /** Things the user should know about the result (e.g. letterboxing when joining). */
  notes?: string[];
};

export type TransformOptions = {
  jobId: string;
  input: string;
  output: string;
  startMs?: number;
  endMs?: number;
  removeAudio?: boolean;
  /** Same as removeAudio. */
  mute?: boolean;
  /** AAC sound only, for a .m4a output. */
  audioOnly?: boolean;
  /** Clockwise: 90, 180 or 270. */
  rotateDegrees?: number;
  /** 0.25..4; sound keeps its pitch. */
  speed?: number;
  /** Short side in pixels (720 = 720p, also for portrait videos). */
  targetHeight?: number;
  /** Bits per second for the video; 0 = the encoder's choice. */
  videoBitrate?: number;
};

export type MergeOptions = { jobId: string; inputs: string[]; output: string; audioOnly?: boolean; maxSize?: number };
export type CutOptions = { jobId: string; input: string; output: string; keepRanges: { startMs: number; endMs: number }[]; audioOnly?: boolean };
export type ThumbnailOptions = { jobId: string; input: string; output: string; timeMs: number; maxSize?: number };
export type GifOptions = { jobId: string; input: string; output: string; startMs: number; endMs: number; fps: number; width: number };

type Events = { onProgress(event: { jobId: string; progress: number }): void };

declare class MediaToolsNative extends NativeModule<Events> {
  getInfo(uri: string): Promise<MediaInfo>;
  transform(options: TransformOptions): Promise<MediaResult>;
  merge(options: MergeOptions): Promise<MediaResult>;
  cut(options: CutOptions): Promise<MediaResult>;
  thumbnail(options: ThumbnailOptions): Promise<MediaResult>;
  toGif(options: GifOptions): Promise<MediaResult>;
  cancel(jobId: string): boolean;
}

const native = requireOptionalNativeModule<MediaToolsNative>('MediaTools');

export const isAvailable = native != null;

/** GIF limits the native side enforces (and the UI states). */
export const GIF_LIMITS = { maxMs: 10_000, maxFps: 15, maxSide: 480 };

function need(): MediaToolsNative {
  if (!native) throw new Error('Video and audio tools need the latest Android app build.');
  return native;
}

export const getInfo = (uri: string) => need().getInfo(uri);
export const transform = (o: TransformOptions) => need().transform(o);
export const merge = (o: MergeOptions) => need().merge(o);
export const cut = (o: CutOptions) => need().cut(o);
export const thumbnail = (o: ThumbnailOptions) => need().thumbnail(o);
export const toGif = (o: GifOptions) => need().toGif(o);
export const cancel = (jobId: string) => (native ? native.cancel(jobId) : false);

export function addProgressListener(listener: (event: { jobId: string; progress: number }) => void) {
  if (!native) return { remove() {} };
  return native.addListener('onProgress', listener);
}
