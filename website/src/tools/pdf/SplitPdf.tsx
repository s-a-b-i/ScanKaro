import { useState } from 'react';
import { PDFDocument } from '../../lib/pdf';
import { Busy, Button, Field, Note, Panel, Result, Segmented, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import type { ToolProps } from '../types';
import { breathe, FileBar, openLib, parseRangeGroups, PdfInput, rangesText, saveLib, StartAgain, type LoadedPdf } from './common';
import './pages.css';

type Mode = 'each' | 'ranges' | 'every';

export default function SplitPdf({ tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const [mode, setMode] = useState<Mode>('each');
  const [ranges, setRanges] = useState('');
  const [n, setN] = useState(2);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();

  const groups = (): number[][] => {
    const total = file!.pages;
    if (mode === 'each') return Array.from({ length: total }, (_, i) => [i + 1]);
    if (mode === 'ranges') return parseRangeGroups(ranges, total);
    const size = Math.max(1, Math.floor(n));
    const g: number[][] = [];
    for (let a = 1; a <= total; a += size) g.push(Array.from({ length: Math.min(size, total - a + 1) }, (_, i) => a + i));
    return g;
  };

  const split = () =>
    task.run(async () => {
      const list = groups();
      if (!list.length) throw new Error('Type at least one range, like 1-3, 4-6');
      const src = await openLib(file!.blob, file!.password);
      const base = baseName(file!.name);
      const res: PickedFile[] = [];
      for (const [i, g] of list.entries()) {
        task.setProgress(i / list.length);
        await breathe();
        const doc = await PDFDocument.create();
        const pages = await doc.copyPages(
          src,
          g.map((p) => p - 1),
        );
        pages.forEach((p) => doc.addPage(p));
        const label = g.length === 1 ? `page ${g[0]}` : `pages ${rangesText(g)}`;
        res.push({ name: `${base} ${label}.pdf`, blob: await saveLib(doc) });
      }
      setOut(res);
    }, 'Splitting…');

  if (out)
    return (
      <>
        <Result files={out} source={tool.label} title={`${out.length} files made`} />
        <StartAgain
          onClick={() => {
            setOut(null);
            setFile(null);
          }}
        />
      </>
    );
  if (!file) return <PdfInput onReady={setFile} />;

  let count = 0;
  let err: string | null = null;
  try {
    count = mode === 'ranges' && !ranges.trim() ? 0 : groups().length;
  } catch (e) {
    err = (e as Error).message;
  }

  return (
    <div className="pdf-stack">
      <FileBar file={file} onChange={() => setFile(null)} />
      <Panel title="Split">
        <div className="pdf-stack">
          <Segmented<Mode>
            value={mode}
            onChange={setMode}
            options={[
              { value: 'each', label: 'Every page' },
              { value: 'ranges', label: 'By ranges' },
              { value: 'every', label: 'Every N pages' },
            ]}
          />
          {mode === 'ranges' ? (
            <Field label="Ranges" hint="Each range becomes one file, like 1-3, 4-8, 9">
              <input value={ranges} onChange={(e) => setRanges(e.target.value)} placeholder="1-3, 4-8, 9" inputMode="numeric" />
            </Field>
          ) : null}
          {mode === 'every' ? (
            <Field label="Pages in each file">
              <input type="number" min={1} max={file.pages} value={n} onChange={(e) => setN(Number(e.target.value) || 1)} />
            </Field>
          ) : null}
          {err ? <Note icon="error">{err}</Note> : count ? <p className="muted">This makes {count} file{count === 1 ? '' : 's'}.</p> : null}
        </div>
      </Panel>
      <Busy task={task} />
      <Button icon="call_split" disabled={!count || !!err || task.busy} onClick={() => void split()}>
        Split PDF
      </Button>
    </div>
  );
}
