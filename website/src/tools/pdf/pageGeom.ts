// Drawing on pages the way they look on screen, even when a page has /Rotate set.
import { degrees, rgb, type PDFFont, type PDFPage, type PDFDocument } from '@cantoo/pdf-lib';
import { canvasBlob, toBytes } from './common';

export type Frame = {
  /** page rotation, 0/90/180/270 (clockwise, as shown) */
  R: number;
  /** visual width and height in points */
  vw: number;
  vh: number;
  /** visual point (origin bottom-left as shown, y up) -> user space point */
  toUser: (vx: number, vy: number) => { x: number; y: number };
};

export function frameOf(page: PDFPage): Frame {
  const box = page.getCropBox();
  const R = ((Math.round(page.getRotation().angle / 90) * 90) % 360 + 360) % 360;
  const W = box.width;
  const H = box.height;
  const vw = R % 180 ? H : W;
  const vh = R % 180 ? W : H;
  const toUser = (vx: number, vy: number) => {
    let x = vx;
    let y = vy;
    if (R === 90) [x, y] = [W - vy, vx];
    else if (R === 180) [x, y] = [W - vx, H - vy];
    else if (R === 270) [x, y] = [vy, H - vx];
    return { x: x + box.x, y: y + box.y };
  };
  return { R, vw, vh, toUser };
}

export function hexColor(hex: string) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** Can the standard font write this text? (Helvetica only knows Latin letters.) */
export function fontCanWrite(font: PDFFont, text: string): boolean {
  try {
    font.encodeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Text rendered to a PNG, for scripts the standard fonts cannot write. Size is in points. */
export async function textPng(text: string, size: number, color: string, bold = false) {
  const k = 4;
  const font = `${bold ? 'bold ' : ''}${size * k}px Inter, system-ui, 'Segoe UI', 'Noto Sans', Arial, sans-serif`;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const w = Math.ceil(probe.measureText(text).width) + 4 * k;
  const h = Math.ceil(size * k * 1.4);
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  const ctx = c.getContext('2d')!;
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, 2 * k, size * k * 1.05);
  const bytes = await toBytes(await canvasBlob(c, 'image/png'));
  // baseline sits 1.05*size from the top; descent below it
  return { bytes, width: w / k, height: h / k, baseline: h / k - size * 1.05 };
}

/**
 * Draw one line of text. (vx, vy) is the start of the baseline as the page is shown;
 * angle is degrees counter-clockwise as shown. Falls back to an image for non-Latin text.
 */
export async function drawLine(
  doc: PDFDocument,
  page: PDFPage,
  f: Frame,
  text: string,
  o: { vx: number; vy: number; size: number; font: PDFFont; color: string; opacity?: number; angle?: number },
  cache: Map<string, Awaited<ReturnType<PDFDocument['embedPng']>> & { meta?: { width: number; height: number; baseline: number } }>,
) {
  const angle = o.angle ?? 0;
  if (fontCanWrite(o.font, text)) {
    page.drawText(text, {
      ...f.toUser(o.vx, o.vy),
      size: o.size,
      font: o.font,
      color: hexColor(o.color),
      opacity: o.opacity ?? 1,
      rotate: degrees(f.R + angle),
    });
    return;
  }
  const key = `${text}|${o.size}|${o.color}`;
  let img = cache.get(key);
  if (!img) {
    const png = await textPng(text, o.size, o.color);
    img = Object.assign(await doc.embedPng(png.bytes), { meta: { width: png.width, height: png.height, baseline: png.baseline } });
    cache.set(key, img);
  }
  const m = img.meta!;
  // image bottom-left is `baseline` below the text baseline, along the rotated y axis
  const a = (angle * Math.PI) / 180;
  const bx = o.vx + Math.sin(a) * m.baseline;
  const by = o.vy - Math.cos(a) * m.baseline;
  page.drawImage(img, {
    ...f.toUser(bx, by),
    width: m.width,
    height: m.height,
    opacity: o.opacity ?? 1,
    rotate: degrees(f.R + angle),
  });
}

/** Width of text in points (approximate for the image fallback). */
export function textWidth(font: PDFFont, text: string, size: number): number {
  if (fontCanWrite(font, text)) return font.widthOfTextAtSize(text, size);
  const ctx = document.createElement('canvas').getContext('2d')!;
  ctx.font = `${size}px Inter, system-ui, 'Segoe UI', 'Noto Sans', Arial, sans-serif`;
  return ctx.measureText(text).width;
}
