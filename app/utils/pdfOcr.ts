/**
 * Searchable PDF from any PDF: every page keeps its original content (nothing is re-encoded)
 * and gets an invisible text layer where on-device OCR (ML Kit) found the words, so the PDF
 * can be searched and its text selected and copied.
 *
 * The OCR source per page:
 *   - a scanned page (one large JPEG image) is read from the original image at full
 *     resolution, and the words are placed through the image's own transform;
 *   - any other page is rendered by the system PDF renderer (about 1 pixel per point, so
 *     small print on such pages reads less reliably).
 * Pages that already have real text are left as they are.
 */
import TextRecognition from '@react-native-ml-kit/text-recognition';
import { Directory, File, Paths } from 'expo-file-system';
import {
  beginText,
  decodePDFRawStream,
  endText,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFFont,
  PDFName,
  PDFNumber,
  PDFPage,
  PDFRawStream,
  PDFRef,
  PDFStream,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSqueeze,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  StandardFonts,
  TextRenderingMode,
} from 'pdf-lib';

import { OCR_LANGUAGES, type OcrLanguage } from './ocr';
import { decryptPdfBytes, readSecurity } from './pdfUnlock';
import { renderPage } from './pdfRender';

/**
 * Languages a searchable PDF can hold: ML Kit reads them on the device and the built-in PDF
 * font can encode them (Latin script). Hindi, Urdu and Arabic need an embedded Unicode font.
 */
export const SEARCHABLE_PDF_LANGUAGES: OcrLanguage[] = OCR_LANGUAGES.filter(
  (l) => l.engine === 'device' && l.script && (l.code === 'en' || l.code === 'latin'),
);

/** Image pixel (top-left origin) → page point: X = a·px + c·py + e, Y = b·px + d·py + f. */
type Affine = { a: number; b: number; c: number; d: number; e: number; f: number };

type Word = { text: string; left: number; top: number; width: number; height: number };

// ---------------------------------------------------------------- content stream reading

function pageContentBytes(page: PDFPage): Uint8Array {
  const node = page.node;
  const contents = node.Contents();
  const streams: PDFStream[] = [];
  if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) {
      const s = contents.lookup(i);
      if (s instanceof PDFStream) streams.push(s);
    }
  } else if (contents instanceof PDFStream) streams.push(contents);
  const parts: Uint8Array[] = [];
  for (const s of streams) {
    try {
      parts.push(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents());
    } catch {
      // A filter pdf-lib can't decode: treat as unknown content.
    }
    parts.push(Uint8Array.of(10));
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

type Placement = { name: string; m: number[] };

/**
 * A light scan of the page's drawing operators: where each image XObject is drawn (its
 * transformation matrix) and how many text-showing operators there are.
 */
function scanContent(bytes: Uint8Array): { draws: Placement[]; textOps: number } {
  const draws: Placement[] = [];
  let textOps = 0;
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [];
  const operands: (number | string)[] = [];
  const n = bytes.length;
  let i = 0;
  const isWs = (c: number) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
  const isDelim = (c: number) => '()<>[]{}/%'.includes(String.fromCharCode(c));
  while (i < n) {
    const c = bytes[i];
    if (isWs(c)) {
      i++;
      continue;
    }
    if (c === 0x25) {
      while (i < n && bytes[i] !== 10 && bytes[i] !== 13) i++;
      continue;
    }
    if (c === 0x28) {
      // literal string
      let depth = 1;
      i++;
      while (i < n && depth > 0) {
        if (bytes[i] === 0x5c) i += 2;
        else {
          if (bytes[i] === 0x28) depth++;
          else if (bytes[i] === 0x29) depth--;
          i++;
        }
      }
      operands.push('(str)');
      continue;
    }
    if (c === 0x3c) {
      if (bytes[i + 1] === 0x3c) {
        i += 2;
        operands.push('<<');
      } else {
        while (i < n && bytes[i] !== 0x3e) i++;
        i++;
        operands.push('<hex>');
      }
      continue;
    }
    if (c === 0x3e || c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d) {
      i += c === 0x3e && bytes[i + 1] === 0x3e ? 2 : 1;
      continue;
    }
    let j = i + 1;
    if (c === 0x2f) {
      while (j < n && !isWs(bytes[j]) && !isDelim(bytes[j])) j++;
      operands.push(String.fromCharCode(...bytes.subarray(i, j)));
      i = j;
      continue;
    }
    while (j < n && !isWs(bytes[j]) && !isDelim(bytes[j])) j++;
    const tok = String.fromCharCode(...bytes.subarray(i, Math.min(j, i + 64)));
    i = j;
    const num = Number(tok);
    if (tok !== '' && !Number.isNaN(num) && /^[+-]?[\d.]/.test(tok)) {
      operands.push(num);
      continue;
    }
    switch (tok) {
      case 'q':
        stack.push(ctm);
        break;
      case 'Q':
        ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
        break;
      case 'cm': {
        const m = operands.slice(-6) as number[];
        if (m.length === 6 && m.every((x) => typeof x === 'number')) {
          const [a, b, cc, d, e, f] = m;
          const [A, B, C, D, E, F] = ctm;
          ctm = [a * A + b * C, a * B + b * D, cc * A + d * C, cc * B + d * D, e * A + f * C + E, e * B + f * D + F];
        }
        break;
      }
      case 'Do': {
        const name = operands[operands.length - 1];
        if (typeof name === 'string' && name.startsWith('/')) draws.push({ name: name.slice(1), m: ctm });
        break;
      }
      case 'Tj':
      case 'TJ':
      case "'":
      case '"':
        textOps++;
        break;
      case 'ID': {
        // Inline image data: skip to "EI".
        while (i < n - 2 && !(isWs(bytes[i]) && bytes[i + 1] === 0x45 && bytes[i + 2] === 0x49)) i++;
        i += 3;
        break;
      }
    }
    operands.length = 0;
  }
  return { draws, textOps };
}

type ScanImage = { jpeg: Uint8Array; map: Affine };

/** The page's main JPEG image (covering most of the page) and where it is drawn, or null. */
function mainScanImage(page: PDFPage, draws: Placement[]): ScanImage | null {
  const xobjects = page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
  if (!xobjects) return null;
  const { width: pw, height: ph } = page.getSize();
  let best: { image: PDFRawStream; m: number[]; area: number } | null = null;
  for (const draw of draws) {
    const value = xobjects.get(PDFName.of(draw.name));
    const obj = value instanceof PDFRef ? page.doc.context.lookup(value) : value;
    if (!(obj instanceof PDFRawStream) || obj.dict.lookup(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
    const [a, b, c, d] = draw.m;
    const area = Math.abs(a * d - b * c);
    if (!best || area > best.area) best = { image: obj, m: draw.m, area };
  }
  if (!best || best.area < pw * ph * 0.4) return null;

  const dict = best.image.dict;
  const filter = dict.lookup(PDFName.of('Filter'));
  const isJpeg =
    filter === PDFName.of('DCTDecode') ||
    (filter instanceof PDFArray && filter.size() === 1 && filter.lookup(0) === PDFName.of('DCTDecode'));
  const colorSpace = dict.lookup(PDFName.of('ColorSpace'));
  const plain = colorSpace === PDFName.of('DeviceRGB') || colorSpace === PDFName.of('DeviceGray');
  const w = dict.lookupMaybe(PDFName.of('Width'), PDFNumber)?.asNumber() ?? 0;
  const h = dict.lookupMaybe(PDFName.of('Height'), PDFNumber)?.asNumber() ?? 0;
  if (!isJpeg || !plain || !w || !h) return null;

  // Image space: unit square, (0,0) bottom-left. Pixel (px, py) → (px/w, 1 - py/h).
  const [A, B, C, D, E, F] = best.m;
  return {
    jpeg: best.image.contents,
    map: { a: A / w, b: B / w, c: -C / h, d: -D / h, e: C + E, f: D + F },
  };
}

/** Rendered page image (rotated crop box, top-left origin) → unrotated page space. */
function renderMap(page: PDFPage, imgW: number, imgH: number): Affine {
  const box = page.getCropBox();
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  const shownW = rot % 180 === 0 ? box.width : box.height;
  const k = shownW / imgW;
  const { x: x0, y: y0, width: W, height: H } = box;
  void imgH;
  if (rot === 90) return { a: 0, b: k, c: k, d: 0, e: x0, f: y0 };
  if (rot === 180) return { a: -k, b: 0, c: 0, d: k, e: x0 + W, f: y0 };
  if (rot === 270) return { a: 0, b: -k, c: -k, d: 0, e: x0 + W, f: y0 + H };
  return { a: k, b: 0, c: 0, d: -k, e: x0, f: y0 + H };
}

// ---------------------------------------------------------------- text layer

function encodable(text: string, font: PDFFont) {
  let out = '';
  for (const ch of text) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      // outside WinAnsi: skipped, the rest of the word stays searchable
    }
  }
  return out;
}

function addWords(page: PDFPage, font: PDFFont, words: Word[], map: Affine): number {
  const fontKey = page.node.newFontDictionary(font.name, font.ref);
  const ops = [pushGraphicsState()];
  const sx = Math.hypot(map.a, map.b); // points per pixel along the image's x axis
  const sy = Math.hypot(map.c, map.d);
  if (!sx || !sy) return 0;
  const ux = map.a / sx;
  const uy = map.b / sx;
  // "Up" on the image is -y in pixels.
  const vx = -map.c / sy;
  const vy = -map.d / sy;
  let count = 0;
  for (const word of words) {
    const text = encodable(word.text, font);
    if (!text) continue;
    const size = Math.max(1, word.height * sy);
    const natural = font.widthOfTextAtSize(text, size);
    if (natural <= 0) continue;
    const squeeze = Math.max(10, Math.min(500, ((word.width * sx) / natural) * 100));
    const px = word.left;
    const py = word.top + word.height;
    const X = map.a * px + map.c * py + map.e + vx * size * 0.2;
    const Y = map.b * px + map.d * py + map.f + vy * size * 0.2;
    ops.push(
      beginText(),
      setFontAndSize(fontKey, size),
      setTextRenderingMode(TextRenderingMode.Invisible),
      setCharacterSqueeze(squeeze),
      setTextMatrix(ux, uy, vx, vy, X, Y),
      showText(font.encodeText(text)),
      endText(),
    );
    count++;
  }
  ops.push(popGraphicsState());
  if (count) page.pushOperators(...ops);
  return count;
}

async function recognize(uri: string, language: OcrLanguage): Promise<Word[]> {
  const result = await TextRecognition.recognize(uri, language.script!);
  const words: Word[] = [];
  for (const block of result.blocks) {
    for (const line of block.lines) {
      for (const el of line.elements) {
        if (el.frame && el.text.trim()) words.push({ text: el.text, ...el.frame });
      }
    }
  }
  return words;
}

// ---------------------------------------------------------------- public API

export type SearchableResult = {
  uri: string;
  name: string;
  size: number;
  pages: number;
  /** Pages that got a text layer. */
  ocrPages: number;
  /** Pages that already had text and were left alone. */
  textPages: number;
  words: number;
};

function outDir() {
  const dir = new Directory(Paths.cache, 'searchable');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

/**
 * Adds an invisible OCR text layer to every scanned page of the PDF at `uri`.
 * `cancel.current` = true stops after the current page (throws Error('cancelled')).
 */
export async function makeSearchablePdf(
  uri: string,
  language: OcrLanguage,
  options: {
    name?: string;
    onProgress?: (done: number, total: number) => void;
    cancel?: { current: boolean };
  } = {},
): Promise<SearchableResult> {
  if (language.engine !== 'device' || !language.script) {
    throw new Error(`${language.label} can't be used for a searchable PDF on this phone.`);
  }
  let bytes: Uint8Array = await new File(uri).bytes();
  let sourceUri = uri;
  // Owner-only restricted PDFs (no open password) are decrypted first; locked ones are refused.
  const security = (() => {
    try {
      return readSecurity(bytes);
    } catch {
      return null;
    }
  })();
  if (security) {
    if (security.needsPassword) {
      throw new Error('This PDF is password-protected. Remove the password first (PDF tools → Unlock PDF).');
    }
    bytes = (await decryptPdfBytes(bytes, '')).bytes;
    const plain = new File(outDir(), `source-${Date.now()}.pdf`);
    plain.create();
    plain.write(bytes);
    sourceUri = plain.uri;
  }

  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch {
    throw new Error("This PDF couldn't be read. It may be damaged or password-protected.");
  }
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const total = pages.length;
  let ocrPages = 0;
  let textPages = 0;
  let words = 0;

  for (let i = 0; i < total; i++) {
    if (options.cancel?.current) throw new Error('cancelled');
    const page = pages[i];
    const scan = scanContent(pageContentBytes(page));
    // A few text operators are often a stamp ("Scanned with…"); many mean real text.
    if (scan.textOps >= 15) {
      textPages++;
      options.onProgress?.(i + 1, total);
      continue;
    }

    let found: Word[] = [];
    let map: Affine | null = null;
    const image = mainScanImage(page, scan.draws);
    if (image) {
      const jpg = new File(outDir(), `ocr-${Date.now()}-${i}.jpg`);
      jpg.create();
      jpg.write(image.jpeg);
      try {
        found = await recognize(jpg.uri, language);
        map = image.map;
      } catch {
        found = [];
      } finally {
        try {
          jpg.delete();
        } catch {
          // cache: cleared later anyway
        }
      }
    }
    if (!map) {
      const rendered = await renderPage(sourceUri, i, 4000, 95);
      found = await recognize(rendered.uri, language);
      map = renderMap(page, rendered.width, rendered.height);
    }
    if (options.cancel?.current) throw new Error('cancelled');

    if (found.length) {
      // Keep the original drawing state away from the text layer.
      const ctx = doc.context;
      const start = ctx.register(ctx.contentStream([pushGraphicsState()]));
      const end = ctx.register(ctx.contentStream([popGraphicsState()]));
      page.node.wrapContentStreams(start, end);
      const added = addWords(page, font, found, map);
      if (added) {
        ocrPages++;
        words += added;
      }
    }
    options.onProgress?.(i + 1, total);
  }

  if (ocrPages === 0 && textPages === total) {
    throw new Error('Every page of this PDF already has selectable text. It is searchable as it is.');
  }
  const out = await doc.save();
  const stem = (options.name ?? 'Document').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Document';
  const outName = `${stem} (searchable).pdf`;
  const file = new File(outDir(), outName);
  if (file.exists) file.delete();
  file.create();
  file.write(out);
  return { uri: file.uri, name: outName, size: out.length, pages: total, ocrPages, textPages, words };
}
