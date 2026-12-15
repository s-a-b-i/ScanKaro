import QRCode from 'qrcode';
import { H, W, qrValue, type Design, type Details, type El, type Side } from './model';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function contactItems(d: Details) {
  return [d.phone, d.email, d.website, d.address].filter((s) => s.trim());
}

/** What a text element shows, as lines. */
export function linesOf(e: El, d: Details): string[] {
  if (e.field === 'contacts') {
    const items = contactItems(d);
    if (!e.join) return items;
    const out: string[] = [];
    for (let i = 0; i < items.length; i += 2) out.push(items.slice(i, i + 2).join('   ·   '));
    return out;
  }
  if (e.field) return d[e.field].trim() ? [d[e.field]] : [];
  return (e.text ?? '').split('\n');
}

function fitSize(ctx: CanvasRenderingContext2D, lines: string[], size: number, weight: number, font: string, maxW: number) {
  let fs = size;
  ctx.font = `${weight} ${fs}px ${font}`;
  while (fs > 10 && lines.some((l) => ctx.measureText(l).width > maxW)) {
    fs -= 1;
    ctx.font = `${weight} ${fs}px ${font}`;
  }
  return fs;
}

export function textHeight(e: El, d: Details) {
  const n = Math.max(1, linesOf(e, d).length);
  return Math.round((e.size ?? 28) * (e.field === 'contacts' ? 1.57 : 1.25) * n);
}

function drawText(ctx: CanvasRenderingContext2D, e: El, d: Details, font: string) {
  const lines = linesOf(e, d);
  if (!lines.length) return;
  const f = e.font || font;
  const weight = e.weight ?? 400;
  const isBlock = e.field === 'contacts';
  const inset = isBlock && e.bullet ? (e.size ?? 28) * 0.93 : 0;
  const fs = fitSize(ctx, lines, e.size ?? 28, weight, f, e.w - inset);
  const lh = fs * (isBlock ? 1.57 : 1.25);
  const align = e.align ?? 'left';
  ctx.fillStyle = e.color ?? '#111827';
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  const ax = align === 'center' ? e.x + e.w / 2 : align === 'right' ? e.x + e.w : e.x + inset;
  // Contact blocks hug the bottom of their box (like the printed card always did); other text starts at the top.
  const top = isBlock ? e.y + e.h - lines.length * lh : e.y;
  lines.forEach((l, i) => {
    const base = top + i * lh + fs * 0.86;
    if (isBlock && e.bullet && align === 'left') {
      ctx.save();
      ctx.globalAlpha *= 0.6;
      ctx.beginPath();
      ctx.arc(e.x + fs * 0.25, base - fs * 0.35, fs * 0.21, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillText(l, ax, base);
  });
}

function drawQr(ctx: CanvasRenderingContext2D, e: El, d: Details) {
  let qr;
  try {
    qr = QRCode.create(qrValue(e, d), { errorCorrectionLevel: 'M' });
  } catch {
    return;
  }
  const size = Math.min(e.w, e.h);
  const bg = e.qrBg ?? '#ffffff';
  const padQ = bg ? size * 0.06 : 0;
  if (bg) {
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(e.x, e.y, size, size, size * 0.05);
    ctx.fill();
  }
  const n = qr.modules.size;
  const cell = (size - padQ * 2) / n;
  ctx.fillStyle = e.qrColor ?? '#111827';
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.modules.get(r, c)) ctx.fillRect(Math.floor(e.x + padQ + c * cell), Math.floor(e.y + padQ + r * cell), Math.ceil(cell), Math.ceil(cell));
}

function drawImg(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement | null | undefined, e: El) {
  if (!img) return;
  const cover = e.fit === 'cover';
  const s = (cover ? Math.max : Math.min)(e.w / img.width, e.h / img.height);
  const dw = img.width * s, dh = img.height * s;
  ctx.save();
  ctx.beginPath();
  if (e.round) ctx.ellipse(e.x + e.w / 2, e.y + e.h / 2, e.w / 2, e.h / 2, 0, 0, Math.PI * 2);
  else ctx.rect(e.x, e.y, e.w, e.h);
  ctx.clip();
  ctx.drawImage(img, e.x + (e.w - dw) / 2, e.y + (e.h - dh) / 2, dw, dh);
  ctx.restore();
}

export function drawSide(canvas: HTMLCanvasElement, side: Side, design: Design, details: Details, hideEmpty = true) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = side.bg.color;
  ctx.fillRect(0, 0, W, H);
  const bi = side.bg.img;
  if (bi) {
    const s = (side.bg.fit === 'cover' ? Math.max : Math.min)(W / bi.width, H / bi.height);
    ctx.drawImage(bi, (W - bi.width * s) / 2, (H - bi.height * s) / 2, bi.width * s, bi.height * s);
    if (side.bg.dim > 0) {
      ctx.fillStyle = `rgba(0,0,0,${clamp(side.bg.dim, 0, 0.85)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }
  void hideEmpty;
  for (const e of side.els) {
    ctx.save();
    ctx.globalAlpha = e.opacity ?? 1;
    if (e.type === 'shape') {
      ctx.fillStyle = e.fill ?? '#2459e0';
      ctx.beginPath();
      if (e.shape === 'ellipse') ctx.ellipse(e.x + e.w / 2, e.y + e.h / 2, Math.abs(e.w / 2), Math.abs(e.h / 2), 0, 0, Math.PI * 2);
      else ctx.roundRect(e.x, e.y, e.w, e.h, e.radius ?? 0);
      ctx.fill();
    } else if (e.type === 'image') drawImg(ctx, e.isLogo ? design.logo : e.img, e);
    else if (e.type === 'qr') drawQr(ctx, e, details);
    else drawText(ctx, e, details, design.font);
    ctx.restore();
  }
}
