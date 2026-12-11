import { useState } from 'react';
import { StandardFonts } from '@cantoo/pdf-lib';
import { Busy, Button, Field, Note, Panel, Range, Result, Segmented, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import type { ToolProps } from '../types';
import { breathe, FileBar, openLib, parseRanges, PdfInput, saveLib, StartAgain, type LoadedPdf } from './common';
import { drawLine, frameOf, textWidth } from './pageGeom';
import './pages.css';

type Layout = 'centre' | 'tiled';
type Scope = 'all' | 'range';

export default function WatermarkPdf({ tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const [text, setText] = useState('CONFIDENTIAL');
  const [size, setSize] = useState(54);
  const [color, setColor] = useState('#e11d48');
  const [opacity, setOpacity] = useState(25);
  const [angle, setAngle] = useState(45);
  const [layout, setLayout] = useState<Layout>('centre');
  const [scope, setScope] = useState<Scope>('all');
  const [range, setRange] = useState('');
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();

  let rangeErr: string | null = null;
  let pages: Set<number> | null = null;
  if (file && scope === 'range' && range.trim()) {
    try {
      pages = new Set(parseRanges(range, file.pages));
    } catch (e) {
      rangeErr = (e as Error).message;
    }
  }

  const run = () =>
    task.run(async () => {
      const pdf = await openLib(file!.blob, file!.password);
      const font = await pdf.embedFont(StandardFonts.HelveticaBold);
      const all = pdf.getPages();
      const cache = new Map();
      const w = textWidth(font, text, size);
      const a = (angle * Math.PI) / 180;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const op = opacity / 100;
      // baseline start for a line centred on (cx, cy), rotated by angle
      const startFor = (cx: number, cy: number) => {
        const dx = -w / 2;
        const dy = -size * 0.35;
        return { vx: cx + dx * cos - dy * sin, vy: cy + dx * sin + dy * cos };
      };
      for (const [i, page] of all.entries()) {
        if (scope === 'range' && !pages?.has(i + 1)) continue;
        const f = frameOf(page);
        const centres: [number, number][] = [];
        if (layout === 'centre') centres.push([f.vw / 2, f.vh / 2]);
        else {
          const stepX = Math.max(w * Math.abs(cos) + size * 2, size * 4);
          const stepY = Math.max(w * Math.abs(sin) + size * 2, size * 3);
          let row = 0;
          for (let y = stepY / 2; y < f.vh + stepY; y += stepY, row++)
            for (let x = (row % 2 ? 0 : stepX / 2); x < f.vw + stepX; x += stepX) centres.push([x, y]);
        }
        for (const [cx, cy] of centres) {
          const s = startFor(cx, cy);
          await drawLine(pdf, page, f, text, { ...s, size, font, color, opacity: op, angle }, cache);
        }
        task.setProgress(i / all.length);
        if (i % 5 === 0) await breathe();
      }
      setOut([{ name: `${baseName(file!.name)} watermarked.pdf`, blob: await saveLib(pdf) }]);
    }, 'Adding the watermark…');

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

  return (
    <div className="pdf-stack">
      <FileBar file={file} onChange={() => setFile(null)} />
      <Panel title="Watermark">
        <div className="pdf-stack">
          <Field label="Text">
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="CONFIDENTIAL" maxLength={120} />
          </Field>
          <div className="wm-preview" aria-hidden="true">
            <span style={{ color, opacity: opacity / 100, transform: `rotate(${-angle}deg)`, fontSize: Math.max(10, size / 3) }}>{text || ' '}</span>
          </div>
          <div className="pdf-row">
            <Field label="Colour">
              <input type="color" className="pdf-color" value={color} onChange={(e) => setColor(e.target.value)} />
            </Field>
            <div className="pdf-grow">
              <Segmented<Layout>
                value={layout}
                onChange={setLayout}
                options={[
                  { value: 'centre', label: 'Centre' },
                  { value: 'tiled', label: 'Tiled' },
                ]}
              />
            </div>
          </div>
          <Range label="Size" value={size} min={10} max={140} onChange={setSize} suffix=" pt" />
          <Range label="Opacity" value={opacity} min={5} max={100} onChange={setOpacity} suffix="%" />
          <Range label="Angle" value={angle} min={-90} max={90} step={5} onChange={setAngle} suffix="°" />
        </div>
      </Panel>
      <Panel title="Pages">
        <div className="pdf-stack">
          <Segmented<Scope>
            value={scope}
            onChange={setScope}
            options={[
              { value: 'all', label: 'All pages' },
              { value: 'range', label: 'Some pages' },
            ]}
          />
          {scope === 'range' ? (
            <Field label="Pages" hint={`1 to ${file.pages}, like 1-3, 7`}>
              <input value={range} onChange={(e) => setRange(e.target.value)} placeholder="1-3, 7" inputMode="numeric" />
            </Field>
          ) : null}
          {rangeErr ? <Note icon="error">{rangeErr}</Note> : null}
        </div>
      </Panel>
      <Busy task={task} />
      <Button
        icon="branding_watermark"
        disabled={!text.trim() || task.busy || (scope === 'range' && (!pages || !!rangeErr))}
        onClick={() => void run()}
      >
        Add watermark
      </Button>
    </div>
  );
}
