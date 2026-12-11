import { useState } from 'react';
import { StandardFonts } from '@cantoo/pdf-lib';
import { Busy, Button, Field, Panel, Range, Result, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import type { ToolProps } from '../types';
import { breathe, FileBar, openLib, PdfInput, saveLib, StartAgain, type LoadedPdf } from './common';
import { drawLine, frameOf, textWidth } from './pageGeom';
import './pages.css';

type Pos = 'tl' | 'tc' | 'tr' | 'bl' | 'bc' | 'br';
const POSITIONS: { value: Pos; label: string }[] = [
  { value: 'tl', label: 'Top left' },
  { value: 'tc', label: 'Top centre' },
  { value: 'tr', label: 'Top right' },
  { value: 'bl', label: 'Bottom left' },
  { value: 'bc', label: 'Bottom centre' },
  { value: 'br', label: 'Bottom right' },
];
const FORMATS = [
  { value: 'n', label: '1' },
  { value: 'page', label: 'Page 1' },
  { value: 'pageOf', label: 'Page 1 of N' },
  { value: 'slash', label: '1 / N' },
] as const;
type Format = (typeof FORMATS)[number]['value'];

function label(f: Format, n: number, total: number) {
  if (f === 'page') return `Page ${n}`;
  if (f === 'pageOf') return `Page ${n} of ${total}`;
  if (f === 'slash') return `${n} / ${total}`;
  return String(n);
}

export default function PageNumbers({ tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const [pos, setPos] = useState<Pos>('bc');
  const [format, setFormat] = useState<Format>('n');
  const [start, setStart] = useState(1);
  const [skipFirst, setSkipFirst] = useState(false);
  const [size, setSize] = useState(11);
  const [margin, setMargin] = useState(28);
  const [color, setColor] = useState('#000000');
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();

  const run = () =>
    task.run(async () => {
      const pdf = await openLib(file!.blob, file!.password);
      const font = await pdf.embedFont(StandardFonts.Helvetica);
      const pages = pdf.getPages();
      const numbered = pages.length - (skipFirst ? 1 : 0);
      // N counts the numbered pages, offset by the start number
      const total = start + numbered - 1;
      const cache = new Map();
      for (const [i, page] of pages.entries()) {
        if (skipFirst && i === 0) continue;
        const n = start + i - (skipFirst ? 1 : 0);
        const text = label(format, n, total);
        const f = frameOf(page);
        const w = textWidth(font, text, size);
        const vx = pos[1] === 'l' ? margin : pos[1] === 'r' ? f.vw - margin - w : (f.vw - w) / 2;
        const vy = pos[0] === 'b' ? margin : f.vh - margin - size * 0.75;
        await drawLine(pdf, page, f, text, { vx, vy, size, font, color }, cache);
        if (i % 10 === 0) {
          task.setProgress(i / pages.length);
          await breathe();
        }
      }
      setOut([{ name: `${baseName(file!.name)} numbered.pdf`, blob: await saveLib(pdf) }]);
    }, 'Adding numbers…');

  if (out)
    return (
      <>
        <Result files={out} source={tool.label} />
        <StartAgain
          onClick={() => {
            setOut(null);
            setFile(null);
          }}
        />
      </>
    );
  if (!file) return <PdfInput onReady={setFile} />;

  const sample = label(format, start, start + file.pages - (skipFirst ? 2 : 1));
  return (
    <div className="pdf-stack">
      <FileBar file={file} onChange={() => setFile(null)} />
      <Panel title="Position">
        <div className="pn-pos">
          {POSITIONS.map((p) => (
            <button key={p.value} type="button" className={`pn-cell${pos === p.value ? ' on' : ''}`} onClick={() => setPos(p.value)} aria-label={p.label} title={p.label}>
              <span className={`pn-dot pn-${p.value}`} />
            </button>
          ))}
        </div>
      </Panel>
      <Panel title="Format">
        <div className="pdf-stack">
          <div className="pn-formats">
            {FORMATS.map((f) => (
              <button key={f.value} type="button" className={`pn-chip${format === f.value ? ' on' : ''}`} onClick={() => setFormat(f.value)}>
                {f.label}
              </button>
            ))}
          </div>
          <div className="pdf-row">
            <Field label="Start at">
              <input type="number" min={0} value={start} onChange={(e) => setStart(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
            </Field>
            <Field label="Colour">
              <input type="color" className="pdf-color" value={color} onChange={(e) => setColor(e.target.value)} />
            </Field>
          </div>
          <label className="pages-check">
            <input type="checkbox" checked={skipFirst} onChange={(e) => setSkipFirst(e.target.checked)} />
            <span>Skip the first page (cover)</span>
          </label>
          <Range label="Font size" value={size} min={6} max={36} onChange={setSize} suffix=" pt" />
          <Range label="Margin" value={margin} min={6} max={90} onChange={setMargin} suffix=" pt" />
          <p className="muted">
            First number: <b>{sample}</b>
          </p>
        </div>
      </Panel>
      <Busy task={task} />
      <Button icon="format_list_numbered" disabled={task.busy} onClick={() => void run()}>
        Add page numbers
      </Button>
    </div>
  );
}
