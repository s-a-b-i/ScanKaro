// Client for the DoItAll download service (website/server/downloader.mjs), used for sites like YouTube,
// Instagram, TikTok, Facebook, X and Vimeo that a browser cannot download from directly.

// The extension's options page can point the site at another download server (localStorage 'doitall.downloaderUrl').
const custom = (() => {
  try {
    return localStorage.getItem('doitall.downloaderUrl') || '';
  } catch {
    return '';
  }
})();
const BASE = (custom || ((import.meta.env.VITE_DOWNLOADER_URL as string | undefined) ?? '')).replace(/\/$/, '') + '/api/dl';

export type SiteOption = { id: string; label: string; detail: string; size: number | null };
export type SiteInfo = {
  title: string;
  uploader: string;
  site: string;
  duration: number;
  thumbnail: string;
  url: string;
  video: SiteOption[];
  audio: SiteOption[];
};

export class ServiceDown extends Error {}

async function call<T>(path: string, init?: RequestInit, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, { ...init, signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ServiceDown(serviceDownText());
  }
  const isJson = res.headers.get('content-type')?.includes('json');
  const body = isJson ? await res.json().catch(() => ({})) : {};
  if (res.status === 503 || (!isJson && res.status >= 500)) throw new ServiceDown(serviceDownText());
  if (!res.ok) throw new Error(body.error || `The download service answered ${res.status}.`);
  return body as T;
}

export function serviceDownText() {
  return import.meta.env.DEV
    ? 'The download service isn’t ready. Install yt-dlp (pip install yt-dlp imageio-ffmpeg), and in the website folder run “npm run server”.'
    : 'Downloads from this site are not available right now. Try again later.';
}

export const getInfo = (url: string, signal?: AbortSignal) => call<SiteInfo>(`/info?url=${encodeURIComponent(url)}`, undefined, signal);

export async function downloadFromSite(
  info: SiteInfo,
  kind: 'video' | 'audio',
  quality: string,
  signal: AbortSignal,
  onProgress: (fraction: number | null, label: string) => void,
): Promise<{ blob: Blob; name: string }> {
  const { id } = await call<{ id: string }>(
    '/start',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: info.url, kind, quality, title: info.title }) },
    signal,
  );
  const stopOnAbort = () => void fetch(`${BASE}/job/${id}`, { method: 'DELETE' }).catch(() => {});
  signal.addEventListener('abort', stopOnAbort);
  try {
    // 1. The server downloads (and merges or converts). That is about 85% of the bar.
    for (;;) {
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      const j = await call<{ state: string; percent: number; label: string; error: string | null; name: string; size: number }>(`/job/${id}`, undefined, signal);
      if (j.state === 'error') throw new Error(j.error || 'The download failed.');
      if (j.state === 'done') break;
      onProgress(j.state === 'processing' ? 0.85 : (j.percent / 100) * 0.85, j.label);
      await new Promise((r) => setTimeout(r, 800));
    }
    // 2. The browser fetches the finished file.
    const res = await fetch(`${BASE}/file/${id}`, { signal });
    if (!res.ok || !res.body) throw new Error('Could not fetch the finished file. Try again.');
    const total = Number(res.headers.get('content-length')) || 0;
    const name = decodeURIComponent(res.headers.get('x-file-name') || '') || `${info.title}.${kind === 'audio' ? 'mp3' : 'mp4'}`;
    const reader = res.body.getReader();
    const chunks: BlobPart[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      onProgress(total ? 0.85 + 0.15 * (got / total) : null, `Saving to your device… ${Math.round(got / 1048576)} MB${total ? ` of ${Math.round(total / 1048576)} MB` : ''}`);
    }
    return { blob: new Blob(chunks, { type: res.headers.get('content-type') || 'application/octet-stream' }), name };
  } finally {
    signal.removeEventListener('abort', stopOnAbort);
  }
}

/**
 * Server-side download for a direct browser download: the server fetches (and merges or converts) the file, then
 * returns its address. Opening that address saves the file straight to the visitor's Downloads folder.
 */
export async function prepareSiteDownload(
  info: SiteInfo,
  kind: 'video' | 'audio',
  quality: string,
  signal: AbortSignal,
  onProgress: (fraction: number | null, label: string) => void,
): Promise<{ href: string; name: string; size: number }> {
  const { id } = await call<{ id: string }>(
    '/start',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: info.url, kind, quality, title: info.title }) },
    signal,
  );
  const stopOnAbort = () => void fetch(`${BASE}/job/${id}`, { method: 'DELETE' }).catch(() => {});
  signal.addEventListener('abort', stopOnAbort);
  try {
    for (;;) {
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      const j = await call<{ state: string; percent: number; label: string; error: string | null; name: string; size: number }>(`/job/${id}`, undefined, signal);
      if (j.state === 'error') throw new Error(j.error || 'The download failed.');
      if (j.state === 'done') return { href: `${BASE}/file/${id}`, name: j.name, size: j.size };
      onProgress(j.state === 'processing' ? 0.95 : j.percent / 100, j.state === 'processing' ? j.label : `Preparing your file… ${Math.round(j.percent)}%`);
      await new Promise((r) => setTimeout(r, 700));
    }
  } finally {
    signal.removeEventListener('abort', stopOnAbort);
  }
}

/** Start a native browser download of a URL (the server sends it as an attachment). */
export function saveFromUrl(href: string, name: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export type FoundItem = { id: string; url: string; title: string; channel: string; duration: number; views: number; thumbnail: string };

/** Search YouTube through the DoItAll service (songs and videos). */
export const searchMedia = (q: string, signal?: AbortSignal) => call<{ items: FoundItem[] }>(`/search?q=${encodeURIComponent(q)}`, undefined, signal).then((r) => r.items);

/** Address the browser's audio/video element can play: the service streams it with seeking support. */
export const streamUrl = (url: string, kind: 'audio' | 'video') => `${BASE}/stream?kind=${kind}&url=${encodeURIComponent(url)}`;

export type ProfileItem = { id: string; url: string; title: string; duration: number; views: number; thumbnail: string };
export type ProfileInfo = { title: string; uploader: string; site: string; items: ProfileItem[]; mayHaveMore: boolean };

/** The public videos of a profile or channel (TikTok, YouTube and more). */
export const getProfile = (url: string, limit: number, signal?: AbortSignal) => call<ProfileInfo>(`/profile?url=${encodeURIComponent(url)}&limit=${limit}`, undefined, signal);
