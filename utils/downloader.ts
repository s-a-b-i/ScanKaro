/**
 * Media downloader: saves publicly accessible media from a link.
 *
 * What it does:
 * - A direct link to a file (image, video, audio, PDF…): shows its type and size, downloads it
 *   with progress, and keeps it in the app (Files, media library).
 * - A web page: lists the media the page itself publishes for sharing (Open Graph / Twitter card
 *   tags, <video>/<source> tags), with the sizes the page declares, so the user can pick one.
 *
 * - A video or social site (YouTube, Instagram, TikTok, Facebook, X…), or a page with no media
 *   tags: read with yt-dlp on the phone (utils/videoSites.ts), with a choice of qualities.
 *
 * Never: logins, private posts or DRM-protected video.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as LegacyFS from 'expo-file-system/legacy';

import { mediaFromPage, normalizeUrl, parseUrl, videoSite } from './downloaderParse';
import { cacheFile, extOf, keepFile, KeptFile, kindOf, safeName } from './toolFiles';
import { inspectVideo, videoFetchAvailable, VideoFound } from './videoSites';

export { RESTRICTED_PLATFORMS } from './downloaderParse';

export type MediaItem = {
  url: string;
  mimeType: string;
  /** Short description: "Video · 1280×720", "Image", … */
  label: string;
  name: string;
  size?: number;
  width?: number;
  height?: number;
  /** A picture to show before downloading (the item itself for images, the page's image for videos). */
  thumbnail?: string;
};

export type Inspection =
  /** A video site, on a build without the video downloader (iOS). */
  | { type: 'restricted'; platform: string }
  | { type: 'video'; found: VideoFound }
  | { type: 'media'; pageUrl: string; title?: string; items: MediaItem[] };

const TIMEOUT_MS = 15000;
/** Most of a page we read looking for media tags. */
const MAX_PAGE_BYTES = 1_500_000;
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Mobile Safari/537.36 OmniKit';

const MEDIA_EXT = /\.(jpe?g|png|webp|gif|bmp|heic|mp4|m4v|mov|webm|mkv|3gp|mp3|m4a|aac|wav|ogg|opus|flac|pdf|zip)$/i;

async function timedFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, headers: { 'User-Agent': UA, ...(init.headers ?? {}) } });
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error('The site took too long to answer. Check the link and your connection.');
    throw new Error('Could not reach that link. Check it and your internet connection.');
  } finally {
    clearTimeout(t);
  }
}

function fileNameFrom(url: string, mimeType: string, disposition?: string | null): string {
  let name = '';
  const cd = disposition?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  if (cd) {
    try {
      name = decodeURIComponent(cd[1]);
    } catch {
      name = cd[1];
    }
  }
  if (!name) {
    const last = (parseUrl(url)?.path ?? '').split('/').filter(Boolean).pop() ?? '';
    try {
      name = decodeURIComponent(last);
    } catch {
      name = last;
    }
  }
  name = safeName(name || 'download');
  const ext = EXT_BY_MIME[mimeType.split(';')[0].trim()];
  if (ext && !MEDIA_EXT.test(name)) name = `${name.replace(/\.[a-z0-9]{1,5}$/i, '')}.${ext}`;
  return name;
}

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/3gpp': '3gp',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/flac': 'flac',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
};

function isDownloadable(mime: string) {
  const m = mime.split(';')[0].trim().toLowerCase();
  if (m === 'application/vnd.apple.mpegurl' || m === 'application/x-mpegurl' || m === 'application/dash+xml') return false;
  return m.startsWith('image/') || m.startsWith('video/') || m.startsWith('audio/') || m === 'application/pdf' || m === 'application/zip';
}

function describe(mime: string, w?: number, h?: number): string {
  const kind = kindOf(mime);
  const base = kind === 'image' ? 'Image' : kind === 'video' ? 'Video' : kind === 'audio' ? 'Audio' : mime === 'application/pdf' ? 'PDF' : 'File';
  return w && h ? `${base} · ${w}×${h}` : base;
}

/** Response headers for a link, trying HEAD first (some servers refuse it) then a 1-byte GET. */
async function probe(url: string): Promise<{ url: string; mime: string; size?: number; disposition: string | null }> {
  let res = await timedFetch(url, { method: 'HEAD' });
  if (!res.ok || !res.headers.get('content-type')) res = await timedFetch(url, { headers: { Range: 'bytes=0-0' } });
  if (!res.ok && res.status !== 206) {
    if (res.status === 401 || res.status === 403) throw new Error('That link needs a login or is private. Only public media can be downloaded.');
    if (res.status === 404) throw new Error('Nothing was found at that link (404).');
    throw new Error(`The site refused the request (${res.status}).`);
  }
  const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const range = res.headers.get('content-range')?.match(/\/(\d+)$/);
  const len = range ? Number(range[1]) : Number(res.headers.get('content-length') ?? 0);
  return { url: res.url || url, mime, size: len > 1 ? len : undefined, disposition: res.headers.get('content-disposition') };
}

export async function inspectLink(input: string): Promise<Inspection> {
  const url = normalizeUrl(input);
  const site = videoSite(url);
  if (site) return asVideo(url, site);

  const head = await probe(url);
  const finalSite = videoSite(head.url);
  if (finalSite) return asVideo(head.url, finalSite);

  if (isDownloadable(head.mime) || (!head.mime && MEDIA_EXT.test(parseUrl(head.url)?.path ?? ''))) {
    const mime = head.mime || 'application/octet-stream';
    return {
      type: 'media',
      pageUrl: head.url,
      items: [
        {
          url: head.url,
          mimeType: mime,
          label: describe(mime),
          name: fileNameFrom(head.url, mime, head.disposition),
          size: head.size,
          thumbnail: kindOf(mime) === 'image' ? head.url : undefined,
        },
      ],
    };
  }
  if (head.mime.includes('mpegurl') || head.mime.includes('dash+xml')) {
    throw new Error('That is a streaming playlist, not a file. Streams can’t be saved as one file here.');
  }
  if (!head.mime.includes('html')) throw new Error(`That link is a ${head.mime || 'file type'} that OmniKit can’t download as media.`);

  const res = await timedFetch(head.url);
  let html = await res.text();
  if (html.length > MAX_PAGE_BYTES) html = html.slice(0, MAX_PAGE_BYTES);
  const { title, found } = mediaFromPage(html, head.url);
  const items: MediaItem[] = [];
  for (const f of found.slice(0, 12)) {
    if (videoSite(f.url)) continue;
    try {
      const p = await probe(f.url);
      if (!isDownloadable(p.mime)) continue;
      items.push({
        url: p.url,
        mimeType: p.mime,
        label: describe(p.mime, f.width, f.height),
        name: fileNameFrom(p.url, p.mime, p.disposition),
        size: p.size,
        width: f.width,
        height: f.height,
        thumbnail: kindOf(p.mime) === 'image' ? p.url : f.poster,
      });
    } catch {
      // One broken media link doesn't spoil the rest.
    }
  }
  // No video in the page's tags: yt-dlp knows many more sites (and embedded players).
  if (videoFetchAvailable && !items.some((i) => kindOf(i.mimeType) === 'video')) {
    try {
      return { type: 'video', found: await inspectVideo(head.url, '') };
    } catch {
      // Not a video page for yt-dlp either; show what the tags gave, if anything.
    }
  }
  if (!items.length) throw new Error('No downloadable media was found on that page. Try a direct link to the file.');
  // Videos first, largest first; then images.
  items.sort((a, b) => {
    const ka = kindOf(a.mimeType) === 'video' ? 0 : 1;
    const kb = kindOf(b.mimeType) === 'video' ? 0 : 1;
    return ka - kb || (b.height ?? 0) - (a.height ?? 0) || (b.size ?? 0) - (a.size ?? 0);
  });
  return { type: 'media', pageUrl: head.url, title, items };
}

async function asVideo(url: string, site: string): Promise<Inspection> {
  if (!videoFetchAvailable) return { type: 'restricted', platform: site };
  return { type: 'video', found: await inspectVideo(url, site) };
}

export type DownloadJob = { promise: Promise<KeptFile>; cancel: () => Promise<void> };

/** Downloads one item into the app's files (Files → Downloads). */
export function downloadItem(item: MediaItem, pageUrl: string, onProgress: (fraction: number | null) => void): DownloadJob {
  const ext = extOf(item.name) || EXT_BY_MIME[item.mimeType] || 'bin';
  const target = cacheFile('download', ext);
  let cancelled = false;
  const task = LegacyFS.createDownloadResumable(item.url, target.uri, { headers: { 'User-Agent': UA } }, (p) => {
    const total = p.totalBytesExpectedToWrite > 0 ? p.totalBytesExpectedToWrite : item.size ?? 0;
    onProgress(total > 0 ? p.totalBytesWritten / total : null);
  });
  const promise = (async () => {
    const res = await task.downloadAsync();
    if (cancelled || !res) throw new Error('cancelled');
    if (res.status >= 400) {
      try {
        if (target.exists) target.delete();
      } catch {
        // ignore
      }
      throw new Error(res.status === 401 || res.status === 403 ? 'That media is private or needs a login.' : `Download failed (${res.status}).`);
    }
    const kept = await keepFile(res.uri, item.name, { source: 'download', origin: pageUrl, mimeType: item.mimeType, move: true });
    await addHistory({ id: kept.id, url: item.url, pageUrl, name: kept.name, mimeType: item.mimeType, size: kept.size, fileUri: kept.uri, at: Date.now() });
    return kept;
  })();
  return {
    promise,
    cancel: async () => {
      cancelled = true;
      try {
        await task.cancelAsync();
      } catch {
        // already finished
      }
      try {
        if (target.exists) target.delete();
      } catch {
        // ignore
      }
    },
  };
}

export type HistoryEntry = { id: string; url: string; pageUrl: string; name: string; mimeType: string; size: number; fileUri: string; at: number; thumb?: string };

const HISTORY_KEY = 'scankaro.downloads.v1';

export async function downloadHistory(): Promise<HistoryEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function addHistory(e: HistoryEntry) {
  const all = await downloadHistory();
  await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify([e, ...all.filter((x) => x.id !== e.id)].slice(0, 200)));
}

export async function removeHistory(ids: string[]) {
  const all = await downloadHistory();
  await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(all.filter((x) => !ids.includes(x.id))));
}

export async function clearHistory() {
  await AsyncStorage.removeItem(HISTORY_KEY);
}
