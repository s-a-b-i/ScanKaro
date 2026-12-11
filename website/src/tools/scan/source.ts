// An image or a PDF opened for page-by-page editing.
import { loadPdfJs, PDFDocument, pdfBlob } from '../../lib/pdf';
import { blobToCanvas } from '../../lib/image';
import type { PickedFile } from '../../lib/ui';
import { isPdf, renderPdfPage } from './ocr';
import { canvasToJpeg } from './core';

type PdfDoc = Awaited<ReturnType<typeof loadPdfJs>>;

export type Source = {
  file: PickedFile;
  pdf: PdfDoc | null;
  count: number;
  /** Page sizes in PDF points (PDF only). */
  sizes: [number, number][];
};

export async function openSource(file: PickedFile): Promise<Source> {
  if (!isPdf(file)) return { file, pdf: null, count: 1, sizes: [] };
  let doc: PdfDoc;
  try {
    doc = await loadPdfJs(file.blob);
  } catch (e) {
    if ((e as { name?: string })?.name === 'PasswordException') throw new Error('This PDF has a password. Unlock it first.');
    throw new Error('Could not open this PDF.');
  }
  const sizes: [number, number][] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
    sizes.push([vp.width, vp.height]);
  }
  return { file, pdf: doc, count: doc.numPages, sizes };
}

/** Page `index` (0-based) as a canvas whose longest side is about maxSide. */
export async function renderSource(s: Source, index: number, maxSide: number): Promise<HTMLCanvasElement> {
  if (!s.pdf) return blobToCanvas(s.file.blob, maxSide);
  const page = await s.pdf.getPage(index + 1);
  const vp = page.getViewport({ scale: 1 });
  const c = await renderPdfPage(page, Math.min(4, maxSide / Math.max(vp.width, vp.height)));
  page.cleanup();
  return c;
}

export function closeSource(s: Source | null) {
  void s?.pdf?.loadingTask.destroy();
}

/** Copy of the original PDF with some pages replaced by images (same page size). */
export async function replacePdfPages(s: Source, pages: Map<number, HTMLCanvasElement>): Promise<Blob> {
  const doc = await PDFDocument.load(await s.file.blob.arrayBuffer(), { ignoreEncryption: true });
  for (const [index, canvas] of [...pages.entries()].sort((a, b) => a[0] - b[0])) {
    const [w, h] = s.sizes[index];
    const jpg = await doc.embedJpg(new Uint8Array(await (await canvasToJpeg(canvas, 0.9)).arrayBuffer()));
    const page = doc.insertPage(index, [w, h]);
    page.drawImage(jpg, { x: 0, y: 0, width: w, height: h });
    doc.removePage(index + 1);
  }
  return pdfBlob(await doc.save());
}

export function imageType(file: PickedFile): { mime: string; ext: string } {
  const t = file.blob.type;
  if (t === 'image/png' || /\.png$/i.test(file.name)) return { mime: 'image/png', ext: 'png' };
  if (t === 'image/webp' || /\.webp$/i.test(file.name)) return { mime: 'image/webp', ext: 'webp' };
  return { mime: 'image/jpeg', ext: 'jpg' };
}
