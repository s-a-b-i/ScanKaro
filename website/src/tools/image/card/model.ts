// Business card design model: a card is two sides, each with a background and a list of elements
// (text, picture, QR code, shape) that can be moved, resized and restyled. Templates just build element lists.
export const W = 1050; // 3.5 in at 300 dpi
export const H = 600; // 2 in at 300 dpi

export type Field = 'name' | 'title' | 'company' | 'phone' | 'email' | 'website' | 'address';
export type Details = Record<Field, string>;
export type Template = 'classic' | 'bold' | 'split' | 'minimal' | 'modern' | 'blank';
export type ElType = 'text' | 'image' | 'qr' | 'shape';

export type El = {
  id: string;
  type: ElType;
  x: number;
  y: number;
  w: number;
  h: number;
  opacity?: number;
  // text
  text?: string; // custom text (when not linked to a field)
  field?: Field | 'contacts'; // linked to the Details form
  size?: number;
  weight?: number;
  color?: string;
  align?: 'left' | 'center' | 'right';
  font?: string; // empty = the card's font
  bullet?: boolean; // contacts: a dot before each line
  join?: boolean; // contacts: two items per line, separated by dots
  // image
  isLogo?: boolean; // shows the card's logo
  img?: HTMLCanvasElement | null;
  imgData?: string;
  fit?: 'contain' | 'cover';
  round?: boolean;
  // qr
  qrMode?: 'website' | 'vcard' | 'text';
  qrText?: string;
  qrColor?: string;
  qrBg?: string; // '' = transparent
  // shape
  shape?: 'rect' | 'ellipse';
  fill?: string;
  radius?: number;
};

export type Bg = { color: string; img?: HTMLCanvasElement | null; imgData?: string; fit: 'cover' | 'contain'; dim: number };
export type Side = { bg: Bg; els: El[] };
export type Design = { template: Template; accent: string; font: string; details: Details; logo?: HTMLCanvasElement | null; logoData?: string; front: Side; back: Side };

export const FIELDS: { key: Field; label: string; type?: string; placeholder?: string }[] = [
  { key: 'name', label: 'Name', placeholder: 'Your name' },
  { key: 'title', label: 'Job title', placeholder: 'Job title' },
  { key: 'company', label: 'Company' },
  { key: 'phone', label: 'Phone', type: 'tel' },
  { key: 'email', label: 'Email', type: 'email' },
  { key: 'website', label: 'Website' },
  { key: 'address', label: 'Address' },
];
export const EMPTY_DETAILS: Details = { name: '', title: '', company: '', phone: '', email: '', website: '', address: '' };
export const SAMPLE: Details = { name: 'Your name', title: 'Job title', company: 'Company', phone: '+1 555 0100', email: 'you@example.com', website: 'example.com', address: '' };

export const TEMPLATES: { value: Template; label: string }[] = [
  { value: 'classic', label: 'Classic' },
  { value: 'bold', label: 'Bold' },
  { value: 'split', label: 'Split' },
  { value: 'minimal', label: 'Minimal' },
  { value: 'modern', label: 'Modern' },
  { value: 'blank', label: 'Blank' },
];
export const FONTS = [
  { value: "'Plus Jakarta Sans', 'Segoe UI', system-ui, sans-serif", label: 'Jakarta Sans' },
  { value: 'Inter, Arial, sans-serif', label: 'Inter' },
  { value: 'Arial, Helvetica, sans-serif', label: 'Arial' },
  { value: 'Verdana, Geneva, sans-serif', label: 'Verdana' },
  { value: "'Trebuchet MS', sans-serif", label: 'Trebuchet' },
  { value: 'Georgia, serif', label: 'Georgia' },
  { value: "'Palatino Linotype', Palatino, serif", label: 'Palatino' },
  { value: "'Times New Roman', serif", label: 'Times' },
  { value: "'Courier New', monospace", label: 'Courier' },
];
export const ACCENTS = ['#2459e0', '#0f766e', '#b91c1c', '#7c3aed', '#ea580c', '#111827', '#ca8a04', '#db2777'];

let counter = 0;
export const uid = () => `e${Date.now().toString(36)}${(counter++).toString(36)}`;

const ink = '#111827';
const soft = '#4b5563';
const pad = 70;

const txt = (field: El['field'], x: number, baseline: number, size: number, weight: number, color: string, w: number, align: El['align'] = 'left', extra: Partial<El> = {}): El => ({
  id: uid(), type: 'text', field, x, y: Math.round(baseline - size * 0.86), w, h: Math.round(size * 1.25), size, weight, color, align, ...extra,
});
const contacts = (x: number, color: string, w: number, extra: Partial<El> = {}): El => ({
  id: uid(), type: 'text', field: 'contacts', x, y: 372, w, h: 176, size: 28, weight: 400, color, align: 'left', bullet: true, ...extra,
});
const rect = (x: number, y: number, w: number, h: number, fill: string, extra: Partial<El> = {}): El => ({ id: uid(), type: 'shape', shape: 'rect', x, y, w, h, fill, ...extra });
const logo = (cx: number, cy: number, box: number): El => ({ id: uid(), type: 'image', isLogo: true, x: cx - box / 2, y: cy - box / 2, w: box, h: box, fit: 'contain' });

export function build(template: Template, accent: string): { front: Side; back: Side } {
  const A = accent;
  const white = { color: '#ffffff', fit: 'cover' as const, dim: 0 };
  const side = (color: string, els: El[]): Side => ({ bg: { ...white, color }, els });
  const back = (bg: string, fg: string, bar?: string): Side =>
    side(bg, [
      ...(bar ? [rect(0, H - 24, W, 24, bar)] : []),
      logo(W / 2, 260, 220),
      txt('company', 0 + pad, 400, 60, 700, fg, W - 2 * pad, 'center'),
      txt('website', pad, 455, 28, 400, fg, W - 2 * pad, 'center'),
    ]);

  switch (template) {
    case 'classic':
      return {
        front: side('#ffffff', [
          rect(0, 0, 22, H, A),
          logo(W - pad - 80, pad + 80, 160),
          txt('name', pad, 150, 64, 700, ink, 700),
          txt('title', pad, 200, 32, 500, A, 700),
          txt('company', pad, 246, 30, 400, soft, 700),
          contacts(pad, ink, W - 2 * pad, { bullet: true }),
        ]),
        back: back(A, '#ffffff'),
      };
    case 'bold':
      return {
        front: side(A, [
          logo(W - pad - 70, pad + 70, 140),
          txt('name', pad, 160, 72, 800, '#ffffff', 760),
          txt('title', pad, 215, 32, 500, 'rgba(255,255,255,0.85)', 760),
          contacts(pad, '#ffffff', W - 2 * pad),
        ]),
        back: back('#ffffff', A),
      };
    case 'split': {
      const sw = Math.round(W * 0.36);
      return {
        front: side('#ffffff', [
          rect(0, 0, sw, H, A),
          logo(sw / 2, 260, 180),
          txt('company', 30, 370, 36, 700, '#ffffff', sw - 60, 'center'),
          txt('name', sw + 56, 150, 56, 700, ink, W - sw - 106),
          txt('title', sw + 56, 198, 30, 500, A, W - sw - 106),
          contacts(sw + 56, ink, W - sw - 106),
        ]),
        back: back(A, '#ffffff'),
      };
    }
    case 'minimal':
      return {
        front: side('#ffffff', [
          txt('name', pad, 210, 64, 600, ink, W - 2 * pad, 'center'),
          txt('title', pad, 260, 30, 400, soft, W - 2 * pad, 'center'),
          rect(W / 2 - 50, 296, 100, 5, A),
          { ...contacts(pad, ink, W - 2 * pad, { align: 'center', size: 26, bullet: false, join: true }), y: 440, h: 100 },
        ]),
        back: back('#f3f4f6', ink),
      };
    case 'modern':
      return {
        front: side('#111827', [
          { id: uid(), type: 'shape', shape: 'rect', x: W - 300, y: 0, w: 300, h: H, fill: A },
          logo(W - 120, pad + 60, 120),
          txt('name', pad, 150, 64, 700, '#ffffff', 640),
          txt('title', pad, 198, 30, 500, A === '#111827' ? '#9ca3af' : A, 640),
          txt('company', pad, 242, 28, 400, '#9ca3af', 640),
          contacts(pad, '#f3f4f6', 640),
        ]),
        back: back('#111827', '#ffffff', A),
      };
    default:
      return { front: side('#ffffff', []), back: side('#ffffff', []) };
  }
}

export function newDesign(template: Template = 'classic', accent = ACCENTS[0], font = FONTS[0].value): Design {
  const s = build(template, accent);
  return { template, accent, font, details: { ...EMPTY_DETAILS }, front: s.front, back: s.back };
}

export function vcard(d: Details) {
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${d.name}`, `N:;${d.name};;;`];
  if (d.company) lines.push(`ORG:${d.company}`);
  if (d.title) lines.push(`TITLE:${d.title}`);
  if (d.phone) lines.push(`TEL;TYPE=CELL:${d.phone}`);
  if (d.email) lines.push(`EMAIL:${d.email}`);
  if (d.website) lines.push(`URL:${/^https?:/i.test(d.website) ? d.website : `https://${d.website}`}`);
  if (d.address) lines.push(`ADR:;;${d.address};;;;`);
  lines.push('END:VCARD');
  return lines.join('\n');
}
export function qrValue(e: El, d: Details) {
  if (e.qrMode === 'text') return e.qrText || ' ';
  if (e.qrMode === 'vcard') return vcard(d);
  const w = d.website.trim();
  return w ? (/^https?:/i.test(w) ? w : `https://${w}`) : 'https://example.com';
}
