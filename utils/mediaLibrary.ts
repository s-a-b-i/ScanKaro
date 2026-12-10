/**
 * The media library's data: videos and audio on the phone (expo-media-library) and the ones kept
 * in the app (tool results and downloads, toolFiles.ts), as one item shape. Also the small caches
 * the list needs: file sizes and video thumbnails, both read lazily and kept in memory.
 */
import * as MediaLibrary from 'expo-media-library';
import * as VideoThumbnails from 'expo-video-thumbnails';

import type { MediaKind, MediaRef } from './playbackStore';
import { deleteKept, KeptFile, listKept, sizeOf } from './toolFiles';

export type LibraryItem = {
  /** Unique in a list: "d:<asset id>" or "k:<kept id>". */
  key: string;
  uri: string;
  title: string;
  kind: MediaKind;
  /** Seconds; 0 when not known (app files until they are played once). */
  duration: number;
  /** ms since epoch */
  createdAt: number;
  width?: number;
  height?: number;
  source: 'device' | 'kept';
  assetId?: string;
  keptId?: string;
  /** For kept files: the tool's output or a download. */
  keptSource?: KeptFile['source'];
  keptSize?: number;
  mimeType?: string;
};

export type SortKey = 'newest' | 'oldest' | 'name' | 'size' | 'duration';

export function toRef(item: { uri: string; title: string; kind: MediaKind }): MediaRef {
  return { uri: item.uri, title: item.title, kind: item.kind };
}

// Permission

const GRANULAR: MediaLibrary.GranularPermission[] = ['video', 'audio'];

export type MediaPermission = { granted: boolean; canAskAgain: boolean };

export async function getMediaPermission(): Promise<MediaPermission> {
  const p = await MediaLibrary.getPermissionsAsync(false, GRANULAR);
  return { granted: p.granted, canAskAgain: p.canAskAgain };
}

export async function requestMediaPermission(): Promise<MediaPermission> {
  const p = await MediaLibrary.requestPermissionsAsync(false, GRANULAR);
  return { granted: p.granted, canAskAgain: p.canAskAgain };
}

// Phone media

function assetToItem(a: MediaLibrary.Asset, kind: MediaKind): LibraryItem {
  return {
    key: `d:${a.id}`,
    uri: a.uri,
    title: a.filename,
    kind,
    duration: a.duration ?? 0,
    // creationTime is ms; some files report 0, then the modification time is the best we have.
    createdAt: a.creationTime || a.modificationTime || 0,
    width: a.width || undefined,
    height: a.height || undefined,
    source: 'device',
    assetId: a.id,
  };
}

const PAGE = 300;
const MAX_ITEMS = 20000;

/**
 * Reads all of one kind from the phone, newest first, a page at a time. `onPage` gets the list so
 * far after every page, so the first ones show at once. Returns a cancel function.
 */
export function loadDeviceMedia(
  kind: MediaKind,
  onPage: (items: LibraryItem[], done: boolean, total: number) => void,
  onError: (e: unknown) => void,
): () => void {
  let cancelled = false;
  void (async () => {
    const items: LibraryItem[] = [];
    let after: string | undefined;
    try {
      for (;;) {
        const page = await MediaLibrary.getAssetsAsync({
          first: PAGE,
          after,
          mediaType: kind === 'video' ? MediaLibrary.MediaType.video : MediaLibrary.MediaType.audio,
          sortBy: [[MediaLibrary.SortBy.creationTime, false]],
        });
        if (cancelled) return;
        for (const a of page.assets) items.push(assetToItem(a, kind));
        const done = !page.hasNextPage || items.length >= MAX_ITEMS || !page.assets.length;
        onPage(items.slice(), done, page.totalCount);
        if (done) return;
        after = page.endCursor;
      }
    } catch (e) {
      if (!cancelled) onError(e);
    }
  })();
  return () => {
    cancelled = true;
  };
}

// App files

export function keptToItem(f: KeptFile): LibraryItem | null {
  if (f.kind !== 'video' && f.kind !== 'audio') return null;
  return {
    key: `k:${f.id}`,
    uri: f.uri,
    title: f.name,
    kind: f.kind,
    duration: 0,
    createdAt: f.createdAt,
    source: 'kept',
    keptId: f.id,
    keptSource: f.source,
    keptSize: f.size,
    mimeType: f.mimeType,
  };
}

/** Video and audio kept in the app: downloads and tool results. */
export async function listKeptMedia(): Promise<LibraryItem[]> {
  const all = await listKept();
  return all.map(keptToItem).filter((x): x is LibraryItem => !!x);
}

// Sizes

const sizes = new Map<string, number>();

/** Bytes, read once per file (0 when it can't be read). */
export function itemSize(item: Pick<LibraryItem, 'uri' | 'keptSize'>): number {
  if (item.keptSize) return item.keptSize;
  let s = sizes.get(item.uri);
  if (s === undefined) {
    s = sizeOf(item.uri);
    sizes.set(item.uri, s);
  }
  return s;
}

export function knownSize(uri: string): number | undefined {
  return sizes.get(uri);
}

// Video thumbnails

export type Thumb = { uri: string; width: number; height: number };

const thumbs = new Map<string, Promise<Thumb | null>>();
const thumbDone = new Map<string, Thumb | null>();
let running = 0;
const waiting: (() => void)[] = [];

function slot(): Promise<void> {
  if (running < 3) {
    running++;
    return Promise.resolve();
  }
  return new Promise((r) => waiting.push(r));
}

function release() {
  const next = waiting.shift();
  if (next) next();
  else running--;
}

/** A frame from about a second in, made once per video (three at a time) and kept for the session. */
export function videoThumb(uri: string): Promise<Thumb | null> {
  let p = thumbs.get(uri);
  if (!p) {
    p = (async () => {
      await slot();
      try {
        const r = await VideoThumbnails.getThumbnailAsync(uri, { time: 1000, quality: 0.5 });
        return { uri: r.uri, width: r.width, height: r.height };
      } catch {
        try {
          // Very short clips: the first frame.
          const r = await VideoThumbnails.getThumbnailAsync(uri, { time: 0, quality: 0.5 });
          return { uri: r.uri, width: r.width, height: r.height };
        } catch {
          return null;
        }
      } finally {
        release();
      }
    })();
    thumbs.set(uri, p);
    void p.then((t) => thumbDone.set(uri, t));
  }
  return p;
}

/** The thumbnail if it is ready already (no flicker when a row scrolls back in). */
export function readyThumb(uri: string): Thumb | null | undefined {
  return thumbDone.get(uri);
}

// Sorting and search

export function sortItems(items: LibraryItem[], sort: SortKey, durations?: Record<string, number>): LibraryItem[] {
  const dur = (i: LibraryItem) => i.duration || durations?.[i.uri] || 0;
  const out = items.slice();
  switch (sort) {
    case 'newest':
      return out.sort((a, b) => b.createdAt - a.createdAt);
    case 'oldest':
      return out.sort((a, b) => a.createdAt - b.createdAt);
    case 'name':
      return out.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }));
    case 'size':
      return out.sort((a, b) => itemSize(b) - itemSize(a));
    case 'duration':
      return out.sort((a, b) => dur(b) - dur(a));
  }
}

export function filterItems(items: LibraryItem[], query: string): LibraryItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter((i) => i.title.toLowerCase().includes(q));
}

// Details and delete

export type Details = { path: string; size: number; width?: number; height?: number; createdAt: number; duration: number };

export async function itemDetails(item: LibraryItem): Promise<Details> {
  let path = item.uri;
  let width = item.width;
  let height = item.height;
  let duration = item.duration;
  if (item.source === 'device' && item.assetId) {
    try {
      const info = await MediaLibrary.getAssetInfoAsync(item.assetId);
      path = info.localUri ?? info.uri;
      width = info.width || width;
      height = info.height || height;
      duration = info.duration || duration;
    } catch {
      // Keep what the list knew.
    }
  }
  if (item.kind === 'video' && (!width || !height)) {
    const t = await videoThumb(item.uri);
    if (t) {
      width = t.width;
      height = t.height;
    }
  }
  let readable = path;
  try {
    readable = decodeURIComponent(path.replace(/^file:\/\//, ''));
  } catch {
    readable = path.replace(/^file:\/\//, '');
  }
  return { path: readable, size: itemSize(item), width, height, createdAt: item.createdAt, duration };
}

/**
 * Deletes a file. Phone media goes through the system's own confirmation (Android asks the user);
 * returns false when they declined.
 */
export async function deleteItem(item: LibraryItem): Promise<boolean> {
  if (item.source === 'device' && item.assetId) {
    return MediaLibrary.deleteAssetsAsync([item.assetId]);
  }
  if (item.keptId) {
    await deleteKept([item.keptId]);
    return true;
  }
  return false;
}
