// Draws a form field's text as a PNG with the browser's text engine, which shapes and orders Urdu, Arabic,
// Hindi and other scripts correctly (pdf-lib cannot). Used as the field's appearance in the saved PDF.
// Same rules as the app's Skia renderer: fit to the box, centre vertically, wrap multi-line fields.
import type { FieldRenderer } from './pdfForm';
import { isRtlText } from './pdfForm';

const SCALE = 4; // pixels per PDF point: sharp enough to print
const FAMILY = '"Noto Naskh Arabic", "Segoe UI", Tahoma, "Noto Sans", Arial, sans-serif';

let fontLoaded: Promise<void> | null = null;
/** Loads Noto Naskh Arabic (for Urdu and Arabic) once, so fields look the same on every computer. */
export function loadFormFonts(): Promise<void> {
  if (!fontLoaded) {
    fontLoaded = (async () => {
      if (!document.querySelector('link[data-form-font]')) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'https://fonts.googleapis.com/css2?family=Noto+Naskh+Arabic:wght@400;600&display=swap';
        link.dataset.formFont = '1';
        document.head.appendChild(link);
      }
      try {
        await document.fonts.load('16px "Noto Naskh Arabic"', 'ابج');
      } catch {
        /* offline: the system font is used */
      }
    })();
  }
  return fontLoaded;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = '';
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (line && ctx.measureText(next).width > width) {
        out.push(line);
        line = w;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

export const renderFieldPng: FieldRenderer = (text, widthPt, heightPt, { align, multiline, fontSize }) => {
  const W = Math.max(4, Math.ceil(widthPt * SCALE));
  const H = Math.max(4, Math.ceil(heightPt * SCALE));
  const pad = 2 * SCALE;
  const innerW = Math.max(1, W - 2 * pad);
  const innerH = Math.max(1, H - 2 * pad);
  const rtl = isRtlText(text);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textBaseline = 'middle';

  // Like Acrobat's "auto" size: start from what fits the height and shrink until the text fits.
  let size = fontSize > 0 ? fontSize : Math.min(12, heightPt * (multiline ? 0.62 : 0.66));
  let lines: string[] = [text];
  for (let i = 0; i < 40; i++) {
    ctx.font = `${size * SCALE}px ${FAMILY}`;
    lines = multiline ? wrap(ctx, text, innerW) : [text.replace(/\n/g, ' ')];
    const lineH = size * SCALE * 1.25;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if ((widest <= innerW && lines.length * lineH <= innerH + SCALE) || size <= 4) break;
    size -= 0.5;
  }

  const lineH = size * SCALE * 1.25;
  // Arabic-script fonts have tall ascenders, so "middle" sits high; nudge down a little.
  const top = (H - lines.length * lineH) / 2 + lineH / 2 + (rtl ? size * SCALE * 0.12 : 0);
  ctx.fillStyle = '#000';
  const mode = align === 1 ? 'center' : align === 2 || rtl ? 'right' : 'left';
  ctx.textAlign = mode === 'center' ? 'center' : mode === 'right' ? (rtl ? 'start' : 'right') : rtl ? 'end' : 'left';
  const x = mode === 'center' ? W / 2 : mode === 'right' ? W - pad : pad;
  lines.forEach((l, i) => ctx.fillText(l, x, top + i * lineH));

  const b64 = canvas.toDataURL('image/png').split(',')[1];
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};
