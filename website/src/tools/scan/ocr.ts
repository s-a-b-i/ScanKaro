// Reading text out of images and PDFs: pdfjs text first, tesseract.js OCR for scanned pages.
import type { Worker as OcrWorker } from 'tesseract.js';
import { IN_EXTENSION, extUrl } from '../../lib/ext';
import { loadPdfJs, pdfjs } from '../../lib/pdf';
import { blobToCanvas } from '../../lib/image';
import type { PickedFile } from '../../lib/ui';
import { copyCanvas } from './core';

export const OCR_LANGS = [
  { code: 'eng', label: 'English', iso: 'en' },
  { code: 'spa', label: 'Spanish', iso: 'es' },
  { code: 'fra', label: 'French', iso: 'fr' },
  { code: 'deu', label: 'German', iso: 'de' },
  { code: 'tur', label: 'Turkish', iso: 'tr' },
  { code: 'ind', label: 'Indonesian', iso: 'id' },
  { code: 'hin', label: 'Hindi', iso: 'hi' },
  { code: 'urd', label: 'Urdu', iso: 'ur' },
  { code: 'ara', label: 'Arabic', iso: 'ar' },
  { code: 'fas', label: 'Persian', iso: 'fa' },
  { code: 'chi_sim', label: 'Chinese (simplified)', iso: 'zh' },
];

export type Word = { text: string; x: number; y: number; w: number; h: number };
export type Line = Word & { words: Word[] };
export type Para = { text: string; size: number; lines: Line[] };
export type PageData = {
  name: string;
  text: string;
  lines: Line[];
  paras: Para[];
  width: number;
  height: number;
  image?: HTMLCanvasElement;
  ocr: boolean;
};

// ---------------------------------------------------------------- tesseract worker
let current: { langs: string; worker: Promise<OcrWorker> } | null = null;
let onOcrProgress: ((p: number) => void) | null = null;

async function getWorker(langs: string): Promise<OcrWorker> {
  if (current?.langs === langs) return current.worker;
  const old = current;
  const mod = (await import('tesseract.js')) as unknown as { createWorker?: typeof import('tesseract.js').createWorker; default?: { createWorker: typeof import('tesseract.js').createWorker } };
  const createWorker = mod.createWorker ?? mod.default!.createWorker;
  const worker = createWorker(langs.split('+'), 1, {
    ...(IN_EXTENSION ? { workerPath: extUrl('./ocr/worker.min.js'), corePath: extUrl('./ocr/'), workerBlobURL: false } : {}),
    logger: (m) => {
      if (m.status === 'recognizing text') onOcrProgress?.(m.progress);
    },
  });
  current = { langs, worker };
  if (old) void old.worker.then((w) => w.terminate()).catch(() => undefined);
  try {
    return await worker;
  } catch (e) {
    console.error(e);
    current = null;
    throw new Error('Could not load the text reader. Check your connection and try again.');
  }
}

/** Frees the OCR worker (call when a tool closes). */
export function releaseOcr() {
  const c = current;
  current = null;
  if (c) void c.worker.then((w) => w.terminate()).catch(() => undefined);
}

/** OCR one canvas. Returns lines and paragraphs with boxes in canvas pixels. */
export async function ocrCanvas(canvas: HTMLCanvasElement, langs: string, onProgress?: (p: number) => void) {
  const worker = await getWorker(langs);
  onOcrProgress = onProgress ?? null;
  try {
    const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
    const paras: Para[] = [];
    const lines: Line[] = [];
    for (const b of data.blocks ?? [])
      for (const p of b.paragraphs) {
        const pl: Line[] = [];
        for (const l of p.lines) {
          const words: Word[] = l.words
            .filter((w) => w.text.trim())
            .map((w) => ({ text: w.text, x: w.bbox.x0, y: w.bbox.y0, w: w.bbox.x1 - w.bbox.x0, h: w.bbox.y1 - w.bbox.y0 }));
          if (!words.length) continue;
          const line: Line = {
            text: words.map((w) => w.text).join(' '),
            x: l.bbox.x0,
            y: l.bbox.y0,
            w: l.bbox.x1 - l.bbox.x0,
            h: l.bbox.y1 - l.bbox.y0,
            words,
          };
          pl.push(line);
          lines.push(line);
        }
        if (pl.length) paras.push({ text: joinLines(pl), size: median(pl.map((l) => l.h)), lines: pl });
      }
    const text = paras.length ? paras.map((p) => p.lines.map((l) => l.text).join('\n')).join('\n\n') : data.text.trim();
    return { text, lines, paras };
  } finally {
    onOcrProgress = null;
  }
}

// ---------------------------------------------------------------- text structure
export function median(v: number[]) {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function joinLines(lines: Line[]) {
  let out = '';
  for (const l of lines) {
    const t = l.text.trim();
    if (!out) out = t;
    else if (/[A-Za-z]-$/.test(out)) out = out.slice(0, -1) + t;
    else out += ' ' + t;
  }
  return out;
}

/** Words (top-left boxes) into reading-order lines. */
export function groupLines(words: Word[]): Line[] {
  const sorted = [...words].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
  const lines: { words: Word[]; yc: number; h: number }[] = [];
  for (const w of sorted) {
    const yc = w.y + w.h / 2;
    const line = lines.find((l) => Math.abs(l.yc - yc) < Math.max(l.h, w.h) * 0.5);
    if (line) {
      line.words.push(w);
      line.h = Math.max(line.h, w.h);
    } else lines.push({ words: [w], yc, h: w.h });
  }
  return lines
    .map((l) => {
      const ws = l.words.sort((a, b) => a.x - b.x);
      let text = '';
      let end = -Infinity;
      for (const w of ws) {
        const gap = w.x - end;
        if (text && gap > l.h * 0.18 && !text.endsWith(' ') && !w.text.startsWith(' ')) text += ' ';
        text += w.text;
        end = w.x + w.w;
      }
      const x = Math.min(...ws.map((w) => w.x));
      const y = Math.min(...ws.map((w) => w.y));
      return {
        text: text.replace(/\s+/g, ' ').trim(),
        x,
        y,
        w: Math.max(...ws.map((w) => w.x + w.w)) - x,
        h: Math.max(...ws.map((w) => w.y + w.h)) - y,
        words: ws,
      };
    })
    .filter((l) => l.text)
    .sort((a, b) => a.y - b.y);
}

export function groupParagraphs(lines: Line[]): Para[] {
  const med = median(lines.map((l) => l.h)) || 10;
  const paras: Para[] = [];
  let cur: Line[] = [];
  let prev: Line | null = null;
  for (const l of lines) {
    if (prev) {
      const gap = l.y - (prev.y + prev.h);
      const sizeJump = Math.abs(l.h - prev.h) > Math.max(l.h, prev.h) * 0.3;
      if (gap > med * 0.9 || sizeJump) {
        paras.push({ text: joinLines(cur), size: median(cur.map((c) => c.h)), lines: cur });
        cur = [];
      }
    }
    cur.push(l);
    prev = l;
  }
  if (cur.length) paras.push({ text: joinLines(cur), size: median(cur.map((c) => c.h)), lines: cur });
  return paras;
}

// ---------------------------------------------------------------- pages from files
export const isPdf = (f: PickedFile) => f.blob.type === 'application/pdf' || /\.pdf$/i.test(f.name);

type PdfDoc = Awaited<ReturnType<typeof loadPdfJs>>;
type PdfPage = Awaited<ReturnType<PdfDoc['getPage']>>;

export async function renderPdfPage(page: PdfPage, scale: number): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return canvas;
}

/** Positioned words from a PDF page's text layer, in page units (scale 1), top-left origin. */
export async function pdfWords(page: PdfPage): Promise<Word[]> {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const words: Word[] = [];
  for (const item of content.items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const tx = pdfjs.Util.transform(viewport.transform, item.transform);
    const h = Math.hypot(tx[2], tx[3]) || item.height || 10;
    words.push({ text: item.str, x: tx[4], y: tx[5] - h, w: item.width || item.str.length * h * 0.5, h });
  }
  return words;
}

export type ExtractOptions = {
  langs: string;
  /** Scale to keep a page image at (PDF units). 0 = do not keep images. */
  keepImage?: number;
  /** Run OCR on pages with no text (default true). */
  ocr?: boolean;
  onProgress?: (label: string, frac: number) => void;
  signal?: { cancelled: boolean };
};

/** Text (and optionally an image) for every page of every file. */
export async function extractPages(files: PickedFile[], o: ExtractOptions): Promise<PageData[]> {
  const doOcr = o.ocr !== false;
  // count pages first so progress is per page
  const jobs: ({ kind: 'pdf'; doc: PdfDoc; n: number; name: string } | { kind: 'img'; file: PickedFile; name: string })[] = [];
  for (const f of files) {
    if (isPdf(f)) {
      const doc = await loadPdfJs(f.blob);
      for (let n = 1; n <= doc.numPages; n++) jobs.push({ kind: 'pdf', doc, n, name: `${f.name} · page ${n}` });
    } else jobs.push({ kind: 'img', file: f, name: f.name });
  }
  const out: PageData[] = [];
  try {
    for (const [k, job] of jobs.entries()) {
      if (o.signal?.cancelled) throw new Error('Stopped');
      const label = `Page ${k + 1} of ${jobs.length}`;
      o.onProgress?.(label, k / jobs.length);
      const tick = (p: number) => o.onProgress?.(label, (k + p) / jobs.length);
      if (job.kind === 'pdf') {
        const page = await job.doc.getPage(job.n);
        const vp = page.getViewport({ scale: 1 });
        const words = await pdfWords(page);
        const chars = words.reduce((s, w) => s + w.text.trim().length, 0);
        if (chars >= 15 || !doOcr) {
          const lines = groupLines(words);
          const paras = groupParagraphs(lines);
          out.push({
            name: job.name,
            text: paras.map((p) => p.lines.map((l) => l.text).join('\n')).join('\n\n'),
            lines,
            paras,
            width: vp.width,
            height: vp.height,
            image: o.keepImage ? await renderPdfPage(page, o.keepImage) : undefined,
            ocr: false,
          });
        } else {
          const scale = Math.min(3, 4500 / Math.max(vp.width, vp.height));
          const canvas = await renderPdfPage(page, scale);
          const r = await ocrCanvas(canvas, o.langs, tick);
          const s = 1 / scale;
          const sc = <T extends Word>(w: T): T => ({ ...w, x: w.x * s, y: w.y * s, w: w.w * s, h: w.h * s });
          const lines = r.lines.map((l) => ({ ...sc(l), words: l.words.map(sc) }));
          out.push({
            name: job.name,
            text: r.text,
            lines,
            paras: r.paras.map((p) => ({ ...p, size: p.size * s, lines: p.lines.map((l) => ({ ...sc(l), words: l.words.map(sc) })) })),
            width: vp.width,
            height: vp.height,
            image: o.keepImage ? copyCanvas(canvas, Math.max(vp.width, vp.height) * o.keepImage) : undefined,
            ocr: true,
          });
        }
        page.cleanup();
      } else {
        const canvas = await blobToCanvas(job.file.blob, 3500);
        if (doOcr) {
          const r = await ocrCanvas(canvas, o.langs, tick);
          out.push({ name: job.name, text: r.text, lines: r.lines, paras: r.paras, width: canvas.width, height: canvas.height, image: canvas, ocr: true });
        } else {
          out.push({ name: job.name, text: '', lines: [], paras: [], width: canvas.width, height: canvas.height, image: canvas, ocr: false });
        }
      }
    }
  } finally {
    const docs = new Set(jobs.flatMap((j) => (j.kind === 'pdf' ? [j.doc] : [])));
    docs.forEach((d) => void d.loadingTask.destroy());
  }
  o.onProgress?.('Done', 1);
  return out;
}
