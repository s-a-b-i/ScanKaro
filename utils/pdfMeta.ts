/**
 * PDF properties: document info (title, author, dates…), page count and sizes, PDF version,
 * file size and security. Encrypted PDFs never fail: their security settings are read from
 * the raw /Encrypt dictionary; the document info is read too when the PDF opens without a
 * password (owner-only restrictions) or the password is given.
 */
import { File } from 'expo-file-system';
import { PDFBool, PDFDict, PDFDocument, PDFName } from 'pdf-lib';

import {
  currentTrailer,
  decryptPdfBytes,
  describePermissions,
  dictGet,
  objectIndex,
  parseRawPdf,
  readSecurity,
  resolve,
  type SecurityInfo,
} from './pdfUnlock';

export type PageSizeGroup = { label: string; count: number };

export type PdfMeta = {
  fileName: string;
  fileSize: number;
  version: string;
  pages: number | null;
  pageSizes: PageSizeGroup[];
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  created: Date | null;
  modified: Date | null;
  encrypted: boolean;
  security: SecurityInfo | null;
  /** The PDF asks for a password to open. */
  needsPassword: boolean;
  /** Document info could not be read (locked and no / wrong password). */
  infoLocked: boolean;
  /** Not a password: a certificate or rights-management system. */
  otherSecurity: string | null;
  permissions: { label: string; allowed: boolean }[];
  tagged: boolean;
  hasForm: boolean;
  fastWebView: boolean;
};

const PAPER: { name: string; w: number; h: number }[] = [
  { name: 'A3', w: 297, h: 420 },
  { name: 'A4', w: 210, h: 297 },
  { name: 'A5', w: 148, h: 210 },
  { name: 'A6', w: 105, h: 148 },
  { name: 'B5', w: 176, h: 250 },
  { name: 'Letter', w: 215.9, h: 279.4 },
  { name: 'Legal', w: 215.9, h: 355.6 },
  { name: 'Tabloid', w: 279.4, h: 431.8 },
];

/** "A4 portrait (210 × 297 mm)" for a page of `w` × `h` points. */
export function pageSizeLabel(w: number, h: number): string {
  const mw = (w * 25.4) / 72;
  const mh = (h * 25.4) / 72;
  const short = Math.min(mw, mh);
  const long = Math.max(mw, mh);
  const paper = PAPER.find((p) => Math.abs(p.w - short) < 2.5 && Math.abs(p.h - long) < 2.5);
  const mm = `${Math.round(mw)} × ${Math.round(mh)} mm`;
  if (!paper) return mm;
  const orient = Math.abs(mw - mh) < 1 ? '' : mw > mh ? ' landscape' : ' portrait';
  return `${paper.name}${orient} (${mm})`;
}

function safeDate(get: () => Date | undefined): Date | null {
  try {
    const d = get();
    return d && !Number.isNaN(d.getTime()) ? d : null;
  } catch {
    return null;
  }
}

/** Page count from the page tree's /Count, read straight from the raw file. */
function rawPageCount(bytes: Uint8Array): number | null {
  try {
    const raw = parseRawPdf(bytes);
    const index = objectIndex(raw);
    const root = resolve(raw, currentTrailer(raw).get('Root'), index);
    const pages = resolve(raw, dictGet(root, 'Pages'), index);
    const count = dictGet(pages, 'Count');
    return count?.k === 'num' ? Number(count.v) : null;
  } catch {
    return null;
  }
}

/** Reads everything about the PDF at `uri`. `password` unlocks the document info of a locked PDF. */
export async function readPdfMeta(uri: string, name: string, password?: string): Promise<PdfMeta> {
  const bytes = await new File(uri).bytes();
  const head = String.fromCharCode(...bytes.subarray(0, Math.min(1024, bytes.length)));
  const versionMatch = /%PDF-(\d\.\d)/.exec(head);
  if (!versionMatch) throw new Error("This file isn't a PDF.");

  const meta: PdfMeta = {
    fileName: name,
    fileSize: bytes.length,
    version: versionMatch[1],
    pages: null,
    pageSizes: [],
    title: '',
    author: '',
    subject: '',
    keywords: '',
    creator: '',
    producer: '',
    created: null,
    modified: null,
    encrypted: false,
    security: null,
    needsPassword: false,
    infoLocked: false,
    otherSecurity: null,
    permissions: [],
    tagged: false,
    hasForm: false,
    fastWebView: head.includes('/Linearized'),
  };

  let docBytes: Uint8Array | null = bytes;
  try {
    const sec = readSecurity(bytes);
    if (sec) {
      meta.encrypted = true;
      meta.security = sec.security;
      meta.needsPassword = sec.needsPassword;
      meta.permissions = describePermissions(sec.security.permissions, sec.security.revision);
      if (!sec.needsPassword || password) {
        try {
          docBytes = (await decryptPdfBytes(bytes, password ?? '')).bytes;
        } catch (e) {
          if (password) throw e;
          docBytes = null;
        }
      } else {
        docBytes = null;
      }
    }
  } catch (e) {
    if (e instanceof Error && /certificate|rights-management/.test(e.message)) {
      meta.encrypted = true;
      meta.otherSecurity = 'Certificate or rights-management protection';
      docBytes = null;
    } else if (password && e instanceof Error) {
      throw e;
    }
  }

  if (!docBytes) {
    meta.infoLocked = true;
    meta.pages = rawPageCount(bytes);
    return meta;
  }

  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(docBytes, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    if (meta.encrypted) {
      meta.infoLocked = true;
      meta.pages = rawPageCount(bytes);
      return meta;
    }
    throw new Error("This PDF couldn't be read. It may be damaged.");
  }

  const text = (get: () => string | undefined) => {
    try {
      return (get() ?? '').trim();
    } catch {
      return '';
    }
  };
  meta.title = text(() => doc.getTitle());
  meta.author = text(() => doc.getAuthor());
  meta.subject = text(() => doc.getSubject());
  meta.keywords = text(() => doc.getKeywords());
  meta.creator = text(() => doc.getCreator());
  meta.producer = text(() => doc.getProducer());
  meta.created = safeDate(() => doc.getCreationDate());
  meta.modified = safeDate(() => doc.getModificationDate());

  // The catalog's /Version overrides the header when it is newer.
  const catalogVersion = doc.catalog.lookupMaybe(PDFName.of('Version'), PDFName);
  if (catalogVersion) {
    const v = catalogVersion.decodeText();
    if (/^\d\.\d$/.test(v) && Number(v) > Number(meta.version)) meta.version = v;
  }
  const markInfo = doc.catalog.lookupMaybe(PDFName.of('MarkInfo'), PDFDict);
  meta.tagged = markInfo?.lookupMaybe(PDFName.of('Marked'), PDFBool)?.asBoolean() ?? false;
  const form = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  meta.hasForm = !!form && (form.lookup(PDFName.of('Fields')) as { size?: () => number } | undefined)?.size?.() !== 0;

  const pages = doc.getPages();
  meta.pages = pages.length;
  const groups = new Map<string, number>();
  for (const page of pages) {
    const { width, height } = page.getSize();
    const turned = page.getRotation().angle % 180 !== 0;
    const label = turned ? pageSizeLabel(height, width) : pageSizeLabel(width, height);
    groups.set(label, (groups.get(label) ?? 0) + 1);
  }
  meta.pageSizes = [...groups].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
  return meta;
}
