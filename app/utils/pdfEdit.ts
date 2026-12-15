/**
 * The PDF editor's model and its writer. Edits are kept per page in "display" coordinates
 * (0..1 across and down the page as the user sees it, rotation included) and, on save, drawn
 * on top of the original pages with pdf-lib: the original text and graphics stay as they are
 * (sharp, selectable, searchable). Pages can be reordered, rotated, duplicated, deleted, and
 * blank pages inserted.
 */
import { File, Paths } from 'expo-file-system';
import { degrees, LineCapStyle, PDFDocument, PDFFont, PDFImage, PDFPage, rgb, StandardFonts } from 'pdf-lib';

import { applyFormFills, readFormFields, type FieldRenderer, type FieldValue } from './pdfForm';

export type Pt = { x: number; y: number };

export type EditItem =
  | { id: string; kind: 'ink'; points: Pt[]; color: string; width: number; opacity: number }
  | { id: string; kind: 'shape'; shape: 'rect' | 'ellipse' | 'line'; a: Pt; b: Pt; color: string; width: number; fill: string | null }
  | { id: string; kind: 'text'; x: number; y: number; text: string; size: number; color: string }
  | { id: string; kind: 'image'; uri: string; x: number; y: number; w: number; h: number };

export type PageModel = {
  /** Stable key for lists. */
  key: string;
  /** Page of the original PDF (zero-based), or null for an inserted blank page. */
  source: number | null;
  /** The page box in PDF points, before any rotation. */
  width: number;
  height: number;
  /** Rotation the PDF already has, and the rotation the user added (both clockwise). */
  baseRotation: number;
  userRotation: number;
  items: EditItem[];
};

export const rotationOf = (p: PageModel) => (((p.baseRotation + p.userRotation) % 360) + 360) % 360;
/** The page's size as it is shown (rotation applied), in points. */
export function shownSize(p: PageModel) {
  const r = rotationOf(p);
  return r % 180 === 0 ? { w: p.width, h: p.height } : { w: p.height, h: p.width };
}

let seq = 0;
export const newId = () => `e${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Pages of a PDF for the editor: sizes and rotation, no edits yet. */
export async function loadPdfPages(uri: string): Promise<PageModel[]> {
  const doc = await PDFDocument.load(await new File(uri).bytes(), { ignoreEncryption: true });
  if (doc.isEncrypted) throw new Error('This PDF is password-protected. Unlock it first (Tools → Unlock PDF).');
  return doc.getPages().map((page, i) => {
    const box = page.getCropBox();
    return {
      key: `p${i}`,
      source: i,
      width: box.width,
      height: box.height,
      baseRotation: (((page.getRotation().angle % 360) + 360) % 360),
      userRotation: 0,
      items: [],
    };
  });
}

function hexToRgb(hex: string) {
  const n = parseInt(hex.replace('#', ''), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/**
 * A point shown at (u, v) (0..1 of the shown page) as a point in the page's own PDF space,
 * for a page shown turned `rot` degrees clockwise.
 */
function toPdf(u: number, v: number, rot: number, box: { x: number; y: number; width: number; height: number }) {
  let a = u;
  let b = v;
  if (rot === 90) {
    a = v;
    b = 1 - u;
  } else if (rot === 180) {
    a = 1 - u;
    b = 1 - v;
  } else if (rot === 270) {
    a = 1 - v;
    b = u;
  }
  return { x: box.x + a * box.width, y: box.y + (1 - b) * box.height };
}

/** Characters the built-in PDF font can't draw (it covers Latin letters, digits and signs). */
export function unsupportedText(text: string, font?: PDFFont): boolean {
  if (font) {
    try {
      font.encodeText(text.replace(/\n/g, ''));
      return false;
    } catch {
      return true;
    }
  }
  // eslint-disable-next-line no-control-regex
  return /[^\u0000-ÿ–—‘’“”•…€]/.test(text);
}

async function drawItems(page: PDFPage, model: PageModel, font: PDFFont, images: Map<string, PDFImage>) {
  const rot = rotationOf(model);
  const box = page.getCropBox();
  const shown = shownSize(model);
  const P = (u: number, v: number) => toPdf(u, v, rot, box);
  // A length across the shown page in points (widths and sizes are stored relative to it).
  const W = shown.w;

  for (const it of model.items) {
    if (it.kind === 'ink') {
      if (it.points.length < 2) continue;
      const pts = it.points.map((q) => P(q.x, q.y));
      const path = pts.map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(2)},${(-q.y).toFixed(2)}`).join(' ');
      page.drawSvgPath(path, {
        x: 0,
        y: 0,
        borderColor: hexToRgb(it.color),
        borderWidth: Math.max(0.5, it.width * W),
        borderOpacity: it.opacity,
        borderLineCap: LineCapStyle.Round,
      });
    } else if (it.kind === 'shape') {
      const p1 = P(it.a.x, it.a.y);
      const p2 = P(it.b.x, it.b.y);
      const color = hexToRgb(it.color);
      const bw = Math.max(0.5, it.width * W);
      if (it.shape === 'line') {
        page.drawLine({ start: p1, end: p2, thickness: bw, color, lineCap: LineCapStyle.Round });
        continue;
      }
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const w = Math.abs(p2.x - p1.x);
      const h = Math.abs(p2.y - p1.y);
      const fill = it.fill ? hexToRgb(it.fill) : undefined;
      if (it.shape === 'rect') {
        page.drawRectangle({ x, y, width: w, height: h, color: fill, borderColor: it.fill === it.color ? undefined : color, borderWidth: it.fill === it.color ? 0 : bw });
      } else {
        page.drawEllipse({ x: x + w / 2, y: y + h / 2, xScale: w / 2, yScale: h / 2, color: fill, borderColor: color, borderWidth: bw });
      }
    } else if (it.kind === 'text') {
      const size = Math.max(4, it.size * W);
      const lineGap = size * 1.25;
      const shownH = shown.h;
      it.text.split('\n').forEach((line, i) => {
        if (!line) return;
        // Baseline of this line, as shown: below the box's top by the line's ascent.
        const v = it.y + (size * 0.8 + i * lineGap) / shownH;
        const at = P(it.x, v);
        page.drawText(line, { x: at.x, y: at.y, size, font, color: hexToRgb(it.color), rotate: degrees(rot) });
      });
    } else if (it.kind === 'image') {
      const img = images.get(it.uri);
      if (!img) continue;
      // Anchored at the shown bottom-left corner, turned with the page so it looks upright.
      const at = P(it.x, it.y + it.h);
      page.drawImage(img, { x: at.x, y: at.y, width: it.w * W, height: it.h * shown.h, rotate: degrees(rot) });
    }
  }
}

/** Form values to write, and the renderer for text the PDF font can't draw (see pdfForm.ts). */
export type FormFill = { fills: Record<string, FieldValue>; render: FieldRenderer };

async function embedImages(doc: PDFDocument, pages: PageModel[]) {
  const images = new Map<string, PDFImage>();
  for (const p of pages) {
    for (const it of p.items) {
      if (it.kind !== 'image' || images.has(it.uri)) continue;
      const bytes = await new File(it.uri).bytes();
      const png = bytes[0] === 0x89 && bytes[1] === 0x50;
      images.set(it.uri, png ? await doc.embedPng(bytes) : await doc.embedJpg(bytes));
    }
  }
  return images;
}

function checkText(pages: PageModel[], font: PDFFont) {
  for (const p of pages) {
    for (const it of p.items) {
      if (it.kind === 'text' && unsupportedText(it.text, font)) {
        throw new Error(`"${it.text.slice(0, 24)}" has letters this version can't save yet. Text boxes support English and other Latin-script text.`);
      }
    }
  }
}

function writeOut(bytes: Uint8Array, baseName: string) {
  const file = new File(Paths.cache, `${baseName.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80) || 'edited'}-${Date.now().toString(36)}.pdf`);
  file.create();
  file.write(bytes);
  return file;
}

/**
 * Writes the edited PDF to a new file in the cache and returns it.
 *
 * With `form`, the PDF's form fields are filled. When the pages are still the original pages in their
 * original order, the original document is edited in place so the form stays fillable. When pages were
 * added, removed or reordered, the filled form is flattened into the pages first (values are kept, the
 * fields go), because copying pages to a new document can't carry a form.
 */
export async function saveEditedPdf(srcUri: string, pages: PageModel[], baseName: string, form?: FormFill): Promise<File> {
  const src = await PDFDocument.load(await new File(srcUri).bytes(), { ignoreEncryption: true });
  if (src.isEncrypted) throw new Error('This PDF is password-protected. Unlock it first.');

  if (form && readFormFields(src).length) {
    await applyFormFills(src, form.fills, form.render);
    const sameOrder = pages.length === src.getPageCount() && pages.every((p, i) => p.source === i);
    if (sameOrder) {
      const font = await src.embedFont(StandardFonts.Helvetica);
      checkText(pages, font);
      const images = await embedImages(src, pages);
      const docPages = src.getPages();
      for (const [i, p] of pages.entries()) {
        docPages[i].setRotation(degrees(rotationOf(p)));
        await drawItems(docPages[i], p, font, images);
      }
      src.setProducer('DoItAll');
      return writeOut(await src.save(), baseName);
    }
    src.getForm().flatten();
  }

  const out = await PDFDocument.create();
  const font = await out.embedFont(StandardFonts.Helvetica);
  const images = await embedImages(out, pages);
  checkText(pages, font);

  for (const p of pages) {
    let page: PDFPage;
    if (p.source === null) {
      page = out.addPage([p.width, p.height]);
    } else {
      const [copied] = await out.copyPages(src, [p.source]);
      page = out.addPage(copied);
    }
    page.setRotation(degrees(rotationOf(p)));
    await drawItems(page, p, font, images);
  }

  out.setProducer('DoItAll');
  return writeOut(await out.save(), baseName);
}
