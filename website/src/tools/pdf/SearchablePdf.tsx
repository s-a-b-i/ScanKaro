import { useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import {
  PDFHexString,
  PDFName,
  TextRenderingMode,
  beginText,
  endText,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSqueeze,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  type PDFDocument,
  type PDFOperator,
  type PDFPage,
} from '@cantoo/pdf-lib';
import type { Worker as TessWorker, Line as TessLine } from 'tesseract.js';
import { Busy, Button, Field, Note, Panel, Result, useTask, type PickedFile } from '../../lib/ui';
import { loadPdfJs } from '../../lib/pdf';
import { baseName } from '../../lib/download';
import { FileBar, PdfInput, StartAgain, breathe, closeDoc, openLib, saveLib, type LoadedPdf } from './common';
import './docs.css';

const LANGS = [
  { value: 'eng', label: 'English' },
  { value: 'spa', label: 'Spanish' },
  { value: 'fra', label: 'French' },
  { value: 'deu', label: 'German' },
  { value: 'hin', label: 'Hindi' },
  { value: 'urd', label: 'Urdu' },
  { value: 'ara', label: 'Arabic' },
];

type Word = { text: string; x: number; y: number; w: number; size: number };

/**
 * Invisible text layer. Uses a tiny font (Helvetica base, never drawn) whose ToUnicode map
 * points each byte code at the real character, so any script (Hindi, Urdu, Arabic too) can be
 * selected, copied and searched without embedding a font file. Text render mode 3 = invisible.
 */
function addTextLayer(doc: PDFDocument, page: PDFPage, words: Word[], angle: number) {
  if (!words.length) return;
  const ctx = doc.context;
  // Map characters to (font, byte code). 254 codes per font.
  const fonts: string[][] = [];
  const where = new Map<string, [number, number]>();
  const codeOf = (ch: string): [number, number] => {
    let w = where.get(ch);
    if (!w) {
      let f = fonts[fonts.length - 1];
      if (!f || f.length >= 254) {
        f = [];
        fonts.push(f);
      }
      f.push(ch);
      w = [fonts.length - 1, f.length];
      where.set(ch, w);
    }
    return w;
  };
  const runs = words.map((wd) => {
    // Right-to-left words (Urdu, Arabic) go in visual order, so text extraction reads them back correctly.
    const rtl = /[֐-ࣿיִ-﷿ﹰ-﻿]/.test(wd.text);
    const chars = rtl ? Array.from(wd.text).reverse() : Array.from(`${wd.text} `);
    return { wd, codes: chars.map(codeOf), n: rtl ? chars.length : chars.length - 1 };
  });

  const names: PDFName[] = fonts.map((chars, i) => {
    const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
    const u16 = (s: string) =>
      Array.from(s)
        .map((c) => {
          const cp = c.codePointAt(0)!;
          if (cp < 0x10000) return cp.toString(16).toUpperCase().padStart(4, '0');
          const v = cp - 0x10000;
          return ((0xd800 + (v >> 10)).toString(16) + (0xdc00 + (v & 0x3ff)).toString(16)).toUpperCase();
        })
        .join('');
    const entries = chars.map((c, j) => `<${hex(j + 1)}> <${u16(c)}>`);
    const blocks: string[] = [];
    for (let k = 0; k < entries.length; k += 100) {
      const part = entries.slice(k, k + 100);
      blocks.push(`${part.length} beginbfchar\n${part.join('\n')}\nendbfchar`);
    }
    const cmap = [
      '/CIDInit /ProcSet findresource begin',
      '12 dict begin',
      'begincmap',
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
      `/CMapName /OCR-UCS-${i} def`,
      '/CMapType 2 def',
      '1 begincodespacerange',
      '<00> <FF>',
      'endcodespacerange',
      ...blocks,
      'endcmap',
      'CMapName currentdict /CMap defineresource pop',
      'end',
      'end',
    ].join('\n');
    const cmapRef = ctx.register(ctx.flateStream(cmap));
    const fontRef = ctx.register(
      ctx.obj({
        Type: 'Font',
        Subtype: 'Type1',
        BaseFont: 'Helvetica',
        FirstChar: 1,
        LastChar: 255,
        Widths: new Array(255).fill(500),
        ToUnicode: cmapRef,
      }),
    );
    return page.node.newFontDictionary(`OCR${i}`, fontRef);
  });

  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const ops: PDFOperator[] = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible)];
  for (const { wd, codes, n } of runs) {
    const size = Math.max(1, wd.size);
    const squeeze = Math.max(1, Math.min(1000, (100 * wd.w) / (0.5 * size * Math.max(1, n))));
    ops.push(setCharacterSqueeze(squeeze), setTextMatrix(cos, sin, -sin, cos, wd.x, wd.y));
    // A word may span fonts when a page has many different characters.
    let i = 0;
    while (i < codes.length) {
      const f = codes[i][0];
      let hex = '';
      while (i < codes.length && codes[i][0] === f) {
        hex += codes[i][1].toString(16).padStart(2, '0');
        i++;
      }
      ops.push(setFontAndSize(names[f], size), showText(PDFHexString.of(hex)));
    }
  }
  ops.push(endText(), popGraphicsState());
  page.pushOperators(...ops);
}

export default function SearchablePdf({ tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const [lang, setLang] = useState('eng');
  const [skipText, setSkipText] = useState(true);
  const [pageState, setPageState] = useState<('wait' | 'now' | 'done' | 'skip')[]>([]);
  const [out, setOut] = useState<{ files: PickedFile[]; words: number; skipped: number } | null>(null);
  const worker = useRef<TessWorker | null>(null);
  const cancelled = useRef(false);
  const stopRef = useRef<(() => void) | null>(null);
  const task = useTask();

  useEffect(
    () => () => {
      cancelled.current = true;
      void worker.current?.terminate();
      worker.current = null;
    },
    [],
  );

  const reset = () => {
    setFile(null);
    setOut(null);
    setPageState([]);
    task.setError(null);
  };

  const run = () =>
    task.run(async () => {
      if (!file) return;
      cancelled.current = false;
      const total = file.pages;
      const states: ('wait' | 'now' | 'done' | 'skip')[] = new Array(total).fill('wait');
      setPageState([...states]);
      let pageNo = 0;
      task.setLabel('Getting the reader ready (first time downloads language data)…');
      const { createWorker } = await import('tesseract.js');
      const w = await createWorker(lang, 1, {
        logger: (m) => {
          if (m.status === 'recognizing text' && pageNo) task.setProgress((pageNo - 1 + m.progress) / total);
        },
      });
      worker.current = w;
      const src = await loadPdfJs(file.blob, file.password);
      let wordCount = 0;
      let skipped = 0;
      try {
        const doc = await openLib(file.blob, file.password);
        const pages = doc.getPages();
        for (let n = 1; n <= total; n++) {
          if (cancelled.current) throw new Error('Stopped');
          pageNo = n;
          states[n - 1] = 'now';
          setPageState([...states]);
          task.setLabel(`Reading page ${n} of ${total}`);
          const page = await src.getPage(n);
          if (skipText) {
            const tc = await page.getTextContent();
            const chars = tc.items.reduce((s, it) => s + ('str' in it ? it.str.trim().length : 0), 0);
            if (chars > 20) {
              states[n - 1] = 'skip';
              skipped++;
              setPageState([...states]);
              continue;
            }
          }
          const base = page.getViewport({ scale: 1 });
          const scale = Math.min(3, 3500 / Math.max(base.width, base.height));
          const vp = page.getViewport({ scale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(vp.width);
          canvas.height = Math.ceil(vp.height);
          const ctx = canvas.getContext('2d')!;
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
          page.cleanup();
          // Race against Stop, so a terminated worker can never leave this waiting forever.
          const { data } = await Promise.race([
            w.recognize(canvas, {}, { blocks: true, text: false }),
            new Promise<never>((_, reject) => {
              stopRef.current = () => reject(new Error('Stopped'));
            }),
          ]);
          stopRef.current = null;
          canvas.width = canvas.height = 1;
          const lines: TessLine[] = [];
          for (const b of data.blocks ?? []) for (const p of b.paragraphs) lines.push(...p.lines);
          const words: Word[] = [];
          for (const line of lines) {
            const bl = line.baseline;
            const dx = bl.x1 - bl.x0 || 1;
            const lineH = (line.rowAttributes?.rowHeight || line.bbox.y1 - line.bbox.y0) / scale;
            for (const wd of line.words) {
              const text = wd.text.trim();
              if (!text || wd.confidence < 20) continue;
              const { x0, x1 } = wd.bbox;
              let by = bl.y0 + ((bl.y1 - bl.y0) * (x0 - bl.x0)) / dx;
              if (!(by > wd.bbox.y0 - 2 && by < wd.bbox.y1 + lineH * scale)) by = wd.bbox.y1;
              const [px, py] = vp.convertToPdfPoint(x0, by) as number[];
              words.push({
                text,
                x: px,
                y: py,
                w: (x1 - x0) / scale,
                size: Math.max(2, Math.min(lineH, (wd.bbox.y1 - wd.bbox.y0) / scale) * 0.95),
              });
            }
          }
          addTextLayer(doc, pages[n - 1], words, page.rotate);
          wordCount += words.length;
          states[n - 1] = 'done';
          setPageState([...states]);
          task.setProgress(n / total);
          await breathe();
        }
        task.setLabel('Saving…');
        const blob = await saveLib(doc);
        setOut({ files: [{ name: `${baseName(file.name)} (searchable).pdf`, blob }], words: wordCount, skipped });
      } finally {
        closeDoc(src);
        void w.terminate();
        worker.current = null;
      }
    }, 'Starting…');

  const stop = () => {
    cancelled.current = true;
    stopRef.current?.();
    stopRef.current = null;
    void worker.current?.terminate();
    worker.current = null;
  };

  if (out)
    return (
      <div className="pdf-stack">
        <Note icon="manage_search">
          Found {out.words.toLocaleString()} words.
          {out.skipped ? ` ${out.skipped} page${out.skipped === 1 ? '' : 's'} already had text and were left as they were.` : ''}{' '}
          The pages look the same; you can now search, select and copy the text.
        </Note>
        <Result files={out.files} source={tool.label} />
        <StartAgain onClick={reset} />
      </div>
    );

  if (!file) return <PdfInput onReady={setFile} />;

  return (
    <div className="pdf-stack">
      <FileBar file={file} onChange={reset} />
      <Panel title="Text language">
        <div className="pdf-stack">
          <Field label="Language of the text">
            <select value={lang} onChange={(e) => setLang(e.target.value)} disabled={task.busy}>
              {LANGS.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </Field>
          <label className="pdf-row">
            <input type="checkbox" checked={skipText} onChange={(e) => setSkipText(e.target.checked)} disabled={task.busy} /> Skip pages
            that already have text
          </label>
        </div>
      </Panel>
      <Note>Reading happens on this device. The first time, language data (a few MB) is downloaded. It takes a few seconds per page.</Note>
      {pageState.length ? (
        <div className="pdf-pagelog" aria-label="Pages">
          {pageState.map((s, i) => (
            <i key={i} className={s === 'done' || s === 'skip' ? 'done' : s === 'now' ? 'now' : ''} title={s === 'skip' ? 'Already has text' : undefined}>
              {i + 1}
            </i>
          ))}
        </div>
      ) : null}
      <Busy task={task} />
      {task.busy ? (
        <Button kind="ghost" icon="stop" onClick={stop}>
          Stop
        </Button>
      ) : (
        <Button icon="manage_search" onClick={() => void run()}>
          Make searchable
        </Button>
      )}
    </div>
  );
}
