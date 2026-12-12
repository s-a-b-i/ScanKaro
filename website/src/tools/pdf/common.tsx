// Local helpers shared by the PDF tools (src/tools/pdf only).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FileThumb, PreviewModal } from '../../lib/preview';
import { BrandLoader } from '../../lib/loaders';
import { PDFDocument, loadPdfJs, pdfBlob, pdfjs } from '../../lib/pdf';
import { Button, FilePicker, Icon, Modal, useInitialFiles, type PickedFile } from '../../lib/ui';
import { formatSize } from '../../lib/store';
import './pdf.css';

export type PdfJsDoc = Awaited<ReturnType<typeof loadPdfJs>>;

/** A PDF ready to work on: the password (if it needed one) and its page count are known. */
export type LoadedPdf = PickedFile & { password?: string; pages: number };

export const isPdfFile = (f: { name: string; blob: Blob }) =>
  f.blob.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
export const isImageFile = (f: { name: string; blob: Blob }) =>
  f.blob.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name);

/** pdfjs error -> 'need' | 'wrong' | null */
export function passwordError(e: unknown): 'need' | 'wrong' | null {
  const err = e as { name?: string; code?: number };
  if (err?.name !== 'PasswordException') return null;
  return err.code === pdfjs.PasswordResponses.INCORRECT_PASSWORD ? 'wrong' : 'need';
}

/** Open with pdf-lib. Handles password-protected files (password, or an empty user password). */
export async function openLib(blob: Blob, password?: string): Promise<PDFDocument> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (password !== undefined && password !== '') {
    try {
      return await PDFDocument.load(bytes, { password, updateMetadata: false });
    } catch (e) {
      if (/password/i.test(String((e as Error)?.message))) throw new Error('Wrong password. Check it and try again.');
      throw e;
    }
  }
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    if ((e as Error)?.name === 'EncryptedPDFError' || /encrypted/i.test(String((e as Error)?.message))) {
      try {
        return await PDFDocument.load(bytes, { password: '', updateMetadata: false });
      } catch {
        throw new Error('This PDF is locked with a password.');
      }
    }
    throw e;
  }
}

export async function saveLib(doc: PDFDocument, useObjectStreams = true): Promise<Blob> {
  return pdfBlob(await doc.save({ useObjectStreams }));
}

/**
 * Parse "1-3, 7, 10-" into 1-based page numbers (in the order typed, no repeats).
 * Throws a readable error when something does not fit.
 */
export function parseRanges(text: string, total: number): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const parts = text.split(/[,;\s]+/).filter(Boolean);
  if (!parts.length) throw new Error('Type the pages you want, like 1-3, 7');
  for (const p of parts) {
    const m = /^(\d*)\s*[-–]\s*(\d*)$/.exec(p) ?? /^(\d+)()$/.exec(p);
    if (!m) throw new Error(`"${p}" is not a page or a range`);
    const single = !p.includes('-') && !p.includes('–');
    const a = m[1] ? Number(m[1]) : 1;
    const b = single ? a : m[2] ? Number(m[2]) : total;
    if (a < 1 || b < 1 || a > total || b > total) throw new Error(`This PDF has ${total} pages, so "${p}" does not fit`);
    const step = a <= b ? 1 : -1;
    for (let n = a; step > 0 ? n <= b : n >= b; n += step)
      if (!seen.has(n)) {
        seen.add(n);
        out.push(n);
      }
  }
  return out;
}

/** Ranges as groups: "1-3, 7" -> [[1,2,3],[7]] (for split). */
export function parseRangeGroups(text: string, total: number): number[][] {
  return text
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = /^(\d*)\s*[-–]\s*(\d*)$/.exec(s);
      if (!m && !/^\d+$/.test(s)) throw new Error(`"${s}" is not a page or a range`);
      const a = m ? (m[1] ? Number(m[1]) : 1) : Number(s);
      const b = m ? (m[2] ? Number(m[2]) : total) : a;
      if (a < 1 || b < 1 || a > total || b > total) throw new Error(`This PDF has ${total} pages, so "${s}" does not fit`);
      const g: number[] = [];
      for (let n = Math.min(a, b); n <= Math.max(a, b); n++) g.push(n);
      return g;
    });
}

/** Compact text for a list of pages: [1,2,3,7] -> "1-3, 7". */
export function rangesText(pages: number[]): string {
  const s = [...pages].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(i === j ? `${s[i]}` : `${s[i]}-${s[j]}`);
    i = j;
  }
  return out.join(', ');
}

/** Lets the browser paint between heavy steps, so long jobs never freeze the page. */
export const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

export function canvasBlob(canvas: HTMLCanvasElement, type = 'image/png', quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The page is too big to make into an image'))), type, quality),
  );
}

/** Render one page of an open pdfjs document onto a new canvas. rotation is absolute (degrees). */
export async function renderPage(doc: PdfJsDoc, n: number, scale: number, rotation?: number): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(n);
  const viewport = page.getViewport({ scale, rotation: rotation ?? page.rotate });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  page.cleanup();
  return canvas;
}

/** Keep one pdfjs document open while a component shows it. */
export function usePdfDoc(file: LoadedPdf | null): PdfJsDoc | null {
  const [doc, setDoc] = useState<PdfJsDoc | null>(null);
  useEffect(() => {
    if (!file) return setDoc(null);
    let alive = true;
    let opened: PdfJsDoc | null = null;
    void loadPdfJs(file.blob, file.password).then(
      (d) => {
        opened = d;
        if (alive) setDoc(d);
        else closeDoc(d);
      },
      (e) => console.error(e),
    );
    return () => {
      alive = false;
      setDoc(null);
      if (opened) closeDoc(opened);
    };
  }, [file]);
  return doc;
}

// Thumbnails render one at a time per document, only when they scroll into view.
const queues = new WeakMap<object, Promise<unknown>>();
function queued<T>(key: object, job: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.then(job, job);
  queues.set(
    key,
    next.catch(() => undefined),
  );
  return next;
}

/** One page thumbnail. rotation is extra turn on top of the page's own rotation. */
export function PageThumb({
  doc,
  page,
  width = 140,
  rotation = 0,
  className = '',
}: {
  doc: PdfJsDoc;
  page: number;
  width?: number;
  rotation?: number;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '300px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    void queued(doc, async () => {
      if (!alive) return;
      const p = await doc.getPage(page);
      const base = p.getViewport({ scale: 1 });
      const scale = (width * Math.min(2, window.devicePixelRatio || 1)) / Math.max(base.width, base.height);
      const c = await renderPage(doc, page, scale);
      if (alive) setUrl(c.toDataURL('image/jpeg', 0.75));
    }).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [doc, page, width, visible]);
  return (
    <div ref={box} className={`pthumb ${className}`} style={{ width, height: width }}>
      {url ? (
        <img src={url} alt={`Page ${page}`} style={{ transform: rotation ? `rotate(${rotation}deg)` : undefined }} />
      ) : (
        <span className="spinner" />
      )}
    </div>
  );
}

/** Asks for a PDF's password. onSubmit returns an error message or null when it worked. */
export function PasswordModal({
  name,
  onSubmit,
  onCancel,
}: {
  name: string;
  onSubmit: (password: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setErr(await onSubmit(pw));
    setBusy(false);
  };
  return (
    <Modal title="This PDF has a password" onClose={onCancel}>
      <form
        className="pdf-stack"
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <p className="muted">Type the password to open {name}.</p>
        <label className="field">
          <span className="field-label">Password</span>
          <input type="password" value={pw} autoFocus onChange={(e) => setPw(e.target.value)} autoComplete="off" />
        </label>
        {err ? (
          <div className="note error">
            <Icon name="error" /> {err}
          </div>
        ) : null}
        <div className="pdf-row">
          <Button type="submit" icon="lock_open" disabled={busy || !pw}>
            Open
          </Button>
          <Button kind="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Check a PDF opens; asks for the password when needed. Returns null if the user cancels. */
export function usePdfOpener() {
  const [ask, setAsk] = useState<{ file: PickedFile; resolve: (f: LoadedPdf | null) => void } | null>(null);
  const open = async (file: PickedFile): Promise<LoadedPdf | null> => {
    try {
      const d = await loadPdfJs(file.blob);
      const pages = d.numPages;
      closeDoc(d);
      return { ...file, pages };
    } catch (e) {
      if (!passwordError(e)) throw new Error(`Could not open ${file.name}. It may be damaged or not a PDF.`);
      return new Promise((resolve) => setAsk({ file, resolve }));
    }
  };
  const modal = ask ? (
    <PasswordModal
      name={ask.file.name}
      onCancel={() => {
        ask.resolve(null);
        setAsk(null);
      }}
      onSubmit={async (password) => {
        try {
          const d = await loadPdfJs(ask.file.blob, password);
          const pages = d.numPages;
          closeDoc(d);
          ask.resolve({ ...ask.file, password, pages });
          setAsk(null);
          return null;
        } catch (e) {
          return passwordError(e) ? 'Wrong password. Check it and try again.' : 'Could not open this PDF.';
        }
      }}
    />
  ) : null;
  return { open, modal };
}

/**
 * Pick one PDF (or take the one passed from Files), unlock it if needed, then call onReady.
 * Shows the picker until a file is ready.
 */
export function PdfInput({
  onReady,
  label = 'Choose a PDF',
  hint,
  accept = 'application/pdf,.pdf',
}: {
  onReady: (f: LoadedPdf) => void;
  label?: string;
  hint?: string;
  accept?: string;
}) {
  const initial = useInitialFiles();
  const { open, modal } = usePdfOpener();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const took = useRef(false);
  const take = async (f: PickedFile) => {
    setErr(null);
    setBusy(true);
    try {
      const ready = await open(f);
      if (ready) onReady(ready);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (took.current || !initial?.length) return;
    const f = initial.find(isPdfFile);
    if (f) {
      took.current = true;
      void take(f);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);
  return (
    <>
      <FilePicker accept={accept} onPick={(fs) => fs[0] && void take(fs[0])} label={label} hint={hint} />
      {busy ? (
        <div className="busy">
          <BrandLoader size={26} /> <span>Opening…</span>
        </div>
      ) : null}
      {err ? (
        <div className="note error">
          <Icon name="error" /> {err}
        </div>
      ) : null}
      {modal}
    </>
  );
}

/** "file.pdf · 12 pages · 1.2 MB" with a Change button. */
export function FileBar({ file, onChange, extra }: { file: LoadedPdf | PickedFile; onChange: () => void; extra?: ReactNode }) {
  const pages = (file as LoadedPdf).pages;
  const [preview, setPreview] = useState(false);
  return (
    <div className="pdf-filebar">
      <FileThumb blob={file.blob} name={file.name} size={58} onClick={() => setPreview(true)} />
      {preview ? <PreviewModal blob={file.blob} name={file.name} onClose={() => setPreview(false)} /> : null}
      <div className="pdf-filebar-name">
        <strong>{file.name}</strong>
        <small className="muted">
          {pages ? <span style={{ marginRight: 10 }}>{`${pages} page${pages === 1 ? '' : 's'}`}</span> : null}
          {formatSize(file.blob.size)}
          {extra}
        </small>
      </div>
      <button className="icon-btn" onClick={() => setPreview(true)} aria-label="Preview" title="Preview">
        <Icon name="visibility" />
      </button>
      <button className="icon-btn" onClick={onChange} aria-label="Choose another file" title="Choose another file">
        <Icon name="swap_horiz" />
      </button>
    </div>
  );
}

/** Forget files passed in the route (?file=…), so a fresh picker does not load them again. */
export function clearInitialFiles() {
  const [path, qs] = location.hash.split('?');
  if (qs && /(^|&)file=/.test(qs)) history.replaceState(history.state, '', `${location.pathname}${location.search}${path}`);
}

export function StartAgain({ onClick }: { onClick: () => void }) {
  return (
    <div className="pdf-again">
      <Button
        kind="ghost"
        icon="restart_alt"
        onClick={() => {
          clearInitialFiles();
          onClick();
        }}
      >
        Start again
      </Button>
    </div>
  );
}

/** Page picker grid: tap thumbnails to toggle. */
export function PageGrid({
  doc,
  count,
  selected,
  onToggle,
  badge,
}: {
  doc: PdfJsDoc;
  count: number;
  selected: Set<number>;
  onToggle: (n: number) => void;
  badge?: (n: number) => ReactNode;
}) {
  return (
    <div className="pgrid">
      {Array.from({ length: count }, (_, i) => i + 1).map((n) => {
        const on = selected.has(n);
        return (
          <button key={n} type="button" className={`pgrid-item${on ? ' on' : ''}`} onClick={() => onToggle(n)} aria-pressed={on}>
            <PageThumb doc={doc} page={n} width={110} />
            <span className="pgrid-num">{n}</span>
            {on ? <Icon name="check_circle" className="pgrid-check" /> : null}
            {badge?.(n)}
          </button>
        );
      })}
    </div>
  );
}

/** Data URL / blob -> bytes */
export async function toBytes(src: Blob | string): Promise<Uint8Array> {
  if (typeof src === 'string') {
    const res = await fetch(src);
    return new Uint8Array(await res.arrayBuffer());
  }
  return new Uint8Array(await src.arrayBuffer());
}

/** Image blob -> PNG or JPEG bytes that pdf-lib can embed, with size. Other formats go through a canvas. */
export async function imageForPdf(blob: Blob): Promise<{ bytes: Uint8Array; kind: 'png' | 'jpg'; width: number; height: number }> {
  const bmp = await createImageBitmap(blob);
  const width = bmp.width;
  const height = bmp.height;
  if (blob.type === 'image/jpeg' || blob.type === 'image/png') {
    bmp.close();
    return { bytes: await toBytes(blob), kind: blob.type === 'image/png' ? 'png' : 'jpg', width, height };
  }
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close();
  const png = await canvasBlob(c, 'image/png');
  return { bytes: await toBytes(png), kind: 'png', width, height };
}

/** Read the "%PDF-1.x" header. */
export async function pdfVersion(blob: Blob): Promise<string | null> {
  const head = new TextDecoder('latin1').decode(await blob.slice(0, 1024).arrayBuffer());
  return /%PDF-(\d\.\d)/.exec(head)?.[1] ?? null;
}

/** pdfjs 6 closes a document through its loading task (PDFDocumentProxy has no destroy()). */
export function closeDoc(doc: PdfJsDoc | null | undefined) {
  if (doc) void doc.loadingTask.destroy().catch(() => undefined);
}

/** Like lib/pdf renderPages, but safe with pdfjs 6, and closes the document. */
export async function renderAll(
  blob: Blob,
  opts: { scale?: number; pages?: number[]; password?: string; onPage?: (done: number, total: number) => void } = {},
): Promise<HTMLCanvasElement[]> {
  const doc = await loadPdfJs(blob, opts.password);
  try {
    const list = opts.pages ?? Array.from({ length: doc.numPages }, (_, i) => i + 1);
    const out: HTMLCanvasElement[] = [];
    for (const [i, n] of list.entries()) {
      out.push(await renderPage(doc, n, opts.scale ?? 2));
      opts.onPage?.(i + 1, list.length);
    }
    return out;
  } finally {
    closeDoc(doc);
  }
}
