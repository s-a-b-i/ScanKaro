// PDF helpers shared by tools. Writing/editing: @cantoo/pdf-lib (a pdf-lib fork that also
// encrypts and opens password-protected PDFs). Reading/rendering: pdfjs-dist.
import { PDFDocument } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
export { pdfjs, PDFDocument };

export async function loadPdfJs(blob: Blob, password?: string) {
  const data = new Uint8Array(await blob.arrayBuffer());
  return pdfjs.getDocument({ data, password }).promise;
}

export async function pageCount(blob: Blob): Promise<number> {
  const doc = await loadPdfJs(blob);
  const n = doc.numPages;
  void doc.loadingTask.destroy();
  return n;
}

/** Render pages to canvases. scale 1 = 72 dpi; 2 is good for screens, 3+ for OCR. pages are 1-based; default all. */
export async function renderPages(
  blob: Blob,
  opts: { scale?: number; pages?: number[]; password?: string; onPage?: (done: number, total: number) => void; noForms?: boolean } = {},
): Promise<HTMLCanvasElement[]> {
  const doc = await loadPdfJs(blob, opts.password);
  const list = opts.pages ?? Array.from({ length: doc.numPages }, (_, i) => i + 1);
  const out: HTMLCanvasElement[] = [];
  for (const [i, n] of list.entries()) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: opts.scale ?? 2 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // noForms: leave out form fields' values (a form editor draws its own inputs on top).
    await page.render({ canvasContext: ctx, viewport, canvas, ...(opts.noForms ? { annotationMode: pdfjs.AnnotationMode.DISABLE } : {}) }).promise;
    out.push(canvas);
    opts.onPage?.(i + 1, list.length);
  }
  void doc.loadingTask.destroy();
  return out;
}

/** Small preview image (data URL) of page 1. */
export async function pdfThumb(blob: Blob, width = 160): Promise<string> {
  const doc = await loadPdfJs(blob);
  const page = await doc.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  void doc.loadingTask.destroy();
  return canvas.toDataURL('image/jpeg', 0.7);
}

export const PAGE_SIZES: Record<string, [number, number]> = {
  A4: [595.28, 841.89],
  Letter: [612, 792],
  Legal: [612, 1008],
  A5: [419.53, 595.28],
  A3: [841.89, 1190.55],
};

/**
 * Put images into a PDF, one per page. fit 'page' scales each image onto a page of `size`
 * (with `margin` points); fit 'image' makes each page exactly the image's size.
 */
export async function imagesToPdf(
  images: (Blob | HTMLCanvasElement)[],
  opts: { size?: keyof typeof PAGE_SIZES; fit?: 'page' | 'image'; margin?: number; quality?: number } = {},
): Promise<Blob> {
  const pdf = await PDFDocument.create();
  for (const img of images) {
    const jpeg = await toJpegBytes(img, opts.quality ?? 0.9);
    const embedded = await pdf.embedJpg(jpeg.bytes);
    if (opts.fit === 'image' || !opts.size) {
      const page = pdf.addPage([jpeg.width * 0.75, jpeg.height * 0.75]);
      page.drawImage(embedded, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
    } else {
      let [w, h] = PAGE_SIZES[opts.size];
      if (jpeg.width > jpeg.height) [w, h] = [h, w];
      const m = opts.margin ?? 24;
      const page = pdf.addPage([w, h]);
      const s = Math.min((w - 2 * m) / jpeg.width, (h - 2 * m) / jpeg.height);
      const dw = jpeg.width * s;
      const dh = jpeg.height * s;
      page.drawImage(embedded, { x: (w - dw) / 2, y: (h - dh) / 2, width: dw, height: dh });
    }
  }
  return pdfBlob(await pdf.save());
}

export function pdfBlob(bytes: Uint8Array): Blob {
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

async function toJpegBytes(src: Blob | HTMLCanvasElement, quality: number) {
  let canvas: HTMLCanvasElement;
  if (src instanceof HTMLCanvasElement) canvas = src;
  else {
    const bmp = await createImageBitmap(src);
    canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
  }
  const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/jpeg', quality));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
}
