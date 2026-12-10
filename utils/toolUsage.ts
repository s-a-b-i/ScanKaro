/**
 * Which tools the user opens and stars, for the Tools hub's Recent, Favorites and Popular rows.
 * Kept on the phone (AsyncStorage); nothing leaves the device.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

const KEY = 'scankaro.toolUsage.v1';
const MAX_RECENT = 8;

export type ToolUsage = {
  /** Tool keys, most recent first. */
  recent: string[];
  favorites: string[];
  /** Times each tool was opened. */
  counts: Record<string, number>;
};

const EMPTY: ToolUsage = { recent: [], favorites: [], counts: {} };

let state: ToolUsage | null = null;
const listeners = new Set<(u: ToolUsage) => void>();

async function load(): Promise<ToolUsage> {
  if (state) return state;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<ToolUsage>) : {};
    state = { recent: parsed.recent ?? [], favorites: parsed.favorites ?? [], counts: parsed.counts ?? {} };
  } catch {
    state = { ...EMPTY };
  }
  return state;
}

async function save(next: ToolUsage) {
  state = next;
  listeners.forEach((l) => l(next));
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Not critical: the rows simply start fresh next time.
  }
}

export async function recordToolUse(key: string) {
  const u = await load();
  await save({
    ...u,
    recent: [key, ...u.recent.filter((k) => k !== key)].slice(0, MAX_RECENT),
    counts: { ...u.counts, [key]: (u.counts[key] ?? 0) + 1 },
  });
}

/** Adds or removes a favorite. Returns whether it is a favorite now. */
export async function toggleFavoriteTool(key: string): Promise<boolean> {
  const u = await load();
  const on = !u.favorites.includes(key);
  await save({ ...u, favorites: on ? [...u.favorites, key] : u.favorites.filter((k) => k !== key) });
  return on;
}

export function useToolUsage(): ToolUsage {
  const [u, setU] = useState<ToolUsage>(state ?? EMPTY);
  useEffect(() => {
    listeners.add(setU);
    void load().then(setU);
    return () => {
      listeners.delete(setU);
    };
  }, []);
  return u;
}
