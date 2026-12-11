import { useEffect, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Panel, useTask } from '../../lib/ui';
import { PAGE_SIZES, PDFDocument, loadPdfJs, pdfjs } from '../../lib/pdf';
import { formatSize } from '../../lib/store';
import { openTool } from '../../lib/router';
import { FileBar, PdfInput, StartAgain, closeDoc, pdfVersion, rangesText, type LoadedPdf } from './common';
import './docs.css';

type SizeGroup = { pages: number[]; w: number; h: number };
type Details = {
  pages: number;
  sizes: SizeGroup[];
  info: Record<string, unknown>;
  version: string | null;
  encrypted: boolean | null;
  needsPassword: boolean;
};

const mm = (pt: number) => (pt / 72) * 25.4;
const inch = (pt: number) => pt / 72;

export function sizeName(w: number, h: number): string | null {
  const tol = 3;
  for (const [name, [a, b]] of Object.entries(PAGE_SIZES)) {
    if (Math.abs(w - a) < tol && Math.abs(h - b) < tol) return `${name} portrait`;
    if (Math.abs(w - b) < tol && Math.abs(h - a) < tol) return `${name} landscape`;
  }
  return null;
}

function pdfDate(v: unknown): string | null {
  if (typeof v !== 'string' || !v) return null;
  const d = pdfjs.PDFDateString.toDateObject(v);
  return d ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : v;
}

function str(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === 'string') return v.trim() || null;
  if (typeof v === 'object' && 'name' in (v as object)) return String((v as { name: unknown }).name);
  return String(v);
}

export default function PdfDetails({ tool: _tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const [d, setD] = useState<Details | null>(null);
  const task = useTask();

  useEffect(() => {
    if (!file) return;
    setD(null);
    void task.run(async () => {
      const doc = await loadPdfJs(file.blob, file.password);
      try {
        const sizes: SizeGroup[] = [];
        for (let n = 1; n <= doc.numPages; n++) {
          const page = await doc.getPage(n);
          const vp = page.getViewport({ scale: 1 });
          const w = Math.round(vp.width * 100) / 100;
          const h = Math.round(vp.height * 100) / 100;
          const last = sizes[sizes.length - 1];
          if (last && Math.abs(last.w - w) < 0.5 && Math.abs(last.h - h) < 0.5) last.pages.push(n);
          else sizes.push({ pages: [n], w, h });
          if (n % 25 === 0) task.setProgress(n / doc.numPages);
        }
        const meta = await doc.getMetadata();
        let encrypted: boolean | null = null;
        try {
          const raw = await PDFDocument.load(new Uint8Array(await file.blob.arrayBuffer()), {
            ignoreEncryption: true,
            updateMetadata: false,
          });
          encrypted = raw.isEncrypted;
        } catch {
          encrypted = file.password !== undefined ? true : null;
        }
        setD({
          pages: doc.numPages,
          sizes,
          info: meta.info as Record<string, unknown>,
          version: (await pdfVersion(file.blob)) ?? str((meta.info as Record<string, unknown>).PDFFormatVersion),
          encrypted,
          needsPassword: file.password !== undefined,
        });
      } finally {
        closeDoc(doc);
      }
    }, 'Reading details…');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const reset = () => {
    setFile(null);
    setD(null);
    task.setError(null);
  };

  if (!file) return <PdfInput onReady={setFile} />;

  const info = d?.info ?? {};
  const rows: [string, string | null][] = d
    ? [
        ['Title', str(info.Title)],
        ['Author', str(info.Author)],
        ['Subject', str(info.Subject)],
        ['Keywords', str(info.Keywords)],
        ['Creator', str(info.Creator)],
        ['Producer', str(info.Producer)],
        ['Created', pdfDate(info.CreationDate)],
        ['Modified', pdfDate(info.ModDate)],
      ]
    : [];

  return (
    <div className="pdf-stack">
      <FileBar file={file} onChange={reset} />
      <Busy task={task} />
      {d ? (
        <>
          <Panel title="File">
            <dl className="pdf-sizes">
              <dt>Pages</dt>
              <dd>{d.pages}</dd>
              <dt>File size</dt>
              <dd>
                {formatSize(file.blob.size)} ({file.blob.size.toLocaleString()} bytes)
              </dd>
              <dt>PDF version</dt>
              <dd>{d.version ?? 'Unknown'}</dd>
              <dt>Encrypted</dt>
              <dd>
                {d.encrypted == null
                  ? 'Unknown'
                  : d.encrypted
                    ? d.needsPassword
                      ? 'Yes, needs a password to open'
                      : 'Yes, with limits on printing or copying'
                    : 'No'}
              </dd>
              <dt>Fast web view</dt>
              <dd>{info.IsLinearized ? 'Yes' : 'No'}</dd>
              <dt>Has forms</dt>
              <dd>{info.IsAcroFormPresent ? 'Yes' : 'No'}</dd>
            </dl>
          </Panel>
          <Panel title="Document info">
            <dl className="pdf-sizes">
              {rows.map(([k, v]) => (
                <FragmentRow key={k} k={k} v={v} />
              ))}
            </dl>
          </Panel>
          <Panel title={d.sizes.length === 1 ? 'Page size' : 'Page sizes'}>
            <ul className="pdf-sizes-list">
              {d.sizes.map((g, i) => {
                const name = sizeName(g.w, g.h);
                return (
                  <li key={i}>
                    <span>
                      {d.sizes.length === 1 ? 'All pages' : g.pages.length === 1 ? `Page ${g.pages[0]}` : `Pages ${rangesText(g.pages)}`}
                    </span>
                    <span>
                      {name ? <b>{name} · </b> : null}
                      {mm(g.w).toFixed(0)} × {mm(g.h).toFixed(0)} mm · {inch(g.w).toFixed(2)} × {inch(g.h).toFixed(2)} in
                    </span>
                  </li>
                );
              })}
            </ul>
          </Panel>
          {file.id ? (
            <div className="pdf-row">
              <Button kind="ghost" icon="edit_note" onClick={() => openTool('editInfo', [file.id!])}>
                Edit info
              </Button>
              <Button kind="ghost" icon="chrome_reader_mode" onClick={() => openTool('openPdf', [file.id!])}>
                Open
              </Button>
            </div>
          ) : null}
          <StartAgain onClick={reset} />
        </>
      ) : null}
    </div>
  );
}

function FragmentRow({ k, v }: { k: string; v: string | null }) {
  return (
    <>
      <dt>{k}</dt>
      <dd className={v ? '' : 'muted'}>{v ?? 'Not set'}</dd>
    </>
  );
}
