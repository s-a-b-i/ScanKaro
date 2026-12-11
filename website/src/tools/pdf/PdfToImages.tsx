import { useState } from 'react';
import { loadPdfJs } from '../../lib/pdf';
import { Busy, Button, Field, Note, Panel, Result, Segmented, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import type { ToolProps } from '../types';
import { breathe, canvasBlob, closeDoc, FileBar, parseRanges, PdfInput, renderPage, StartAgain, type LoadedPdf } from './common';
import './pages.css';

type Fmt = 'png' | 'jpg';
type Scope = 'all' | 'range';

export default function PdfToImages({ tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const [fmt, setFmt] = useState<Fmt>('jpg');
  const [dpi, setDpi] = useState(150);
  const [scope, setScope] = useState<Scope>('all');
  const [range, setRange] = useState('');
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();

  let list: number[] = [];
  let rangeErr: string | null = null;
  if (file) {
    if (scope === 'all') list = Array.from({ length: file.pages }, (_, i) => i + 1);
    else if (range.trim())
      try {
        list = parseRanges(range, file.pages);
      } catch (e) {
        rangeErr = (e as Error).message;
      }
  }

  const run = () =>
    task.run(async () => {
      const doc = await loadPdfJs(file!.blob, file!.password);
      const res: PickedFile[] = [];
      const base = baseName(file!.name);
      const pad = String(file!.pages).length;
      try {
        for (const [i, n] of list.entries()) {
          task.setLabel(`Page ${n} (${i + 1} of ${list.length})…`);
          task.setProgress(i / list.length);
          await breathe();
          let scale = dpi / 72;
          // keep within what browsers can draw (about 16k px a side, 100M px)
          const page = await doc.getPage(n);
          const v = page.getViewport({ scale });
          const fit = Math.min(1, 16000 / Math.max(v.width, v.height), Math.sqrt(100e6 / (v.width * v.height)));
          scale *= fit;
          const canvas = await renderPage(doc, n, scale);
          const blob = await canvasBlob(canvas, fmt === 'png' ? 'image/png' : 'image/jpeg', 0.9);
          canvas.width = canvas.height = 0;
          res.push({ name: `${base} page ${String(n).padStart(pad, '0')}.${fmt}`, blob });
        }
      } finally {
        closeDoc(doc);
      }
      setOut(res);
    }, 'Making images…');

  if (out)
    return (
      <>
        <Result files={out} source={tool.label} title={`${out.length} image${out.length === 1 ? '' : 's'} made`} />
        <StartAgain
          onClick={() => {
            setOut(null);
            setFile(null);
          }}
        />
      </>
    );
  if (!file) return <PdfInput onReady={setFile} />;

  return (
    <div className="pdf-stack">
      <FileBar file={file} onChange={() => setFile(null)} />
      <Panel title="Images">
        <div className="pdf-stack">
          <Segmented<Fmt>
            value={fmt}
            onChange={setFmt}
            options={[
              { value: 'jpg', label: 'JPG' },
              { value: 'png', label: 'PNG' },
            ]}
          />
          <Segmented<number>
            value={dpi}
            onChange={setDpi}
            options={[
              { value: 72, label: '72 DPI' },
              { value: 150, label: '150 DPI' },
              { value: 300, label: '300 DPI' },
            ]}
          />
          <p className="muted">
            {dpi === 72 ? 'Small, for screens.' : dpi === 150 ? 'Good for sharing and reading.' : 'Sharp, for printing. Takes longer.'}
          </p>
        </div>
      </Panel>
      <Panel title="Pages">
        <div className="pdf-stack">
          <Segmented<Scope>
            value={scope}
            onChange={setScope}
            options={[
              { value: 'all', label: `All ${file.pages}` },
              { value: 'range', label: 'Some pages' },
            ]}
          />
          {scope === 'range' ? (
            <Field label="Pages" hint="Like 1-3, 7">
              <input value={range} onChange={(e) => setRange(e.target.value)} placeholder="1-3, 7" inputMode="numeric" />
            </Field>
          ) : null}
          {rangeErr ? <Note icon="error">{rangeErr}</Note> : null}
        </div>
      </Panel>
      <Busy task={task} />
      <Button icon="collections" disabled={!list.length || !!rangeErr || task.busy} onClick={() => void run()}>
        Save {list.length || ''} image{list.length === 1 ? '' : 's'}
      </Button>
    </div>
  );
}
