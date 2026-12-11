// Files the user makes or adds are kept in the browser (IndexedDB), like the app's own storage.
// Nothing is uploaded anywhere.

export type FileKind = 'pdf' | 'image' | 'audio' | 'video' | 'doc' | 'other';

export type StoredFile = {
  id: string;
  name: string;
  type: string; // MIME type
  size: number;
  kind: FileKind;
  created: number;
  updated: number;
  folder?: string; // folder name, undefined = no folder
  favorite?: boolean;
  trashed?: number; // time it was moved to trash
  locked?: boolean; // in the Locker (encrypted bytes, see lib/locker.ts)
  source?: string; // tool that made it, e.g. "Merge PDFs"
};

type Row = StoredFile & { blob: Blob };

const DB_NAME = 'doitall';
const STORE = 'files';
let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export function kindOf(type: string, name = ''): FileKind {
  const n = name.toLowerCase();
  if (type === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('audio/')) return 'audio';
  if (type.startsWith('video/')) return 'video';
  if (/\.(docx?|xlsx?|pptx?|txt|csv|rtf|odt)$/.test(n) || type.includes('officedocument') || type.startsWith('text/')) return 'doc';
  return 'other';
}

// ---- change notifications, so every screen refreshes when files change ----
const listeners = new Set<() => void>();
export function onFilesChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function changed() {
  listeners.forEach((fn) => fn());
}

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

/** Save a blob as a new file in Files. Returns its record. */
export async function addFile(blob: Blob, name: string, extra: Partial<StoredFile> = {}): Promise<StoredFile> {
  const now = Date.now();
  const type = blob.type || guessType(name);
  const row: Row = {
    id: uid(),
    name,
    type,
    size: blob.size,
    kind: kindOf(type, name),
    created: now,
    updated: now,
    ...extra,
    blob: blob.type ? blob : new Blob([blob], { type }),
  };
  await tx('readwrite', (s) => s.put(row));
  changed();
  const { blob: _b, ...meta } = row;
  return meta;
}

/** All files (without their bytes), newest first. Trashed and locked files are left out unless asked for. */
export async function listFiles(opts: { trashed?: boolean; locked?: boolean } = {}): Promise<StoredFile[]> {
  const rows = await tx<Row[]>('readonly', (s) => s.getAll() as IDBRequest<Row[]>);
  return rows
    .filter((r) => !!r.trashed === !!opts.trashed && !!r.locked === !!opts.locked)
    .map(({ blob: _b, ...meta }) => meta)
    .sort((a, b) => b.updated - a.updated);
}

export async function getFile(id: string): Promise<(StoredFile & { blob: Blob }) | undefined> {
  return tx<Row | undefined>('readonly', (s) => s.get(id) as IDBRequest<Row | undefined>);
}

export async function getBlob(id: string): Promise<Blob> {
  const f = await getFile(id);
  if (!f) throw new Error('File not found');
  return f.blob;
}

export async function updateFile(id: string, patch: Partial<StoredFile> & { blob?: Blob }): Promise<void> {
  const cur = await getFile(id);
  if (!cur) return;
  const next: Row = { ...cur, ...patch, updated: Date.now() } as Row;
  if (patch.blob) next.size = patch.blob.size;
  await tx('readwrite', (s) => s.put(next));
  changed();
}

export const renameFile = (id: string, name: string) => updateFile(id, { name });
export const moveToFolder = (id: string, folder?: string) => updateFile(id, { folder });
export const setFavorite = (id: string, favorite: boolean) => updateFile(id, { favorite });
export const trashFile = (id: string) => updateFile(id, { trashed: Date.now() });
export const restoreFile = (id: string) => updateFile(id, { trashed: undefined });

export async function deleteFile(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id));
  changed();
}

export async function clearAll(): Promise<void> {
  await tx('readwrite', (s) => s.clear());
  localStorage.removeItem(FOLDERS_KEY);
  changed();
}

// ---- folders (names only; a file belongs to at most one) ----
const FOLDERS_KEY = 'doitall.folders';
export function listFolders(): string[] {
  try {
    return JSON.parse(localStorage.getItem(FOLDERS_KEY) || '[]');
  } catch {
    return [];
  }
}
export function addFolder(name: string) {
  const all = listFolders();
  if (!all.includes(name)) localStorage.setItem(FOLDERS_KEY, JSON.stringify([...all, name]));
  changed();
}
export async function removeFolder(name: string) {
  localStorage.setItem(FOLDERS_KEY, JSON.stringify(listFolders().filter((f) => f !== name)));
  for (const f of await listFiles()) if (f.folder === name) await moveToFolder(f.id, undefined);
  changed();
}

export function guessType(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    pdf: 'application/pdf',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    txt: 'text/plain',
    csv: 'text/csv',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    vcf: 'text/vcard',
  };
  return map[ext] ?? 'application/octet-stream';
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDate(t: number): string {
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
