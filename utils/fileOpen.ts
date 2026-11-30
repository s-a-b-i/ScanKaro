/**
 * Reading files opened from other apps ("Open with ScanKaro") or picked from the phone,
 * and turning them into something the viewer can draw. Everything runs on the device:
 * Word / Excel / PowerPoint / OpenDocument files are zip archives of XML, read with fflate
 * and a small XML reader. Pure functions here; the screen is app/file-viewer.tsx.
 */
import { strFromU8, unzipSync } from 'fflate';

// ---------------------------------------------------------------------------
// Kinds
// ---------------------------------------------------------------------------

export type FileKind =
  | 'pdf'
  | 'image'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'odt'
  | 'ods'
  | 'odp'
  | 'csv'
  | 'text'
  | 'rtf'
  | 'legacyOffice'
  | 'other';

const EXT_KIND: Record<string, FileKind> = {
  pdf: 'pdf',
  jpg: 'image',
  jpeg: 'image',
  png: 'image',
  webp: 'image',
  gif: 'image',
  bmp: 'image',
  heic: 'image',
  heif: 'image',
  docx: 'docx',
  docm: 'docx',
  dotx: 'docx',
  xlsx: 'xlsx',
  xlsm: 'xlsx',
  xltx: 'xlsx',
  pptx: 'pptx',
  pptm: 'pptx',
  ppsx: 'pptx',
  potx: 'pptx',
  odt: 'odt',
  ods: 'ods',
  odp: 'odp',
  csv: 'csv',
  tsv: 'csv',
  txt: 'text',
  md: 'text',
  json: 'text',
  xml: 'text',
  log: 'text',
  html: 'text',
  htm: 'text',
  rtf: 'rtf',
  doc: 'legacyOffice',
  xls: 'legacyOffice',
  ppt: 'legacyOffice',
  pps: 'legacyOffice',
};

const MIME_KIND: [RegExp, FileKind][] = [
  [/pdf/, 'pdf'],
  [/^image\//, 'image'],
  [/wordprocessingml/, 'docx'],
  [/spreadsheetml/, 'xlsx'],
  [/presentationml/, 'pptx'],
  [/opendocument\.text/, 'odt'],
  [/opendocument\.spreadsheet/, 'ods'],
  [/opendocument\.presentation/, 'odp'],
  [/csv|tab-separated/, 'csv'],
  [/rtf/, 'rtf'],
  [/msword|ms-excel|ms-powerpoint/, 'legacyOffice'],
  [/^text\/|json|xml/, 'text'],
];

/** Extensions to add when a file arrives without one (content links often have no name). */
const MIME_EXT: [RegExp, string][] = [
  [/pdf/, 'pdf'],
  [/wordprocessingml/, 'docx'],
  [/spreadsheetml/, 'xlsx'],
  [/presentationml/, 'pptx'],
  [/opendocument\.text/, 'odt'],
  [/opendocument\.spreadsheet/, 'ods'],
  [/opendocument\.presentation/, 'odp'],
  [/msword/, 'doc'],
  [/ms-excel/, 'xls'],
  [/ms-powerpoint/, 'ppt'],
  [/csv/, 'csv'],
  [/rtf/, 'rtf'],
  [/jpeg/, 'jpg'],
  [/png/, 'png'],
  [/webp/, 'webp'],
  [/^text\/plain/, 'txt'],
];

export const extensionOf = (name: string) => {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name.trim());
  return m ? m[1].toLowerCase() : '';
};

/** File name with a sensible extension, from whatever the sending app gave us. */
export function fileNameFor(name: string | undefined, mime: string | undefined): string {
  // Decode first: links from file managers carry the whole path encoded ("primary%3ADownload%2Fa.docx").
  let base = (decodeSafe(name ?? '').split(/[\\/]/).pop() ?? '').trim();
  // "primary:report.docx" (storage volume prefix) -> "report.docx".
  base = base.replace(/^[a-z0-9_-]+:(?=.*\.[a-z0-9]{1,5}$)/i, '');
  if (!base || /^\d+$/.test(base) || base.startsWith('document:') || base.startsWith('msf:')) base = 'Document';
  if (!extensionOf(base) && mime) {
    const ext = MIME_EXT.find(([re]) => re.test(mime))?.[1];
    if (ext) base = `${base}.${ext}`;
  }
  return base;
}

function decodeSafe(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Kind from the bytes first (names and MIME types from other apps are often wrong). */
export function detectKind(bytes: Uint8Array, name: string, mime?: string): FileKind {
  const b = bytes;
  if (b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'pdf';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image';
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image';
  if (b.length >= 4 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'legacyOffice';
  if (b.length >= 5 && strFromU8(b.subarray(0, 5)) === '{\\rtf') return 'rtf';
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
    const zipKind = kindFromZip(b);
    if (zipKind) return zipKind;
  }
  const byExt = EXT_KIND[extensionOf(name)];
  if (byExt) return byExt;
  const byMime = mime ? MIME_KIND.find(([re]) => re.test(mime))?.[1] : undefined;
  if (byMime) return byMime;
  return looksLikeText(b) ? 'text' : 'other';
}

function kindFromZip(bytes: Uint8Array): FileKind | null {
  let files: Zip;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name === 'mimetype' || f.name === '[Content_Types].xml' });
  } catch {
    return null;
  }
  const mt = files.mimetype ? strFromU8(files.mimetype) : '';
  if (mt.includes('opendocument.text')) return 'odt';
  if (mt.includes('opendocument.spreadsheet')) return 'ods';
  if (mt.includes('opendocument.presentation')) return 'odp';
  const ct = files['[Content_Types].xml'] ? strFromU8(files['[Content_Types].xml']) : '';
  if (ct.includes('wordprocessingml')) return 'docx';
  if (ct.includes('spreadsheetml')) return 'xlsx';
  if (ct.includes('presentationml')) return 'pptx';
  return null;
}

function looksLikeText(b: Uint8Array) {
  const n = Math.min(b.length, 4096);
  let bad = 0;
  for (let i = 0; i < n; i++) {
    const c = b[i];
    if (c === 0) return false;
    if (c < 9 || (c > 13 && c < 32)) bad++;
  }
  return bad < n * 0.02;
}

// ---------------------------------------------------------------------------
// XML
// ---------------------------------------------------------------------------

export type XmlNode = { name: string; attrs: Record<string, string>; children: (XmlNode | string)[] };

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(s: string) {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

/** Small, forgiving XML reader (enough for Office files): elements, attributes, text. */
export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [] };
  const stack: XmlNode[] = [root];
  let i = 0;
  const n = xml.length;
  while (i < n) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) break;
    if (lt > i) {
      const text = xml.slice(i, lt);
      if (text.trim() || stack[stack.length - 1].name.endsWith(':t') || stack[stack.length - 1].name === 't') {
        stack[stack.length - 1].children.push(decodeEntities(text));
      }
    }
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      stack[stack.length - 1].children.push(xml.slice(lt + 9, end < 0 ? n : end));
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (xml[lt + 1] === '?' || xml[lt + 1] === '!') {
      const end = xml.indexOf('>', lt);
      i = end < 0 ? n : end + 1;
      continue;
    }
    const gt = xml.indexOf('>', lt);
    if (gt < 0) break;
    if (xml[lt + 1] === '/') {
      const name = xml.slice(lt + 2, gt).trim();
      // Pop to the matching element (tolerates stray closing tags).
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === name) {
          stack.length = k;
          break;
        }
      }
      i = gt + 1;
      continue;
    }
    const selfClose = xml[gt - 1] === '/';
    const inner = xml.slice(lt + 1, selfClose ? gt - 1 : gt);
    const sp = inner.search(/\s/);
    const name = sp < 0 ? inner : inner.slice(0, sp);
    const attrs: Record<string, string> = {};
    if (sp >= 0) {
      const re = /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
      let m: RegExpExecArray | null;
      const rest = inner.slice(sp);
      while ((m = re.exec(rest))) attrs[m[1]] = decodeEntities(m[3] ?? m[4] ?? '');
    }
    const node: XmlNode = { name, attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClose) stack.push(node);
    i = gt + 1;
  }
  return root;
}

const isNode = (c: XmlNode | string): c is XmlNode => typeof c !== 'string';
const local = (name: string) => name.slice(name.indexOf(':') + 1);

export function kids(node: XmlNode, name?: string): XmlNode[] {
  return node.children.filter(isNode).filter((c) => !name || c.name === name || local(c.name) === name);
}

export function child(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return node ? kids(node, name)[0] : undefined;
}

/** All descendants with this (local) name, in document order. */
export function findAll(node: XmlNode, name: string, out: XmlNode[] = []): XmlNode[] {
  for (const c of node.children) {
    if (!isNode(c)) continue;
    if (c.name === name || local(c.name) === name) out.push(c);
    findAll(c, name, out);
  }
  return out;
}

export function textOf(node: XmlNode): string {
  let s = '';
  for (const c of node.children) s += typeof c === 'string' ? c : textOf(c);
  return s;
}

// ---------------------------------------------------------------------------
// Shared view model
// ---------------------------------------------------------------------------

export type Run = { text: string; bold?: boolean; italic?: boolean; underline?: boolean; color?: string; size?: number };
export type Block =
  | { type: 'paragraph'; runs: Run[]; heading?: number; list?: boolean; align?: 'left' | 'center' | 'right' }
  | { type: 'table'; rows: string[][] }
  | { type: 'image'; uri: string; width?: number; height?: number };

export type Sheet = { name: string; rows: string[][]; truncated: boolean };

export type SlideItem =
  | { type: 'text'; x: number; y: number; w: number; h: number; paragraphs: { runs: Run[]; bullet: boolean }[] }
  | { type: 'image'; x: number; y: number; w: number; h: number; uri: string };
export type Slide = { items: SlideItem[]; background?: string };
export type Deck = { width: number; height: number; slides: Slide[] };

export type Preview =
  | { kind: 'document'; blocks: Block[] }
  | { kind: 'sheets'; sheets: Sheet[] }
  | { kind: 'slides'; deck: Deck }
  | { kind: 'text'; text: string };

type Zip = Record<string, Uint8Array>;

const MAX_ROWS = 1000;
const MAX_COLS = 60;

const MEDIA_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
};

/** Picture inside the archive as a data URI (skips formats React Native can't draw, e.g. EMF). */
function mediaUri(zip: Zip, path: string): string | undefined {
  const bytes = zip[path];
  const mime = MEDIA_MIME[extensionOf(path)];
  if (!bytes || !mime) return undefined;
  return `data:${mime};base64,${toBase64(bytes)}`;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  if (i < bytes.length) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8);
    out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + '=';
  }
  return out;
}

const xmlAt = (zip: Zip, path: string) => (zip[path] ? parseXml(strFromU8(zip[path])) : undefined);

/** Relationship id -> target path, resolved against the part's folder. */
function relsOf(zip: Zip, partPath: string): Record<string, string> {
  const dir = partPath.slice(0, partPath.lastIndexOf('/') + 1);
  const relPath = `${dir}_rels/${partPath.slice(dir.length)}.rels`;
  const rels = xmlAt(zip, relPath);
  const out: Record<string, string> = {};
  if (!rels) return out;
  for (const r of findAll(rels, 'Relationship')) {
    const target = r.attrs.Target ?? '';
    out[r.attrs.Id] = target.startsWith('/') ? target.slice(1) : resolvePath(dir, target);
  }
  return out;
}

function resolvePath(dir: string, target: string) {
  const parts = (dir + target).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

// ---------------------------------------------------------------------------
// Word (.docx)
// ---------------------------------------------------------------------------

function docxRuns(p: XmlNode, styles: Record<string, number>): { runs: Run[]; heading?: number } {
  const runs: Run[] = [];
  const pPr = child(p, 'pPr');
  const styleId = child(pPr, 'pStyle')?.attrs['w:val'] ?? '';
  const heading = styles[styleId] ?? (/^heading\s?(\d)$/i.exec(styleId) ? Number(/(\d)/.exec(styleId)![1]) : /^title$/i.test(styleId) ? 1 : undefined);
  const visit = (node: XmlNode) => {
    for (const c of kids(node)) {
      const ln = local(c.name);
      if (ln === 'r') {
        const rPr = child(c, 'rPr');
        const on = (n: string) => {
          const el = child(rPr, n);
          return !!el && el.attrs['w:val'] !== '0' && el.attrs['w:val'] !== 'false';
        };
        const color = child(rPr, 'color')?.attrs['w:val'];
        const sz = child(rPr, 'sz')?.attrs['w:val'];
        let text = '';
        for (const t of kids(c)) {
          const tn = local(t.name);
          if (tn === 't') text += textOf(t);
          else if (tn === 'tab') text += '\t';
          else if (tn === 'br' || tn === 'cr') text += '\n';
        }
        if (text)
          runs.push({
            text,
            bold: on('b') || undefined,
            italic: on('i') || undefined,
            underline: (!!child(rPr, 'u') && child(rPr, 'u')!.attrs['w:val'] !== 'none') || undefined,
            color: color && color !== 'auto' && /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : undefined,
            size: sz ? Number(sz) / 2 : undefined,
          });
      } else if (ln === 'hyperlink' || ln === 'smartTag' || ln === 'ins' || ln === 'sdt' || ln === 'sdtContent' || ln === 'fldSimple') {
        visit(c);
      }
    }
  };
  visit(p);
  return { runs, heading };
}

export function parseDocx(zip: Zip): Block[] {
  const doc = xmlAt(zip, 'word/document.xml');
  if (!doc) throw new Error('This Word file has no document inside.');
  const rels = relsOf(zip, 'word/document.xml');
  // Style id -> heading level, from the styles' own names ("heading 1", "Title").
  const styles: Record<string, number> = {};
  const st = xmlAt(zip, 'word/styles.xml');
  if (st)
    for (const s of findAll(st, 'style')) {
      const nm = child(s, 'name')?.attrs['w:val'] ?? '';
      const m = /^heading (\d)$/i.exec(nm);
      if (m) styles[s.attrs['w:styleId']] = Number(m[1]);
      else if (/^title$/i.test(nm)) styles[s.attrs['w:styleId']] = 1;
    }
  const body = child(doc.children.find(isNode) as XmlNode, 'body') ?? doc;
  const blocks: Block[] = [];
  const addParagraph = (p: XmlNode) => {
    const { runs, heading } = docxRuns(p, styles);
    let pictures = 0;
    for (const blip of findAll(p, 'blip')) {
      const target = rels[blip.attrs['r:embed']];
      const uri = target ? mediaUri(zip, target) : undefined;
      const ext = findAll(p, 'extent')[0];
      if (uri) {
        pictures++;
        blocks.push({
          type: 'image',
          uri,
          width: ext ? Number(ext.attrs.cx) / 9525 : undefined,
          height: ext ? Number(ext.attrs.cy) / 9525 : undefined,
        });
      }
    }
    if (pictures && !runs.some((r) => r.text.trim())) return;
    const pPr = child(p, 'pPr');
    const jc = child(pPr, 'jc')?.attrs['w:val'];
    blocks.push({
      type: 'paragraph',
      runs,
      heading,
      list: !!child(pPr, 'numPr') || undefined,
      align: jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : undefined,
    });
  };
  const walk = (node: XmlNode) => {
    for (const c of kids(node)) {
      const ln = local(c.name);
      if (ln === 'p') addParagraph(c);
      else if (ln === 'tbl') {
        const rows = kids(c, 'tr').map((tr) =>
          kids(tr, 'tc').map((tc) =>
            kids(tc, 'p')
              .map((p) => docxRuns(p, styles).runs.map((r) => r.text).join(''))
              .join('\n')
              .trim(),
          ),
        );
        if (rows.length) blocks.push({ type: 'table', rows });
      } else if (ln === 'sdt' || ln === 'sdtContent' || ln === 'customXml') walk(c);
    }
  };
  walk(body);
  return trimEmpty(blocks);
}

/** Drops runs of empty paragraphs (keeps one as spacing). */
function trimEmpty(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (const b of blocks) {
    const empty = b.type === 'paragraph' && b.runs.every((r) => !r.text.trim());
    const prevEmpty = out.length > 0 && out[out.length - 1].type === 'paragraph' && (out[out.length - 1] as { runs: Run[] }).runs.every((r) => !r.text.trim());
    if (empty && (prevEmpty || out.length === 0)) continue;
    out.push(b);
  }
  while (out.length && out[out.length - 1].type === 'paragraph' && (out[out.length - 1] as { runs: Run[] }).runs.every((r) => !r.text.trim())) out.pop();
  return out;
}

// ---------------------------------------------------------------------------
// Excel (.xlsx)
// ---------------------------------------------------------------------------

/** "BC12" -> zero-based column 54. */
export function columnIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.toUpperCase()) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

export function columnName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Built-in date formats (14-22) and custom formats that look like dates. */
function isDateFormat(id: number, code?: string) {
  if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return true;
  return !!code && /[dmyhs]/i.test(code.replace(/\[[^\]]*\]|"[^"]*"/g, '')) && !/^general$/i.test(code);
}

function excelDate(serial: number): string {
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(serial);
  const date = d.toISOString().slice(0, 10);
  const time = serial % 1 ? ` ${d.toISOString().slice(11, 16)}` : '';
  return date + time;
}

function formatNumber(v: string): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  if (Number.isInteger(n)) return String(n);
  return String(Math.round(n * 1e10) / 1e10);
}

export function parseXlsx(zip: Zip): Sheet[] {
  const wb = xmlAt(zip, 'xl/workbook.xml');
  if (!wb) throw new Error('This Excel file has no workbook inside.');
  const rels = relsOf(zip, 'xl/workbook.xml');
  const shared: string[] = [];
  const sst = xmlAt(zip, 'xl/sharedStrings.xml');
  if (sst) for (const si of findAll(sst, 'si')) shared.push(findAll(si, 't').filter((t) => !findAncestorRph(si, t)).map(textOf).join(''));

  // Style index -> is a date.
  const dateStyles: boolean[] = [];
  const styles = xmlAt(zip, 'xl/styles.xml');
  if (styles) {
    const custom: Record<number, string> = {};
    for (const f of findAll(styles, 'numFmt')) custom[Number(f.attrs.numFmtId)] = f.attrs.formatCode;
    const cellXfs = findAll(styles, 'cellXfs')[0];
    if (cellXfs) for (const xf of kids(cellXfs, 'xf')) {
      const id = Number(xf.attrs.numFmtId ?? 0);
      dateStyles.push(isDateFormat(id, custom[id]));
    }
  }

  const sheets: Sheet[] = [];
  for (const s of findAll(wb, 'sheet')) {
    if (s.attrs.state === 'hidden' || s.attrs.state === 'veryHidden') continue;
    const path = rels[s.attrs['r:id']];
    const xml = path ? xmlAt(zip, path) : undefined;
    if (!xml) continue;
    const rows: string[][] = [];
    let truncated = false;
    for (const row of findAll(xml, 'row')) {
      const r = Number(row.attrs.r ?? rows.length + 1) - 1;
      if (r >= MAX_ROWS) {
        truncated = true;
        break;
      }
      const cells: string[] = [];
      let next = 0;
      for (const c of kids(row, 'c')) {
        const col = c.attrs.r ? columnIndex(c.attrs.r) : next;
        next = col + 1;
        if (col >= MAX_COLS) {
          truncated = true;
          continue;
        }
        const t = c.attrs.t;
        const v = child(c, 'v');
        let text = '';
        if (t === 's') text = shared[Number(v ? textOf(v) : -1)] ?? '';
        else if (t === 'inlineStr') text = findAll(c, 't').map(textOf).join('');
        else if (t === 'b') text = v && textOf(v) === '1' ? 'TRUE' : 'FALSE';
        else if (t === 'str' || t === 'e') text = v ? textOf(v) : '';
        else if (v) {
          const raw = textOf(v);
          text = dateStyles[Number(c.attrs.s ?? 0)] && Number.isFinite(Number(raw)) ? excelDate(Number(raw)) : formatNumber(raw);
        }
        cells[col] = text;
      }
      rows[r] = Array.from(cells, (x) => x ?? '');
    }
    sheets.push({ name: s.attrs.name ?? `Sheet ${sheets.length + 1}`, rows: normalizeRows(rows), truncated });
  }
  return sheets;
}

/** Phonetic hints (<rPh>) inside shared strings are not part of the text. */
function findAncestorRph(si: XmlNode, t: XmlNode) {
  return kids(si, 'rPh').some((r) => findAll(r, 't').includes(t));
}

/** Fills gaps, makes every row the same width and drops trailing empty rows/columns. */
export function normalizeRows(rows: (string[] | undefined)[]): string[][] {
  const filled = Array.from(rows, (r) => r ?? []);
  while (filled.length && filled[filled.length - 1].every((c) => !c)) filled.pop();
  let width = 0;
  for (const r of filled) for (let i = r.length - 1; i >= 0; i--) if (r[i]) { width = Math.max(width, i + 1); break; }
  return filled.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
}

// ---------------------------------------------------------------------------
// PowerPoint (.pptx)
// ---------------------------------------------------------------------------

const EMU = 12700; // per point

function pptxParagraphs(txBody: XmlNode) {
  return kids(txBody, 'p').map((p) => {
    const runs: Run[] = [];
    for (const r of kids(p)) {
      const ln = local(r.name);
      if (ln === 'r' || ln === 'fld') {
        const rPr = child(r, 'rPr');
        const color = findAll(rPr ?? r, 'srgbClr')[0]?.attrs.val;
        const text = textOf(child(r, 't') ?? { name: '', attrs: {}, children: [] });
        if (text)
          runs.push({
            text,
            bold: rPr?.attrs.b === '1' || undefined,
            italic: rPr?.attrs.i === '1' || undefined,
            underline: (rPr?.attrs.u && rPr.attrs.u !== 'none') || undefined,
            size: rPr?.attrs.sz ? Number(rPr.attrs.sz) / 100 : undefined,
            color: color ? `#${color}` : undefined,
          });
      } else if (ln === 'br') runs.push({ text: '\n' });
    }
    const pPr = child(p, 'pPr');
    const bullet = !!child(pPr, 'buChar') || !!child(pPr, 'buAutoNum') || (!!pPr?.attrs.lvl && !child(pPr, 'buNone'));
    return { runs, bullet };
  });
}

function xfrmOf(node: XmlNode) {
  const xfrm = findAll(node, 'xfrm')[0];
  const off = child(xfrm, 'off');
  const ext = child(xfrm, 'ext');
  if (!off || !ext) return undefined;
  return { x: Number(off.attrs.x) / EMU, y: Number(off.attrs.y) / EMU, w: Number(ext.attrs.cx) / EMU, h: Number(ext.attrs.cy) / EMU };
}

/** Placeholder positions from the slide's layout (titles often inherit them). */
function placeholderBoxes(zip: Zip, layoutPath: string | undefined) {
  const boxes: Record<string, { x: number; y: number; w: number; h: number }> = {};
  const layout = layoutPath ? xmlAt(zip, layoutPath) : undefined;
  if (!layout) return boxes;
  for (const sp of findAll(layout, 'sp')) {
    const ph = findAll(sp, 'ph')[0];
    const box = xfrmOf(sp);
    if (ph && box) boxes[`${ph.attrs.type ?? 'body'}:${ph.attrs.idx ?? ''}`] = box;
    if (ph && box) boxes[ph.attrs.type ?? 'body'] ??= box;
  }
  return boxes;
}

export function parsePptx(zip: Zip): Deck {
  const pres = xmlAt(zip, 'ppt/presentation.xml');
  if (!pres) throw new Error('This PowerPoint file has no slides inside.');
  const rels = relsOf(zip, 'ppt/presentation.xml');
  const size = findAll(pres, 'sldSz')[0];
  const width = size ? Number(size.attrs.cx) / EMU : 720;
  const height = size ? Number(size.attrs.cy) / EMU : 405;
  const slides: Slide[] = [];
  for (const id of findAll(pres, 'sldId')) {
    const path = rels[id.attrs['r:id']];
    const xml = path ? xmlAt(zip, path) : undefined;
    if (!xml || !path) continue;
    const srels = relsOf(zip, path);
    const layoutPath = Object.values(srels).find((t) => t.includes('slideLayouts/'));
    const layoutBoxes = placeholderBoxes(zip, layoutPath);
    const items: SlideItem[] = [];
    const bgColor = findAll(findAll(xml, 'bg')[0] ?? { name: '', attrs: {}, children: [] }, 'srgbClr')[0]?.attrs.val;
    for (const sp of findAll(xml, 'sp')) {
      const tx = child(sp, 'txBody');
      if (!tx) continue;
      const paragraphs = pptxParagraphs(tx).filter((p) => p.runs.length);
      if (!paragraphs.length) continue;
      const ph = findAll(sp, 'ph')[0];
      const phType = ph?.attrs.type ?? 'body';
      const box =
        xfrmOf(sp) ??
        (ph ? layoutBoxes[`${phType}:${ph.attrs.idx ?? ''}`] ?? layoutBoxes[phType] : undefined) ??
        (phType === 'title' || phType === 'ctrTitle'
          ? { x: width * 0.06, y: height * 0.05, w: width * 0.88, h: height * 0.18 }
          : { x: width * 0.06, y: height * 0.26, w: width * 0.88, h: height * 0.66 });
      const isTitle = phType === 'title' || phType === 'ctrTitle';
      items.push({
        type: 'text',
        ...box,
        paragraphs: paragraphs.map((p) => ({
          bullet: p.bullet || (!isTitle && !!ph && phType === 'body'),
          runs: p.runs.map((r) => ({ ...r, bold: r.bold ?? (isTitle || undefined), size: r.size ?? (isTitle ? 32 : 18) })),
        })),
      });
    }
    for (const pic of findAll(xml, 'pic')) {
      const blip = findAll(pic, 'blip')[0];
      const target = blip ? srels[blip.attrs['r:embed']] : undefined;
      const uri = target ? mediaUri(zip, target) : undefined;
      const box = xfrmOf(pic);
      if (uri && box) items.unshift({ type: 'image', ...box, uri });
    }
    slides.push({ items, background: bgColor ? `#${bgColor}` : undefined });
  }
  return { width, height, slides };
}

// ---------------------------------------------------------------------------
// OpenDocument (.odt / .ods / .odp)
// ---------------------------------------------------------------------------

function odfText(node: XmlNode): string {
  let s = '';
  for (const c of node.children) {
    if (typeof c === 'string') s += c;
    else if (c.name === 'text:s') s += ' '.repeat(Number(c.attrs['text:c'] ?? 1));
    else if (c.name === 'text:tab') s += '\t';
    else if (c.name === 'text:line-break') s += '\n';
    else s += odfText(c);
  }
  return s;
}

export function parseOdt(zip: Zip): Block[] {
  const content = xmlAt(zip, 'content.xml');
  if (!content) throw new Error('This file has no content inside.');
  const body = findAll(content, 'text')[0] ?? content;
  const blocks: Block[] = [];
  const walk = (node: XmlNode) => {
    for (const c of kids(node)) {
      if (c.name === 'text:h') blocks.push({ type: 'paragraph', heading: Number(c.attrs['text:outline-level'] ?? 1), runs: [{ text: odfText(c) }] });
      else if (c.name === 'text:p') {
        for (const img of findAll(c, 'image')) {
          const uri = mediaUri(zip, img.attrs['xlink:href'] ?? '');
          if (uri) blocks.push({ type: 'image', uri });
        }
        blocks.push({ type: 'paragraph', runs: [{ text: odfText(c) }] });
      } else if (c.name === 'text:list') {
        for (const p of findAll(c, 'p')) blocks.push({ type: 'paragraph', list: true, runs: [{ text: odfText(p) }] });
      } else if (c.name === 'table:table') blocks.push({ type: 'table', rows: odsRows(c) });
      else if (c.name === 'text:section' || c.name === 'office:text') walk(c);
    }
  };
  walk(body);
  return trimEmpty(blocks);
}

function odsRows(table: XmlNode): string[][] {
  const rows: string[][] = [];
  for (const row of findAll(table, 'table-row')) {
    const repeatRows = Math.min(Number(row.attrs['table:number-rows-repeated'] ?? 1), 50);
    const cells: string[] = [];
    for (const cell of kids(row).filter((k) => k.name === 'table:table-cell' || k.name === 'table:covered-table-cell')) {
      const repeat = Math.min(Number(cell.attrs['table:number-columns-repeated'] ?? 1), MAX_COLS);
      const text = kids(cell, 'p').map(odfText).join('\n');
      for (let k = 0; k < repeat && cells.length < MAX_COLS; k++) cells.push(text);
    }
    for (let k = 0; k < repeatRows && rows.length < MAX_ROWS; k++) rows.push(cells);
    if (rows.length >= MAX_ROWS) break;
  }
  return normalizeRows(rows);
}

export function parseOds(zip: Zip): Sheet[] {
  const content = xmlAt(zip, 'content.xml');
  if (!content) throw new Error('This file has no content inside.');
  return findAll(content, 'table')
    .filter((t) => t.name === 'table:table')
    .map((t, i) => {
      const rows = odsRows(t);
      return { name: t.attrs['table:name'] ?? `Sheet ${i + 1}`, rows, truncated: rows.length >= MAX_ROWS };
    });
}

/** Presentation slides as simple text slides (positions in OpenDocument use many units). */
export function parseOdp(zip: Zip): Deck {
  const content = xmlAt(zip, 'content.xml');
  if (!content) throw new Error('This file has no content inside.');
  const width = 720;
  const height = 405;
  const slides: Slide[] = findAll(content, 'page')
    .filter((p) => p.name === 'draw:page')
    .map((page) => {
      const frames = findAll(page, 'frame');
      const items: SlideItem[] = [];
      let y = height * 0.06;
      frames.forEach((f, i) => {
        const paragraphs = findAll(f, 'p')
          .map((p) => ({ runs: [{ text: odfText(p), bold: i === 0 || undefined, size: i === 0 ? 30 : 18 }], bullet: i > 0 }))
          .filter((p) => p.runs[0].text.trim());
        if (!paragraphs.length) return;
        const h = i === 0 ? height * 0.18 : height * 0.7;
        items.push({ type: 'text', x: width * 0.06, y, w: width * 0.88, h, paragraphs });
        y += h + 8;
      });
      return { items };
    });
  return { width, height, slides };
}

// ---------------------------------------------------------------------------
// Text, CSV, RTF
// ---------------------------------------------------------------------------

export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    let s = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) s += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8));
    return s;
  }
  const start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  return strFromU8(bytes.subarray(start));
}

/** RFC 4180 CSV (quotes, doubled quotes, newlines in quotes); the delimiter is guessed. */
export function parseCsv(text: string): string[][] {
  const firstLine = text.slice(0, text.indexOf('\n') < 0 ? text.length : text.indexOf('\n'));
  const delim = [',', ';', '\t', '|'].reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      if (rows.length >= MAX_ROWS) break;
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return normalizeRows(rows.map((r) => r.slice(0, MAX_COLS)));
}

/** Plain text from RTF: drops control words and groups like fonts, colours and pictures. */
export function rtfToText(rtf: string): string {
  let out = '';
  const skipStack: boolean[] = [];
  let skip = false;
  let i = 0;
  const SKIP = /^(fonttbl|colortbl|stylesheet|info|pict|object|header|footer|themedata|colorschememapping|datastore|latentstyles|listtable|listoverridetable|rsidtbl|generator|xmlnstbl|mmathPr)$/;
  while (i < rtf.length) {
    const ch = rtf[i];
    if (ch === '{') {
      skipStack.push(skip);
      i++;
      if (rtf.startsWith('\\*', i)) skip = true;
    } else if (ch === '}') {
      skip = skipStack.pop() ?? false;
      i++;
    } else if (ch === '\\') {
      const m = /^\\([a-z]+)(-?\d+)? ?|^\\'([0-9a-f]{2})|^\\(.)/i.exec(rtf.slice(i, i + 40));
      if (!m) {
        i++;
        continue;
      }
      i += m[0].length;
      if (skip) continue;
      if (m[1]) {
        const word = m[1];
        if (SKIP.test(word)) skip = true;
        else if (word === 'par' || word === 'line') out += '\n';
        else if (word === 'tab') out += '\t';
        else if (word === 'u' && m[2]) {
          out += String.fromCharCode((Number(m[2]) + 65536) % 65536);
          if (rtf[i] === '?') i++;
        }
      } else if (m[3]) out += String.fromCharCode(parseInt(m[3], 16));
      else if (m[4] && '\\{}'.includes(m[4])) out += m[4];
    } else {
      if (!skip && ch !== '\r' && ch !== '\n') out += ch;
      i++;
    }
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/** Builds the preview for a document kind (not PDFs or pictures, which have their own viewers). */
export function buildPreview(kind: FileKind, bytes: Uint8Array): Preview {
  switch (kind) {
    case 'docx':
      return { kind: 'document', blocks: parseDocx(unzipSync(bytes)) };
    case 'odt':
      return { kind: 'document', blocks: parseOdt(unzipSync(bytes)) };
    case 'xlsx':
      return { kind: 'sheets', sheets: parseXlsx(unzipSync(bytes)) };
    case 'ods':
      return { kind: 'sheets', sheets: parseOds(unzipSync(bytes)) };
    case 'pptx':
      return { kind: 'slides', deck: parsePptx(unzipSync(bytes)) };
    case 'odp':
      return { kind: 'slides', deck: parseOdp(unzipSync(bytes)) };
    case 'csv':
      return { kind: 'sheets', sheets: [{ name: 'Sheet 1', rows: parseCsv(decodeText(bytes)), truncated: false }] };
    case 'rtf':
      return { kind: 'text', text: rtfToText(decodeText(bytes)) };
    case 'text':
      return { kind: 'text', text: decodeText(bytes.length > 2_000_000 ? bytes.subarray(0, 2_000_000) : bytes) };
    default:
      throw new Error('There is no preview for this kind of file.');
  }
}
