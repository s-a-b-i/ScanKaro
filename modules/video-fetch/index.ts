/**
 * Video links from sites such as YouTube, Instagram, TikTok, Facebook, X and many more, through
 * yt-dlp running on the phone (Android only). `isAvailable` is false on iOS, web and builds made
 * before this module was added.
 *
 * Long calls take a `jobId`; progress arrives through `addProgressListener`, and `cancel(jobId)`
 * stops the download and rejects it with the message "cancelled".
 */
import { NativeModule, requireOptionalNativeModule } from 'expo';

export type FetchFormat = {
  id: string;
  ext?: string | null;
  height: number;
  width: number;
  fps: number;
  vcodec?: string | null;
  acodec?: string | null;
  abr: number;
  tbr: number;
  /** Bytes, exact or estimated; 0 when unknown. */
  size: number;
  note?: string | null;
};

export type FetchInfo = {
  id?: string | null;
  title?: string | null;
  thumbnail?: string | null;
  /** Seconds. */
  duration: number;
  uploader?: string | null;
  /** The site, as yt-dlp names it (e.g. "Youtube", "Instagram"). */
  extractor?: string | null;
  webpageUrl: string;
  formats: FetchFormat[];
};

export type FetchStream = {
  url: string | null;
  headers: Record<string, string>;
  title?: string | null;
  /** Seconds. */
  duration: number;
  thumbnail?: string | null;
  uploader?: string | null;
};

export type FetchProgress = {
  jobId: string;
  /** 0..1 for the current file, or -1 before the download itself starts. */
  progress: number;
  /** Seconds left, or -1. */
  eta: number;
  stage: 'downloading' | 'merging' | 'converting';
};

type Events = { onProgress: (event: FetchProgress) => void; onShare: (event: { text: string }) => void };

declare class VideoFetchNative extends NativeModule<Events> {
  version(): Promise<string>;
  update(nightly: boolean): Promise<'updated' | 'up-to-date'>;
  getInfo(url: string): Promise<FetchInfo>;
  search(query: string, limit: number, source: string): Promise<string>;
  stream(url: string, format: string): Promise<FetchStream>;
  download(jobId: string, url: string, format: string, audio: string | null): Promise<{ uri: string; name: string; size: number }>;
  cancel(jobId: string): boolean;
  takeSharedText(): string | null;
}

const native = requireOptionalNativeModule<VideoFetchNative>('VideoFetch');

export const isAvailable = native != null;

function need(): VideoFetchNative {
  if (!native) throw new Error('Downloading from video sites needs the Android app.');
  return native;
}

export const version = () => need().version();
export const update = (nightly = false) => need().update(nightly);
export const getInfo = (url: string) => need().getInfo(url);
/** yt-dlp's JSON for a YouTube or SoundCloud search (parse it with JSON.parse). */
export const search = (query: string, limit = 15, source: 'youtube' | 'soundcloud' = 'youtube') => need().search(query, limit, source);
/** The address to play a link (or "ytsearch1:…") without downloading it. */
export const stream = (url: string, format = 'ba[ext=m4a]/ba/b') => need().stream(url, format);
export const download = (jobId: string, url: string, format: string, audio: 'm4a' | 'mp3' | null = null) =>
  need().download(jobId, url, format, audio);
export const cancel = (jobId: string) => (native ? native.cancel(jobId) : false);

export function addProgressListener(listener: (event: FetchProgress) => void) {
  if (!native) return { remove() {} };
  return native.addListener('onProgress', listener);
}

/** Text the app was opened with by "Share" (once), or null. */
export const takeSharedText = (): string | null => (native ? native.takeSharedText() : null);

/** Text shared to the app while it is open. */
export function addShareListener(listener: (event: { text: string }) => void) {
  if (!native) return { remove() {} };
  return native.addListener('onShare', listener);
}
