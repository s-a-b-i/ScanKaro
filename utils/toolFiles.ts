/**
 * Results of the image, video, audio and download tools.
 *
 * Tools write their working files to the cache (cleared on the next launch, see tempFiles.ts).
 * A result the user keeps is copied into the app's own "Toolyfy Files" folder and listed in a
 * small index, so the media library and the file manager can show it later. From there it can
 * also be saved to the gallery, to a folder the user picks (e.g. Downloads) or shared.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';

import { saveFilesToDevice } from './saveToDevice';

export type FileKind = 'image' | 'video' | 'audio' | 'document' | 'other';

export type KeptFile = {
  id: string;
  uri: string;
  name: string;
  kind: FileKind;
  mimeType: string;
  size: number;
  createdAt: number;
  /** Where it came from: a tool's output, a download, or a file the user added to Files. */
  source: 'tool' | 'download' | 'import';
  favorite?: boolean;
  /** Tool key or the page/link it was downloaded from. */
  origin?: string;
};

const INDEX_KEY = 'scankaro.keptFiles.v1';
const ROOT_NAME = 'Toolyfy Files';
const FOLDER: Record<FileKind, string> = { image: 'Images', video: 'Videos', audio: 'Audio', document: 'Documents', other: 'Other' };

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  bmp: 'image/bmp',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  '3gp': 'video/3gpp',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  opus: 'audio/opus',
  flac: 'audio/flac',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  zip: 'application/zip',
};

export function extOf(name: string): string {
  const clean = name.split('?')[0].split('#')[0];
  const dot = clean.lastIndexOf('.');
  return dot >= 0 ? clean.slice(dot + 1).toLowerCase() : '';
}

export function mimeOf(name: string): string {
  return MIME_BY_EXT[extOf(name)] ?? 'application/octet-stream';
}

export function kindOf(mimeOrName: string): FileKind {
  const m = mimeOrName.includes('/') ? mimeOrName : mimeOf(mimeOrName);
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  if (m === 'application/pdf' || m.startsWith('text/') || m.includes('officedocument')) return 'document';
  return 'other';
}

export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds % 60);
  const m = Math.floor(seconds / 60) % 60;
  const h = Math.floor(seconds / 3600);
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** File size in bytes, or 0 when it can't be read. */
export function sizeOf(uri: string): number {
  try {
    return new File(uri).size ?? 0;
  } catch {
    return 0;
  }
}

/** A file name without characters that file systems reject. */
export function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120) || 'file';
}

/** `base` + `.ext`, as a new name in the cache (for a tool's working output). */
export function cacheFile(base: string, ext: string): File {
  const f = new File(Paths.cache, `${safeName(base)}-${Date.now().toString(36)}.${ext}`);
  if (f.exists) f.delete();
  return f;
}

function root(): Directory {
  const d = new Directory(Paths.document, ROOT_NAME);
  if (!d.exists) d.create({ intermediates: true });
  return d;
}

export function keptFolder(kind: FileKind): Directory {
  const d = new Directory(root(), FOLDER[kind]);
  if (!d.exists) d.create({ intermediates: true });
  return d;
}

let cache: KeptFile[] | null = null;
const listeners = new Set<() => void>();

export async function listKept(): Promise<KeptFile[]> {
  if (cache) return cache;
  try {
    const raw = await AsyncStorage.getItem(INDEX_KEY);
    const all: KeptFile[] = raw ? JSON.parse(raw) : [];
    // Files deleted outside the app (or by the system) drop out of the list.
    cache = all.filter((f) => {
      try {
        return new File(f.uri).exists;
      } catch {
        return false;
      }
    });
  } catch {
    cache = [];
  }
  return cache;
}

async function writeIndex(next: KeptFile[]) {
  cache = next;
  await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
}

/** Called whenever the kept files change (kept, renamed, moved, deleted). */
export function onKeptChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Picks a name that is not taken in `dir`: "name.ext", "name (2).ext", ... */
function freeName(dir: Directory, name: string): string {
  const ext = extOf(name);
  const base = ext ? name.slice(0, -(ext.length + 1)) : name;
  let candidate = name;
  for (let i = 2; new File(dir, candidate).exists; i++) candidate = ext ? `${base} (${i}).${ext}` : `${base} (${i})`;
  return candidate;
}

/**
 * Keeps a tool's output: copies (or moves, for a cache file) it into the app's files folder and
 * lists it. `name` is the file name to show, with its extension.
 */
export async function keepFile(
  uri: string,
  name: string,
  opts: { source?: KeptFile['source']; origin?: string; mimeType?: string; move?: boolean } = {},
): Promise<KeptFile> {
  const mimeType = opts.mimeType ?? mimeOf(name);
  const kind = kindOf(mimeType);
  const dir = keptFolder(kind);
  const target = new File(dir, freeName(dir, safeName(name)));
  const src = new File(uri);
  if (opts.move && uri.startsWith(Paths.cache.uri)) src.move(target);
  else src.copy(target);
  const entry: KeptFile = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    uri: target.uri,
    name: target.name,
    kind,
    mimeType,
    size: target.size ?? 0,
    createdAt: Date.now(),
    source: opts.source ?? 'tool',
    origin: opts.origin,
  };
  await writeIndex([entry, ...(await listKept())]);
  return entry;
}

export async function renameKept(id: string, newName: string): Promise<KeptFile> {
  const all = await listKept();
  const f = all.find((x) => x.id === id);
  if (!f) throw new Error('That file is no longer here.');
  const ext = extOf(f.name);
  let name = safeName(newName);
  if (ext && extOf(name) !== ext) name = `${name}.${ext}`;
  const file = new File(f.uri);
  const dir = file.parentDirectory;
  const finalName = name === f.name ? name : freeName(dir, name);
  file.rename(finalName);
  const updated = { ...f, name: finalName, uri: new File(dir, finalName).uri };
  await writeIndex(all.map((x) => (x.id === id ? updated : x)));
  return updated;
}

export async function setFavoriteKept(id: string, favorite: boolean): Promise<void> {
  const all = await listKept();
  await writeIndex(all.map((x) => (x.id === id ? { ...x, favorite } : x)));
}

export async function deleteKept(ids: string[]): Promise<void> {
  const all = await listKept();
  for (const f of all.filter((x) => ids.includes(x.id))) {
    try {
      const file = new File(f.uri);
      if (file.exists) file.delete();
    } catch {
      // Already gone.
    }
  }
  await writeIndex(all.filter((x) => !ids.includes(x.id)));
}

/** Folders the user made inside a kind's folder (the file manager's "Move to"). */
export function userFolders(kind: FileKind): string[] {
  return keptFolder(kind)
    .list()
    .filter((e): e is Directory => e instanceof Directory)
    .map((d) => d.name)
    .sort();
}

/** Moves a kept file into `folder` (a sub-folder of its kind's folder; '' = the top). */
export async function moveKept(id: string, folder: string): Promise<KeptFile> {
  const all = await listKept();
  const f = all.find((x) => x.id === id);
  if (!f) throw new Error('That file is no longer here.');
  const base = keptFolder(f.kind);
  const dir = folder ? new Directory(base, safeName(folder)) : base;
  if (!dir.exists) dir.create({ intermediates: true });
  const target = new File(dir, freeName(dir, f.name));
  new File(f.uri).move(target);
  const updated = { ...f, uri: target.uri, name: target.name };
  await writeIndex(all.map((x) => (x.id === id ? updated : x)));
  return updated;
}

/** The sub-folder a kept file sits in ('' = its kind's top folder). */
export function folderOfKept(f: KeptFile): string {
  const base = keptFolder(f.kind).uri.replace(/\/$/, '');
  const parent = new File(f.uri).parentDirectory.uri.replace(/\/$/, '');
  return parent === base ? '' : decodeURIComponent(parent.slice(base.length + 1));
}

/** Saves images and videos into the phone's gallery (album "DoItAll"). */
export async function saveToGallery(uris: string[]): Promise<void> {
  const perm = await MediaLibrary.requestPermissionsAsync(true);
  if (!perm.granted) throw new Error('Allow DoItAll to save to your gallery, then try again.');
  const assets: MediaLibrary.Asset[] = [];
  for (const uri of uris) assets.push(await MediaLibrary.createAssetAsync(uri));
  try {
    const album = await MediaLibrary.getAlbumAsync('DoItAll');
    if (album) await MediaLibrary.addAssetsToAlbumAsync(assets, album, false);
    else if (assets.length) {
      const created = await MediaLibrary.createAlbumAsync('DoItAll', assets[0], false);
      if (assets.length > 1) await MediaLibrary.addAssetsToAlbumAsync(assets.slice(1), created, false);
    }
  } catch {
    // The files are in the gallery already; the album is a nicety.
  }
}

/** Saves files into a folder the user picks (e.g. Downloads). Null when the picker was closed. */
export function saveToFolder(files: { uri: string; name: string; mimeType?: string }[]) {
  return saveFilesToDevice(files.map((f) => ({ uri: f.uri, name: f.name, mimeType: f.mimeType ?? mimeOf(f.name) })));
}

export async function shareFile(uri: string, name: string, mimeType?: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(uri, { mimeType: mimeType ?? mimeOf(name), dialogTitle: name });
}
