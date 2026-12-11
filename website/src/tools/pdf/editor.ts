// Editor model shared by Edit PDF and Sign.
//
// Coordinates: every item lives in its page's UNROTATED frame, in PDF points, origin at the
// top-left of the page's visible box (pdfjs `view`), y pointing down. An item is a box given by
// its centre (cx, cy) and its upright size (w, h), plus `angle`: the page rotation it was placed
// at, so it looks upright when the page is shown at that rotation. On screen the overlay is
// rotated with the page and each item is rotated back by -angle. When saving, the same maths
// gives PDF user-space points, and pdf-lib draws with `rotate: angle`, so items land exactly
// where they were shown, on rotated pages too.
import { BlendMode, LineCapStyle, StandardFonts, degrees, rgb, type PDFDocument, type PDFFont, type PDFImage, type PDFPage } from '@cantoo/pdf-lib';
import { openLib, saveLib } from './common';

export type ItemKind = 'text' | 'ink' | 'highlight' | 'cover' | 'image';

export type Item = {
  id: string;
  page: string; // EdPage.id
  kind: ItemKind;
  cx: number;
  cy: number;
  w: number;
  h: number;
  angle: number;
  text?: string;
  size?: number;
  color?: string;
  points?: [number, number][]; // ink, 0..1 inside the box (upright frame)
  width?: number; // ink line width, points
  src?: string; // image data URL
};

/** A page in the editor. src = 1-based page of the original PDF, or null for a new blank page. */
export type EdPage = { id: string; src: number | null; rotation: number; orig: number; view: [number, number, number, number] };

export const uid = () => Math.random().toString(36).slice(2, 10);
export const norm = (a: number) => ((a % 360) + 360) % 360;
export const pageW = (p: EdPage) => p.view[2] - p.view[0];
export const pageH = (p: EdPage) => p.view[3] - p.view[1];

/** Turn a vector clockwise by a (0/90/180/270) in a y-down frame, like CSS rotate(a). */
export function fwd(a: number, [x, y]: [number, number]): [number, number] {
  switch (norm(a)) {
    case 90:
      return [-y, x];
    case 180:
      return [-x, -y];
    case 270:
      return [y, -x];
    default:
      return [x, y];
  }
}
export const inv = (a: number, v: [number, number]) => fwd(360 - norm(a), v);

/** Item-local point (relative to its centre, y down, upright frame) -> page unrotated frame. */
export function localToPage(it: Item, l: [number, number]): [number, number] {
  const o = inv(it.angle, l);
  return [it.cx + o[0], it.cy + o[1]];
}

export const TEXT_FONT = 'Helvetica, Arial, sans-serif';
export const LINE = 1.15;
const BASELINE = 0.92; // baseline from the top of a line box, in font sizes (Arial/Helvetica at line-height 1.15)

let measureCtx: CanvasRenderingContext2D | null = null;
export function measureText(text: string, size: number): { w: number; h: number } {
  measureCtx ??= document.createElement('canvas').getContext('2d')!;
  measureCtx.font = `${size}px ${TEXT_FONT}`;
  const lines = (text || ' ').split('\n');
  const w = Math.max(...lines.map((l) => measureCtx!.measureText(l || ' ').width));
  return { w: Math.max(w + size * 0.1, size * 0.5), h: lines.length * size * LINE };
}

export function hexRgb(hex: string) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0');
  const n = parseInt(full.slice(0, 6), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

export const HIGHLIGHT_OPACITY = 0.4;

function fontCanWrite(font: PDFFont, text: string) {
  try {
    font.encodeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Text drawn into a PNG (used for scripts the standard PDF font cannot write). */
async function textImage(it: Item): Promise<string> {
  const k = 4;
  const size = it.size ?? 16;
  const c = document.createElement('canvas');
  c.width = Math.ceil(it.w * k);
  c.height = Math.ceil(it.h * k);
  const ctx = c.getContext('2d')!;
  ctx.scale(k, k);
  ctx.fillStyle = it.color ?? '#000';
  ctx.font = `${size}px ${TEXT_FONT}`;
  ctx.textBaseline = 'alphabetic';
  (it.text ?? '').split('\n').forEach((line, i) => ctx.fillText(line, 0, i * size * LINE + size * BASELINE));
  return c.toDataURL('image/png');
}

type Cache = { font?: PDFFont; images: Map<string, PDFImage> };

async function embedImage(doc: PDFDocument, cache: Cache, src: string): Promise<PDFImage> {
  let img = cache.images.get(src);
  if (!img) {
    const bytes = new Uint8Array(await (await fetch(src)).arrayBuffer());
    img = src.startsWith('data:image/jpeg') ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
    cache.images.set(src, img);
  }
  return img;
}

/** Draw editor items on a pdf-lib page. view = the page's visible box in PDF user space. */
export async function drawItems(doc: PDFDocument, page: PDFPage, view: EdPage['view'], items: Item[], cache: Cache) {
  for (const it of items) {
    const toPdf = (l: [number, number]): [number, number] => {
      const [px, py] = localToPage(it, l);
      return [view[0] + px, view[3] - py];
    };
    const [ax, ay] = toPdf([-it.w / 2, it.h / 2]); // upright bottom-left corner
    const rotate = degrees(norm(it.angle));
    if (it.kind === 'cover' || it.kind === 'highlight') {
      page.drawRectangle({
        x: ax,
        y: ay,
        width: it.w,
        height: it.h,
        rotate,
        color: hexRgb(it.color ?? (it.kind === 'cover' ? '#ffffff' : '#ffeb3b')),
        opacity: it.kind === 'highlight' ? HIGHLIGHT_OPACITY : 1,
        blendMode: it.kind === 'highlight' ? BlendMode.Multiply : undefined,
        borderWidth: 0,
      });
    } else if (it.kind === 'image' && it.src) {
      const img = await embedImage(doc, cache, it.src);
      page.drawImage(img, { x: ax, y: ay, width: it.w, height: it.h, rotate });
    } else if (it.kind === 'text') {
      const text = it.text ?? '';
      if (!text.trim()) continue;
      cache.font ??= await doc.embedFont(StandardFonts.Helvetica);
      const size = it.size ?? 16;
      if (fontCanWrite(cache.font, text.replace(/\n/g, ''))) {
        text.split('\n').forEach((line, i) => {
          if (!line) return;
          const [x, y] = toPdf([-it.w / 2, -it.h / 2 + i * size * LINE + size * BASELINE]);
          page.drawText(line, { x, y, size, font: cache.font, color: hexRgb(it.color ?? '#000000'), rotate });
        });
      } else {
        const img = await embedImage(doc, cache, await textImage(it));
        page.drawImage(img, { x: ax, y: ay, width: it.w, height: it.h, rotate });
      }
    } else if (it.kind === 'ink' && it.points?.length) {
      const d = it.points
        .map(([u, v], i) => {
          const [x, y] = toPdf([(u - 0.5) * it.w, (v - 0.5) * it.h]);
          return `${i ? 'L' : 'M'}${x.toFixed(2)} ${(-y).toFixed(2)}`;
        })
        .join(' ');
      page.drawSvgPath(it.points.length === 1 ? `${d} l0.01 0` : d, {
        x: 0,
        y: 0,
        borderColor: hexRgb(it.color ?? '#000000'),
        borderWidth: it.width ?? 2,
        borderLineCap: LineCapStyle.Round,
      });
    }
  }
}

/**
 * Build the edited PDF: original pages copied in the new order (vector content kept),
 * blank pages added, rotation set, then the items drawn on top.
 */
export async function saveEdits(
  blob: Blob,
  password: string | undefined,
  pages: EdPage[],
  items: Item[],
  onProgress?: (p: number) => void,
): Promise<Blob> {
  const { PDFDocument } = await import('@cantoo/pdf-lib');
  const src = await openLib(blob, password);
  const out = await PDFDocument.create();
  const fromSrc = pages.filter((p) => p.src != null);
  const copied = await out.copyPages(
    src,
    fromSrc.map((p) => p.src! - 1),
  );
  const cache: Cache = { images: new Map() };
  let k = 0;
  for (const [i, p] of pages.entries()) {
    const page = p.src != null ? out.addPage(copied[k++]) : out.addPage([pageW(p), pageH(p)]);
    page.setRotation(degrees(norm(p.rotation)));
    await drawItems(
      out,
      page,
      p.view,
      items.filter((it) => it.page === p.id),
      cache,
    );
    onProgress?.((i + 1) / pages.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  try {
    const t = src.getTitle();
    if (t) out.setTitle(t);
    const a = src.getAuthor();
    if (a) out.setAuthor(a);
    const s = src.getSubject();
    if (s) out.setSubject(s);
  } catch {
    // metadata is optional
  }
  out.setModificationDate(new Date());
  return saveLib(out);
}

/** Draw items onto an image canvas (Sign on a photo). Units: image pixels. */
export async function drawItemsOnCanvas(ctx: CanvasRenderingContext2D, items: Item[]) {
  for (const it of items) {
    ctx.save();
    ctx.translate(it.cx, it.cy);
    ctx.rotate((-norm(it.angle) * Math.PI) / 180);
    if (it.kind === 'image' && it.src) {
      const img = new Image();
      img.src = it.src;
      await img.decode();
      ctx.drawImage(img, -it.w / 2, -it.h / 2, it.w, it.h);
    } else if (it.kind === 'text') {
      const size = it.size ?? 16;
      ctx.fillStyle = it.color ?? '#000';
      ctx.font = `${size}px ${TEXT_FONT}`;
      (it.text ?? '').split('\n').forEach((l, i) => ctx.fillText(l, -it.w / 2, -it.h / 2 + i * size * LINE + size * BASELINE));
    } else if (it.kind === 'cover' || it.kind === 'highlight') {
      ctx.globalAlpha = it.kind === 'highlight' ? HIGHLIGHT_OPACITY : 1;
      if (it.kind === 'highlight') ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = it.color ?? '#fff';
      ctx.fillRect(-it.w / 2, -it.h / 2, it.w, it.h);
    } else if (it.kind === 'ink' && it.points?.length) {
      ctx.strokeStyle = it.color ?? '#000';
      ctx.lineWidth = it.width ?? 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      it.points.forEach(([u, v], i) => {
        const x = (u - 0.5) * it.w;
        const y = (v - 0.5) * it.h;
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      if (it.points.length === 1) ctx.lineTo((it.points[0][0] - 0.5) * it.w + 0.01, (it.points[0][1] - 0.5) * it.h);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** Image file -> data URL scaled to at most maxSide (JPEG stays JPEG, the rest becomes PNG). */
export async function imageToDataUrl(blob: Blob, maxSide = 1600): Promise<{ src: string; w: number; h: number }> {
  const bmp = await createImageBitmap(blob);
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * s));
  c.height = Math.max(1, Math.round(bmp.height * s));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const jpeg = blob.type === 'image/jpeg';
  return { src: c.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.9), w: c.width, h: c.height };
}
