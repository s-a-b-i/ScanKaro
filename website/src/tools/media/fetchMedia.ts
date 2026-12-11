// Fetching media straight from a link: direct files and HLS (.m3u8) streams.
// No site-specific extractors: if a site blocks browser requests, we say so.

export const BLOCKED = "This site doesn't allow downloads from a web browser.";
export const DOWNLOAD_SOURCE = 'Video downloader';

export class BlockedError extends Error {
  constructor(detail?: string) {
    super(detail ? `${BLOCKED} ${detail}` : BLOCKED);
  }
}

const MEDIA_EXT = /\.(mp4|m4v|mov|webm|mkv|3gp|avi|mp3|m4a|aac|wav|ogg|oga|opus|flac|weba)(?:$|[?#])/i;
const HLS_EXT = /\.m3u8(?:$|[?#])/i;

export function normalizeLink(text: string): string | null {
  let t = text.trim();
  // Shared text often has words around the link.
  const m = /https?:\/\/[^\s<>"']+/i.exec(t);
  if (m) t = m[0];
  else if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(t)) t = `https://${t}`;
  else return null;
  try {
    const u = new URL(t);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

export type Probe =
  | { kind: 'direct'; url: string; type: string; size: number | null; name: string }
  | { kind: 'hls'; url: string; text: string }
  | { kind: 'page' };

function nameFrom(url: string, disposition: string | null, type: string): string {
  let name = '';
  const cd = disposition && /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  if (cd) {
    try {
      name = decodeURIComponent(cd[1]);
    } catch {
      name = cd[1];
    }
  }
  if (!name) {
    try {
      name = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
    } catch {
      name = '';
    }
  }
  name = name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'download';
  if (!/\.[a-z0-9]{2,5}$/i.test(name)) {
    const ext = EXT_BY_TYPE[type.split(';')[0].trim()] ?? (type.startsWith('audio/') ? 'mp3' : 'mp4');
    name += `.${ext}`;
  }
  return name;
}

const EXT_BY_TYPE: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-matroska': 'mkv',
  'video/3gpp': '3gp',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'weba',
  'audio/flac': 'flac',
};

const isHlsType = (t: string) => /mpegurl/i.test(t);
const isMediaType = (t: string) => /^(video|audio)\//i.test(t);

async function headers(url: string, signal: AbortSignal): Promise<Response> {
  try {
    const r = await fetch(url, { method: 'HEAD', signal });
    if (r.ok) return r;
  } catch (e) {
    if (signal.aborted) throw e;
  }
  // Some servers refuse HEAD. Ask for the first byte instead, then stop.
  const ctrl = new AbortController();
  signal.addEventListener('abort', () => ctrl.abort());
  const r = await fetch(url, { headers: { Range: 'bytes=0-0' }, signal: ctrl.signal });
  setTimeout(() => ctrl.abort(), 0);
  return r;
}

/** Work out what a link points at. Throws BlockedError when the browser can't reach it. */
export async function probeLink(url: string, signal: AbortSignal): Promise<Probe> {
  if (HLS_EXT.test(url)) return { kind: 'hls', url, text: await fetchText(url, signal) };
  let r: Response;
  try {
    r = await headers(url, signal);
  } catch (e) {
    if (signal.aborted) throw e;
    throw new BlockedError();
  }
  if (!r.ok && r.status !== 206) {
    if (r.status === 403 || r.status === 401) throw new BlockedError();
    throw new Error(`The link did not work (error ${r.status}).`);
  }
  const type = (r.headers.get('content-type') || '').toLowerCase();
  if (isHlsType(type)) return { kind: 'hls', url: r.url || url, text: await fetchText(r.url || url, signal) };
  let size: number | null = null;
  const range = r.headers.get('content-range');
  if (range && /\/(\d+)/.test(range)) size = Number(/\/(\d+)/.exec(range)![1]);
  else if (r.headers.get('content-length') && r.status !== 206) size = Number(r.headers.get('content-length'));
  const finalUrl = r.url || url;
  const media = isMediaType(type) || ((type === '' || type.includes('octet-stream') || type.includes('binary')) && MEDIA_EXT.test(finalUrl));
  if (!media) return { kind: 'page' };
  const guessed = isMediaType(type) ? type.split(';')[0] : MEDIA_EXT.test(finalUrl) ? typeFromExt(finalUrl) : 'video/mp4';
  return { kind: 'direct', url: finalUrl, type: guessed, size: size && size > 1 ? size : null, name: nameFrom(finalUrl, r.headers.get('content-disposition'), guessed) };
}

function typeFromExt(url: string): string {
  const ext = (MEDIA_EXT.exec(url)?.[1] ?? 'mp4').toLowerCase();
  const map: Record<string, string> = {
    mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', '3gp': 'video/3gpp', avi: 'video/x-msvideo',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', weba: 'audio/webm',
  };
  return map[ext] ?? 'video/mp4';
}

async function fetchText(url: string, signal: AbortSignal): Promise<string> {
  let r: Response;
  try {
    r = await fetch(url, { signal });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new BlockedError();
  }
  if (!r.ok) {
    if (r.status === 403 || r.status === 401) throw new BlockedError();
    throw new Error(`The link did not work (error ${r.status}).`);
  }
  return r.text();
}

export async function fetchBytes(url: string, signal: AbortSignal, onBytes?: (received: number, total: number | null) => void): Promise<Uint8Array<ArrayBuffer>> {
  let r: Response;
  try {
    r = await fetch(url, { signal });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new BlockedError();
  }
  if (!r.ok) {
    if (r.status === 403 || r.status === 401) throw new BlockedError();
    throw new Error(`Download failed (error ${r.status}).`);
  }
  const total = Number(r.headers.get('content-length')) || null;
  if (!r.body) {
    const b = new Uint8Array(await r.arrayBuffer());
    onBytes?.(b.length, total);
    return b;
  }
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onBytes?.(received, total);
  }
  const out = new Uint8Array(received);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

/** Download a direct file with a byte-count progress. */
export async function downloadDirect(url: string, type: string, signal: AbortSignal, onBytes: (received: number, total: number | null) => void): Promise<Blob> {
  // Stream into chunks so we don't keep two full copies.
  let r: Response;
  try {
    r = await fetch(url, { signal });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new BlockedError();
  }
  if (!r.ok) {
    if (r.status === 403 || r.status === 401) throw new BlockedError();
    throw new Error(`Download failed (error ${r.status}).`);
  }
  const total = Number(r.headers.get('content-length')) || null;
  if (!r.body) return new Blob([await r.arrayBuffer()], { type });
  const reader = r.body.getReader();
  const parts: BlobPart[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value as Uint8Array<ArrayBuffer>);
    received += value.length;
    onBytes(received, total);
  }
  return new Blob(parts, { type });
}

// ---------------------------------------------------------------- HLS
export type Variant = {
  url: string;
  bandwidth: number;
  width?: number;
  height?: number;
  codecs?: string;
  audioGroup?: string;
  /** seconds, filled in after reading the variant's playlist */
  duration?: number;
};
export type AudioRendition = { group: string; name: string; url: string; isDefault: boolean };
export type Master = { variants: Variant[]; audio: AudioRendition[] };

function attrs(line: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out[m[1]] = m[2].replace(/^"|"$/g, '');
  return out;
}
const resolve = (uri: string, base: string) => new URL(uri, base).href;

export function parseMaster(text: string, base: string): Master | null {
  if (!/#EXT-X-STREAM-INF/.test(text)) return null;
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const variants: Variant[] = [];
  const audio: AudioRendition[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith('#EXT-X-STREAM-INF:')) {
      const a = attrs(l.slice(18));
      let j = i + 1;
      while (j < lines.length && (!lines[j] || lines[j].startsWith('#'))) j++;
      if (j >= lines.length) break;
      const res = /^(\d+)x(\d+)$/.exec(a.RESOLUTION ?? '');
      variants.push({
        url: resolve(lines[j], base),
        bandwidth: Number(a['AVERAGE-BANDWIDTH'] || a.BANDWIDTH || 0),
        width: res ? Number(res[1]) : undefined,
        height: res ? Number(res[2]) : undefined,
        codecs: a.CODECS,
        audioGroup: a.AUDIO,
      });
      i = j;
    } else if (l.startsWith('#EXT-X-MEDIA:')) {
      const a = attrs(l.slice(13));
      if (a.TYPE === 'AUDIO' && a.URI) audio.push({ group: a['GROUP-ID'], name: a.NAME ?? '', url: resolve(a.URI, base), isDefault: a.DEFAULT === 'YES' });
    }
  }
  // Drop exact duplicates (same URL), keep the best first.
  const seen = new Set<string>();
  const uniq = variants.filter((v) => (seen.has(v.url) ? false : (seen.add(v.url), true)));
  uniq.sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || b.bandwidth - a.bandwidth);
  return { variants: uniq, audio };
}

export type Segment = { url: string; duration: number; key?: { method: string; url?: string; iv?: Uint8Array }; seq: number };
export type MediaPlaylist = { segments: Segment[]; init?: string; duration: number; live: boolean; unsupported?: string };

export function parseMedia(text: string, base: string): MediaPlaylist {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const segments: Segment[] = [];
  let seq = 0;
  let dur = 0;
  let key: Segment['key'];
  let init: string | undefined;
  let unsupported: string | undefined;
  let total = 0;
  for (const l of lines) {
    if (l.startsWith('#EXT-X-MEDIA-SEQUENCE:')) seq = Number(l.slice(22)) || 0;
    else if (l.startsWith('#EXTINF:')) dur = parseFloat(l.slice(8)) || 0;
    else if (l.startsWith('#EXT-X-KEY:')) {
      const a = attrs(l.slice(11));
      if (a.METHOD === 'NONE') key = undefined;
      else if (a.METHOD === 'AES-128') {
        let iv: Uint8Array | undefined;
        if (a.IV) {
          const hex = a.IV.replace(/^0x/i, '').padStart(32, '0');
          iv = new Uint8Array(16);
          for (let i = 0; i < 16; i++) iv[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        }
        key = { method: 'AES-128', url: a.URI ? resolve(a.URI, base) : undefined, iv };
      } else unsupported = 'This stream is protected and cannot be saved.';
    } else if (l.startsWith('#EXT-X-MAP:')) {
      const a = attrs(l.slice(11));
      if (a.URI) init = resolve(a.URI, base);
      if (a.BYTERANGE) unsupported = 'This kind of stream is not supported yet.';
    } else if (l.startsWith('#EXT-X-BYTERANGE')) unsupported = 'This kind of stream is not supported yet.';
    else if (l && !l.startsWith('#')) {
      segments.push({ url: resolve(l, base), duration: dur, key, seq: seq++ });
      total += dur;
      dur = 0;
    }
  }
  return { segments, init, duration: total, live: !/#EXT-X-ENDLIST/.test(text) && !/#EXT-X-PLAYLIST-TYPE:VOD/.test(text), unsupported };
}

export async function loadMediaPlaylist(url: string, signal: AbortSignal): Promise<MediaPlaylist> {
  return parseMedia(await fetchText(url, signal), url);
}

/** Download every segment (4 at a time), decrypting AES-128 ones, and join them. */
export async function downloadSegments(
  pl: MediaPlaylist,
  signal: AbortSignal,
  onProgress: (done: number, total: number, bytes: number) => void,
): Promise<Uint8Array<ArrayBuffer>[]> {
  if (pl.unsupported) throw new Error(pl.unsupported);
  const keys = new Map<string, Promise<CryptoKey>>();
  const getKey = (u: string) => {
    if (!keys.has(u))
      keys.set(
        u,
        fetchBytes(u, signal).then((raw) => crypto.subtle.importKey('raw', raw, { name: 'AES-CBC' }, false, ['decrypt'])),
      );
    return keys.get(u)!;
  };
  const out: Uint8Array<ArrayBuffer>[] = new Array(pl.segments.length);
  let done = 0;
  let bytes = 0;
  let next = 0;
  const worker = async () => {
    while (next < pl.segments.length) {
      const i = next++;
      const s = pl.segments[i];
      let data = await fetchBytes(s.url, signal);
      if (s.key?.method === 'AES-128' && s.key.url) {
        const iv = s.key.iv ?? (() => {
          const v = new Uint8Array(16);
          new DataView(v.buffer).setUint32(12, s.seq);
          return v;
        })();
        const k = await getKey(s.key.url);
        data = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: iv as Uint8Array<ArrayBuffer> }, k, data));
      }
      out[i] = data;
      done++;
      bytes += data.length;
      onProgress(done, pl.segments.length, bytes);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, pl.segments.length) }, worker));
  if (pl.init) out.unshift(await fetchBytes(pl.init, signal));
  return out;
}
