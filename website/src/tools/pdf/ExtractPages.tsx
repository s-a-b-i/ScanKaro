import { useState } from 'react';
import { PDFDocument } from '../../lib/pdf';
import { Busy, Button, Field, Note, Result, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import type { ToolProps } from '../types';
import { FileBar, openLib, PageGrid, parseRanges, PdfInput, rangesText, saveLib, StartAgain, usePdfDoc, type LoadedPdf } from './common';
import './pages.css';

export default function ExtractPages({ tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const doc = usePdfDoc(file);
  const [order, setOrder] = useState<number[]>([]);
  const [text, setText] = useState('');
  const [textErr, setTextErr] = useState<string | null>(null);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();

  const toggle = (n: number) => {
    const next = order.includes(n) ? order.filter((x) => x !== n) : [...order, n].sort((a, b) => a - b);
    setOrder(next);
    setText(rangesText(next));
    setTextErr(null);
  };

  const typed = (v: string) => {
    setText(v);
    if (!v.trim()) {
      setOrder([]);
      setTextErr(null);
      return;
    }
    try {
      setOrder(parseRanges(v, file!.pages));
      setTextErr(null);
    } catch (e) {
      setTextErr((e as Error).message);
    }
  };

  const extract = () =>
    task.run(async () => {
      const src = await openLib(file!.blob, file!.password);
      const outDoc = await PDFDocument.create();
      const pages = await outDoc.copyPages(
        src,
        order.map((n) => n - 1),
      );
      pages.forEach((p) => outDoc.addPage(p));
      setOut([{ name: `${baseName(file!.name)} pages ${rangesText(order)}.pdf`, blob: await saveLib(outDoc) }]);
    }, 'Extracting…');

  if (out)
    return (
      <>
        <Result files={out} source={tool.label} />
        <StartAgain
          onClick={() => {
            setOut(null);
            setFile(null);
            setOrder([]);
            setText('');
          }}
        />
      </>
    );
  if (!file) return <PdfInput onReady={setFile} />;

  return (
    <div className="pdf-stack">
      <FileBar file={file} onChange={() => setFile(null)} />
      <Field label="Pages" hint="Tap pages below, or type them like 1-3, 7">
        <input value={text} onChange={(e) => typed(e.target.value)} placeholder="1-3, 7" inputMode="numeric" />
      </Field>
      {textErr ? <Note icon="error">{textErr}</Note> : null}
      <div className="pdf-row">
        <Button small kind="ghost" icon="select_all" onClick={() => typed(`1-${file.pages}`)}>
          Select all
        </Button>
        <Button small kind="ghost" icon="deselect" onClick={() => typed('')} disabled={!order.length}>
          Clear
        </Button>
        <span className="muted pdf-grow">{order.length} selected</span>
      </div>
      {doc ? <PageGrid doc={doc} count={file.pages} selected={new Set(order)} onToggle={toggle} /> : <span className="spinner" />}
      <div className="pages-sticky">
        <Busy task={task} />
        <Button icon="content_cut" disabled={!order.length || !!textErr || task.busy} onClick={() => void extract()}>
          Extract {order.length || ''} page{order.length === 1 ? '' : 's'}
        </Button>
      </div>
    </div>
  );
}
