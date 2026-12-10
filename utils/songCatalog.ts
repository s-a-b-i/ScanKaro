/**
 * Live song search for the Songs screen, from free public music catalogues that need no key:
 * Deezer and iTunes (title, artist, album, cover, a 30-second preview), plus YouTube's search
 * suggestions for the words under the search box. The song itself is then saved from YouTube
 * (utils/videoSites.ts), found by its title and artist.
 */
import type { SongResult } from './videoSites';

const TIMEOUT_MS = 8000;

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(t);
    signal?.removeEventListener('abort', onAbort);
  }
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/feat\..*$/, '')
    .replace(/[^a-z0-9؀-ۿऀ-ॿ]+/g, ' ')
    .trim();

type DeezerTrack = {
  id: number;
  title: string;
  duration: number;
  preview?: string;
  artist?: { name?: string };
  album?: { title?: string; cover_medium?: string; cover_big?: string };
};

type ItunesTrack = {
  trackId: number;
  trackName: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
};

/** The YouTube search for a catalogue song (yt-dlp takes it as a link). */
export function youtubeQueryFor(title: string, artist?: string) {
  return `ytsearch1:${artist ? `${artist} - ` : ''}${title} audio`;
}

function fromDeezer(t: DeezerTrack): SongResult {
  const artist = t.artist?.name ?? '';
  return {
    id: `dz-${t.id}`,
    title: t.title,
    url: youtubeQueryFor(t.title, artist),
    duration: t.duration || 0,
    uploader: artist,
    album: t.album?.title,
    thumbnail: t.album?.cover_medium ?? t.album?.cover_big,
    preview: t.preview || undefined,
    source: 'catalog',
  };
}

function fromItunes(t: ItunesTrack): SongResult {
  const artist = t.artistName ?? '';
  return {
    id: `it-${t.trackId}`,
    title: t.trackName,
    url: youtubeQueryFor(t.trackName, artist),
    duration: Math.round((t.trackTimeMillis ?? 0) / 1000),
    uploader: artist,
    album: t.collectionName,
    thumbnail: t.artworkUrl100?.replace('100x100', '300x300'),
    preview: t.previewUrl || undefined,
    source: 'catalog',
  };
}

/** Songs matching `query` (title, artist or both), best matches first. Never throws. */
export async function searchCatalog(query: string, signal?: AbortSignal): Promise<SongResult[]> {
  const q = encodeURIComponent(query.trim());
  if (!q) return [];
  const [deezer, itunes] = await Promise.all([
    getJson<{ data?: DeezerTrack[] }>(`https://api.deezer.com/search?q=${q}&limit=25`, signal)
      .then((r) => (r.data ?? []).map(fromDeezer))
      .catch(() => [] as SongResult[]),
    getJson<{ results?: ItunesTrack[] }>(`https://itunes.apple.com/search?term=${q}&media=music&entity=song&limit=25`, signal)
      .then((r) => (r.results ?? []).filter((t) => t.trackName).map(fromItunes))
      .catch(() => [] as SongResult[]),
  ]);
  // Deezer first (wide catalogue), then iTunes songs it doesn't have.
  const seen = new Set<string>();
  const out: SongResult[] = [];
  for (const s of [...deezer, ...itunes]) {
    const k = `${norm(s.uploader ?? '')}|${norm(s.title)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out.slice(0, 40);
}

/** What people search on YouTube starting with `query` (for the suggestions). Never throws. */
export async function searchSuggestions(query: string, signal?: AbortSignal): Promise<string[]> {
  const q = encodeURIComponent(query.trim());
  if (!q) return [];
  try {
    const r = await getJson<[string, string[]]>(`https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${q}`, signal);
    return (r[1] ?? []).filter((s) => s.toLowerCase() !== query.trim().toLowerCase()).slice(0, 6);
  } catch {
    return [];
  }
}
