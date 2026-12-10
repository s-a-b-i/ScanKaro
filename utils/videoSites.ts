/**
 * Video-site links (YouTube, Instagram, TikTok, Facebook, X, Vimeo and the ~1,800 other sites
 * yt-dlp knows), through modules/video-fetch. Lists the qualities a video comes in, downloads
 * the chosen one with progress, and keeps it in the app like any other download.
 *
 * Only what a site shows to anyone without signing in: no cookies or logins are passed, and
 * yt-dlp itself refuses DRM-protected video.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import * as VideoFetch from '../modules/video-fetch';
import type { FetchFormat, FetchInfo } from '../modules/video-fetch';
import { decodeHtml, metaTags, parseUrl, videoSite } from './downloaderParse';
import { extOf, keepFile, KeptFile, mimeOf, safeName } from './toolFiles';

export const videoFetchAvailable = VideoFetch.isAvailable;

export type VideoOption = {
  key: string;
  /** "1080p", "Audio (MP3)", … */
  label: string;
  /** "MP4 video", "Smaller file", … */
  detail: string;
  kind: 'video' | 'audio';
  /** yt-dlp format selector. */
  format: string;
  audio: 'm4a' | 'mp3' | null;
  /** Estimated bytes, when the site says. */
  size?: number;
};

export type VideoFound = {
  site: string;
  url: string;
  title: string;
  thumbnail?: string;
  duration: number;
  uploader?: string;
  options: VideoOption[];
};

const STEPS = [2160, 1440, 1080, 720, 480, 360, 240, 144];
const UPDATE_KEY = 'toolyfy.videoFetch.updatedAt';
const UPDATE_EVERY_MS = 2 * 24 * 3600 * 1000;

const hasVideo = (f: FetchFormat) => !!f.vcodec && f.vcodec !== 'none' && f.height > 0;
const hasAudio = (f: FetchFormat) => !!f.acodec && f.acodec !== 'none';

/** The best guess at a format's size: given, or bitrate × duration. */
function sizeOf(f: FetchFormat | undefined, duration: number): number {
  if (!f) return 0;
  if (f.size > 0) return f.size;
  return f.tbr > 0 && duration > 0 ? (f.tbr * 1000 * duration) / 8 : 0;
}

function bestAudio(formats: FetchFormat[]) {
  return formats
    .filter((f) => hasAudio(f) && !hasVideo(f))
    .sort((a, b) => Number(b.ext === 'm4a') - Number(a.ext === 'm4a') || b.abr - a.abr)[0];
}

/** The quality choices a video comes in. */
export function optionsFor(info: FetchInfo): VideoOption[] {
  const formats = info.formats ?? [];
  const duration = info.duration ?? 0;
  const audio = bestAudio(formats);
  const options: VideoOption[] = [];

  // Quality = the short side (a 1080×1920 portrait clip is "1080p"), snapped to the standard
  // steps, one choice per step. Each choice names its exact format, preferring H.264 (plays on
  // every phone) and MP4, then the higher bitrate.
  const byStep = new Map<number, FetchFormat>();
  const rank = (f: FetchFormat) => [Number(/^avc/.test(f.vcodec ?? '')), Number(f.ext === 'mp4'), f.tbr || 0];
  for (const f of formats.filter(hasVideo)) {
    const side = f.width > 0 ? Math.min(f.width, f.height) : f.height;
    const step = STEPS.find((s) => side >= s * 0.85);
    if (!step) continue;
    const cur = byStep.get(step);
    const [a, b] = [rank(f), cur ? rank(cur) : null];
    const better = !b || (a.map((x, i) => x - b[i]).find((d) => d !== 0) ?? 0) > 0;
    if (better) byStep.set(step, f);
  }
  for (const step of [...byStep.keys()].sort((a, b) => b - a)) {
    const f = byStep.get(step)!;
    const withAudio = hasAudio(f);
    const size = sizeOf(f, duration) + (withAudio ? 0 : sizeOf(audio, duration));
    options.push({
      key: `v${step}`,
      label: step >= 2160 ? '4K' : step >= 1440 ? '2K' : `${step}p`,
      detail: step >= 2160 ? 'Ultra HD video, very large' : step >= 1440 ? 'Quad HD video, large' : step >= 1080 ? 'Full HD video' : step >= 720 ? 'HD video' : 'Smaller file',
      kind: 'video',
      // That format (with the best audio when it has none); anything else only if it fails.
      format: withAudio ? `${f.id}/bv*+ba/b` : `${f.id}+ba[ext=m4a]/${f.id}+ba/${f.id}/bv*+ba/b`,
      audio: null,
      size: size || undefined,
    });
  }
  if (!options.length && formats.some((f) => f.vcodec !== 'none')) {
    options.push({ key: 'best', label: 'Best quality', detail: 'MP4 video', kind: 'video', format: 'bv*+ba/b', audio: null, size: undefined });
  }
  if (audio || formats.some(hasAudio) || !formats.length) {
    const size = sizeOf(audio, duration) || undefined;
    options.push({ key: 'm4a', label: 'Audio (M4A)', detail: 'Sound only, best quality', kind: 'audio', format: 'ba[ext=m4a]/ba/b', audio: 'm4a', size });
    options.push({ key: 'mp3', label: 'Audio (MP3)', detail: 'Sound only, plays everywhere', kind: 'audio', format: 'ba/b', audio: 'mp3', size });
  }
  if (!formats.length) {
    options.unshift({ key: 'best', label: 'Best quality', detail: 'Video', kind: 'video', format: 'bv*+ba/b', audio: null });
  }
  return options;
}

/** yt-dlp's error, said plainly. */
export function friendlyError(e: unknown): Error {
  const msg = e instanceof Error ? e.message : String(e);
  if (msg === 'cancelled') return new Error('cancelled');
  if (/drm/i.test(msg)) return new Error('This video is protected (DRM), so it can’t be downloaded.');
  if (/sign in|log ?in|login|cookies|private|members|age.?restrict|confirm your age|authenticat/i.test(msg))
    return new Error('This post is private, age-restricted or needs a login, so it can’t be downloaded.');
  if (/unsupported url/i.test(msg)) return new Error('No video was found at that link.');
  if (/unavailable|removed|not available|404|does not exist|no video/i.test(msg)) return new Error('That video is unavailable or was removed.');
  if (/live/i.test(msg) && /stream|event/i.test(msg)) return new Error('Live streams can’t be downloaded while they’re live.');
  if (/unable to download|timed out|network|resolve host|connection/i.test(msg)) return new Error('Could not reach the site. Check your internet connection.');
  return new Error(msg || 'The download failed.');
}

/**
 * Gets yt-dlp's newest version when the last check was more than two days ago (sites change
 * often; a fresh yt-dlp keeps up). `force` checks now. Never throws.
 */
export async function refreshEngine(force = false): Promise<'updated' | 'up-to-date' | 'skipped' | 'failed'> {
  if (!VideoFetch.isAvailable) return 'skipped';
  try {
    const last = Number((await AsyncStorage.getItem(UPDATE_KEY)) ?? 0);
    // Even when asked to, not more than every half hour.
    if (Date.now() - last < (force ? 30 * 60 * 1000 : UPDATE_EVERY_MS)) return 'skipped';
    const r = await VideoFetch.update(false);
    await AsyncStorage.setItem(UPDATE_KEY, String(Date.now()));
    return r;
  } catch {
    return 'failed';
  }
}

export const engineVersion = () => VideoFetch.version();

/**
 * What a video link offers. For a known video site that fails, yt-dlp is updated (a site
 * change is the usual cause) and asked again.
 */
export async function inspectVideo(url: string, site: string): Promise<VideoFound> {
  let info: FetchInfo;
  try {
    info = await VideoFetch.getInfo(url);
  } catch (first) {
    if (!site || /drm|private|log ?in|sign in|unsupported url/i.test(String((first as Error)?.message))) throw friendlyError(first);
    const r = await refreshEngine(true);
    if (r !== 'updated') throw friendlyError(first);
    try {
      info = await VideoFetch.getInfo(url);
    } catch (second) {
      throw friendlyError(second);
    }
  }
  return {
    site: site || info.extractor || 'Video',
    url: info.webpageUrl || url,
    title: info.title || 'Video',
    thumbnail: info.thumbnail ?? undefined,
    duration: info.duration ?? 0,
    uploader: info.uploader ?? undefined,
    options: optionsFor(info),
  };
}

let jobSeq = 0;

/** Downloads one quality of a video into the app's files (Files → Downloads). */
export function downloadVideo(
  found: VideoFound,
  option: VideoOption,
  onProgress: (fraction: number | null, stage: string) => void,
  onSaved: (kept: KeptFile) => Promise<void>,
): { promise: Promise<KeptFile>; cancel: () => void } {
  const jobId = `vf-${Date.now().toString(36)}-${jobSeq++}`;
  // Fragments arrive out of order and video and sound download one after the other, so the
  // raw figure jumps around: show the highest so far, restarting only for a new stream.
  let shown = -1;
  const sub = VideoFetch.addProgressListener((e) => {
    if (e.jobId !== jobId) return;
    if (e.stage !== 'downloading') return onProgress(null, e.stage);
    if (e.progress < 0) return onProgress(shown < 0 ? null : shown, 'downloading');
    if (e.progress >= shown || shown - e.progress > 0.5) shown = e.progress;
    onProgress(shown, 'downloading');
  });
  const promise = (async () => {
    try {
      const out = await VideoFetch.download(jobId, found.url, option.format, option.audio);
      // Named after the video's title (the file itself is saved as "media.ext").
      const ext = extOf(out.name) || (option.audio ?? 'mp4');
      const title = safeName(found.title.replace(/[#%]+/g, ' ')).slice(0, 90).trim() || 'Video';
      const name = `${title}.${ext}`;
      const kept = await keepFile(out.uri, name, { source: 'download', origin: found.url, mimeType: mimeOf(name), move: true });
      await onSaved(kept);
      return kept;
    } catch (e) {
      throw friendlyError(e);
    } finally {
      sub.remove();
    }
  })();
  return { promise, cancel: () => void VideoFetch.cancel(jobId) };
}

// ---- Songs ----------------------------------------------------------------------------------

export type SongResult = {
  id: string;
  title: string;
  url: string;
  /** Seconds, 0 when unknown. */
  duration: number;
  /** The artist (catalogue) or channel (YouTube). */
  uploader?: string;
  album?: string;
  thumbnail?: string;
  /** A 30-second preview to listen to before saving (catalogue songs). */
  preview?: string;
  /** Where it was found: a music catalogue (saved from YouTube by name), YouTube or SoundCloud. */
  source: 'catalog' | 'youtube' | 'soundcloud';
};

/** Music services whose songs are DRM-locked: their links are looked up by name instead. */
const MUSIC_SERVICES: { name: string; hosts: RegExp; clean: RegExp }[] = [
  { name: 'Spotify', hosts: /(^|\.)(spotify\.com|spotify\.link)$/, clean: /\s*[|-]\s*Spotify.*$/i },
  { name: 'Apple Music', hosts: /(^|\.)music\.apple\.com$/, clean: /\s+on Apple\s+Music.*$/i },
  { name: 'Deezer', hosts: /(^|\.)(deezer\.com|deezer\.page\.link|dzr\.page\.link)$/, clean: /\s*[|-]\s*Deezer.*$/i },
  { name: 'Tidal', hosts: /(^|\.)(tidal\.com)$/, clean: /\s*[|-]\s*TIDAL.*$/i },
  { name: 'Amazon Music', hosts: /(^|\.)music\.amazon\.[a-z.]+$/, clean: /\s*[|-]\s*Amazon.*$/i },
  { name: 'Anghami', hosts: /(^|\.)(anghami\.com)$/, clean: /\s*[|-]\s*Anghami.*$/i },
  { name: 'Gaana', hosts: /(^|\.)(gaana\.com)$/, clean: /\s*[|-]\s*Gaana.*$/i },
  { name: 'JioSaavn', hosts: /(^|\.)(jiosaavn\.com|saavn\.com)$/, clean: /\s*[|-]\s*JioSaavn.*$/i },
  { name: 'Wynk', hosts: /(^|\.)(wynk\.in)$/, clean: /\s*[|-]\s*Wynk.*$/i },
];

export function musicService(url: string): string | null {
  const host = parseUrl(url)?.host ?? '';
  return MUSIC_SERVICES.find((s) => s.hosts.test(host))?.name ?? null;
}

/**
 * "Song Artist" for a music-service link, read from the tags the page shares (title, and the
 * artist from the description), to look the song up on YouTube.
 */
export async function songQueryFromLink(url: string): Promise<string> {
  const service = MUSIC_SERVICES.find((s) => s.hosts.test(parseUrl(url)?.host ?? ''));
  let html = '';
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Mobile Safari/537.36' } });
    html = (await res.text()).slice(0, 600_000);
  } catch {
    throw new Error('Could not open that link. Check your internet connection.');
  }
  const tags = metaTags(html);
  const tag = (k: string) => tags.find((t) => t.key === k)?.value ?? '';
  let title = (tag('og:title') || tag('twitter:title') || (html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? '')).trim();
  if (service) title = title.replace(service.clean, '');
  title = decodeHtml(title).replace(/\s+/g, ' ').trim();
  // Spotify: "Artist · Album · Song · 2020"; others: "Listen to … by Artist".
  const desc = decodeHtml(tag('og:description') || tag('description'));
  let artist = tag('music:musician_description') || '';
  if (!artist && /·/.test(desc)) artist = desc.split('·')[0].trim();
  if (!artist) artist = desc.match(/\bby\s+([^.,·|]+)/i)?.[1]?.trim() ?? '';
  if (!title) throw new Error('Could not read the song name from that link. Type the song name instead.');
  return artist && !title.toLowerCase().includes(artist.toLowerCase()) ? `${title} ${artist}` : title;
}

/** Songs (or any sound) matching `query` on YouTube or SoundCloud. */
export async function searchSongs(query: string, source: 'youtube' | 'soundcloud' = 'youtube'): Promise<SongResult[]> {
  let raw: string;
  try {
    raw = await VideoFetch.search(query, 15, source);
  } catch (e) {
    const r = await refreshEngine(true);
    if (r !== 'updated') throw friendlyError(e);
    raw = await VideoFetch.search(query, 15, source);
  }
  type Entry = { id?: string; title?: string; url?: string; webpage_url?: string; duration?: number; uploader?: string; channel?: string; thumbnails?: { url?: string }[] };
  let entries: Entry[] = [];
  try {
    entries = (JSON.parse(raw).entries ?? []) as Entry[];
  } catch {
    throw new Error('The search did not work. Try again.');
  }
  return entries
    .filter((e) => e.id && (e.url || e.webpage_url))
    .map((e) => ({
      id: String(e.id),
      title: e.title ?? 'Untitled',
      url: (e.webpage_url || e.url)!,
      duration: Number(e.duration) || 0,
      uploader: e.uploader ?? e.channel ?? undefined,
      thumbnail:
        source === 'youtube'
          ? `https://i.ytimg.com/vi/${e.id}/mqdefault.jpg`
          : (e.thumbnails ?? []).map((t) => t.url).filter(Boolean).pop(),
      source,
    }));
}

/** One link (YouTube, SoundCloud, or any site yt-dlp knows) as a single song result. */
export async function songFromLink(url: string): Promise<SongResult> {
  const found = await inspectVideo(url, videoSite(url) ?? 'Link');
  return { id: url, title: found.title, url: found.url, duration: found.duration, uploader: found.uploader, thumbnail: found.thumbnail, source: 'youtube' };
}

/** Downloads a song as MP3 or M4A into the app's files (Files → Audio). */
export function downloadSong(
  song: SongResult,
  format: 'mp3' | 'm4a',
  onProgress: (fraction: number | null, stage: string) => void,
  onSaved: (kept: KeptFile) => Promise<void>,
) {
  const title = song.source === 'catalog' && song.uploader ? `${song.title} - ${song.uploader}` : song.title;
  const found: VideoFound = { site: song.source, url: song.url, title, duration: song.duration, options: [] };
  const option: VideoOption = {
    key: format,
    label: format.toUpperCase(),
    detail: '',
    kind: 'audio',
    format: format === 'm4a' ? 'ba[ext=m4a]/ba/b' : 'ba/b',
    audio: format,
  };
  return downloadVideo(found, option, onProgress, onSaved);
}
