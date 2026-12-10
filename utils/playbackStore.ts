/**
 * What the media player remembers between launches: favourites, recently played, where each
 * file was left off (resume), durations learnt while playing, and the user's playlists.
 *
 * Everything lives in one AsyncStorage entry, loaded once and kept in memory; screens subscribe
 * with usePlaybackStore() and re-render when anything changes.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

export type MediaKind = 'video' | 'audio';

/** Enough to play a file again and show it in a list. */
export type MediaRef = { uri: string; title: string; kind: MediaKind };

export type RecentEntry = MediaRef & { playedAt: number };

export type Playlist = { id: string; name: string; items: MediaRef[]; createdAt: number; updatedAt: number };

export type ResumeEntry = { position: number; duration: number; at: number };

export type PlaybackState = {
  favorites: MediaRef[];
  recent: RecentEntry[];
  resume: Record<string, ResumeEntry>;
  /** Seconds, learnt when a file is played (app files have no duration in their index). */
  durations: Record<string, number>;
  playlists: Playlist[];
};

const KEY = 'scankaro.playback.v1';
const RECENT_MAX = 50;
const RESUME_MAX = 200;
const DURATIONS_MAX = 1000;
/** Positions this close to the start or the end are not worth resuming from. */
const RESUME_MARGIN = 5;

const EMPTY: PlaybackState = { favorites: [], recent: [], resume: {}, durations: {}, playlists: [] };

let state: PlaybackState | null = null;
let loading: Promise<PlaybackState> | null = null;
const listeners = new Set<(s: PlaybackState) => void>();

export function loadPlayback(): Promise<PlaybackState> {
  if (state) return Promise.resolve(state);
  if (!loading) {
    loading = AsyncStorage.getItem(KEY)
      .then((raw) => {
        const parsed = raw ? (JSON.parse(raw) as Partial<PlaybackState>) : {};
        state = { ...EMPTY, ...parsed };
        return state;
      })
      .catch(() => {
        state = { ...EMPTY };
        return state;
      });
  }
  return loading;
}

let writing: Promise<void> = Promise.resolve();

async function update(fn: (s: PlaybackState) => PlaybackState): Promise<PlaybackState> {
  const current = await loadPlayback();
  const next = fn(current);
  state = next;
  listeners.forEach((l) => l(next));
  // Writes go out in order, so a slow one never overwrites a newer state.
  writing = writing.then(() => AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => undefined));
  await writing;
  return next;
}

export function onPlaybackChange(listener: (s: PlaybackState) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The stored state, kept up to date. Null until the first load finishes. */
export function usePlaybackStore(): PlaybackState | null {
  const [s, setS] = useState<PlaybackState | null>(state);
  useEffect(() => {
    let alive = true;
    void loadPlayback().then((v) => alive && setS(v));
    const off = onPlaybackChange(setS);
    return () => {
      alive = false;
      off();
    };
  }, []);
  return s;
}

// Favourites

export function isFavorite(s: PlaybackState | null, uri: string): boolean {
  return !!s?.favorites.some((f) => f.uri === uri);
}

/** Adds or removes a favourite; returns whether it is a favourite now. */
export async function toggleFavorite(ref: MediaRef): Promise<boolean> {
  let now = false;
  await update((s) => {
    const has = s.favorites.some((f) => f.uri === ref.uri);
    now = !has;
    return { ...s, favorites: has ? s.favorites.filter((f) => f.uri !== ref.uri) : [cleanRef(ref), ...s.favorites] };
  });
  return now;
}

// Recently played

export function addRecent(ref: MediaRef): Promise<PlaybackState> {
  return update((s) => ({
    ...s,
    recent: [{ ...cleanRef(ref), playedAt: Date.now() }, ...s.recent.filter((r) => r.uri !== ref.uri)].slice(0, RECENT_MAX),
  }));
}

export function clearRecent(): Promise<PlaybackState> {
  return update((s) => ({ ...s, recent: [] }));
}

// Resume positions and durations

export async function getResume(uri: string): Promise<ResumeEntry | null> {
  const s = await loadPlayback();
  return s.resume[uri] ?? null;
}

/** Remembers where playback stopped; clears it when the file was (nearly) finished or barely started. */
export function saveResume(uri: string, position: number, duration: number): Promise<PlaybackState> {
  return update((s) => {
    const resume = { ...s.resume };
    if (!Number.isFinite(position) || position < RESUME_MARGIN || (duration > 0 && position > duration - RESUME_MARGIN)) {
      if (!(uri in resume)) return s;
      delete resume[uri];
    } else {
      resume[uri] = { position, duration, at: Date.now() };
      const keys = Object.keys(resume);
      if (keys.length > RESUME_MAX) {
        keys
          .sort((a, b) => resume[a].at - resume[b].at)
          .slice(0, keys.length - RESUME_MAX)
          .forEach((k) => delete resume[k]);
      }
    }
    return { ...s, resume };
  });
}

export function clearResume(uri: string): Promise<PlaybackState> {
  return saveResume(uri, 0, 0);
}

export function rememberDuration(uri: string, seconds: number): Promise<PlaybackState> | void {
  if (!Number.isFinite(seconds) || seconds <= 0) return;
  if (state && Math.abs((state.durations[uri] ?? 0) - seconds) < 0.5) return;
  return update((s) => {
    const durations = { ...s.durations, [uri]: seconds };
    const keys = Object.keys(durations);
    if (keys.length > DURATIONS_MAX) keys.slice(0, keys.length - DURATIONS_MAX).forEach((k) => delete durations[k]);
    return { ...s, durations };
  });
}

// Playlists

function newId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function cleanRef(r: MediaRef): MediaRef {
  return { uri: r.uri, title: r.title, kind: r.kind };
}

export async function createPlaylist(name: string, items: MediaRef[] = []): Promise<Playlist> {
  const p: Playlist = { id: newId(), name: name.trim() || 'Playlist', items: items.map(cleanRef), createdAt: Date.now(), updatedAt: Date.now() };
  await update((s) => ({ ...s, playlists: [p, ...s.playlists] }));
  return p;
}

export function renamePlaylist(id: string, name: string): Promise<PlaybackState> {
  return update((s) => ({
    ...s,
    playlists: s.playlists.map((p) => (p.id === id ? { ...p, name: name.trim() || p.name, updatedAt: Date.now() } : p)),
  }));
}

export function deletePlaylist(id: string): Promise<PlaybackState> {
  return update((s) => ({ ...s, playlists: s.playlists.filter((p) => p.id !== id) }));
}

/** Adds items to a playlist (skipping ones already in it); returns how many were added. */
export async function addToPlaylist(id: string, items: MediaRef[]): Promise<number> {
  let added = 0;
  await update((s) => ({
    ...s,
    playlists: s.playlists.map((p) => {
      if (p.id !== id) return p;
      const fresh = items.filter((i) => !p.items.some((x) => x.uri === i.uri)).map(cleanRef);
      added = fresh.length;
      return { ...p, items: [...p.items, ...fresh], updatedAt: Date.now() };
    }),
  }));
  return added;
}

export function removeFromPlaylist(id: string, uri: string): Promise<PlaybackState> {
  return update((s) => ({
    ...s,
    playlists: s.playlists.map((p) => (p.id === id ? { ...p, items: p.items.filter((i) => i.uri !== uri), updatedAt: Date.now() } : p)),
  }));
}

/** A file was deleted: drop it everywhere it is remembered. */
export function forgetUri(uri: string): Promise<PlaybackState> {
  return update((s) => {
    const resume = { ...s.resume };
    delete resume[uri];
    const durations = { ...s.durations };
    delete durations[uri];
    return {
      favorites: s.favorites.filter((f) => f.uri !== uri),
      recent: s.recent.filter((r) => r.uri !== uri),
      resume,
      durations,
      playlists: s.playlists.map((p) => (p.items.some((i) => i.uri === uri) ? { ...p, items: p.items.filter((i) => i.uri !== uri) } : p)),
    };
  });
}
