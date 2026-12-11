import { useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, FilePicker, Icon, Panel, Result, Segmented, useTask, type PickedFile } from '../../lib/ui';
import { canvasToBlob, makeCanvas } from '../../lib/image';
import { PDFDocument, pdfBlob } from '../../lib/pdf';
import { StartAgain, openImage } from './common';
import './image.css';

const W = 1050; // 3.5 in at 300 dpi
const H = 600; // 2 in at 300 dpi
type Side = 'front' | 'back';
type Template = 'classic' | 'bold' | 'split' | 'minimal' | 'modern';
type Card = {
  name: string;
  title: string;
  company: string;
  phone: string;
  email: string;
  website: string;
  address: string;
  template: Template;
  accent: string;
  font: string;
};

const TEMPLATES: { value: Template; label: string }[] = [
  { value: 'classic', label: 'Classic' },
  { value: 'bold', label: 'Bold' },
  { value: 'split', label: 'Split' },
  { value: 'minimal', label: 'Minimal' },
  { value: 'modern', label: 'Modern' },
];
const FONTS = [
  { value: 'Inter, sans-serif', label: 'Inter' },
  { value: "'Inter Tight', sans-serif", label: 'Inter Tight' },
  { value: 'Georgia, serif', label: 'Georgia' },
  { value: "'Times New Roman', serif", label: 'Times' },
  { value: "'Courier New', monospace", label: 'Courier' },
];
const ACCENTS = ['#2563eb', '#0f766e', '#b91c1c', '#7c3aed', '#ea580c', '#111827', '#ca8a04', '#db2777'];

const STORE = 'doitall-card';

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, weight: number, font: string, color: string, maxW: number, align: CanvasTextAlign = 'left') {
  if (!s) return;
  let fs = size;
  ctx.font = `${weight} ${fs}px ${font}`;
  while (fs > 10 && ctx.measureText(s).width > maxW) {
    fs -= 1;
    ctx.font = `${weight} ${fs}px ${font}`;
  }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(s, x, y);
}

function drawLogo(ctx: CanvasRenderingContext2D, logo: HTMLCanvasElement | null, cx: number, cy: number, box: number) {
  if (!logo) return false;
  const s = Math.min(box / logo.width, box / logo.height);
  ctx.drawImage(logo, cx - (logo.width * s) / 2, cy - (logo.height * s) / 2, logo.width * s, logo.height * s);
  return true;
}

function contacts(c: Card) {
  return [c.phone, c.email, c.website, c.address].filter((s) => s.trim());
}

function contactList(ctx: CanvasRenderingContext2D, c: Card, x: number, yBottom: number, color: string, dot: string, maxW: number, align: CanvasTextAlign = 'left') {
  const list = contacts(c);
  const lh = 44;
  list.forEach((s, i) => {
    const y = yBottom - (list.length - 1 - i) * lh;
    if (align === 'left') {
      ctx.fillStyle = dot;
      ctx.beginPath();
      ctx.arc(x + 7, y - 10, 6, 0, Math.PI * 2);
      ctx.fill();
      text(ctx, s, x + 26, y, 28, 400, c.font, color, maxW - 26);
    } else text(ctx, s, x, y, 28, 400, c.font, color, maxW, align);
  });
}

function draw(canvas: HTMLCanvasElement, c: Card, logo: HTMLCanvasElement | null, side: Side) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const A = c.accent;
  const F = c.font;
  const ink = '#111827';
  const soft = '#4b5563';
  ctx.clearRect(0, 0, W, H);
  const pad = 70;

  if (side === 'back') {
    const dark = c.template === 'minimal' ? false : c.template !== 'bold';
    ctx.fillStyle = c.template === 'minimal' ? '#f3f4f6' : c.template === 'bold' ? '#ffffff' : c.template === 'modern' ? '#111827' : A;
    ctx.fillRect(0, 0, W, H);
    const fg = dark ? '#ffffff' : c.template === 'bold' ? A : ink;
    if (c.template === 'modern') {
      ctx.fillStyle = A;
      ctx.fillRect(0, H - 24, W, 24);
    }
    const hasLogo = drawLogo(ctx, logo, W / 2, c.company ? H / 2 - 50 : H / 2, 220);
    text(ctx, c.company || c.name, W / 2, hasLogo ? H / 2 + 130 : H / 2 + 20, 60, 700, F, fg, W - 2 * pad, 'center');
    if (c.website) text(ctx, c.website, W / 2, hasLogo ? H / 2 + 185 : H / 2 + 80, 28, 400, F, fg, W - 2 * pad, 'center');
    return;
  }

  switch (c.template) {
    case 'classic': {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = A;
      ctx.fillRect(0, 0, 22, H);
      const hasLogo = drawLogo(ctx, logo, W - pad - 80, pad + 80, 160);
      const maxW = W - 2 * pad - (hasLogo ? 200 : 0);
      text(ctx, c.name, pad, 150, 64, 700, F, ink, maxW);
      text(ctx, c.title, pad, 200, 32, 500, F, A, maxW);
      text(ctx, c.company, pad, 246, 30, 400, F, soft, maxW);
      contactList(ctx, c, pad, H - pad + 10, ink, A, W - 2 * pad);
      break;
    }
    case 'bold': {
      ctx.fillStyle = A;
      ctx.fillRect(0, 0, W, H);
      const hasLogo = drawLogo(ctx, logo, W - pad - 70, pad + 70, 140);
      const maxW = W - 2 * pad - (hasLogo ? 180 : 0);
      text(ctx, c.name, pad, 160, 72, 800, F, '#ffffff', maxW);
      text(ctx, [c.title, c.company].filter(Boolean).join(' · '), pad, 215, 32, 500, F, 'rgba(255,255,255,0.85)', maxW);
      contactList(ctx, c, pad, H - pad + 10, '#ffffff', 'rgba(255,255,255,0.6)', W - 2 * pad);
      break;
    }
    case 'split': {
      const sw = Math.round(W * 0.36);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = A;
      ctx.fillRect(0, 0, sw, H);
      const hasLogo = drawLogo(ctx, logo, sw / 2, H / 2 - (c.company ? 40 : 0), 180);
      text(ctx, c.company, sw / 2, hasLogo ? H / 2 + 110 : H / 2 + 12, 36, 700, F, '#ffffff', sw - 60, 'center');
      const x = sw + 56;
      const maxW = W - x - 50;
      text(ctx, c.name, x, 150, 56, 700, F, ink, maxW);
      text(ctx, c.title, x, 198, 30, 500, F, A, maxW);
      contactList(ctx, c, x, H - pad + 10, ink, A, maxW);
      break;
    }
    case 'minimal': {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      text(ctx, c.name, W / 2, 210, 64, 600, F, ink, W - 2 * pad, 'center');
      text(ctx, [c.title, c.company].filter(Boolean).join(', '), W / 2, 260, 30, 400, F, soft, W - 2 * pad, 'center');
      ctx.fillStyle = A;
      ctx.fillRect(W / 2 - 50, 296, 100, 5);
      const list = contacts(c);
      const line1 = list.slice(0, 2).join('   ·   ');
      const line2 = list.slice(2).join('   ·   ');
      text(ctx, line1, W / 2, line2 ? H - 120 : H - 80, 26, 400, F, ink, W - 2 * pad, 'center');
      text(ctx, line2, W / 2, H - 76, 26, 400, F, ink, W - 2 * pad, 'center');
      break;
    }
    case 'modern': {
      ctx.fillStyle = '#111827';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = A;
      ctx.beginPath();
      ctx.moveTo(W - 300, 0);
      ctx.lineTo(W, 0);
      ctx.lineTo(W, H);
      ctx.lineTo(W - 140, H);
      ctx.closePath();
      ctx.fill();
      drawLogo(ctx, logo, W - 120, pad + 60, 120);
      const maxW = W - 2 * pad - 260;
      text(ctx, c.name, pad, 150, 64, 700, F, '#ffffff', maxW);
      text(ctx, c.title, pad, 198, 30, 500, F, A === '#111827' ? '#9ca3af' : A, maxW);
      text(ctx, c.company, pad, 242, 28, 400, F, '#9ca3af', maxW);
      contactList(ctx, c, pad, H - pad + 10, '#f3f4f6', A === '#111827' ? '#9ca3af' : A, maxW + 120);
      break;
    }
  }
}

const EMPTY: Card = {
  name: '',
  title: '',
  company: '',
  phone: '',
  email: '',
  website: '',
  address: '',
  template: 'classic',
  accent: '#2563eb',
  font: FONTS[0].value,
};
const SAMPLE = { name: 'Your name', title: 'Job title', company: 'Company', phone: '+1 555 0100', email: 'you@example.com', website: 'example.com', address: '' };

async function sheetPdf(front: Blob, back: Blob): Promise<Blob> {
  const pdf = await PDFDocument.create();
  const f = await pdf.embedPng(new Uint8Array(await front.arrayBuffer()));
  const b = await pdf.embedPng(new Uint8Array(await back.arrayBuffer()));
  const [pw, ph] = [595.28, 841.89];
  const cw = 252;
  const chh = 144;
  const cols = 2;
  const rows = 5;
  const x0 = (pw - cols * cw) / 2;
  const y0 = (ph - rows * chh) / 2;
  for (const [img, mirror] of [
    [f, false],
    [b, true],
  ] as const) {
    const page = pdf.addPage([pw, ph]);
    for (let r = 0; r < rows; r++)
      for (let col = 0; col < cols; col++) {
        // Back page columns are swapped so they line up when printed on both sides.
        const cc = mirror ? cols - 1 - col : col;
        page.drawImage(img, { x: x0 + cc * cw, y: y0 + r * chh, width: cw, height: chh });
      }
    // Crop marks just outside the grid at every cut line.
    const mark = 14;
    const gapM = 4;
    const line = (x1: number, y1: number, x2: number, y2: number) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.5 });
    for (let col = 0; col <= cols; col++) {
      const x = x0 + col * cw;
      line(x, y0 - gapM, x, y0 - gapM - mark);
      line(x, y0 + rows * chh + gapM, x, y0 + rows * chh + gapM + mark);
    }
    for (let r = 0; r <= rows; r++) {
      const y = y0 + r * chh;
      line(x0 - gapM, y, x0 - gapM - mark, y);
      line(x0 + cols * cw + gapM, y, x0 + cols * cw + gapM + mark, y);
    }
  }
  return pdfBlob(await pdf.save());
}

export default function CardMaker({ tool }: ToolProps) {
  const [card, setCard] = useState<Card>(() => {
    try {
      return { ...EMPTY, ...(JSON.parse(localStorage.getItem(STORE) || '{}') as Partial<Card>) };
    } catch {
      return EMPTY;
    }
  });
  const [logo, setLogo] = useState<HTMLCanvasElement | null>(null);
  const [side, setSide] = useState<Side>('front');
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const [fontsReady, setFontsReady] = useState(0);
  const task = useTask();
  const view = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    localStorage.setItem(STORE, JSON.stringify(card));
  }, [card]);

  useEffect(() => {
    let live = true;
    void Promise.all([400, 500, 600, 700, 800].map((w) => document.fonts.load(`${w} 40px ${card.font}`).catch(() => []))).then(() => live && setFontsReady((n) => n + 1));
    return () => {
      live = false;
    };
  }, [card.font]);

  // Show sample text in empty fields so the preview is never blank.
  const shown = (c: Card): Card => {
    const any = c.name || c.title || c.company || c.phone || c.email || c.website || c.address;
    return any ? c : { ...c, ...SAMPLE };
  };

  useEffect(() => {
    if (view.current) draw(view.current, shown(card), logo, side);
  }, [card, logo, side, fontsReady]);

  const set = (k: keyof Card) => (e: { target: { value: string } }) => setCard((c) => ({ ...c, [k]: e.target.value }));

  const make = () =>
    task.run(async () => {
      await document.fonts.ready;
      const c = shown(card);
      const [fc] = makeCanvas(W, H);
      const [bc] = makeCanvas(W, H);
      draw(fc, c, logo, 'front');
      draw(bc, c, logo, 'back');
      const front = await canvasToBlob(fc, 'image/png');
      const back = await canvasToBlob(bc, 'image/png');
      const one = await PDFDocument.create();
      for (const blob of [front, back]) {
        const img = await one.embedPng(new Uint8Array(await blob.arrayBuffer()));
        one.addPage([252, 144]).drawImage(img, { x: 0, y: 0, width: 252, height: 144 });
      }
      const base = (card.name || 'Business card').replace(/[\\/:*?"<>|]/g, '').trim() || 'Business card';
      setOut([
        { name: `${base} card front.png`, blob: front },
        { name: `${base} card back.png`, blob: back },
        { name: `${base} card.pdf`, blob: pdfBlob(await one.save()) },
        { name: `${base} cards A4 sheet.pdf`, blob: await sheetPdf(front, back) },
      ]);
    }, 'Making your cards…');

  if (out)
    return (
      <div className="ik-stack">
        <Result files={out} source={tool.label} />
        <StartAgain onClick={() => setOut(null)} />
      </div>
    );

  return (
    <div className="ik-card-layout">
      <div className="ik-stack ik-card-preview">
        <div className="ik-card-canvas">
          <canvas ref={view} />
        </div>
        <Segmented
          value={side}
          onChange={setSide}
          options={[
            { value: 'front', label: 'Front' },
            { value: 'back', label: 'Back' },
          ]}
        />
        <p className="muted ik-small">3.5 × 2 in, printed at 300 dpi.</p>
      </div>
      <div className="ik-stack">
        <Panel title="Design">
          <Field label="Template">
            <Segmented value={card.template} onChange={(v) => setCard((c) => ({ ...c, template: v }))} options={TEMPLATES} />
          </Field>
          <Field label="Accent colour">
            <div className="ik-swatches">
              {ACCENTS.map((a) => (
                <button key={a} type="button" className={`ik-swatch${card.accent === a ? ' on' : ''}`} style={{ background: a }} onClick={() => setCard((c) => ({ ...c, accent: a }))} aria-label={a} />
              ))}
              <input type="color" value={card.accent} onChange={set('accent')} aria-label="Pick a colour" />
            </div>
          </Field>
          <Field label="Font">
            <select value={card.font} onChange={set('font')}>
              {FONTS.map((f) => (
                <option key={f.label} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Logo">
            {logo ? (
              <div className="ik-row">
                <span className="ik-logo-thumb">
                  <img src={logo.toDataURL()} alt="Logo" />
                </span>
                <Button small kind="ghost" icon="delete" onClick={() => setLogo(null)}>
                  Remove
                </Button>
              </div>
            ) : (
              <FilePicker
                compact
                accept="image/*"
                label="Add a logo"
                onPick={(f) => void task.run(async () => setLogo(await openImage(f[0], 600)), 'Opening…')}
              />
            )}
          </Field>
        </Panel>
        <Panel title="Details">
          <div className="ik-grid2">
            <Field label="Name">
              <input value={card.name} onChange={set('name')} placeholder="Your name" />
            </Field>
            <Field label="Job title">
              <input value={card.title} onChange={set('title')} placeholder="Job title" />
            </Field>
          </div>
          <Field label="Company">
            <input value={card.company} onChange={set('company')} />
          </Field>
          <div className="ik-grid2">
            <Field label="Phone">
              <input type="tel" value={card.phone} onChange={set('phone')} />
            </Field>
            <Field label="Email">
              <input type="email" value={card.email} onChange={set('email')} />
            </Field>
          </div>
          <Field label="Website">
            <input value={card.website} onChange={set('website')} />
          </Field>
          <Field label="Address">
            <input value={card.address} onChange={set('address')} />
          </Field>
        </Panel>
        <Busy task={task} />
        <div className="ik-row">
          <Button icon="download" disabled={task.busy} onClick={() => void make()}>
            Make card files
          </Button>
          <Button kind="ghost" icon="restart_alt" onClick={() => setCard({ ...EMPTY, template: card.template, accent: card.accent, font: card.font })}>
            Clear details
          </Button>
        </div>
        <p className="muted ik-small">
          <Icon name="info" /> You get PNG front and back, a card PDF, and an A4 sheet of 10 cards with crop marks.
        </p>
      </div>
    </div>
  );
}
