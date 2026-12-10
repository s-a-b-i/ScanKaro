/**
 * Glue between the video / audio tool screens and the native media engine
 * (modules/media-tools): picking files, naming outputs, running a job with progress and cancel,
 * and turning file details into readable rows.
 */
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import * as Media from '../modules/media-tools';
import type { MediaInfo, MediaResult } from '../modules/media-tools';
import { cacheFile, formatDuration, formatSize, mimeOf, sizeOf } from './toolFiles';

export type { MediaInfo, MediaResult };

/** True on builds that carry the native engine (Android). */
export const mediaToolsAvailable = Media.isAvailable;
export const mediaToolsMissingReason =
  Platform.OS === 'ios' ? 'Video and audio tools are not available on iPhone yet.' : 'Video and audio tools need the latest app build.';
export const GIF_LIMITS = Media.GIF_LIMITS;

export type PickedMedia = { uri: string; name: string; size: number; mimeType: string; info: MediaInfo };

// ---- Picking ------------------------------------------------------------------------------

function baseName(name: string) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

async function withInfo(uri: string, name: string, size: number | null | undefined, mimeType: string | null | undefined): Promise<PickedMedia> {
  const info = await Media.getInfo(uri);
  return {
    uri,
    name,
    size: size || info.size || sizeOf(uri),
    mimeType: mimeType || info.container || mimeOf(name),
    info,
  };
}

/** Videos from the gallery. Null when the picker was closed. */
export async function pickVideosFromGallery(multiple = false): Promise<PickedMedia[] | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error('Allow OmniKit to see your videos, then try again.');
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['videos'],
    allowsMultipleSelection: multiple,
    selectionLimit: multiple ? 20 : 1,
    allowsEditing: false,
    // Keep the original file: no re-encoding by the picker.
    videoExportPreset: ImagePicker.VideoExportPreset.Passthrough,
  });
  if (res.canceled || !res.assets.length) return null;
  const out: PickedMedia[] = [];
  for (const [i, a] of res.assets.entries()) {
    const name = a.fileName || `Video ${i + 1}.mp4`;
    out.push(await withInfo(a.uri, name, a.fileSize, a.mimeType));
  }
  return out;
}

/** Video or audio files from the file manager. Null when closed. */
export async function pickMediaFiles(kind: 'video' | 'audio', multiple = false): Promise<PickedMedia[] | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: kind === 'video' ? 'video/*' : 'audio/*',
    multiple,
    copyToCacheDirectory: true,
  });
  if (res.canceled || !res.assets?.length) return null;
  const out: PickedMedia[] = [];
  for (const a of res.assets) out.push(await withInfo(a.uri, a.name, a.size, a.mimeType));
  const wrong = out.filter((m) => (kind === 'video' ? !m.info.hasVideo : !m.info.hasAudio));
  if (wrong.length === out.length) {
    throw new Error(kind === 'video' ? 'That file has no video this phone can read.' : 'That file has no sound this phone can read.');
  }
  return out.filter((m) => !wrong.includes(m));
}

// ---- Jobs ---------------------------------------------------------------------------------

export type JobHandle<T> = { promise: Promise<T>; cancel: () => void };

let counter = 0;

/**
 * Runs one native job: `onProgress` gets 0..1, `cancel()` stops it. A cancelled job rejects with
 * Error('cancelled') (which ToolKit's `guard` ignores).
 */
export function runJob<T>(start: (jobId: string) => Promise<T>, onProgress?: (p: number) => void): JobHandle<T> {
  const jobId = `job-${Date.now().toString(36)}-${++counter}`;
  const sub = Media.addProgressListener((e) => {
    if (e.jobId === jobId) onProgress?.(e.progress);
  });
  let cancelled = false;
  const promise = (async () => {
    try {
      return await start(jobId);
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (cancelled || code === 'ERR_CANCELLED') throw new Error('cancelled');
      const msg = e instanceof Error ? e.message : String(e);
      // Strip the bridge's "Call to function ... has been rejected. → Caused by:" prefix.
      throw new Error(msg.split('Caused by:').pop()?.trim() || 'Could not process this file.');
    } finally {
      sub.remove();
    }
  })();
  return {
    promise,
    cancel: () => {
      cancelled = true;
      Media.cancel(jobId);
    },
  };
}

/** Output file in the cache, and the name to show / keep it under: "<original> (<label>).<ext>". */
export function outputFor(original: string, label: string, ext: string) {
  const name = `${baseName(original)} (${label}).${ext}`;
  const file = cacheFile(`${baseName(original)}-${label}`, ext);
  return { name, uri: file.uri };
}

export const media = Media;

// ---- Sizes and quality --------------------------------------------------------------------

/** Width and height as shown (rotation applied). */
export function displaySize(info: MediaInfo): { width: number; height: number } | null {
  if (!info.width || !info.height) return null;
  return info.rotation % 180 !== 0 ? { width: info.height, height: info.width } : { width: info.width, height: info.height };
}

export function shortSide(info: MediaInfo): number {
  const s = displaySize(info);
  return s ? Math.min(s.width, s.height) : 0;
}

/** Common heights below the video's own, for the resolution and compress tools. */
export function resolutionChoices(info: MediaInfo): number[] {
  const own = shortSide(info);
  return [1080, 720, 540, 480, 360, 240].filter((h) => !own || h < own);
}

/**
 * Video bit rate for a quality level at a size: bits per pixel per frame (H.264).
 * high ≈ visually lossless for phone video, small ≈ for messaging.
 */
export function bitrateFor(width: number, height: number, fps: number, level: 'high' | 'medium' | 'small'): number {
  const bpp = level === 'high' ? 0.1 : level === 'medium' ? 0.065 : 0.04;
  const rate = Math.round(width * height * Math.min(60, Math.max(15, fps || 30)) * bpp);
  return Math.max(250_000, Math.min(rate, 20_000_000));
}

/** Size of the output at a resolution (short side), keeping the shape. */
export function scaledSize(info: MediaInfo, targetShort: number): { width: number; height: number } {
  const s = displaySize(info) ?? { width: 1280, height: 720 };
  if (!targetShort) return s;
  const k = targetShort / Math.min(s.width, s.height);
  return { width: Math.round((s.width * k) / 2) * 2, height: Math.round((s.height * k) / 2) * 2 };
}

/** Rough output size in bytes for a bit rate and length (+128 kb/s sound). */
export function estimateBytes(videoBitrate: number, durationMs: number, withAudio: boolean) {
  return ((videoBitrate + (withAudio ? 128_000 : 0)) * (durationMs / 1000)) / 8;
}

// ---- Readable details ---------------------------------------------------------------------

export function formatMs(ms: number, withTenths = false): string {
  const base = formatDuration(Math.max(0, ms) / 1000);
  if (!withTenths) return base;
  return `${base}.${Math.floor((Math.max(0, ms) % 1000) / 100)}`;
}

function codecName(mime?: string | null): string | null {
  if (!mime) return null;
  const names: Record<string, string> = {
    'video/avc': 'H.264 (AVC)',
    'video/hevc': 'H.265 (HEVC)',
    'video/x-vnd.on2.vp8': 'VP8',
    'video/x-vnd.on2.vp9': 'VP9',
    'video/av01': 'AV1',
    'video/mp4v-es': 'MPEG-4',
    'video/3gpp': 'H.263',
    'audio/mp4a-latm': 'AAC',
    'audio/mpeg': 'MP3',
    'audio/opus': 'Opus',
    'audio/vorbis': 'Vorbis',
    'audio/flac': 'FLAC',
    'audio/raw': 'PCM (WAV)',
    'audio/3gpp': 'AMR-NB',
    'audio/amr-wb': 'AMR-WB',
    'audio/ac3': 'AC-3',
    'audio/eac3': 'E-AC-3',
  };
  return names[mime] ?? mime;
}

function formatRate(bps?: number | null) {
  if (!bps) return null;
  return bps >= 1_000_000 ? `${(bps / 1_000_000).toFixed(1)} Mb/s` : `${Math.round(bps / 1000)} kb/s`;
}

/** Label / value rows for the metadata tools (only what the file has). */
export function infoRows(m: PickedMedia): { label: string; value: string }[] {
  const i = m.info;
  const rows: { label: string; value: string | null | undefined }[] = [
    { label: 'Name', value: m.name },
    { label: 'Size', value: m.size ? formatSize(m.size) : null },
    { label: 'Duration', value: i.durationMs ? formatMs(i.durationMs, true) : null },
    { label: 'Container', value: i.container ?? m.mimeType },
  ];
  const ds = displaySize(i);
  if (i.hasVideo) {
    rows.push(
      { label: 'Resolution', value: ds ? `${ds.width} × ${ds.height}` : null },
      { label: 'Rotation', value: i.rotation ? `${i.rotation}°` : null },
      { label: 'Frame rate', value: i.frameRate ? `${Math.round(i.frameRate * 100) / 100} fps` : null },
      { label: 'Recorded at', value: i.captureFrameRate && i.captureFrameRate > 0 ? `${Math.round(i.captureFrameRate)} fps` : null },
      { label: 'Video codec', value: codecName(i.videoCodec) },
    );
  }
  rows.push(
    { label: 'Bit rate', value: formatRate(i.bitrate) },
    { label: 'Audio', value: i.hasAudio ? codecName(i.audioCodec) ?? 'Yes' : 'None' },
    { label: 'Audio bit rate', value: formatRate(i.audioBitrate) },
    { label: 'Sample rate', value: i.sampleRate ? `${(i.sampleRate / 1000).toFixed(1)} kHz` : null },
    { label: 'Channels', value: i.channels ? (i.channels === 1 ? 'Mono' : i.channels === 2 ? 'Stereo' : String(i.channels)) : null },
    { label: 'Title', value: i.title },
    { label: 'Artist', value: i.artist },
    { label: 'Album', value: i.album },
    { label: 'Genre', value: i.genre },
    { label: 'Year', value: i.year },
    { label: 'Recorded', value: i.creationDate ? new Date(i.creationDate).toLocaleString() : null },
    { label: 'Location', value: i.location },
  );
  return rows.filter((r): r is { label: string; value: string } => !!r.value);
}
