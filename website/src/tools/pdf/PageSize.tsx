import { useState } from 'react';
import { degrees } from '@cantoo/pdf-lib';
import { PDFDocument, PAGE_SIZES } from '../../lib/pdf';
import { Busy, Button, Panel, Range, Result, Segmented, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import type { ToolProps } from '../types';
import { breathe, FileBar, openLib, PdfInput, saveLib, StartAgain, type LoadedPdf } from './common';
import './pages.css';

type SizeKey = 'A4' | 'Letter' | 'Legal' | 'A5' | 'A3';
type Orient = 'portrait' | 'auto';

export default function PageSize({ tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const [size, setSize] = useState<SizeKey>('A4');
  const [orient, setOrient] = useState<Orient>('auto');
  const [margin, setMargin] = useState(0);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();

  const run = () =>
    task.run(async () => {
      const src = await openLib(file!.blob, file!.password);
      const outDoc = await PDFDocument.create();
      const srcPages = src.getPages();
      const embedded = await outDoc.embedPdf(src, src.getPageIndices());
      for (const [i, sp] of srcPages.entries()) {
        task.setProgress(i / srcPages.length);
        if (i % 5 === 0) await breathe();
        const emb = embedded[i];
        const R = ((Math.round(sp.getRotation().angle / 90) * 90) % 360 + 360) % 360;
        const W = emb.width;
        const H = emb.height;
        const vw = R % 180 ? H : W;
        const vh = R % 180 ? W : H;
        let [pw, ph] = PAGE_SIZES[size];
        if (orient === 'auto' && vw > vh) [pw, ph] = [ph, pw];
        const page = outDoc.addPage([pw, ph]);
        const s = Math.min((pw - 2 * margin) / vw, (ph - 2 * margin) / vh);
        const dw = vw * s;
        const dh = vh * s;
        const left = (pw - dw) / 2;
        const bottom = (ph - dh) / 2;
        const top = bottom + dh;
        const right = left + dw;
        // place the unrotated page so it shows the way it looked before
        const anchor = R === 90 ? [left, top] : R === 180 ? [right, top] : R === 270 ? [right, bottom] : [left, bottom];
        page.drawPage(emb, { x: anchor[0], y: anchor[1], xScale: s, yScale: s, rotate: degrees(-R) });
      }
      task.setProgress(1);
      setOut([{ name: `${baseName(file!.name)} ${size}.pdf`, blob: await saveLib(outDoc) }]);
    }, 'Resizing pages…');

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
      <Panel title="New page size">
        <div className="pdf-stack">
          <Segmented<SizeKey>
            value={size}
            onChange={setSize}
            options={(['A4', 'Letter', 'Legal', 'A5', 'A3'] as SizeKey[]).map((k) => ({ value: k, label: k }))}
          />
          <Segmented<Orient>
            value={orient}
            onChange={setOrient}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'portrait', label: 'Portrait' },
            ]}
          />
          <p className="muted">
            {size}: {Math.round((PAGE_SIZES[size][0] / 72) * 25.4)} × {Math.round((PAGE_SIZES[size][1] / 72) * 25.4)} mm.{' '}
            {orient === 'auto' ? 'Wide pages turn to landscape.' : 'Every page is portrait.'} Pages are scaled to fit and centred.
          </p>
          <Range label="Margin" value={margin} min={0} max={72} onChange={setMargin} suffix=" pt" />
        </div>
      </Panel>
      <Busy task={task} />
      <Button icon="aspect_ratio" disabled={task.busy} onClick={() => void run()}>
        Change page size
      </Button>
    </div>
  );
}
