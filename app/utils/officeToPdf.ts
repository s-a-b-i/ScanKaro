/**
 * Word, Excel and PowerPoint files (.docx, .xlsx, .pptx) to PDF, on the device.
 *
 * Each file is unzipped (fflate), its Office Open XML is read here and rebuilt as HTML
 * (styles, lists, tables, pictures, slides as fixed-size pages), and the system web view
 * prints that HTML to PDF (expo-print). The result is a close approximation of what Office
 * prints, not a pixel-identical copy: fonts that the phone doesn't have are replaced,
 * and line breaks and page breaks can fall differently.
 *
 * Not converted: headers and footers, charts, SmartArt without a stored drawing, equations
 * beyond their text, comments, tracked-change markup (insertions are shown as normal text,
 * deletions are left out), EMF/WMF/TIFF pictures, and old binary .doc/.xls/.ppt files.
 */
import { Directory, File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import { strFromU8, unzipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';

// ============================================================================ XML

export type XNode = { name: string; attrs: Record<string, string>; children: XNode[]; text?: string };

const ENTITY: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return ENTITY[e] ?? m;
  });
}

/** A small, tolerant XML parser (no DTDs, no namespaces resolution: names keep their prefix). */
export function parseXml(src: string): XNode {
  const root: XNode = { name: '#root', attrs: {}, children: [] };
  const stack: XNode[] = [root];
  let i = 0;
  const n = src.length;
  const attrRe = /([^\s=/]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  while (i < n) {
    const lt = src.indexOf('<', i);
    const top = stack[stack.length - 1];
    if (lt < 0) break;
    if (lt > i && top !== root) {
      top.children.push({ name: '#text', attrs: {}, children: [], text: decodeEntities(src.slice(i, lt)) });
    }
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt + 9);
      const stop = end < 0 ? n : end;
      top.children.push({ name: '#text', attrs: {}, children: [], text: src.slice(lt + 9, stop) });
      i = stop + 3;
      continue;
    }
    const c1 = src.charCodeAt(lt + 1);
    if (c1 === 0x3f || c1 === 0x21) {
      const end = src.indexOf('>', lt);
      i = end < 0 ? n : end + 1;
      continue;
    }
    if (c1 === 0x2f) {
      const end = src.indexOf('>', lt);
      if (stack.length > 1) stack.pop();
      i = end < 0 ? n : end + 1;
      continue;
    }
    let j = lt + 1;
    let quote = 0;
    while (j < n) {
      const c = src.charCodeAt(j);
      if (quote) {
        if (c === quote) quote = 0;
      } else if (c === 0x22 || c === 0x27) quote = c;
      else if (c === 0x3e) break;
      j++;
    }
    let inner = src.slice(lt + 1, j);
    const selfClose = inner.endsWith('/');
    if (selfClose) inner = inner.slice(0, -1);
    const sp = inner.search(/\s/);
    const name = sp < 0 ? inner : inner.slice(0, sp);
    const attrs: Record<string, string> = {};
    if (sp >= 0) {
      attrRe.lastIndex = 0;
      const rest = inner.slice(sp);
      let m: RegExpExecArray | null;
      while ((m = attrRe.exec(rest))) attrs[m[1]] = decodeEntities(m[3] ?? m[4] ?? '');
    }
    const node: XNode = { name, attrs, children: [] };
    top.children.push(node);
    if (!selfClose) stack.push(node);
    i = j + 1;
  }
  return root;
}

const ln = (name: string) => {
  const i = name.indexOf(':');
  return i < 0 ? name : name.slice(i + 1);
};

/** Child elements, optionally only those with local name `name`. */
function kids(el: XNode | undefined, name?: string): XNode[] {
  if (!el) return [];
  return el.children.filter((c) => c.name !== '#text' && (!name || ln(c.name) === name));
}
function kid(el: XNode | undefined, name: string): XNode | undefined {
  if (!el) return undefined;
  for (const c of el.children) if (c.name !== '#text' && ln(c.name) === name) return c;
  return undefined;
}
function dig(el: XNode | undefined, ...names: string[]): XNode | undefined {
  let cur = el;
  for (const n of names) cur = kid(cur, n);
  return cur;
}
/** Every descendant element with local name `name` (depth first). */
function findAll(el: XNode | undefined, name: string, out: XNode[] = []): XNode[] {
  if (!el) return out;
  for (const c of el.children) {
    if (c.name === '#text') continue;
    if (ln(c.name) === name) out.push(c);
    findAll(c, name, out);
  }
  return out;
}
function attr(el: XNode | undefined, name: string): string | undefined {
  if (!el) return undefined;
  const v = el.attrs[name];
  if (v !== undefined) return v;
  const local = ln(name);
  for (const k of Object.keys(el.attrs)) if (ln(k) === local && (k.includes(':') || !name.includes(':'))) return el.attrs[k];
  return undefined;
}
const numAttr = (el: XNode | undefined, name: string): number | undefined => {
  const v = attr(el, name);
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
function textOf(el: XNode | undefined): string {
  if (!el) return '';
  if (el.name === '#text') return el.text ?? '';
  return el.children.map(textOf).join('');
}
/** On/off properties: present means on unless val is 0/false/off. */
const onOff = (el: XNode | undefined) => {
  if (!el) return undefined;
  const v = attr(el, 'val');
  return !(v === '0' || v === 'false' || v === 'off' || v === 'none');
};

// ============================================================================ shared helpers

type Zip = Record<string, Uint8Array>;
type Rel = { id: string; type: string; target: string; external: boolean };

const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/') + 1);

function joinPath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const out: string[] = [];
  for (const part of (base + target).split('/')) {
    if (part === '..') out.pop();
    else if (part !== '.' && part !== '') out.push(part);
  }
  return out.join('/');
}

function readXml(zip: Zip, path: string): XNode | null {
  const data = zip[path];
  if (!data) return null;
  let text = strFromU8(data);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return parseXml(text);
}

function readRels(zip: Zip, partPath: string): Map<string, Rel> {
  const base = dirOf(partPath);
  const file = partPath.slice(base.length);
  const xml = readXml(zip, `${base}_rels/${file}.rels`);
  const map = new Map<string, Rel>();
  for (const r of findAll(xml ?? undefined, 'Relationship')) {
    const id = attr(r, 'Id') ?? '';
    const external = attr(r, 'TargetMode') === 'External';
    const target = attr(r, 'Target') ?? '';
    map.set(id, { id, type: attr(r, 'Type') ?? '', target: external ? target : joinPath(base, target), external });
  }
  return map;
}

function mainPart(zip: Zip, fallback: string): string {
  const rels = readRels(zip, '');
  for (const r of rels.values()) if (r.type.endsWith('/officeDocument')) return r.target;
  return fallback;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pt = (n: number) => `${Math.round(n * 100) / 100}pt`;
const EMU_PER_PT = 12700;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_CODES = Uint8Array.from(B64, (c) => c.charCodeAt(0));

export function base64(bytes: Uint8Array): string {
  const n = bytes.length;
  const out = new Uint8Array(Math.ceil(n / 3) * 4);
  let o = 0;
  for (let i = 0; i < n; i += 3) {
    const a = bytes[i];
    const b = i + 1 < n ? bytes[i + 1] : 0;
    const c = i + 2 < n ? bytes[i + 2] : 0;
    out[o++] = B64_CODES[a >> 2];
    out[o++] = B64_CODES[((a & 3) << 4) | (b >> 4)];
    out[o++] = i + 1 < n ? B64_CODES[((b & 15) << 2) | (c >> 6)] : 61;
    out[o++] = i + 2 < n ? B64_CODES[c & 63] : 61;
  }
  let s = '';
  for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(out.subarray(i, i + 0x8000)));
  return s;
}

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jpe: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

/** Max total picture bytes put into one HTML page (keeps the web view within memory). */
const IMAGE_BUDGET = 40 * 1024 * 1024;

/** Pictures as CSS classes, so a logo repeated on every slide is stored once. */
class ImageSheet {
  private classes = new Map<string, string>();
  private css: string[] = [];
  private bytes = 0;
  private zip: Zip;
  private notes: Set<string>;
  constructor(zip: Zip, notes: Set<string>) {
    this.zip = zip;
    this.notes = notes;
  }

  /** CSS class for the picture at `path`, or null when it can't be shown. */
  classFor(path: string): string | null {
    const known = this.classes.get(path);
    if (known) return known;
    const data = this.zip[path];
    if (!data) return null;
    const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
    const mime = IMAGE_MIME[ext];
    if (!mime) {
      this.notes.add('Some pictures use a format that can’t be shown here (EMF, WMF or TIFF) and were left out.');
      return null;
    }
    if (this.bytes + data.length > IMAGE_BUDGET) {
      this.notes.add('Some pictures were left out because the file has too many large pictures for this phone.');
      return null;
    }
    this.bytes += data.length;
    const cls = `im${this.classes.size}`;
    this.classes.set(path, cls);
    this.css.push(`.${cls}{background-image:url(data:${mime};base64,${base64(data)})}`);
    return cls;
  }

  styleSheet() {
    return this.css.join('\n');
  }
}

// ---------------------------------------------------------------- colours

type Rgb = [number, number, number];

const hexToRgb = (hex: string): Rgb => {
  const h = hex.replace('#', '').slice(-6).padStart(6, '0');
  return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
};
const rgbToHex = ([r, g, b]: Rgb) =>
  `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h /= 6;
  return [h, s, l];
}
function hslToRgb(h: number, s: number, l: number): Rgb {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

/** Excel's tint (-1…1) on a colour's lightness. */
function applyTint(hex: string, tint: number) {
  if (!tint) return hex;
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  const l2 = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  return rgbToHex(hslToRgb(h, s, Math.max(0, Math.min(1, l2))));
}

type Theme = { colors: Record<string, string>; major: string; minor: string };

function readTheme(zip: Zip, path: string | undefined): Theme {
  const theme: Theme = { colors: {}, major: 'Calibri Light', minor: 'Calibri' };
  const xml = path ? readXml(zip, path) : null;
  const scheme = findAll(xml ?? undefined, 'clrScheme')[0];
  for (const c of kids(scheme)) {
    const srgb = kid(c, 'srgbClr');
    const sys = kid(c, 'sysClr');
    const v = srgb ? attr(srgb, 'val') : sys ? (attr(sys, 'lastClr') ?? (attr(sys, 'val') === 'window' ? 'FFFFFF' : '000000')) : undefined;
    if (v) theme.colors[ln(c.name)] = `#${v}`;
  }
  const fonts = findAll(xml ?? undefined, 'fontScheme')[0];
  const major = attr(dig(fonts, 'majorFont', 'latin'), 'typeface');
  const minor = attr(dig(fonts, 'minorFont', 'latin'), 'typeface');
  if (major) theme.major = major;
  if (minor) theme.minor = minor;
  return theme;
}

/** A CSS font stack: the font itself, then a close generic family the phone has. */
function fontStack(name: string | undefined): string {
  if (!name) return 'sans-serif';
  const n = name.toLowerCase();
  const serif = /times|cambria|georgia|garamond|book antiqua|palatino|serif|minion|constantia|baskerville/.test(n) && !/sans/.test(n);
  const mono = /courier|consolas|mono|lucida console/.test(n);
  const generic = mono ? 'monospace' : serif ? 'serif' : 'sans-serif';
  return `'${name.replace(/'/g, '')}', ${generic}`;
}

const BASE_CSS = `
html,body{margin:0;padding:0;}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box;}
p,h1,h2,h3,h4,h5,h6{margin:0;font-size:inherit;font-weight:inherit;}
table{border-collapse:collapse;}
.pic{display:inline-block;background-repeat:no-repeat;background-size:100% 100%;background-position:center;vertical-align:bottom;}
.pb{break-after:page;page-break-after:always;height:0;overflow:hidden;}
a{color:inherit;text-decoration:inherit;}
`;

function htmlPage(css: string, body: string) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${BASE_CSS}${css}</style></head><body>${body}</body></html>`;
}

// ---------------------------------------------------------------- file type checks

/** Throws a clear message for old binary Office files and anything that isn't an Office file. */
function openZip(bytes: Uint8Array, kind: 'Word' | 'Excel' | 'PowerPoint'): Zip {
  const ext = kind === 'Word' ? 'docx' : kind === 'Excel' ? 'xlsx' : 'pptx';
  const old = kind === 'Word' ? '.doc' : kind === 'Excel' ? '.xls' : '.ppt';
  if (bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new Error(
      `This is an older ${old} file (or a password-protected ${kind} file), which can’t be converted here. Open it in ${kind} or Google ${
        kind === 'Word' ? 'Docs' : kind === 'Excel' ? 'Sheets' : 'Slides'
      }, save it as .${ext} without a password, and try again.`,
    );
  }
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error(`This file isn’t a ${kind} (.${ext}) document.`);
  }
  try {
    return unzipSync(bytes);
  } catch {
    throw new Error(`This ${kind} file is damaged and couldn’t be opened.`);
  }
}

// ============================================================================ Word (.docx)

type StyleDef = {
  id: string;
  type: string;
  name: string;
  basedOn?: string;
  pPr?: XNode;
  rPr?: XNode;
  tblPr?: XNode;
  tcPr?: XNode;
  cond: Map<string, { pPr?: XNode; rPr?: XNode; tcPr?: XNode }>;
  isDefault: boolean;
};

type RunProps = {
  b?: boolean;
  i?: boolean;
  u?: boolean;
  strike?: boolean;
  color?: string;
  sz?: number;
  font?: string;
  bg?: string;
  vert?: 'super' | 'sub';
  caps?: boolean;
  smallCaps?: boolean;
  hidden?: boolean;
};

type Border = { css: string } | null;

type ParaProps = {
  align?: string;
  before?: number;
  after?: number;
  lineMult?: number;
  linePt?: number;
  left?: number;
  right?: number;
  firstLine?: number;
  hanging?: number;
  shd?: string;
  numId?: string;
  ilvl?: number;
  pageBreakBefore?: boolean;
  contextual?: boolean;
  borders: Partial<Record<'top' | 'bottom' | 'left' | 'right', string>>;
};

type NumLevel = { fmt: string; text: string; start: number; pPr?: XNode; rPr?: XNode; font?: string };

type DocCtx = {
  zip: Zip;
  part: string;
  rels: Map<string, Rel>;
  styles: Map<string, StyleDef>;
  defaultPara?: string;
  defaultChar?: string;
  defaultTable?: string;
  docRPr?: XNode;
  docPPr?: XNode;
  theme: Theme;
  nums: Map<string, { abstract: string; overrides: Map<number, number> }>;
  abstracts: Map<string, Map<number, NumLevel>>;
  counters: Map<string, (number | undefined)[]>;
  images: ImageSheet;
  notes: Set<string>;
  footnotes: Map<string, XNode>;
  endnotes: Map<string, XNode>;
  noteRefs: { n: number; el: XNode }[];
  contentWidth: number;
};

const twip = (v: number | undefined) => (v === undefined ? undefined : v / 20);

const HIGHLIGHT: Record<string, string> = {
  yellow: '#ffff00',
  green: '#00ff00',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  blue: '#0000ff',
  red: '#ff0000',
  darkBlue: '#000080',
  darkCyan: '#008080',
  darkGreen: '#008000',
  darkMagenta: '#800080',
  darkRed: '#800000',
  darkYellow: '#808000',
  darkGray: '#808080',
  lightGray: '#c0c0c0',
  black: '#000000',
  white: '#ffffff',
};

function wordColor(el: XNode | undefined, theme: Theme): string | undefined {
  if (!el) return undefined;
  const themeColor = attr(el, 'themeColor');
  if (themeColor) {
    const map: Record<string, string> = { text1: 'dk1', background1: 'lt1', text2: 'dk2', background2: 'lt2', dark1: 'dk1', light1: 'lt1', dark2: 'dk2', light2: 'lt2' };
    const base = theme.colors[map[themeColor] ?? themeColor];
    if (base) {
      const tint = attr(el, 'themeTint');
      const shade = attr(el, 'themeShade');
      if (tint) {
        const t = parseInt(tint, 16) / 255;
        return rgbToHex(hexToRgb(base).map((c) => c * t + 255 * (1 - t)) as Rgb);
      }
      if (shade) {
        const s = parseInt(shade, 16) / 255;
        return rgbToHex(hexToRgb(base).map((c) => c * s) as Rgb);
      }
      return base;
    }
  }
  const v = attr(el, 'val') ?? attr(el, 'color') ?? attr(el, 'fill');
  if (!v || v === 'auto' || !/^[0-9a-fA-F]{6}$/.test(v)) return undefined;
  return `#${v}`;
}

/** Cell or paragraph shading: the fill colour (theme fill first), not the pattern colour. */
function shdFill(el: XNode | undefined, theme: Theme): string | undefined {
  if (!el) return undefined;
  const themeFill = attr(el, 'themeFill');
  if (themeFill) {
    const c = wordColor({ name: 'shd', attrs: { themeColor: themeFill, themeTint: attr(el, 'themeFillTint') ?? '', themeShade: attr(el, 'themeFillShade') ?? '' }, children: [] }, theme);
    if (c) return c;
  }
  const fill = attr(el, 'fill');
  return fill && /^[0-9a-fA-F]{6}$/.test(fill) ? `#${fill}` : undefined;
}

function applyRPr(p: RunProps, rPr: XNode | undefined, ctx: DocCtx) {
  if (!rPr) return;
  for (const c of kids(rPr)) {
    switch (ln(c.name)) {
      case 'b':
        p.b = onOff(c);
        break;
      case 'i':
        p.i = onOff(c);
        break;
      case 'u':
        p.u = attr(c, 'val') !== 'none';
        break;
      case 'strike':
      case 'dstrike':
        p.strike = onOff(c);
        break;
      case 'caps':
        p.caps = onOff(c);
        break;
      case 'smallCaps':
        p.smallCaps = onOff(c);
        break;
      case 'vanish':
        p.hidden = onOff(c);
        break;
      case 'color': {
        const col = wordColor(c, ctx.theme);
        if (col) p.color = col;
        else if (attr(c, 'val') === 'auto') p.color = undefined;
        break;
      }
      case 'sz': {
        const v = numAttr(c, 'val');
        if (v) p.sz = v / 2;
        break;
      }
      case 'rFonts': {
        const f =
          attr(c, 'ascii') ??
          attr(c, 'hAnsi') ??
          (attr(c, 'asciiTheme')?.startsWith('major') ? ctx.theme.major : attr(c, 'asciiTheme') ? ctx.theme.minor : undefined);
        if (f) p.font = f;
        break;
      }
      case 'highlight': {
        const v = attr(c, 'val');
        if (v && HIGHLIGHT[v]) p.bg = HIGHLIGHT[v];
        break;
      }
      case 'shd': {
        const fill = attr(c, 'fill');
        if (fill && fill !== 'auto' && /^[0-9a-fA-F]{6}$/.test(fill)) p.bg = `#${fill}`;
        break;
      }
      case 'vertAlign': {
        const v = attr(c, 'val');
        p.vert = v === 'superscript' ? 'super' : v === 'subscript' ? 'sub' : undefined;
        break;
      }
    }
  }
}

function borderCss(el: XNode | undefined, theme?: Theme): string | undefined {
  if (!el) return undefined;
  const val = attr(el, 'val') ?? 'single';
  if (val === 'none' || val === 'nil') return 'none';
  const sz = (numAttr(el, 'sz') ?? 4) / 8;
  const style = val === 'double' ? 'double' : val === 'dotted' ? 'dotted' : val.startsWith('dash') ? 'dashed' : 'solid';
  const color = (theme && wordColor(el, theme)) ?? '#000000';
  return `${pt(Math.max(style === 'double' ? 2.25 : 0.5, sz))} ${style} ${color}`;
}

function applyPPr(p: ParaProps, pPr: XNode | undefined) {
  if (!pPr) return;
  for (const c of kids(pPr)) {
    switch (ln(c.name)) {
      case 'jc': {
        const v = attr(c, 'val');
        p.align =
          v === 'center' ? 'center' : v === 'right' || v === 'end' ? 'right' : v === 'both' || v === 'distribute' ? 'justify' : 'left';
        break;
      }
      case 'spacing': {
        const before = numAttr(c, 'before');
        const after = numAttr(c, 'after');
        if (before !== undefined) p.before = before / 20;
        if (after !== undefined) p.after = after / 20;
        if (onOff(kid(c, 'beforeAutospacing')) || attr(c, 'beforeAutospacing') === '1') p.before = 14;
        if (attr(c, 'afterAutospacing') === '1') p.after = 14;
        const line = numAttr(c, 'line');
        if (line !== undefined) {
          const rule = attr(c, 'lineRule') ?? 'auto';
          if (rule === 'auto') {
            p.lineMult = line / 240;
            p.linePt = undefined;
          } else {
            p.linePt = line / 20;
            p.lineMult = undefined;
          }
        }
        break;
      }
      case 'ind': {
        const left = numAttr(c, 'left') ?? numAttr(c, 'start');
        const right = numAttr(c, 'right') ?? numAttr(c, 'end');
        const first = numAttr(c, 'firstLine');
        const hanging = numAttr(c, 'hanging');
        if (left !== undefined) p.left = left / 20;
        if (right !== undefined) p.right = right / 20;
        if (first !== undefined) {
          p.firstLine = first / 20;
          p.hanging = undefined;
        }
        if (hanging !== undefined) {
          p.hanging = hanging / 20;
          p.firstLine = undefined;
        }
        break;
      }
      case 'shd': {
        const fill = attr(c, 'fill');
        if (fill && fill !== 'auto' && /^[0-9a-fA-F]{6}$/.test(fill)) p.shd = `#${fill}`;
        break;
      }
      case 'numPr': {
        const id = attr(kid(c, 'numId'), 'val');
        const lvl = numAttr(kid(c, 'ilvl'), 'val');
        if (id !== undefined) p.numId = id;
        if (lvl !== undefined) p.ilvl = lvl;
        break;
      }
      case 'pageBreakBefore':
        p.pageBreakBefore = onOff(c);
        break;
      case 'contextualSpacing':
        p.contextual = onOff(c);
        break;
      case 'pBdr':
        for (const side of ['top', 'bottom', 'left', 'right'] as const) {
          const b = borderCss(kid(c, side));
          if (b) p.borders[side] = b;
        }
        break;
    }
  }
}

function readStyles(zip: Zip, path: string | undefined) {
  const styles = new Map<string, StyleDef>();
  const out: { styles: Map<string, StyleDef>; docRPr?: XNode; docPPr?: XNode; defaults: Record<string, string> } = {
    styles,
    defaults: {},
  };
  const xml = path ? readXml(zip, path) : null;
  const root = kid(xml ?? undefined, 'styles');
  out.docRPr = dig(root, 'docDefaults', 'rPrDefault', 'rPr');
  out.docPPr = dig(root, 'docDefaults', 'pPrDefault', 'pPr');
  for (const s of kids(root, 'style')) {
    const id = attr(s, 'styleId') ?? '';
    const cond = new Map<string, { pPr?: XNode; rPr?: XNode; tcPr?: XNode }>();
    for (const c of kids(s, 'tblStylePr')) {
      cond.set(attr(c, 'type') ?? '', { pPr: kid(c, 'pPr'), rPr: kid(c, 'rPr'), tcPr: kid(c, 'tcPr') });
    }
    const def: StyleDef = {
      id,
      type: attr(s, 'type') ?? 'paragraph',
      name: (attr(kid(s, 'name'), 'val') ?? id).toLowerCase(),
      basedOn: attr(kid(s, 'basedOn'), 'val'),
      pPr: kid(s, 'pPr'),
      rPr: kid(s, 'rPr'),
      tblPr: kid(s, 'tblPr'),
      tcPr: kid(s, 'tcPr'),
      cond,
      isDefault: attr(s, 'default') === '1' || attr(s, 'default') === 'true',
    };
    styles.set(id, def);
    if (def.isDefault) out.defaults[def.type] = id;
  }
  return out;
}

/** The style and its bases, base first. */
function styleChain(ctx: DocCtx, id: string | undefined): StyleDef[] {
  const chain: StyleDef[] = [];
  let cur = id ? ctx.styles.get(id) : undefined;
  for (let guard = 0; cur && guard < 20; guard++) {
    chain.unshift(cur);
    cur = cur.basedOn ? ctx.styles.get(cur.basedOn) : undefined;
  }
  return chain;
}

function readNumbering(zip: Zip, path: string | undefined, ctx: Pick<DocCtx, 'nums' | 'abstracts'>) {
  const xml = path ? readXml(zip, path) : null;
  const root = kid(xml ?? undefined, 'numbering');
  for (const a of kids(root, 'abstractNum')) {
    const levels = new Map<number, NumLevel>();
    for (const l of kids(a, 'lvl')) {
      const rPr = kid(l, 'rPr');
      levels.set(numAttr(l, 'ilvl') ?? 0, {
        fmt: attr(kid(l, 'numFmt'), 'val') ?? 'decimal',
        text: attr(kid(l, 'lvlText'), 'val') ?? '',
        start: numAttr(kid(l, 'start'), 'val') ?? 1,
        pPr: kid(l, 'pPr'),
        rPr,
        font: attr(kid(rPr, 'rFonts'), 'ascii'),
      });
    }
    ctx.abstracts.set(attr(a, 'abstractNumId') ?? '', levels);
  }
  for (const nm of kids(root, 'num')) {
    const overrides = new Map<number, number>();
    for (const o of kids(nm, 'lvlOverride')) {
      const start = numAttr(kid(o, 'startOverride'), 'val');
      if (start !== undefined) overrides.set(numAttr(o, 'ilvl') ?? 0, start);
    }
    ctx.nums.set(attr(nm, 'numId') ?? '', { abstract: attr(kid(nm, 'abstractNumId'), 'val') ?? '', overrides });
  }
}

const ROMAN: [number, string][] = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
];
function roman(n: number) {
  let out = '';
  for (const [v, s] of ROMAN) while (n >= v) {
    out += s;
    n -= v;
  }
  return out;
}
function letters(n: number) {
  // a…z, aa…zz (Word repeats the letter)
  const ch = String.fromCharCode(97 + ((n - 1) % 26));
  return ch.repeat(Math.floor((n - 1) / 26) + 1);
}
function formatCounter(n: number, fmt: string): string {
  switch (fmt) {
    case 'lowerRoman':
      return roman(n);
    case 'upperRoman':
      return roman(n).toUpperCase();
    case 'lowerLetter':
      return letters(n);
    case 'upperLetter':
      return letters(n).toUpperCase();
    case 'decimalZero':
      return n < 10 ? `0${n}` : String(n);
    case 'ordinal':
      return `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
    case 'none':
      return '';
    default:
      return String(n);
  }
}

/** Symbol/Wingdings bullet characters → Unicode look-alikes. */
function bulletChar(text: string, font?: string): string {
  const c = text.codePointAt(0) ?? 0x2022;
  const f = (font ?? '').toLowerCase();
  if (c === 0xf0b7 || c === 0xb7) return '•';
  if (c === 0xf0a7 || (c === 0xa7 && f.includes('wingdings'))) return '▪';
  if (c === 0xf0d8) return '➢';
  if (c === 0xf0fc) return '✓';
  if (c === 0xf076) return '❖';
  if (c === 0xf0a8) return '◆';
  if (text === 'o' && f.includes('courier')) return '◦';
  if (c >= 0xf000 && c <= 0xf0ff) return '•';
  return text || '•';
}

/** The list marker text for a paragraph, advancing the list's counters. */
function listMarker(ctx: DocCtx, numId: string, ilvl: number): { text: string; level?: NumLevel } | null {
  const num = ctx.nums.get(numId);
  if (!num || numId === '0') return null;
  const levels = ctx.abstracts.get(num.abstract);
  const level = levels?.get(ilvl);
  if (!levels || !level) return null;
  const key = num.overrides.size ? `n${numId}` : `a${num.abstract}`;
  let counters = ctx.counters.get(key);
  if (!counters) {
    counters = [];
    ctx.counters.set(key, counters);
  }
  const startOf = (l: number) => num.overrides.get(l) ?? levels.get(l)?.start ?? 1;
  counters[ilvl] = counters[ilvl] === undefined ? startOf(ilvl) : counters[ilvl]! + 1;
  for (let l = ilvl + 1; l < 9; l++) counters[l] = undefined;
  if (level.fmt === 'bullet') return { text: bulletChar(level.text, level.font), level };
  const text = level.text.replace(/%(\d)/g, (_, d: string) => {
    const l = Number(d) - 1;
    const v = counters![l] ?? startOf(l);
    return formatCounter(v, levels.get(l)?.fmt ?? 'decimal');
  });
  return { text, level };
}

function runCss(p: RunProps): string {
  const s: string[] = [];
  if (p.font) s.push(`font-family:${fontStack(p.font)}`);
  if (p.sz) s.push(`font-size:${pt(p.vert ? p.sz * 0.65 : p.sz)}`);
  if (p.b) s.push('font-weight:bold');
  if (p.i) s.push('font-style:italic');
  const deco = [p.u ? 'underline' : '', p.strike ? 'line-through' : ''].filter(Boolean).join(' ');
  if (deco) s.push(`text-decoration:${deco}`);
  if (p.color) s.push(`color:${p.color}`);
  if (p.bg) s.push(`background:${p.bg}`);
  if (p.vert) s.push(`vertical-align:${p.vert}`);
  if (p.caps) s.push('text-transform:uppercase');
  if (p.smallCaps) s.push('font-variant:small-caps');
  return s.join(';');
}

type Extra = { pPr: XNode[]; rPr: XNode[] };
const NO_EXTRA: Extra = { pPr: [], rPr: [] };

/** Effective paragraph and paragraph-mark run properties. */
function paragraphProps(p: XNode, ctx: DocCtx, extra: Extra) {
  const pPr = kid(p, 'pPr');
  const styleId = attr(kid(pPr, 'pStyle'), 'val') ?? ctx.defaultPara;
  const chain = styleChain(ctx, styleId);
  const pp: ParaProps = { borders: {} };
  const rp: RunProps = {};
  applyPPr(pp, ctx.docPPr);
  applyRPr(rp, ctx.docRPr, ctx);
  for (const x of extra.pPr) applyPPr(pp, x);
  for (const x of extra.rPr) applyRPr(rp, x, ctx);
  for (const s of chain) {
    applyPPr(pp, s.pPr);
    applyRPr(rp, s.rPr, ctx);
  }
  // List level indents sit between the style and the paragraph's own settings.
  const direct: ParaProps = { borders: {} };
  applyPPr(direct, pPr);
  const numId = direct.numId ?? pp.numId;
  const ilvl = direct.ilvl ?? pp.ilvl ?? 0;
  let marker: { text: string; level?: NumLevel } | null = null;
  if (numId && numId !== '0') {
    marker = listMarker(ctx, numId, ilvl);
    if (marker?.level?.pPr) applyPPr(pp, marker.level.pPr);
  }
  applyPPr(pp, pPr);
  const markRp: RunProps = { ...rp };
  applyRPr(markRp, kid(pPr, 'rPr'), ctx);

  let heading = 0;
  for (const s of chain) {
    const m = /^heading (\d)$/.exec(s.name);
    if (m) heading = Number(m[1]);
    else if (s.name === 'title') heading = 1;
  }
  return { pp, rp, markRp, chain, styleId, marker, heading: Math.min(6, heading), sect: kid(pPr, 'sectPr') };
}

type Para = { html: string; styleId?: string; contextual?: boolean; before: number; after: number };

class WordRenderer {
  private ctx: DocCtx;
  constructor(ctx: DocCtx) {
    this.ctx = ctx;
  }

  /** Block content: paragraphs, tables, content controls. */
  blocks(container: XNode | undefined, extra: Extra = NO_EXTRA): string {
    const paras: (Para | string)[] = [];
    const walk = (el: XNode | undefined) => {
      for (const c of kids(el)) {
        const name = ln(c.name);
        if (name === 'p') paras.push(...this.paragraph(c, extra));
        else if (name === 'tbl') paras.push(this.table(c));
        else if (name === 'sdt') walk(kid(c, 'sdtContent'));
        else if (name === 'customXml' || name === 'ins' || name === 'smartTag' || name === 'moveTo') walk(c);
        else if (name === 'altChunk') this.ctx.notes.add('Embedded HTML or RTF content in this document was left out.');
      }
    };
    walk(container);
    // Contextual spacing: no space between paragraphs of the same style.
    let html = '';
    for (let i = 0; i < paras.length; i++) {
      const p = paras[i];
      if (typeof p === 'string') {
        html += p;
        continue;
      }
      const prev = paras[i - 1];
      const next = paras[i + 1];
      let before = p.before;
      let after = p.after;
      if (p.contextual && prev && typeof prev !== 'string' && prev.styleId === p.styleId) before = 0;
      if (p.contextual && next && typeof next !== 'string' && next.styleId === p.styleId) after = 0;
      html += p.html.replace('__SPACING__', `padding-top:${pt(before)};padding-bottom:${pt(after)}`);
    }
    return html;
  }

  paragraph(p: XNode, extra: Extra): (Para | string)[] {
    const ctx = this.ctx;
    const { pp, rp, markRp, styleId, marker, heading, sect } = paragraphProps(p, ctx, extra);
    const pieces: string[][] = [[]];
    this.inline(p, rp, extra, pieces);

    const tag = heading ? `h${heading}` : 'p';
    const css: string[] = ['__SPACING__'];
    if (pp.align) css.push(`text-align:${pp.align}`);
    const lineFactor = 1.15;
    if (pp.linePt) css.push(`line-height:${pt(pp.linePt)}`);
    else css.push(`line-height:${Math.round((pp.lineMult ?? 1) * lineFactor * 100) / 100}`);
    if (pp.left) css.push(`padding-left:${pt(pp.left)}`);
    if (pp.right) css.push(`padding-right:${pt(pp.right)}`);
    if (pp.firstLine) css.push(`text-indent:${pt(pp.firstLine)}`);
    if (pp.hanging) css.push(`text-indent:${pt(-pp.hanging)}`);
    if (pp.shd) css.push(`background:${pp.shd}`);
    for (const [side, b] of Object.entries(pp.borders)) if (b && b !== 'none') css.push(`border-${side}:${b}`);
    const markCss = runCss(markRp);
    if (markCss) css.push(markCss.replace(/text-decoration:[^;]*;?|background:[^;]*;?/g, ''));

    let markerHtml = '';
    if (marker && marker.text) {
      const mp: RunProps = { ...markRp, u: false, bg: undefined };
      applyRPr(mp, marker.level?.rPr, ctx);
      if (marker.level?.fmt === 'bullet') mp.font = undefined;
      const width = pp.hanging ?? 18;
      markerHtml = `<span style="display:inline-block;text-indent:0;min-width:${pt(width)};${runCss(mp)}">${esc(marker.text)}&nbsp;</span>`;
    }

    const out: (Para | string)[] = [];
    pieces.forEach((runs, idx) => {
      const content = runs.join('');
      const pageBreak = idx > 0 || (idx === 0 && pp.pageBreakBefore);
      const body = (idx === 0 ? markerHtml : '') + (content || '&#8203;');
      const style = css.join(';') + (pageBreak ? ';break-before:page;page-break-before:always' : '');
      out.push({
        html: `<${tag} style="${style}">${body}</${tag}>`,
        styleId,
        contextual: pp.contextual,
        before: idx > 0 ? 0 : (pp.before ?? 0),
        after: pp.after ?? 0,
      });
    });
    // A section break inside the paragraph: the next section starts on a new page.
    if (sect && attr(kid(sect, 'type'), 'val') !== 'continuous') out.push('<div class="pb"></div>');
    return out;
  }

  /** Runs of a paragraph (or hyperlink etc.), appended to the last piece; page breaks start a new piece. */
  inline(el: XNode, base: RunProps, extra: Extra, pieces: string[][], link?: string) {
    const ctx = this.ctx;
    for (const c of kids(el)) {
      const name = ln(c.name);
      switch (name) {
        case 'r':
          this.run(c, base, extra, pieces, link);
          break;
        case 'hyperlink': {
          const rel = attr(c, 'r:id') ? ctx.rels.get(attr(c, 'r:id')!) : undefined;
          const href = rel?.external ? rel.target : undefined;
          this.inline(c, base, extra, pieces, href ?? link);
          break;
        }
        case 'ins':
        case 'smartTag':
        case 'fldSimple':
        case 'customXml':
        case 'bdo':
        case 'dir':
        case 'moveTo':
          this.inline(c, base, extra, pieces, link);
          break;
        case 'sdt':
          this.inline(kid(c, 'sdtContent') ?? c, base, extra, pieces, link);
          break;
        case 'oMath':
        case 'oMathPara': {
          const t = findAll(c, 't').map(textOf).join('');
          if (t) pieces[pieces.length - 1].push(`<i>${esc(t)}</i>`);
          break;
        }
      }
    }
  }

  run(r: XNode, base: RunProps, extra: Extra, pieces: string[][], link?: string) {
    const ctx = this.ctx;
    const rPr = kid(r, 'rPr');
    const props: RunProps = { ...base };
    const rStyle = attr(kid(rPr, 'rStyle'), 'val');
    for (const s of styleChain(ctx, rStyle)) applyRPr(props, s.rPr, ctx);
    applyRPr(props, rPr, ctx);
    if (props.hidden) return;
    const css = runCss(props);
    let html = '';
    const flush = () => {
      if (!html) return;
      const span = `<span style="${css}">${html}</span>`;
      pieces[pieces.length - 1].push(link ? `<a href="${esc(link)}">${span}</a>` : span);
      html = '';
    };
    for (const c of kids(r)) {
      switch (ln(c.name)) {
        case 't':
          html += esc(textOf(c)).replace(/ {2}/g, ' &nbsp;');
          break;
        case 'tab':
          html += '<span style="display:inline-block;width:36pt"></span>';
          break;
        case 'br':
          if (attr(c, 'type') === 'page') {
            flush();
            pieces.push([]);
          } else html += '<br>';
          break;
        case 'cr':
          html += '<br>';
          break;
        case 'noBreakHyphen':
          html += '&#8209;';
          break;
        case 'softHyphen':
          html += '&shy;';
          break;
        case 'sym': {
          const code = parseInt(attr(c, 'char') ?? '', 16);
          if (code) html += esc(bulletChar(String.fromCharCode(code), attr(c, 'font')));
          break;
        }
        case 'footnoteReference':
        case 'endnoteReference': {
          const id = attr(c, 'id') ?? '';
          const note = (ln(c.name) === 'footnoteReference' ? ctx.footnotes : ctx.endnotes).get(id);
          if (note) {
            const n = ctx.noteRefs.length + 1;
            ctx.noteRefs.push({ n, el: note });
            html += `<sup>${n}</sup>`;
          }
          break;
        }
        case 'drawing':
          flush();
          pieces[pieces.length - 1].push(this.drawing(c));
          break;
        case 'pict':
        case 'object':
          flush();
          pieces[pieces.length - 1].push(this.vml(c));
          break;
        case 'AlternateContent': {
          // Prefer the modern choice (DrawingML), else the fallback (VML).
          const choice = kid(c, 'Choice');
          const fallback = kid(c, 'Fallback');
          flush();
          const fake: XNode = { name: 'w:r', attrs: {}, children: [...(rPr ? [rPr] : []), ...kids(choice ?? fallback)] };
          this.run(fake, base, extra, pieces, link);
          break;
        }
      }
    }
    flush();
  }

  picture(path: string | undefined, w: number, h: number, extraCss = ''): string {
    if (!path) return '';
    const cls = this.ctx.images.classFor(path);
    if (!cls) return '';
    const maxW = this.ctx.contentWidth;
    const k = w > maxW ? maxW / w : 1;
    return `<span class="pic ${cls}" style="width:${pt(w * k)};height:${pt(h * k)};${extraCss}"></span>`;
  }

  drawing(d: XNode): string {
    const ctx = this.ctx;
    const holder = kid(d, 'inline') ?? kid(d, 'anchor');
    if (!holder) return '';
    const anchored = ln(holder.name) === 'anchor';
    if (anchored && attr(holder, 'behindDoc') === '1') {
      ctx.notes.add('Pictures placed behind the text (such as letterhead backgrounds) were left out.');
      return '';
    }
    const ext = kid(holder, 'extent');
    const w = (numAttr(ext, 'cx') ?? 0) / EMU_PER_PT;
    const h = (numAttr(ext, 'cy') ?? 0) / EMU_PER_PT;
    const data = dig(holder, 'graphic', 'graphicData');
    let float = '';
    if (anchored) {
      const align = textOf(dig(holder, 'positionH', 'align'));
      const wraps = kid(holder, 'wrapSquare') || kid(holder, 'wrapTight') || kid(holder, 'wrapThrough');
      if (wraps && align === 'right') float = 'float:right;margin:0 0 6pt 9pt;';
      else if (wraps && align === 'left') float = 'float:left;margin:0 9pt 6pt 0;';
      else float = 'display:block;margin:4pt auto;';
    }
    // Pictures (also inside groups and canvases).
    const blips = findAll(data, 'blip');
    const shapesWithText = findAll(data, 'txbx');
    if (shapesWithText.length) {
      const inner = shapesWithText.map((t) => this.blocks(kid(t, 'txbxContent'))).join('');
      const pics = blips.map((b) => this.picture(ctx.rels.get(attr(b, 'r:embed') ?? '')?.target, w, h)).join('');
      return `<span style="display:inline-block;vertical-align:top;width:${pt(Math.min(w, ctx.contentWidth))};${float}">${pics}${inner}</span>`;
    }
    if (blips.length) {
      const rel = ctx.rels.get(attr(blips[0], 'r:embed') ?? '');
      if (rel?.external) return '';
      return this.picture(rel?.target, w, h, float);
    }
    const uri = attr(data, 'uri') ?? '';
    if (uri.includes('chart')) ctx.notes.add('Charts are not converted.');
    else if (uri.includes('diagram')) ctx.notes.add('SmartArt graphics are not converted.');
    return '';
  }

  vml(el: XNode): string {
    const ctx = this.ctx;
    const textbox = findAll(el, 'textbox')[0];
    if (textbox) return `<span style="display:inline-block;vertical-align:top">${this.blocks(kid(textbox, 'txbxContent'))}</span>`;
    const img = findAll(el, 'imagedata')[0];
    if (!img) return '';
    const rel = ctx.rels.get(attr(img, 'r:id') ?? attr(img, 'id') ?? '');
    const shape = findAll(el, 'shape')[0];
    const style = attr(shape, 'style') ?? '';
    const size = (prop: string) => {
      const m = new RegExp(`${prop}:\\s*([\\d.]+)(pt|in|px|cm|mm)?`).exec(style);
      if (!m) return 0;
      const v = Number(m[1]);
      const unit = m[2] ?? 'px';
      return unit === 'pt' ? v : unit === 'in' ? v * 72 : unit === 'cm' ? (v * 72) / 2.54 : unit === 'mm' ? (v * 72) / 25.4 : v * 0.75;
    };
    return this.picture(rel?.target, size('width') || 100, size('height') || 100);
  }

  table(tbl: XNode): string {
    const ctx = this.ctx;
    const tblPr = kid(tbl, 'tblPr');
    const chain = styleChain(ctx, attr(kid(tblPr, 'tblStyle'), 'val') ?? ctx.defaultTable);
    const prop = (name: string) => kid(tblPr, name) ?? [...chain].reverse().map((s) => kid(s.tblPr, name)).find(Boolean);
    // Borders: style chain first, then direct, side by side.
    const borders: Record<string, string | undefined> = {};
    for (const src of [...chain.map((s) => kid(s.tblPr, 'tblBorders')), kid(tblPr, 'tblBorders')]) {
      for (const side of ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']) {
        const b = borderCss(kid(src, side) ?? (side === 'left' ? kid(src, 'start') : side === 'right' ? kid(src, 'end') : undefined), ctx.theme);
        if (b) borders[side] = b;
      }
    }
    const mar = prop('tblCellMar');
    const padL = twip(numAttr(kid(mar, 'left') ?? kid(mar, 'start'), 'w')) ?? 5.4;
    const padR = twip(numAttr(kid(mar, 'right') ?? kid(mar, 'end'), 'w')) ?? 5.4;
    const padT = twip(numAttr(kid(mar, 'top'), 'w')) ?? 0;
    const padB = twip(numAttr(kid(mar, 'bottom'), 'w')) ?? 0;

    // Conditional formatting from the table style (header row, banded rows…).
    const look = kid(tblPr, 'tblLook');
    const lookVal = parseInt(attr(look, 'val') ?? '0', 16) || 0;
    const flag = (name: string, bit: number) => {
      const a = attr(look, name);
      return a !== undefined ? a === '1' || a === 'true' : (lookVal & bit) !== 0;
    };
    const firstRow = flag('firstRow', 0x20);
    const lastRow = flag('lastRow', 0x40);
    const firstCol = flag('firstColumn', 0x80);
    const lastCol = flag('lastColumn', 0x100);
    const hBand = attr(look, 'noHBand') !== undefined ? attr(look, 'noHBand') !== '1' : (lookVal & 0x200) === 0;
    const cond = (type: string) => {
      for (let i = chain.length - 1; i >= 0; i--) {
        const c = chain[i].cond.get(type);
        if (c) return c;
      }
      return undefined;
    };
    const tablePPr = chain.map((s) => s.pPr).filter((x): x is XNode => !!x);
    const tableRPr = chain.map((s) => s.rPr).filter((x): x is XNode => !!x);
    const tableTcPr = chain.map((s) => s.tcPr).filter((x): x is XNode => !!x);

    let grid = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => (numAttr(g, 'w') ?? 0) / 20);
    const total = grid.reduce((a, b) => a + b, 0);
    if (total > ctx.contentWidth && total > 0) grid = grid.map((g) => (g * ctx.contentWidth) / total);

    type Cell = { tc: XNode; col: number; span: number; merge?: 'restart' | 'continue'; rowspan: number };
    const rows = kids(tbl, 'tr').map((tr) => {
      const trPr = kid(tr, 'trPr');
      let col = numAttr(kid(trPr, 'gridBefore'), 'val') ?? 0;
      const cells: Cell[] = [];
      const addCells = (parent: XNode) => {
        for (const c of kids(parent)) {
          const n = ln(c.name);
          if (n === 'tc') {
            const tcPr = kid(c, 'tcPr');
            const span = numAttr(kid(tcPr, 'gridSpan'), 'val') ?? 1;
            const vm = kid(tcPr, 'vMerge');
            const merge = vm ? (attr(vm, 'val') === 'restart' ? 'restart' : 'continue') : undefined;
            cells.push({ tc: c, col, span, merge, rowspan: 1 });
            col += span;
          } else if (n === 'sdt') addCells(kid(c, 'sdtContent') ?? c);
          else if (n === 'customXml') addCells(c);
        }
      };
      addCells(tr);
      return { tr, trPr, cells };
    });
    const gridCount = Math.max(grid.length, ...rows.map((r) => r.cells.reduce((m, c) => Math.max(m, c.col + c.span), 0)));
    for (let r = 0; r < rows.length; r++) {
      for (const cell of rows[r].cells) {
        if (cell.merge !== 'restart') continue;
        for (let k = r + 1; k < rows.length; k++) {
          const below = rows[k].cells.find((c) => c.col === cell.col);
          if (below?.merge === 'continue') cell.rowspan++;
          else break;
        }
      }
    }

    const width = grid.reduce((a, b) => a + b, 0);
    const jc = attr(prop('jc'), 'val');
    const tStyle = [
      `border-collapse:collapse`,
      width ? `table-layout:fixed;width:${pt(width)}` : 'width:100%',
      jc === 'center' ? 'margin:2pt auto' : jc === 'right' || jc === 'end' ? 'margin:2pt 0 2pt auto' : 'margin:2pt 0',
    ];
    const ind = twip(numAttr(prop('tblInd'), 'w'));
    if (ind && jc !== 'center') tStyle.push(`margin-left:${pt(Math.max(0, ind))}`);

    let html = `<table style="${tStyle.join(';')}">`;
    if (width) html += `<colgroup>${grid.map((g) => `<col style="width:${pt(g)}">`).join('')}</colgroup>`;
    const header = rows.filter((r) => onOff(kid(r.trPr, 'tblHeader')));
    let inHead = false;
    rows.forEach((row, r) => {
      const isHead = header.includes(row) && r < header.length;
      if (isHead && !inHead) {
        html += '<thead>';
        inHead = true;
      } else if (!isHead && inHead) {
        html += '</thead><tbody>';
        inHead = false;
      } else if (r === 0) html += '<tbody>';
      const height = twip(numAttr(kid(row.trPr, 'trHeight'), 'val'));
      const exact = attr(kid(row.trPr, 'trHeight'), 'hRule') === 'exact';
      html += `<tr${height ? ` style="height:${pt(height)}"` : ''}>`;
      const bodyIndex = r - (firstRow ? 1 : 0);
      for (const cell of row.cells) {
        if (cell.merge === 'continue') continue;
        const tcPr = kid(cell.tc, 'tcPr');
        const lastRowOfCell = r + cell.rowspan - 1 === rows.length - 1;
        const conds: string[] = [];
        if (hBand && bodyIndex >= 0) conds.push(bodyIndex % 2 === 0 ? 'band1Horz' : 'band2Horz');
        if (lastCol && cell.col + cell.span === gridCount) conds.push('lastCol');
        if (firstCol && cell.col === 0) conds.push('firstCol');
        if (lastRow && lastRowOfCell) conds.push('lastRow');
        if (firstRow && r === 0) conds.push('firstRow');
        const extra: Extra = { pPr: [...tablePPr], rPr: [...tableRPr] };
        let bg: string | undefined;
        for (const tc of tableTcPr) bg = shdFill(kid(tc, 'shd'), ctx.theme) ?? bg;
        for (const c of conds) {
          const cc = cond(c);
          if (!cc) continue;
          if (cc.pPr) extra.pPr.push(cc.pPr);
          if (cc.rPr) extra.rPr.push(cc.rPr);
          bg = shdFill(kid(cc.tcPr, 'shd'), ctx.theme) ?? bg;
        }
        const shd = kid(tcPr, 'shd');
        const fill = attr(shd, 'fill');
        if (fill && fill !== 'auto') bg = shdFill(shd, ctx.theme) ?? bg;
        const tcB = kid(tcPr, 'tcBorders');
        const side = (name: string, fallback: string | undefined) => borderCss(kid(tcB, name), ctx.theme) ?? fallback ?? 'none';
        const css = [
          `border-top:${side('top', r === 0 ? borders.top : borders.insideH)}`,
          `border-bottom:${side('bottom', lastRowOfCell ? borders.bottom : borders.insideH)}`,
          `border-left:${side('left', cell.col === 0 ? borders.left : borders.insideV)}`,
          `border-right:${side('right', cell.col + cell.span >= gridCount ? borders.right : borders.insideV)}`,
          `padding:${pt(padT)} ${pt(padR)} ${pt(padB)} ${pt(padL)}`,
          `vertical-align:${{ center: 'middle', bottom: 'bottom' }[attr(kid(tcPr, 'vAlign'), 'val') ?? ''] ?? 'top'}`,
        ];
        if (bg) css.push(`background:${bg}`);
        if (exact && height) css.push(`height:${pt(height)};overflow:hidden`);
        const span = cell.span > 1 ? ` colspan="${cell.span}"` : '';
        const rowspan = cell.rowspan > 1 ? ` rowspan="${cell.rowspan}"` : '';
        html += `<td${span}${rowspan} style="${css.join(';')}">${this.blocks(cell.tc, extra)}</td>`;
      }
      html += '</tr>';
    });
    html += inHead ? '</thead></table>' : '</tbody></table>';
    return html;
  }
}

/** Builds the HTML for a .docx file. */
export function docxToHtml(bytes: Uint8Array): { html: string; width: number; height: number; notes: string[] } {
  const zip = openZip(bytes, 'Word');
  const part = mainPart(zip, 'word/document.xml');
  const doc = readXml(zip, part);
  const body = dig(doc ?? undefined, 'document', 'body');
  if (!body) throw new Error('This Word file has no document body.');
  const rels = readRels(zip, part);
  const relOf = (suffix: string) => [...rels.values()].find((r) => r.type.endsWith(suffix))?.target;
  const notes = new Set<string>();
  const st = readStyles(zip, relOf('/styles'));
  const theme = readTheme(zip, relOf('/theme'));

  const sect = kid(body, 'sectPr');
  const pgSz = kid(sect, 'pgSz');
  let width = (numAttr(pgSz, 'w') ?? 11906) / 20;
  let height = (numAttr(pgSz, 'h') ?? 16838) / 20;
  if (attr(pgSz, 'orient') === 'landscape' && width < height) [width, height] = [height, width];
  const pgMar = kid(sect, 'pgMar');
  const margin = (side: string, def: number) => Math.max(0, (numAttr(pgMar, side) ?? def) / 20);
  const mt = margin('top', 1440);
  const mb = margin('bottom', 1440);
  const ml = margin('left', 1440);
  const mr = margin('right', 1440);

  const ctx: DocCtx = {
    zip,
    part,
    rels,
    styles: st.styles,
    defaultPara: st.defaults.paragraph,
    defaultChar: st.defaults.character,
    defaultTable: st.defaults.table,
    docRPr: st.docRPr,
    docPPr: st.docPPr,
    theme,
    nums: new Map(),
    abstracts: new Map(),
    counters: new Map(),
    images: new ImageSheet(zip, notes),
    notes,
    footnotes: new Map(),
    endnotes: new Map(),
    noteRefs: [],
    contentWidth: Math.max(72, width - ml - mr),
  };
  readNumbering(zip, relOf('/numbering'), ctx);
  for (const [kind, map] of [
    ['/footnotes', ctx.footnotes],
    ['/endnotes', ctx.endnotes],
  ] as const) {
    const xml = readXml(zip, relOf(kind) ?? '');
    for (const n of [...findAll(xml ?? undefined, 'footnote'), ...findAll(xml ?? undefined, 'endnote')]) {
      const type = attr(n, 'type');
      if (!type || type === 'normal') map.set(attr(n, 'id') ?? '', n);
    }
  }
  if ([...rels.values()].some((r) => r.type.endsWith('/header') || r.type.endsWith('/footer'))) {
    notes.add('Headers and footers are not included.');
  }

  const renderer = new WordRenderer(ctx);
  // Notes use the document's relationships for their pictures and links only partly; text is what matters.
  let html = renderer.blocks(body);
  if (ctx.noteRefs.length) {
    html += '<hr style="width:33%;margin:12pt 0 6pt 0;border:0;border-top:0.75pt solid #000">';
    for (let i = 0; i < ctx.noteRefs.length; i++) {
      const ref = ctx.noteRefs[i];
      const inner = renderer.blocks(ref.el).replace(/^(<(p|h\d) [^>]*>)/, `$1<sup>${ref.n}</sup>&nbsp;`);
      html += `<div style="font-size:9pt">${inner}</div>`;
    }
  }

  const baseRp: RunProps = {};
  applyRPr(baseRp, st.docRPr, ctx);
  const css = `@page{size:${pt(width)} ${pt(height)};margin:${pt(mt)} ${pt(mr)} ${pt(mb)} ${pt(ml)};}
body{font-family:${fontStack(baseRp.font ?? theme.minor)};font-size:${pt(baseRp.sz ?? 10)};color:#000;}
${ctx.images.styleSheet()}`;
  return { html: htmlPage(css, html), width, height, notes: [...notes] };
}

// ============================================================================ Excel (.xlsx)

const INDEXED_COLORS = [
  '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00',
  '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080',
  '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF', '000080', 'FF00FF', 'FFFF00', '00FFFF',
  '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99',
  '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300',
  '993300', '993366', '333399', '333333',
];

function excelColor(el: XNode | undefined, theme: Theme): string | undefined {
  if (!el) return undefined;
  let hex: string | undefined;
  const rgb = attr(el, 'rgb');
  const th = attr(el, 'theme');
  const idx = attr(el, 'indexed');
  if (rgb) hex = `#${rgb.slice(-6)}`;
  else if (th !== undefined) {
    const order = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
    hex = theme.colors[order[Number(th)] ?? ''];
  } else if (idx !== undefined) {
    const i = Number(idx);
    if (i === 64 || i === 65) return undefined; // system foreground/background
    hex = INDEXED_COLORS[i] ? `#${INDEXED_COLORS[i]}` : undefined;
  }
  if (!hex) return undefined;
  const tint = numAttr(el, 'tint');
  return tint ? applyTint(hex, tint) : hex;
}

type XFont = { b?: boolean; i?: boolean; u?: boolean; strike?: boolean; sz?: number; color?: string; name?: string };
type XBorderSide = string | undefined;
type XStyle = {
  numFmt: string;
  font: XFont;
  fill?: string;
  border: { left?: XBorderSide; right?: XBorderSide; top?: XBorderSide; bottom?: XBorderSide };
  hAlign?: string;
  vAlign?: string;
  wrap?: boolean;
  indent?: number;
};

const BUILTIN_FORMATS: Record<number, string> = {
  0: 'General',
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  11: '0.00E+00',
  12: '# ?/?',
  13: '# ??/??',
  14: 'dd/mm/yyyy',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'dd/mm/yyyy h:mm',
  37: '#,##0 ;(#,##0)',
  38: '#,##0 ;[Red](#,##0)',
  39: '#,##0.00;(#,##0.00)',
  40: '#,##0.00;[Red](#,##0.00)',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mm:ss.0',
  48: '##0.0E+0',
  49: '@',
};

function borderSideCss(el: XNode | undefined, theme: Theme): string | undefined {
  const style = attr(el, 'style');
  if (!style || style === 'none') return undefined;
  const color = excelColor(kid(el, 'color'), theme) ?? '#000000';
  const map: Record<string, string> = {
    thin: '0.75pt solid',
    hair: '0.5pt solid',
    medium: '1.5pt solid',
    thick: '2.25pt solid',
    dashed: '0.75pt dashed',
    mediumDashed: '1.5pt dashed',
    dotted: '0.75pt dotted',
    double: '2.25pt double',
    dashDot: '0.75pt dashed',
    mediumDashDot: '1.5pt dashed',
    dashDotDot: '0.75pt dotted',
    slantDashDot: '1.5pt dashed',
  };
  return `${map[style] ?? '0.75pt solid'} ${color}`;
}

function readXlsxStyles(zip: Zip, path: string | undefined, theme: Theme): XStyle[] {
  const xml = path ? readXml(zip, path) : null;
  const root = kid(xml ?? undefined, 'styleSheet');
  const fmts = new Map<number, string>();
  for (const f of kids(kid(root, 'numFmts'), 'numFmt')) fmts.set(numAttr(f, 'numFmtId') ?? -1, attr(f, 'formatCode') ?? 'General');
  const fonts: XFont[] = kids(kid(root, 'fonts'), 'font').map((f) => ({
    b: onOff(kid(f, 'b')),
    i: onOff(kid(f, 'i')),
    u: kid(f, 'u') ? attr(kid(f, 'u'), 'val') !== 'none' : undefined,
    strike: onOff(kid(f, 'strike')),
    sz: numAttr(kid(f, 'sz'), 'val'),
    color: excelColor(kid(f, 'color'), theme),
    name: attr(kid(f, 'name'), 'val'),
  }));
  const fills = kids(kid(root, 'fills'), 'fill').map((f) => {
    const pf = kid(f, 'patternFill');
    const type = attr(pf, 'patternType');
    if (pf && type && type !== 'none') {
      return excelColor(kid(pf, 'fgColor'), theme) ?? (type === 'solid' ? undefined : excelColor(kid(pf, 'bgColor'), theme));
    }
    const grad = kid(f, 'gradientFill');
    if (grad) return excelColor(kid(kid(grad, 'stop'), 'color'), theme);
    return undefined;
  });
  const borders = kids(kid(root, 'borders'), 'border').map((b) => ({
    left: borderSideCss(kid(b, 'left') ?? kid(b, 'start'), theme),
    right: borderSideCss(kid(b, 'right') ?? kid(b, 'end'), theme),
    top: borderSideCss(kid(b, 'top'), theme),
    bottom: borderSideCss(kid(b, 'bottom'), theme),
  }));
  return kids(kid(root, 'cellXfs'), 'xf').map((xf) => {
    const id = numAttr(xf, 'numFmtId') ?? 0;
    const al = kid(xf, 'alignment');
    return {
      numFmt: fmts.get(id) ?? BUILTIN_FORMATS[id] ?? 'General',
      font: fonts[numAttr(xf, 'fontId') ?? 0] ?? {},
      fill: fills[numAttr(xf, 'fillId') ?? 0],
      border: borders[numAttr(xf, 'borderId') ?? 0] ?? {},
      hAlign: attr(al, 'horizontal'),
      vAlign: attr(al, 'vertical'),
      wrap: attr(al, 'wrapText') === '1' || attr(al, 'wrapText') === 'true',
      indent: numAttr(al, 'indent'),
    };
  });
}

// ---------------------------------------------------------------- number formats

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const COLOR_WORDS: Record<string, string> = {
  red: '#ff0000',
  blue: '#0000ff',
  green: '#008000',
  black: '#000000',
  white: '#ffffff',
  yellow: '#ffff00',
  magenta: '#ff00ff',
  cyan: '#00ffff',
};

function splitSections(code: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote = false;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '"') quote = !quote;
    if (c === '\\' && !quote) {
      cur += c + (code[i + 1] ?? '');
      i++;
      continue;
    }
    if (c === ';' && !quote) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

function isDateFormat(code: string) {
  const plain = code.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[(?![hms]+\])[^\]]*\]/gi, '');
  return /[ymdhs]/i.test(plain) && !/^[#0.,%E+\-\s?/]*$/i.test(plain);
}

function excelDate(serial: number, date1904: boolean): Date {
  let s = serial + (date1904 ? 1462 : 0);
  if (!date1904 && s < 60) s += 1; // Excel's 1900 leap-year bug
  const ms = Math.round((s - 25569) * 86400000);
  return new Date(ms);
}

function formatDate(serial: number, code: string, date1904: boolean): string {
  const d = excelDate(serial, date1904);
  const tokens = code.match(/"[^"]*"|\\.|\[h+\]|\[m+\]|\[s+\]|yyyy|yy|mmmmm|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|AM\/PM|am\/pm|A\/P|a\/p|\.0+|./gi) ?? [];
  const ampm = /AM\/PM|A\/P/i.test(code);
  let out = '';
  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];
    const lower = tok.toLowerCase();
    const prevIsHour = tokens.slice(0, t).reverse().find((x) => /^[hs]+$|^\[h+\]$/i.test(x));
    const nextIsSecond = tokens.slice(t + 1).find((x) => /^[yhmds]+$/i.test(x));
    const asMinutes = (lower === 'm' || lower === 'mm') && ((prevIsHour && /^h|^\[h/i.test(prevIsHour)) || /^s/i.test(nextIsSecond ?? ''));
    const hours = d.getUTCHours();
    if (tok.startsWith('"')) out += tok.slice(1, -1);
    else if (tok.startsWith('\\')) out += tok.slice(1);
    else if (lower === 'yyyy') out += d.getUTCFullYear();
    else if (lower === 'yy') out += String(d.getUTCFullYear()).slice(-2);
    else if (asMinutes) out += lower === 'mm' ? String(d.getUTCMinutes()).padStart(2, '0') : d.getUTCMinutes();
    else if (lower === 'mmmmm') out += MONTHS[d.getUTCMonth()][0];
    else if (lower === 'mmmm') out += MONTHS[d.getUTCMonth()];
    else if (lower === 'mmm') out += MONTHS[d.getUTCMonth()].slice(0, 3);
    else if (lower === 'mm') out += String(d.getUTCMonth() + 1).padStart(2, '0');
    else if (lower === 'm') out += d.getUTCMonth() + 1;
    else if (lower === 'dddd') out += DAYS[d.getUTCDay()];
    else if (lower === 'ddd') out += DAYS[d.getUTCDay()].slice(0, 3);
    else if (lower === 'dd') out += String(d.getUTCDate()).padStart(2, '0');
    else if (lower === 'd') out += d.getUTCDate();
    else if (/^\[h+\]$/.test(lower)) out += Math.floor(serial * 24);
    else if (/^\[m+\]$/.test(lower)) out += Math.floor(serial * 1440);
    else if (/^\[s+\]$/.test(lower)) out += Math.floor(serial * 86400);
    else if (lower === 'hh' || lower === 'h') {
      const h = ampm ? hours % 12 || 12 : hours;
      out += lower === 'hh' ? String(h).padStart(2, '0') : h;
    } else if (lower === 'ss') out += String(d.getUTCSeconds()).padStart(2, '0');
    else if (lower === 's') out += d.getUTCSeconds();
    else if (lower === 'am/pm') out += hours < 12 ? 'AM' : 'PM';
    else if (lower === 'a/p') out += hours < 12 ? 'A' : 'P';
    else if (lower.startsWith('.0')) out += `.${String(d.getUTCMilliseconds()).padStart(3, '0').slice(0, lower.length - 1)}`;
    else out += tok;
  }
  return out;
}

function generalNumber(v: number): string {
  if (Number.isInteger(v) && Math.abs(v) < 1e11) return String(v);
  const abs = Math.abs(v);
  if (abs !== 0 && (abs >= 1e11 || abs < 1e-9)) return v.toExponential(5).replace(/\.?0+e/, 'E').replace('e', 'E');
  return String(Number(v.toPrecision(10)));
}

function formatPattern(v: number, pattern: string): string {
  // pattern: digits placeholders 0 # ? with optional , and .
  const [intPat, decPat = ''] = pattern.split('.');
  const decimals = (decPat.match(/[0#?]/g) ?? []).length;
  const minDecimals = (decPat.match(/0/g) ?? []).length;
  const grouping = intPat.includes(',');
  const minInt = (intPat.match(/0/g) ?? []).length;
  let s = v.toFixed(decimals);
  let [ip, dp = ''] = s.split('.');
  while (dp.length > minDecimals && dp.endsWith('0')) dp = dp.slice(0, -1);
  if (ip === '0' && minInt === 0) ip = '';
  ip = ip.padStart(minInt, '0');
  if (grouping) ip = ip.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  s = ip + (dp || decPat.includes('0') ? `.${dp}` : decimals && decPat ? '' : '');
  if (s.endsWith('.') && !minDecimals) s = s.slice(0, -1);
  return s || '0';
}

/** Formats a cell value with an Excel number format; returns text and an optional colour. */
export function formatExcelNumber(v: number, code: string, date1904 = false): { text: string; color?: string } {
  const sections = splitSections(code || 'General');
  let section = sections[0];
  let value = v;
  let signHandled = false;
  if (v < 0 && sections.length > 1 && sections[1] !== '') {
    section = sections[1];
    value = -v;
    signHandled = true;
  } else if (v === 0 && sections.length > 2 && sections[2] !== '') {
    section = sections[2];
  }
  let color: string | undefined;
  section = section.replace(/\[([^\]]+)\]/g, (m, inner: string) => {
    const lower = inner.toLowerCase();
    if (COLOR_WORDS[lower]) {
      color = COLOR_WORDS[lower];
      return '';
    }
    if (inner.startsWith('$')) {
      const sym = inner.slice(1).split('-')[0];
      return sym ? `"${sym}"` : '';
    }
    if (/^[<>=]/.test(inner)) return '';
    return m; // [h], [mm], [ss]
  });
  if (/^\s*general\s*$/i.test(section) || section.trim() === '') return { text: generalNumber(v), color };
  if (section.trim() === '@') return { text: generalNumber(v), color };
  if (isDateFormat(section)) {
    if (v < 0) return { text: '#######', color };
    return { text: formatDate(v, section, date1904), color };
  }

  // Literal text, escapes, padding and fill characters.
  let percent = false;
  const parts: { lit?: string; pat?: string }[] = [];
  let pat = '';
  const flushPat = () => {
    if (pat) parts.push({ pat });
    pat = '';
  };
  for (let i = 0; i < section.length; i++) {
    const c = section[i];
    if (c === '"') {
      const end = section.indexOf('"', i + 1);
      flushPat();
      parts.push({ lit: section.slice(i + 1, end < 0 ? undefined : end) });
      i = end < 0 ? section.length : end;
    } else if (c === '\\') {
      flushPat();
      parts.push({ lit: section[i + 1] ?? '' });
      i++;
    } else if (c === '_') {
      flushPat();
      parts.push({ lit: ' ' });
      i++;
    } else if (c === '*') {
      i++;
    } else if ('0#?.,'.includes(c) || ((c === 'E' || c === 'e') && /[+-]/.test(section[i + 1] ?? ''))) {
      if (c === 'E' || c === 'e') {
        // Scientific: format the rest directly.
        const mant = pat;
        const expDigits = (section.slice(i + 2).match(/^0+/) ?? ['00'])[0].length;
        const decimals = (mant.split('.')[1] ?? '').length;
        const [m, e] = value.toExponential(decimals).split('e');
        const exp = Number(e);
        pat = '';
        parts.push({ lit: `${m}E${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(expDigits, '0')}` });
        i += 1 + expDigits;
        continue;
      }
      pat += c;
    } else if (c === '%') {
      percent = true;
      flushPat();
      parts.push({ lit: '%' });
    } else if (c === '/' && /[0-9#?]/.test(section[i + 1] ?? '')) {
      // Fractions: show as a decimal.
      return { text: generalNumber(v), color };
    } else {
      flushPat();
      parts.push({ lit: c });
    }
  }
  flushPat();
  if (percent) value *= 100;
  // Trailing commas scale by 1000.
  const numParts = parts.filter((p) => p.pat);
  let out = '';
  let used = false;
  for (const p of parts) {
    if (p.lit !== undefined) out += p.lit;
    else if (p.pat && !used) {
      let pattern = p.pat;
      let scaled = value;
      while (pattern.endsWith(',') && /[0#?]/.test(pattern)) {
        pattern = pattern.slice(0, -1);
        scaled /= 1000;
      }
      // All digit groups are one number: join them.
      if (numParts.length > 1) pattern = numParts.map((x) => x.pat).join('');
      out += formatPattern(Math.abs(scaled), pattern);
      used = true;
    }
  }
  if (!used && parts.every((p) => p.lit !== undefined) && !out.includes('E')) {
    // A format of only text.
  }
  const negative = v < 0 && !signHandled && Number(out.replace(/[^\d.]/g, '')) !== 0;
  return { text: (negative ? '-' : '') + out, color };
}

// ---------------------------------------------------------------- sheets

type XCell = { v: string; t: string; s: number };

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.toUpperCase()) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}
function parseRef(ref: string): { r: number; c: number } {
  const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref.trim());
  if (!m) return { r: 0, c: 0 };
  return { r: Number(m[2]) - 1, c: colIndex(m[1]) };
}

export type SheetHtml = { name: string; html: string; width: number; height: number; landscape: boolean };

const MAX_ROWS = 5000;
const MAX_COLS = 80;

/** Builds one HTML document per visible sheet of an .xlsx file. */
export function xlsxToHtml(bytes: Uint8Array, options: { gridlines?: boolean } = {}): { sheets: SheetHtml[]; notes: string[] } {
  const zip = openZip(bytes, 'Excel');
  const part = mainPart(zip, 'xl/workbook.xml');
  const wb = readXml(zip, part);
  const rels = readRels(zip, part);
  const relOf = (suffix: string) => [...rels.values()].find((r) => r.type.endsWith(suffix))?.target;
  const notes = new Set<string>();
  const theme = readTheme(zip, relOf('/theme'));
  const styles = readXlsxStyles(zip, relOf('/styles'), theme);
  const date1904 = ['1', 'true'].includes(attr(dig(wb ?? undefined, 'workbook', 'workbookPr'), 'date1904') ?? '');

  const shared: { text: string; rich?: string }[] = [];
  const sst = readXml(zip, relOf('/sharedStrings') ?? '');
  for (const si of kids(kid(sst ?? undefined, 'sst'), 'si')) {
    const runs = kids(si, 'r');
    if (runs.length) {
      let rich = '';
      let text = '';
      for (const r of runs) {
        const t = textOf(kid(r, 't'));
        text += t;
        const rPr = kid(r, 'rPr');
        const css: string[] = [];
        if (onOff(kid(rPr, 'b'))) css.push('font-weight:bold');
        if (onOff(kid(rPr, 'i'))) css.push('font-style:italic');
        if (kid(rPr, 'u')) css.push('text-decoration:underline');
        const color = excelColor(kid(rPr, 'color'), theme);
        if (color) css.push(`color:${color}`);
        const sz = numAttr(kid(rPr, 'sz'), 'val');
        if (sz) css.push(`font-size:${pt(sz)}`);
        rich += css.length ? `<span style="${css.join(';')}">${esc(t)}</span>` : esc(t);
      }
      shared.push({ text, rich });
    } else shared.push({ text: textOf(kid(si, 't')) });
  }

  // Print areas: 'Sheet1'!$A$1:$F$20
  const printAreas = new Map<number, string>();
  for (const dn of findAll(wb ?? undefined, 'definedName')) {
    if (attr(dn, 'name') === '_xlnm.Print_Area' && attr(dn, 'localSheetId') !== undefined) {
      printAreas.set(Number(attr(dn, 'localSheetId')), textOf(dn));
    }
  }

  const sheets: SheetHtml[] = [];
  const sheetEls = findAll(dig(wb ?? undefined, 'workbook', 'sheets'), 'sheet');
  sheetEls.forEach((sheetEl, sheetIndex) => {
    if (attr(sheetEl, 'state') && attr(sheetEl, 'state') !== 'visible') return;
    const name = attr(sheetEl, 'name') ?? `Sheet ${sheetIndex + 1}`;
    const rel = rels.get(attr(sheetEl, 'r:id') ?? '');
    if (!rel) return;
    if (rel.type.endsWith('/chartsheet')) {
      notes.add('Chart sheets are not converted.');
      return;
    }
    const xml = readXml(zip, rel.target);
    const ws = kid(xml ?? undefined, 'worksheet');
    if (!ws) return;
    const sheetRels = readRels(zip, rel.target);
    if ([...sheetRels.values()].some((r) => r.type.endsWith('/drawing'))) notes.add('Charts and pictures inside sheets are not included.');

    const fmtPr = kid(ws, 'sheetFormatPr');
    const defaultColChars = numAttr(fmtPr, 'defaultColWidth') ?? (numAttr(fmtPr, 'baseColWidth') ?? 8) + 0.71;
    const defaultRowPt = numAttr(fmtPr, 'defaultRowHeight') ?? 15;
    const charsToPt = (w: number) => Math.max(0, Math.trunc(((256 * w + Math.trunc(128 / 7)) / 256) * 7)) * 0.75;

    const colWidth = new Map<number, number>();
    const hiddenCols = new Set<number>();
    for (const c of kids(kid(ws, 'cols'), 'col')) {
      const min = (numAttr(c, 'min') ?? 1) - 1;
      const max = Math.min((numAttr(c, 'max') ?? min + 1) - 1, MAX_COLS + 200);
      for (let i = min; i <= max; i++) {
        if (attr(c, 'hidden') === '1' || attr(c, 'hidden') === 'true') hiddenCols.add(i);
        const w = numAttr(c, 'width');
        if (w !== undefined) colWidth.set(i, charsToPt(w));
      }
    }

    const cells = new Map<number, Map<number, XCell>>();
    const rowHeight = new Map<number, number>();
    const hiddenRows = new Set<number>();
    let maxR = -1;
    let maxC = -1;
    let rowCursor = -1;
    for (const row of kids(kid(ws, 'sheetData'), 'row')) {
      const r = (numAttr(row, 'r') ?? rowCursor + 2) - 1;
      rowCursor = r;
      if (attr(row, 'hidden') === '1' || attr(row, 'hidden') === 'true') hiddenRows.add(r);
      const ht = numAttr(row, 'ht');
      if (ht !== undefined && (attr(row, 'customHeight') === '1' || ht !== defaultRowPt)) rowHeight.set(r, ht);
      let colCursor = -1;
      for (const c of kids(row, 'c')) {
        const ref = attr(c, 'r');
        const col = ref ? parseRef(ref).c : colCursor + 1;
        colCursor = col;
        const t = attr(c, 't') ?? 'n';
        const s = numAttr(c, 's') ?? 0;
        const v = t === 'inlineStr' ? textOf(kid(c, 'is')) : textOf(kid(c, 'v'));
        const style = styles[s];
        const styled = !!style && (!!style.fill || !!(style.border.left || style.border.right || style.border.top || style.border.bottom));
        if (v === '' && !styled) continue;
        let line = cells.get(r);
        if (!line) cells.set(r, (line = new Map()));
        line.set(col, { v, t, s });
        maxR = Math.max(maxR, r);
        maxC = Math.max(maxC, col);
      }
    }
    // Merged cells
    type Merge = { r0: number; c0: number; r1: number; c1: number };
    const merges: Merge[] = kids(kid(ws, 'mergeCells'), 'mergeCell').map((m) => {
      const [a, b = a] = (attr(m, 'ref') ?? 'A1').split(':');
      const p = parseRef(a);
      const q = parseRef(b);
      return { r0: Math.min(p.r, q.r), c0: Math.min(p.c, q.c), r1: Math.max(p.r, q.r), c1: Math.max(p.c, q.c) };
    });
    for (const m of merges) {
      if (cells.get(m.r0)?.get(m.c0)) {
        maxR = Math.max(maxR, m.r1);
        maxC = Math.max(maxC, m.c1);
      }
    }
    let r0 = 0;
    let c0 = 0;
    let r1 = maxR;
    let c1 = maxC;
    const area = printAreas.get(sheetIndex);
    if (area) {
      const m = /!?\$?([A-Z]+\$?\d+)(?::\$?([A-Z]+\$?\d+))?$/i.exec(area.split(',')[0].replace(/\$/g, ''));
      if (m) {
        const a = parseRef(m[1]);
        const b = parseRef(m[2] ?? m[1]);
        r0 = a.r;
        c0 = a.c;
        r1 = b.r;
        c1 = b.c;
      }
    }
    if (r1 - r0 + 1 > MAX_ROWS) {
      r1 = r0 + MAX_ROWS - 1;
      notes.add(`Only the first ${MAX_ROWS} rows of large sheets are included.`);
    }
    if (c1 - c0 + 1 > MAX_COLS) {
      c1 = c0 + MAX_COLS - 1;
      notes.add(`Only the first ${MAX_COLS} columns of wide sheets are included.`);
    }

    const pageSetup = kid(ws, 'pageSetup');
    const paper = numAttr(pageSetup, 'paperSize');
    const [pw, ph] = paper === 1 ? [612, 792] : paper === 5 ? [612, 1008] : paper === 8 ? [842, 1191] : [595, 842];
    const pm = kid(ws, 'pageMargins');
    const mL = (numAttr(pm, 'left') ?? 0.7) * 72;
    const mR = (numAttr(pm, 'right') ?? 0.7) * 72;
    const mT = (numAttr(pm, 'top') ?? 0.75) * 72;
    const mB = (numAttr(pm, 'bottom') ?? 0.75) * 72;
    const printGrid = attr(kid(ws, 'printOptions'), 'gridLines') === '1';
    const gridlines = options.gridlines ?? printGrid;

    const cols: number[] = [];
    for (let c = c0; c <= c1; c++) if (!hiddenCols.has(c)) cols.push(c);
    const widthOf = (c: number) => colWidth.get(c) ?? charsToPt(defaultColChars);
    const tableWidth = cols.reduce((s, c) => s + widthOf(c), 0);

    const orientation = attr(pageSetup, 'orientation');
    // Excel writes orientation="portrait" by default, so a sheet too wide for portrait turns landscape.
    const landscape = orientation === 'landscape' || tableWidth > pw - mL - mR;
    const [W, H] = landscape ? [ph, pw] : [pw, ph];
    const avail = W - mL - mR;
    const fitToPage = attr(kid(kid(ws, 'sheetPr'), 'pageSetUpPr'), 'fitToPage') === '1';
    const fitWidth = numAttr(pageSetup, 'fitToWidth') ?? 1;
    let k = 1;
    if (tableWidth > avail) {
      if (fitToPage && fitWidth >= 1) k = Math.max(0.25, avail / tableWidth);
      else k = Math.max(0.6, avail / tableWidth);
    }
    const scale = numAttr(pageSetup, 'scale');
    if (!fitToPage && scale && scale >= 10 && scale <= 400 && scale < 100) k = Math.min(k, scale / 100);

    // Column chunks that fit the page width (Excel prints "down, then over").
    const chunks: number[][] = [];
    let cur: number[] = [];
    let curW = 0;
    for (const c of cols) {
      const w = widthOf(c) * k;
      if (cur.length && curW + w > avail + 0.5) {
        chunks.push(cur);
        cur = [];
        curW = 0;
      }
      cur.push(c);
      curW += w;
    }
    if (cur.length) chunks.push(cur);

    const mergeAt = new Map<string, Merge>();
    const covered = new Set<string>();
    for (const m of merges) {
      mergeAt.set(`${m.r0},${m.c0}`, m);
      for (let r = m.r0; r <= m.r1; r++) for (let c = m.c0; c <= m.c1; c++) if (r !== m.r0 || c !== m.c0) covered.add(`${r},${c}`);
    }
    const baseFont = styles[0]?.font ?? {};
    const gridCss = gridlines ? `${pt(0.5)} solid #d0d0d0` : 'none';

    const renderChunk = (chunk: number[]) => {
      const inChunk = new Set(chunk);
      let html = `<table style="table-layout:fixed;border-collapse:collapse;width:${pt(chunk.reduce((s, c) => s + widthOf(c) * k, 0))}">`;
      html += `<colgroup>${chunk.map((c) => `<col style="width:${pt(widthOf(c) * k)}">`).join('')}</colgroup><tbody>`;
      if (maxR < 0) return '';
      for (let r = r0; r <= r1; r++) {
        if (hiddenRows.has(r)) continue;
        const h = (rowHeight.get(r) ?? defaultRowPt) * k;
        html += `<tr style="height:${pt(h)}">`;
        const line = cells.get(r);
        for (let ci = 0; ci < chunk.length; ci++) {
          const c = chunk[ci];
          const key = `${r},${c}`;
          if (covered.has(key)) {
            // A merge that starts in an earlier chunk: show an empty cell here.
            const m = merges.find((x) => r >= x.r0 && r <= x.r1 && c >= x.c0 && c <= x.c1);
            if (m && inChunk.has(m.c0) && !hiddenRows.has(m.r0)) continue;
            if (m && r !== m.r0) continue;
          }
          const cell = line?.get(c);
          const style = styles[cell?.s ?? 0] ?? styles[0];
          const m = mergeAt.get(key);
          let colspan = 1;
          let rowspan = 1;
          if (m) {
            colspan = chunk.filter((x) => x >= m.c0 && x <= m.c1).length;
            for (let rr = m.r0 + 1; rr <= m.r1; rr++) if (!hiddenRows.has(rr)) rowspan++;
          }
          let text = '';
          let rich: string | undefined;
          let color: string | undefined;
          let align = 'left';
          if (cell) {
            if (cell.t === 's') {
              const s = shared[Number(cell.v)];
              text = s?.text ?? '';
              rich = s?.rich;
            } else if (cell.t === 'str' || cell.t === 'inlineStr') text = cell.v;
            else if (cell.t === 'b') {
              text = cell.v === '1' ? 'TRUE' : 'FALSE';
              align = 'center';
            } else if (cell.t === 'e') {
              text = cell.v;
              align = 'center';
            } else if (cell.v !== '') {
              const num = Number(cell.v);
              if (Number.isFinite(num)) {
                const f = formatExcelNumber(num, style?.numFmt ?? 'General', date1904);
                text = f.text;
                color = f.color;
                align = 'right';
              } else text = cell.v;
            }
          }
          const st = style ?? ({ font: {}, border: {}, numFmt: 'General' } as XStyle);
          const font = st.font ?? baseFont;
          const css: string[] = [];
          const hAlign = st.hAlign;
          if (hAlign === 'center' || hAlign === 'centerContinuous') align = 'center';
          else if (hAlign === 'right') align = 'right';
          else if (hAlign === 'left') align = 'left';
          else if (hAlign === 'justify' || hAlign === 'distributed') align = 'justify';
          css.push(`text-align:${align}`);
          css.push(`vertical-align:${st.vAlign === 'top' ? 'top' : st.vAlign === 'center' ? 'middle' : 'bottom'}`);
          css.push(`font-size:${pt((font.sz ?? baseFont.sz ?? 11) * k)}`);
          if (font.name && font.name !== baseFont.name) css.push(`font-family:${fontStack(font.name)}`);
          if (font.b) css.push('font-weight:bold');
          if (font.i) css.push('font-style:italic');
          const deco = [font.u ? 'underline' : '', font.strike ? 'line-through' : ''].filter(Boolean).join(' ');
          if (deco) css.push(`text-decoration:${deco}`);
          if (color ?? font.color) css.push(`color:${color ?? font.color}`);
          if (st.fill) css.push(`background:${st.fill}`);
          const b = st.border;
          css.push(`border-left:${b.left ?? gridCss}`, `border-right:${b.right ?? gridCss}`, `border-top:${b.top ?? gridCss}`, `border-bottom:${b.bottom ?? gridCss}`);
          css.push(`padding:0 ${pt(2 * k)}`);
          if (st.indent) css.push(`padding-left:${pt((2 + st.indent * 9) * k)}`);
          // Text runs into empty neighbours like in Excel; wraps when asked to.
          const nextFilled = line?.get(chunk[ci + 1] ?? -1);
          if (st.wrap) css.push('white-space:pre-wrap;word-wrap:break-word');
          else css.push(`white-space:pre;overflow:${nextFilled || align !== 'left' ? 'hidden' : 'visible'}`);
          const span = (colspan > 1 ? ` colspan="${colspan}"` : '') + (rowspan > 1 ? ` rowspan="${rowspan}"` : '');
          html += `<td${span} style="${css.join(';')}">${rich ?? esc(text)}</td>`;
        }
        html += '</tr>';
      }
      return `${html}</tbody></table>`;
    };

    let body = `<div style="font-size:${pt(9)};color:#555;margin-bottom:${pt(6)};font-family:sans-serif">${esc(name)}</div>`;
    if (maxR < 0) body += `<div style="color:#888;font-family:sans-serif;font-size:${pt(11)}">(Empty sheet)</div>`;
    else body += chunks.map((ch) => renderChunk(ch)).join('<div class="pb"></div>');

    const css = `@page{size:${pt(W)} ${pt(H)};margin:${pt(mT)} ${pt(mR)} ${pt(mB)} ${pt(mL)};}
body{font-family:${fontStack(baseFont.name ?? theme.minor)};font-size:${pt(baseFont.sz ?? 11)};color:#000;}
td{overflow:hidden;line-height:1.15;}`;
    sheets.push({ name, html: htmlPage(css, body), width: W, height: H, landscape });
  });
  if (!sheets.length) throw new Error('This workbook has no visible sheets to convert.');
  return { sheets, notes: [...notes] };
}

// ============================================================================ PowerPoint (.pptx)

type Part = { path: string; xml: XNode | undefined; rels: Map<string, Rel> };
type SlideCtx = {
  zip: Zip;
  theme: Theme;
  clrMap: Record<string, string>;
  images: ImageSheet;
  notes: Set<string>;
  master: Part;
  layout: Part;
  slide: Part;
  defaultTextStyle?: XNode;
};
type Box = { x: number; y: number; w: number; h: number; rot: number; flipH: boolean; flipV: boolean };
type Tf = { sx: number; sy: number; tx: number; ty: number };
const ID_TF: Tf = { sx: 1, sy: 1, tx: 0, ty: 0 };

const PRESET_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  gray: '#808080',
  grey: '#808080',
  orange: '#ffa500',
  purple: '#800080',
  navy: '#000080',
  darkBlue: '#00008b',
  darkRed: '#8b0000',
  lightGray: '#d3d3d3',
};

/** A DrawingML colour element (srgbClr, schemeClr…) with its modifiers. */
function dmlColor(el: XNode | undefined, sc: SlideCtx, phClr?: string): string | undefined {
  if (!el) return undefined;
  const c = kids(el).find((x) => /Clr$/.test(ln(x.name)));
  if (!c) return undefined;
  let hex: string | undefined;
  const type = ln(c.name);
  const val = attr(c, 'val');
  if (type === 'srgbClr') hex = `#${val}`;
  else if (type === 'sysClr') hex = `#${attr(c, 'lastClr') ?? (val === 'window' ? 'FFFFFF' : '000000')}`;
  else if (type === 'prstClr') hex = PRESET_COLORS[val ?? ''] ?? '#000000';
  else if (type === 'schemeClr') {
    if (val === 'phClr') hex = phClr;
    else {
      const mapped = sc.clrMap[val ?? ''] ?? val ?? '';
      hex = sc.theme.colors[mapped];
    }
  } else if (type === 'scrgbClr') {
    const p = (n: string) => ((numAttr(c, n) ?? 0) / 100000) * 255;
    hex = rgbToHex([p('r'), p('g'), p('b')]);
  } else if (type === 'hslClr') {
    hex = rgbToHex(hslToRgb((numAttr(c, 'hue') ?? 0) / 21600000, (numAttr(c, 'sat') ?? 0) / 100000, (numAttr(c, 'lum') ?? 0) / 100000));
  }
  if (!hex) return undefined;
  let rgb = hexToRgb(hex);
  let alpha = 1;
  for (const m of kids(c)) {
    const v = (numAttr(m, 'val') ?? 0) / 100000;
    switch (ln(m.name)) {
      case 'lumMod': {
        const [h, s, l] = rgbToHsl(rgb);
        rgb = hslToRgb(h, s, Math.min(1, l * v));
        break;
      }
      case 'lumOff': {
        const [h, s, l] = rgbToHsl(rgb);
        rgb = hslToRgb(h, s, Math.min(1, Math.max(0, l + v)));
        break;
      }
      case 'tint':
        rgb = rgb.map((x) => x * v + 255 * (1 - v)) as Rgb;
        break;
      case 'shade':
        rgb = rgb.map((x) => x * v) as Rgb;
        break;
      case 'alpha':
        alpha = v;
        break;
    }
  }
  if (alpha < 1) return `rgba(${rgb.map((x) => Math.round(x)).join(',')},${Math.round(alpha * 100) / 100})`;
  return rgbToHex(rgb);
}

/** CSS background for a fill element container (spPr, bgPr, tcPr). Undefined = not set; 'none' = no fill. */
function dmlFill(parent: XNode | undefined, sc: SlideCtx, part: Part, phClr?: string): string | undefined {
  if (!parent) return undefined;
  if (kid(parent, 'noFill')) return 'none';
  const solid = kid(parent, 'solidFill');
  if (solid) return dmlColor(solid, sc, phClr);
  const grad = kid(parent, 'gradFill');
  if (grad) {
    const stops = kids(kid(grad, 'gsLst'), 'gs')
      .map((gs) => ({ pos: (numAttr(gs, 'pos') ?? 0) / 1000, color: dmlColor(gs, sc, phClr) }))
      .filter((s) => s.color)
      .sort((a, b) => a.pos - b.pos);
    if (!stops.length) return undefined;
    if (stops.length === 1) return stops[0].color;
    const ang = ((numAttr(kid(grad, 'lin'), 'ang') ?? 0) / 60000 + 90) % 360;
    return `linear-gradient(${ang}deg, ${stops.map((s) => `${s.color} ${s.pos}%`).join(', ')})`;
  }
  const patt = kid(parent, 'pattFill');
  if (patt) return dmlColor(kid(patt, 'fgClr'), sc, phClr);
  const blip = kid(parent, 'blipFill');
  if (blip) {
    const rel = part.rels.get(attr(kid(blip, 'blip'), 'r:embed') ?? '');
    const cls = rel && !rel.external ? sc.images.classFor(rel.target) : null;
    if (cls) return `class:${cls}`;
  }
  return undefined;
}

function readXfrm(xfrm: XNode | undefined): Box | null {
  const off = kid(xfrm, 'off');
  const ext = kid(xfrm, 'ext');
  if (!off || !ext) return null;
  return {
    x: (numAttr(off, 'x') ?? 0) / EMU_PER_PT,
    y: (numAttr(off, 'y') ?? 0) / EMU_PER_PT,
    w: (numAttr(ext, 'cx') ?? 0) / EMU_PER_PT,
    h: (numAttr(ext, 'cy') ?? 0) / EMU_PER_PT,
    rot: (numAttr(xfrm, 'rot') ?? 0) / 60000,
    flipH: attr(xfrm, 'flipH') === '1',
    flipV: attr(xfrm, 'flipV') === '1',
  };
}

type Ph = { type: string; idx?: string };
function placeholderOf(el: XNode): Ph | null {
  const nv = kids(el).find((c) => /^nv/.test(ln(c.name)));
  const ph = dig(nv, 'nvPr', 'ph');
  if (!ph) return null;
  return { type: attr(ph, 'type') ?? 'body', idx: attr(ph, 'idx') };
}

/** The matching placeholder shape in a layout or master. */
function findPlaceholder(part: Part, ph: Ph, byType: boolean): XNode | undefined {
  const tree = dig(part.xml, 'cSld', 'spTree');
  const shapes = findAll(tree, 'sp');
  const norm = (t: string) => (t === 'ctrTitle' ? 'title' : t === 'subTitle' || t === 'obj' ? 'body' : t);
  if (!byType && ph.idx !== undefined) {
    const hit = shapes.find((s) => placeholderOf(s)?.idx === ph.idx);
    if (hit) return hit;
  }
  return (
    shapes.find((s) => placeholderOf(s)?.type === ph.type) ?? shapes.find((s) => norm(placeholderOf(s)?.type ?? '') === norm(ph.type))
  );
}

function shapeChain(el: XNode, sc: SlideCtx, owner: 'slide' | 'layout' | 'master'): XNode[] {
  const ph = placeholderOf(el);
  if (!ph) return [el];
  const chain = [el];
  if (owner === 'slide') {
    const l = findPlaceholder(sc.layout, ph, false);
    if (l) chain.push(l);
  }
  if (owner !== 'master') {
    const m = findPlaceholder(sc.master, ph, true);
    if (m) chain.push(m);
  }
  return chain;
}

class SlideRenderer {
  private sc: SlideCtx;
  constructor(sc: SlideCtx) {
    this.sc = sc;
  }

  tree(spTree: XNode | undefined, part: Part, owner: 'slide' | 'layout' | 'master', tf: Tf): string {
    let html = '';
    for (const el of kids(spTree)) {
      const name = ln(el.name);
      // Placeholders on layouts and masters are prompts ("Click to add title"), not content.
      if (owner !== 'slide' && placeholderOf(el)) continue;
      if (name === 'sp' || name === 'cxnSp') html += this.shape(el, part, owner, tf);
      else if (name === 'pic') html += this.picture(el, part, owner, tf);
      else if (name === 'grpSp') html += this.group(el, part, owner, tf);
      else if (name === 'graphicFrame') html += this.frame(el, part, tf);
      else if (name === 'AlternateContent') {
        const choice = kid(el, 'Choice') ?? kid(el, 'Fallback');
        html += this.tree(choice, part, owner, tf);
      }
    }
    return html;
  }

  box(el: XNode, owner: 'slide' | 'layout' | 'master', tf: Tf): Box | null {
    for (const s of shapeChain(el, this.sc, owner)) {
      const spPr = kid(s, 'spPr') ?? kid(s, 'grpSpPr');
      const b = readXfrm(kid(spPr, 'xfrm') ?? kid(s, 'xfrm'));
      if (b) return { ...b, x: tf.tx + b.x * tf.sx, y: tf.ty + b.y * tf.sy, w: b.w * tf.sx, h: b.h * tf.sy };
    }
    return null;
  }

  boxCss(b: Box, flip = false) {
    const t: string[] = [];
    if (b.rot) t.push(`rotate(${Math.round(b.rot * 100) / 100}deg)`);
    if (flip && b.flipH) t.push('scaleX(-1)');
    if (flip && b.flipV) t.push('scaleY(-1)');
    return `position:absolute;left:${pt(b.x)};top:${pt(b.y)};width:${pt(b.w)};height:${pt(b.h)};${t.length ? `transform:${t.join(' ')};` : ''}`;
  }

  group(el: XNode, part: Part, owner: 'slide' | 'layout' | 'master', tf: Tf): string {
    const xfrm = dig(el, 'grpSpPr', 'xfrm');
    const b = readXfrm(xfrm);
    const chOff = kid(xfrm, 'chOff');
    const chExt = kid(xfrm, 'chExt');
    if (!b || !chOff || !chExt) return this.tree(el, part, owner, tf);
    const cw = (numAttr(chExt, 'cx') ?? 0) / EMU_PER_PT || b.w;
    const ch = (numAttr(chExt, 'cy') ?? 0) / EMU_PER_PT || b.h;
    const sx = b.w / cw;
    const sy = b.h / ch;
    const inner: Tf = {
      sx: tf.sx * sx,
      sy: tf.sy * sy,
      tx: tf.tx + tf.sx * (b.x - ((numAttr(chOff, 'x') ?? 0) / EMU_PER_PT) * sx),
      ty: tf.ty + tf.sy * (b.y - ((numAttr(chOff, 'y') ?? 0) / EMU_PER_PT) * sy),
    };
    return this.tree(el, part, owner, inner);
  }

  shape(el: XNode, part: Part, owner: 'slide' | 'layout' | 'master', tf: Tf): string {
    const sc = this.sc;
    const b = this.box(el, owner, tf);
    if (!b) return '';
    const chain = shapeChain(el, sc, owner);
    const spPr = kid(el, 'spPr');
    const style = kid(el, 'style');
    const geom = attr(kid(spPr, 'prstGeom'), 'prst') ?? (kid(spPr, 'custGeom') ? 'cust' : 'rect');

    // Fill: own, inherited placeholder, then theme style reference.
    let fill: string | undefined;
    for (const s of chain) {
      fill = dmlFill(kid(s, 'spPr'), sc, part);
      if (fill) break;
    }
    const fillRef = kid(style, 'fillRef');
    if (!fill && fillRef && (numAttr(fillRef, 'idx') ?? 0) > 0) fill = dmlColor(fillRef, sc);
    // Outline.
    let line = '';
    const lnEl = kid(spPr, 'ln');
    const lnRef = kid(style, 'lnRef');
    const lnWidth = Math.max(0.5, (numAttr(lnEl, 'w') ?? 9525) / EMU_PER_PT);
    if (lnEl && kid(lnEl, 'noFill')) line = '';
    else {
      const lc = lnEl && kid(lnEl, 'solidFill') ? dmlColor(kid(lnEl, 'solidFill'), sc) : lnRef && (numAttr(lnRef, 'idx') ?? 0) > 0 ? dmlColor(lnRef, sc) : undefined;
      if (lc) line = `${pt(lnWidth)} ${attr(kid(lnEl, 'prstDash'), 'val')?.includes('dash') ? 'dashed' : 'solid'} ${lc}`;
    }
    const fontRefColor = dmlColor(kid(style, 'fontRef'), sc);

    const css: string[] = [this.boxCss(b)];
    const isLine = geom === 'line' || geom.startsWith('straightConnector') || ln(el.name) === 'cxnSp';
    if (isLine) {
      if (!line) return '';
      // Lines: a border along the box's diagonal-free axis.
      if (b.h < 1 || b.w < 1 || geom === 'line' || geom.startsWith('straightConnector')) {
        const horizontal = b.w >= b.h;
        if (horizontal && b.h < 2) return `<div style="${this.boxCss({ ...b, h: 0 })}border-top:${line}"></div>`;
        if (!horizontal && b.w < 2) return `<div style="${this.boxCss({ ...b, w: 0 })}border-left:${line}"></div>`;
        // Diagonal line: rotate a horizontal line.
        const len = Math.hypot(b.w, b.h);
        let angle = (Math.atan2(b.h, b.w) * 180) / Math.PI;
        if (b.flipH !== b.flipV) angle = -angle;
        return `<div style="position:absolute;left:${pt(b.x + b.w / 2 - len / 2)};top:${pt(b.y + b.h / 2)};width:${pt(len)};height:0;border-top:${line};transform:rotate(${Math.round(angle * 100) / 100}deg)"></div>`;
      }
    }
    let cls = '';
    if (fill && fill !== 'none' && geom !== 'cust') {
      if (fill.startsWith('class:')) cls = ` class="pic ${fill.slice(6)}"`;
      else css.push(`background:${fill}`);
    }
    if (line && geom !== 'cust') css.push(`border:${line}`);
    if (geom === 'ellipse' || geom === 'flowChartConnector') css.push('border-radius:50%');
    else if (geom === 'roundRect' || geom === 'flowChartAlternateProcess') {
      const adj = Number((attr(kid(kid(kid(spPr, 'prstGeom'), 'avLst'), 'gd'), 'fmla') ?? 'val 16667').split(' ')[1]) / 100000;
      css.push(`border-radius:${pt(Math.min(b.w, b.h) * (Number.isFinite(adj) ? adj : 0.16667))}`);
    }
    if (geom !== 'rect' && geom !== 'cust' && !['ellipse', 'roundRect', 'line', 'flowChartConnector', 'flowChartAlternateProcess', 'flowChartProcess', 'snip1Rect'].includes(geom) && fill && fill !== 'none') {
      sc.notes.add('Some shapes are drawn as rectangles or ovals; their exact outlines are not reproduced.');
    }
    const text = this.textBody(el, chain, owner, fontRefColor);
    return `<div${cls} style="${css.join(';')}">${text}</div>`;
  }

  picture(el: XNode, part: Part, owner: 'slide' | 'layout' | 'master', tf: Tf): string {
    const sc = this.sc;
    const b = this.box(el, owner, tf);
    if (!b) return '';
    const blipFill = kid(el, 'blipFill');
    const rel = part.rels.get(attr(kid(blipFill, 'blip'), 'r:embed') ?? '');
    if (!rel || rel.external) return '';
    const cls = sc.images.classFor(rel.target);
    if (!cls) return '';
    const src = kid(blipFill, 'srcRect');
    const l = (numAttr(src, 'l') ?? 0) / 100000;
    const t = (numAttr(src, 't') ?? 0) / 100000;
    const r = (numAttr(src, 'r') ?? 0) / 100000;
    const btm = (numAttr(src, 'b') ?? 0) / 100000;
    let crop = '';
    if (l || t || r || btm) {
      const sw = 1 - l - r;
      const sh = 1 - t - btm;
      if (sw > 0 && sh > 0) {
        const px = l + r ? (l / (l + r)) * 100 : 50;
        const py = t + btm ? (t / (t + btm)) * 100 : 50;
        crop = `background-size:${Math.round(10000 / sw) / 100}% ${Math.round(10000 / sh) / 100}%;background-position:${Math.round(px * 100) / 100}% ${Math.round(py * 100) / 100}%;`;
      }
    }
    const geom = attr(dig(el, 'spPr', 'prstGeom'), 'prst');
    const round = geom === 'ellipse' ? 'border-radius:50%;' : geom === 'roundRect' ? `border-radius:${pt(Math.min(b.w, b.h) * 0.16667)};` : '';
    return `<div class="pic ${cls}" style="${this.boxCss(b, true)}${crop}${round}"></div>`;
  }

  frame(el: XNode, part: Part, tf: Tf): string {
    const sc = this.sc;
    const b = readXfrm(kid(el, 'xfrm'));
    if (!b) return '';
    const box: Box = { ...b, x: tf.tx + b.x * tf.sx, y: tf.ty + b.y * tf.sy, w: b.w * tf.sx, h: b.h * tf.sy };
    const data = dig(el, 'graphic', 'graphicData');
    const uri = attr(data, 'uri') ?? '';
    const tbl = kid(data, 'tbl');
    if (tbl) return this.table(tbl, box, part);
    if (uri.includes('diagram')) {
      // SmartArt: PowerPoint stores a drawn copy of the diagram; use it when present.
      const relIds = kid(data, 'relIds');
      const dmRel = part.rels.get(attr(relIds, 'r:dm') ?? '');
      const drawing = [...part.rels.values()].find((r) => r.type.endsWith('/diagramDrawing'));
      const target = drawing?.target;
      if (target && dmRel) {
        const xml = readXml(sc.zip, target);
        const dPart: Part = { path: target, xml: xml ?? undefined, rels: readRels(sc.zip, target) };
        const tree = findAll(xml ?? undefined, 'spTree')[0];
        if (tree) {
          return `<div style="${this.boxCss(box)}">${this.tree(tree, dPart, 'slide', { sx: tf.sx, sy: tf.sy, tx: 0, ty: 0 })}</div>`;
        }
      }
      sc.notes.add('Some SmartArt graphics are not converted.');
      return '';
    }
    if (uri.includes('chart')) sc.notes.add('Charts are not converted.');
    else if (uri.includes('ole')) {
      // Embedded objects keep a preview picture.
      const pic = findAll(data, 'pic')[0];
      if (pic) return this.picture(pic, part, 'slide', { sx: 1, sy: 1, tx: 0, ty: 0 });
    }
    return '';
  }

  table(tbl: XNode, box: Box, part: Part): string {
    const sc = this.sc;
    const grid = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => (numAttr(g, 'w') ?? 0) / EMU_PER_PT);
    const tblPr = kid(tbl, 'tblPr');
    const firstRow = attr(tblPr, 'firstRow') === '1';
    const bandRow = attr(tblPr, 'bandRow') === '1';
    const rows = kids(tbl, 'tr');
    const explicitFills = findAll(tbl, 'tcPr').some((p) => kid(p, 'solidFill') || kid(p, 'gradFill'));
    const accent = sc.theme.colors.accent1 ?? '#4472c4';
    let html = `<table style="position:absolute;left:${pt(box.x)};top:${pt(box.y)};width:${pt(grid.reduce((a, c) => a + c, 0) || box.w)};table-layout:fixed;border-collapse:collapse">`;
    html += `<colgroup>${grid.map((g) => `<col style="width:${pt(g)}">`).join('')}</colgroup>`;
    rows.forEach((tr, r) => {
      html += `<tr style="height:${pt((numAttr(tr, 'h') ?? 0) / EMU_PER_PT)}">`;
      for (const tc of kids(tr, 'tc')) {
        if (attr(tc, 'hMerge') === '1' || attr(tc, 'vMerge') === '1') continue;
        const tcPr = kid(tc, 'tcPr');
        const css: string[] = ['vertical-align:top', 'overflow:hidden'];
        const anchor = attr(tcPr, 'anchor');
        if (anchor === 'ctr') css[0] = 'vertical-align:middle';
        else if (anchor === 'b') css[0] = 'vertical-align:bottom';
        const pad = (n: string, d: number) => (numAttr(tcPr, n) ?? d) / EMU_PER_PT;
        css.push(`padding:${pt(pad('marT', 45720))} ${pt(pad('marR', 91440))} ${pt(pad('marB', 45720))} ${pt(pad('marL', 91440))}`);
        let fill = dmlFill(tcPr, sc, part);
        let color: string | undefined;
        let bold = false;
        if (!fill && !explicitFills) {
          // Office's default table style: accent header, banded rows.
          if (firstRow && r === 0) {
            fill = accent;
            color = '#ffffff';
            bold = true;
          } else if (bandRow) {
            fill = applyTint(accent, (r - (firstRow ? 1 : 0)) % 2 === 0 ? 0.6 : 0.8);
          }
        }
        if (fill && fill !== 'none' && !fill.startsWith('class:')) css.push(`background:${fill}`);
        for (const [side, name] of [
          ['left', 'lnL'],
          ['right', 'lnR'],
          ['top', 'lnT'],
          ['bottom', 'lnB'],
        ] as const) {
          const l = kid(tcPr, name);
          if (l && !kid(l, 'noFill')) {
            const c = dmlColor(kid(l, 'solidFill'), sc);
            if (c) css.push(`border-${side}:${pt(Math.max(0.5, (numAttr(l, 'w') ?? 12700) / EMU_PER_PT))} solid ${c}`);
          } else if (!explicitFills) css.push(`border-${side}:${pt(0.75)} solid #ffffff`);
        }
        if (color) css.push(`color:${color}`);
        if (bold) css.push('font-weight:bold');
        const span = (numAttr(tc, 'gridSpan') ?? 1) > 1 ? ` colspan="${attr(tc, 'gridSpan')}"` : '';
        const rspan = (numAttr(tc, 'rowSpan') ?? 1) > 1 ? ` rowspan="${attr(tc, 'rowSpan')}"` : '';
        html += `<td${span}${rspan} style="${css.join(';')}">${this.paragraphs(kid(tc, 'txBody'), [], 'other', 1, color)}</td>`;
      }
      html += '</tr>';
    });
    return `${html}</table>`;
  }

  /** The text of a shape, laid out in its box. */
  textBody(el: XNode, chain: XNode[], owner: 'slide' | 'layout' | 'master', fontRefColor?: string): string {
    const txBody = kid(el, 'txBody');
    if (!txBody || !findAll(txBody, 't').some((t) => textOf(t).length) && !findAll(txBody, 'fld').length) return '';
    // Body properties inherit from the placeholder chain.
    const bodyPrs = chain.map((s) => kid(kid(s, 'txBody'), 'bodyPr')).filter((x): x is XNode => !!x);
    const bp = (name: string) => {
      for (const b of bodyPrs) {
        const v = attr(b, name);
        if (v !== undefined) return v;
      }
      return undefined;
    };
    const ins = (name: string, d: number) => (Number(bp(name) ?? d) || 0) / EMU_PER_PT;
    const anchor = bp('anchor') ?? 't';
    const wrap = bp('wrap') !== 'none';
    const autofit = kid(bodyPrs[0], 'normAutofit');
    const fontScale = (numAttr(autofit, 'fontScale') ?? 100000) / 100000;
    const lnReduction = (numAttr(autofit, 'lnSpcReduction') ?? 0) / 100000;
    const ph = placeholderOf(el);
    const kind: 'title' | 'body' | 'other' = !ph ? 'other' : ph.type === 'title' || ph.type === 'ctrTitle' ? 'title' : ['dt', 'ftr', 'sldNum'].includes(ph.type) ? 'other' : 'body';
    const listStyles = chain.map((s) => kid(kid(s, 'txBody'), 'lstStyle')).filter((x): x is XNode => !!x);
    const inner = this.paragraphs(txBody, listStyles, kind, fontScale, fontRefColor, lnReduction);
    void owner;
    const justify = anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start';
    return `<div style="position:absolute;inset:0;display:flex;flex-direction:column;justify-content:${justify};padding:${pt(ins('tIns', 45720))} ${pt(ins('rIns', 91440))} ${pt(ins('bIns', 45720))} ${pt(ins('lIns', 91440))};${wrap ? '' : 'white-space:nowrap;'}">${inner}</div>`;
  }

  /** Level properties from the most specific to the least: paragraph, list styles, master text styles. */
  levelProps(listStyles: XNode[], kind: 'title' | 'body' | 'other', lvl: number): XNode[] {
    const name = `lvl${lvl + 1}pPr`;
    const out: XNode[] = [];
    for (const ls of listStyles) {
      const p = kid(ls, name);
      if (p) out.push(p);
    }
    const tx = dig(this.sc.master.xml, 'sldMaster', 'txStyles');
    const master = kid(tx, kind === 'title' ? 'titleStyle' : kind === 'body' ? 'bodyStyle' : 'otherStyle');
    const mp = kid(master, name);
    if (mp) out.push(mp);
    if (kind === 'other') {
      const d = kid(this.sc.defaultTextStyle, name);
      if (d) out.push(d);
    }
    return out;
  }

  paragraphs(txBody: XNode | undefined, listStyles: XNode[], kind: 'title' | 'body' | 'other', fontScale: number, defaultColor?: string, lnReduction = 0): string {
    const sc = this.sc;
    const counters: number[] = [];
    let html = '';
    for (const p of kids(txBody, 'p')) {
      const pPr = kid(p, 'pPr');
      const lvl = numAttr(pPr, 'lvl') ?? 0;
      const levels = [...(pPr ? [pPr] : []), ...this.levelProps(listStyles, kind, lvl)];
      const pAttr = (name: string) => {
        for (const l of levels) {
          const v = attr(l, name);
          if (v !== undefined) return v;
        }
        return undefined;
      };
      const pKid = (name: string) => {
        for (const l of levels) {
          const v = kid(l, name);
          if (v) return v;
        }
        return undefined;
      };
      const defRPrs = levels.map((l) => kid(l, 'defRPr')).filter((x): x is XNode => !!x);
      const runProps = (rPr: XNode | undefined) => {
        const all = [...(rPr ? [rPr] : []), ...defRPrs];
        const a = (name: string) => {
          for (const r of all) {
            const v = attr(r, name);
            if (v !== undefined) return v;
          }
          return undefined;
        };
        const k = (name: string) => {
          for (const r of all) {
            const v = kid(r, name);
            if (v) return v;
          }
          return undefined;
        };
        const size = ((Number(a('sz')) || 1800) / 100) * fontScale;
        const fillEl = k('solidFill');
        const color = (fillEl ? dmlColor(fillEl, sc) : undefined) ?? defaultColor ?? sc.theme.colors[sc.clrMap.tx1 ?? 'dk1'] ?? '#000000';
        let font = attr(k('latin'), 'typeface');
        if (font === '+mj-lt') font = sc.theme.major;
        else if (font === '+mn-lt' || !font) font = font ? sc.theme.minor : kind === 'title' ? sc.theme.major : sc.theme.minor;
        const css = [`font-size:${pt(size)}`, `color:${color}`, `font-family:${fontStack(font)}`];
        if (a('b') === '1' || a('b') === 'true') css.push('font-weight:bold');
        if (a('i') === '1' || a('i') === 'true') css.push('font-style:italic');
        const u = a('u');
        const strike = a('strike');
        const deco = [u && u !== 'none' ? 'underline' : '', strike && strike !== 'noStrike' ? 'line-through' : ''].filter(Boolean).join(' ');
        if (deco) css.push(`text-decoration:${deco}`);
        const base = Number(a('baseline') ?? 0);
        if (base > 0) css.push('vertical-align:super;font-size:' + pt(size * 0.7));
        else if (base < 0) css.push('vertical-align:sub;font-size:' + pt(size * 0.7));
        if (a('cap') === 'all') css.push('text-transform:uppercase');
        else if (a('cap') === 'small') css.push('font-variant:small-caps');
        const hl = k('highlight');
        if (hl) {
          const h = dmlColor(hl, sc);
          if (h) css.push(`background:${h}`);
        }
        return { css: css.join(';'), size, color };
      };

      let runsHtml = '';
      let firstSize = 0;
      let firstColor = '';
      for (const r of kids(p)) {
        const n = ln(r.name);
        if (n === 'r' || n === 'fld') {
          const rp = runProps(kid(r, 'rPr'));
          if (!firstSize) {
            firstSize = rp.size;
            firstColor = rp.color;
          }
          let text = esc(textOf(kid(r, 't')));
          if (n === 'fld' && attr(r, 'type') === 'slidenum' && !text) text = '#';
          runsHtml += `<span style="${rp.css}">${text.replace(/ {2}/g, ' &nbsp;')}</span>`;
        } else if (n === 'br') {
          runsHtml += '<br>';
        }
      }
      const endRp = runProps(kid(p, 'endParaRPr'));
      if (!firstSize) {
        firstSize = endRp.size;
        firstColor = endRp.color;
      }
      const empty = !runsHtml || runsHtml.replace(/<[^>]+>/g, '') === '';

      // Bullets.
      let bullet = '';
      if (!empty && !pKid('buNone')) {
        const buChar = pKid('buChar');
        const buAuto = pKid('buAutoNum');
        const buClr = pKid('buClr');
        const buSz = numAttr(pKid('buSzPct'), 'val');
        const bColor = (buClr ? dmlColor(buClr, sc) : undefined) ?? firstColor;
        const bSize = firstSize * (buSz ? buSz / 100000 : 1);
        if (buChar) {
          bullet = bulletChar(attr(buChar, 'char') ?? '•', attr(pKid('buFont'), 'typeface'));
        } else if (buAuto) {
          for (let l = lvl + 1; l < 9; l++) counters[l] = 0;
          const start = numAttr(buAuto, 'startAt') ?? 1;
          counters[lvl] = (counters[lvl] || start - 1) + 1;
          const n = counters[lvl];
          const type = attr(buAuto, 'type') ?? 'arabicPeriod';
          const val = type.startsWith('alphaLc')
            ? letters(n)
            : type.startsWith('alphaUc')
              ? letters(n).toUpperCase()
              : type.startsWith('romanLc')
                ? roman(n)
                : type.startsWith('romanUc')
                  ? roman(n).toUpperCase()
                  : String(n);
          bullet = type.endsWith('ParenBoth') ? `(${val})` : type.endsWith('ParenR') ? `${val})` : type.endsWith('Plain') ? val : `${val}.`;
        }
        if (bullet) bullet = `<span style="color:${bColor};font-size:${pt(bSize)};display:inline-block;text-indent:0">${esc(bullet)}</span>`;
      }
      if (!bullet) counters[lvl] = 0;

      const marL = (Number(pAttr('marL') ?? 0) || 0) / EMU_PER_PT;
      const indent = (Number(pAttr('indent') ?? 0) || 0) / EMU_PER_PT;
      const algn = pAttr('algn');
      const align = algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' || algn === 'dist' ? 'justify' : 'left';
      const css = [`text-align:${align}`, `padding-left:${pt(Math.max(0, marL))}`, `text-indent:${pt(indent)}`, `font-size:${pt(firstSize)}`];
      const lnSpc = pKid('lnSpc');
      const pct = numAttr(kid(lnSpc, 'spcPct'), 'val');
      const pts = numAttr(kid(lnSpc, 'spcPts'), 'val');
      if (pts) css.push(`line-height:${pt((pts / 100) * (1 - lnReduction))}`);
      else css.push(`line-height:${Math.round(((pct ?? 100000) / 100000) * 1.2 * (1 - lnReduction) * 100) / 100}`);
      const spacing = (name: string) => {
        const s = pKid(name);
        const sp = numAttr(kid(s, 'spcPts'), 'val');
        const spct = numAttr(kid(s, 'spcPct'), 'val');
        return sp ? sp / 100 : spct ? (spct / 100000) * firstSize * 1.2 : 0;
      };
      const before = spacing('spcBef');
      const after = spacing('spcAft');
      if (before) css.push(`padding-top:${pt(before)}`);
      if (after) css.push(`padding-bottom:${pt(after)}`);
      const gap = bullet && indent < 0 ? `<span style="display:inline-block;width:${pt(Math.max(2, -indent - firstSize * 0.6))}"></span>` : bullet ? '&nbsp;' : '';
      html += `<div style="${css.join(';')}">${bullet}${gap}${empty ? '&#8203;' : runsHtml}</div>`;
    }
    return html;
  }

  background(): string {
    const sc = this.sc;
    for (const part of [sc.slide, sc.layout, sc.master]) {
      const bg = dig(part.xml, part === sc.slide ? 'sld' : part === sc.layout ? 'sldLayout' : 'sldMaster', 'cSld', 'bg');
      if (!bg) continue;
      const bgPr = kid(bg, 'bgPr');
      if (bgPr) {
        const fill = dmlFill(bgPr, sc, part);
        if (fill?.startsWith('class:')) return `<div class="pic ${fill.slice(6)}" style="position:absolute;inset:0"></div>`;
        if (fill && fill !== 'none') return `<div style="position:absolute;inset:0;background:${fill}"></div>`;
        if (fill === 'none') return '';
      }
      const ref = kid(bg, 'bgRef');
      if (ref) {
        const c = dmlColor(ref, sc);
        if (c) return `<div style="position:absolute;inset:0;background:${c}"></div>`;
      }
    }
    return '';
  }
}

/** Builds the HTML for a .pptx file: one fixed-size page per slide. */
export function pptxToHtml(bytes: Uint8Array): { html: string; width: number; height: number; slides: number; notes: string[] } {
  const zip = openZip(bytes, 'PowerPoint');
  const part = mainPart(zip, 'ppt/presentation.xml');
  const pres = readXml(zip, part);
  const presEl = kid(pres ?? undefined, 'presentation');
  const rels = readRels(zip, part);
  const notes = new Set<string>();
  const sz = kid(presEl, 'sldSz');
  const W = (numAttr(sz, 'cx') ?? 9144000) / EMU_PER_PT;
  const H = (numAttr(sz, 'cy') ?? 6858000) / EMU_PER_PT;
  const images = new ImageSheet(zip, notes);
  const defaultTextStyle = kid(presEl, 'defaultTextStyle');

  const loadPart = (path: string): Part => ({ path, xml: readXml(zip, path) ?? undefined, rels: readRels(zip, path) });
  const relTarget = (p: Part, suffix: string) => [...p.rels.values()].find((r) => r.type.endsWith(suffix))?.target;
  const cache = new Map<string, Part>();
  const cached = (path: string) => {
    let p = cache.get(path);
    if (!p) cache.set(path, (p = loadPart(path)));
    return p;
  };

  let body = '';
  let count = 0;
  for (const sldId of kids(kid(presEl, 'sldIdLst'), 'sldId')) {
    const rel = rels.get(attr(sldId, 'r:id') ?? '');
    if (!rel) continue;
    const slide = loadPart(rel.target);
    const sld = kid(slide.xml, 'sld');
    if (!sld || attr(sld, 'show') === '0') continue;
    const layoutPath = relTarget(slide, '/slideLayout');
    const layout = layoutPath ? cached(layoutPath) : { path: '', xml: undefined, rels: new Map<string, Rel>() };
    const masterPath = relTarget(layout, '/slideMaster');
    const master = masterPath ? cached(masterPath) : { path: '', xml: undefined, rels: new Map<string, Rel>() };
    const themePath = relTarget(master, '/theme');
    const theme = readTheme(zip, themePath);
    const clrMapEl = dig(master.xml, 'sldMaster', 'clrMap');
    const clrMap: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2', ...(clrMapEl?.attrs ?? {}) };
    for (const p of [layout, slide]) {
      const over = findAll(dig(p.xml, p === slide ? 'sld' : 'sldLayout', 'clrMapOvr'), 'overrideClrMapping')[0];
      if (over) Object.assign(clrMap, over.attrs);
    }
    const sc: SlideCtx = { zip, theme, clrMap, images, notes, master, layout, slide, defaultTextStyle };
    const r = new SlideRenderer(sc);
    let inner = r.background() || `<div style="position:absolute;inset:0;background:${theme.colors[clrMap.bg1] ?? '#ffffff'}"></div>`;
    const showMaster = (p: Part, root: string) => attr(kid(p.xml, root), 'showMasterSp') !== '0';
    if (showMaster(slide, 'sld') && showMaster(layout, 'sldLayout')) {
      inner += r.tree(dig(master.xml, 'sldMaster', 'cSld', 'spTree'), master, 'master', ID_TF);
    }
    if (showMaster(slide, 'sld')) inner += r.tree(dig(layout.xml, 'sldLayout', 'cSld', 'spTree'), layout, 'layout', ID_TF);
    inner += r.tree(dig(sld, 'cSld', 'spTree'), slide, 'slide', ID_TF);
    body += `<div class="slide">${inner}</div>`;
    count++;
  }
  if (!count) throw new Error('This presentation has no slides to convert.');

  const css = `@page{size:${pt(W)} ${pt(H)};margin:0;}
body{font-family:${fontStack('Calibri')};}
.slide{position:relative;overflow:hidden;width:${pt(W)};height:${pt(H - 0.75)};break-after:page;page-break-after:always;}
.slide:last-child{break-after:auto;page-break-after:auto;}
${images.styleSheet()}`;
  return { html: htmlPage(css, body), width: W, height: H, slides: count, notes: [...notes] };
}

// ============================================================================ printing

export type ConvertedPdf = { uri: string; name: string; size: number; pages: number; notes: string[] };
export type ConvertProgress = (fraction: number, label: string) => void;

function outDir() {
  const dir = new Directory(Paths.cache, 'converted');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

async function printHtml(html: string, width: number, height: number): Promise<Uint8Array> {
  const result = await Print.printToFileAsync({ html, width: Math.round(width), height: Math.round(height) });
  const file = new File(result.uri);
  const bytes = await file.bytes();
  try {
    file.delete();
  } catch {
    // cache: cleared later anyway
  }
  return bytes;
}

async function finish(pdf: Uint8Array, name: string, notes: string[]): Promise<ConvertedPdf> {
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  const title = name.replace(/\.(docx|xlsx|pptx|docm|xlsm|pptm)$/i, '');
  doc.setTitle(title);
  doc.setProducer('DoItAll');
  doc.setCreator('DoItAll');
  const bytes = await doc.save();
  const stem = title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Document';
  let outName = `${stem}.pdf`;
  let file = new File(outDir(), outName);
  for (let i = 2; file.exists; i++) {
    outName = `${stem} (${i}).pdf`;
    file = new File(outDir(), outName);
  }
  file.create();
  file.write(bytes);
  return { uri: file.uri, name: outName, size: bytes.length, pages: doc.getPageCount(), notes };
}

const readFile = async (uri: string) => new File(uri).bytes();

/** Word (.docx) to PDF. */
export async function wordToPdf(uri: string, name: string, onProgress?: ConvertProgress): Promise<ConvertedPdf> {
  onProgress?.(0.05, 'Reading the document…');
  const bytes = await readFile(uri);
  await new Promise((r) => setTimeout(r, 0));
  const { html, width, height, notes } = docxToHtml(bytes);
  onProgress?.(0.4, 'Laying out pages…');
  const pdf = await printHtml(html, width, height);
  onProgress?.(0.9, 'Saving…');
  return finish(pdf, name, notes);
}

/** Excel (.xlsx) to PDF: one or more pages per sheet, each sheet in its own orientation. */
export async function excelToPdf(
  uri: string,
  name: string,
  options: { gridlines?: boolean } = {},
  onProgress?: ConvertProgress,
): Promise<ConvertedPdf> {
  onProgress?.(0.05, 'Reading the workbook…');
  const bytes = await readFile(uri);
  await new Promise((r) => setTimeout(r, 0));
  const { sheets, notes } = xlsxToHtml(bytes, options);
  const merged = await PDFDocument.create();
  for (let i = 0; i < sheets.length; i++) {
    const s = sheets[i];
    onProgress?.(0.1 + (0.8 * i) / sheets.length, sheets.length > 1 ? `Sheet ${i + 1} of ${sheets.length}: ${s.name}` : 'Laying out pages…');
    const pdf = await printHtml(s.html, s.width, s.height);
    const src = await PDFDocument.load(pdf);
    const pages = await merged.copyPages(src, src.getPageIndices());
    pages.forEach((p) => merged.addPage(p));
  }
  onProgress?.(0.92, 'Saving…');
  return finish(await merged.save(), name, notes);
}

/** PowerPoint (.pptx) to PDF: one page per slide (hidden slides are skipped). */
export async function pptToPdf(uri: string, name: string, onProgress?: ConvertProgress): Promise<ConvertedPdf> {
  onProgress?.(0.05, 'Reading the presentation…');
  const bytes = await readFile(uri);
  await new Promise((r) => setTimeout(r, 0));
  const { html, width, height, notes } = pptxToHtml(bytes);
  onProgress?.(0.4, 'Drawing slides…');
  const pdf = await printHtml(html, width, height);
  onProgress?.(0.9, 'Saving…');
  return finish(pdf, name, notes);
}
