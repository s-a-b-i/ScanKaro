/**
 * Charts for the Songs home: Apple Music's public most-played lists per country and Deezer's
 * worldwide chart. Free, no key. Kept for the session once loaded.
 */
export type ChartSong = { id: string; title: string; artist: string; artwork?: string };

const TIMEOUT_MS = 8000;
const cache = new Map<string, ChartSong[]>();

async function getJson<T>(url: string): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

/** The most-played songs on Apple Music in `country` (two-letter code, e.g. "pk"). Never throws. */
export async function appleChart(country: string, limit = 20): Promise<ChartSong[]> {
  const key = `apple-${country}-${limit}`;
  const hit = cache.get(key);
  if (hit) return hit;
  try {
    type Feed = { feed?: { results?: { id: string; name: string; artistName: string; artworkUrl100?: string }[] } };
    const url = `https://rss.applemarketingtools.com/api/v2/${country}/music/most-played/${limit}/songs.json`;
    // Apple's feed fails now and then (502): one more try before giving up.
    const r = await getJson<Feed>(url).catch(() => new Promise((ok) => setTimeout(ok, 800)).then(() => getJson<Feed>(url)));
    const songs = (r.feed?.results ?? []).map((s) => ({
      id: `ap-${s.id}`,
      title: s.name,
      artist: s.artistName,
      artwork: s.artworkUrl100?.replace(/\/\d+x\d+bb\./, '/300x300bb.'),
    }));
    if (songs.length) cache.set(key, songs);
    return songs;
  } catch {
    return [];
  }
}

/** Deezer's worldwide top songs. Never throws. */
export async function globalChart(limit = 20): Promise<ChartSong[]> {
  const key = `deezer-${limit}`;
  const hit = cache.get(key);
  if (hit) return hit;
  try {
    type Chart = { data?: { id: number; title: string; artist?: { name?: string }; album?: { cover_big?: string; cover_medium?: string } }[] };
    const r = await getJson<Chart>(`https://api.deezer.com/chart/0/tracks?limit=${limit}`);
    const songs = (r.data ?? []).map((s) => ({
      id: `dz-${s.id}`,
      title: s.title,
      artist: s.artist?.name ?? '',
      artwork: s.album?.cover_medium ?? s.album?.cover_big,
    }));
    if (songs.length) cache.set(key, songs);
    return songs;
  } catch {
    return [];
  }
}
