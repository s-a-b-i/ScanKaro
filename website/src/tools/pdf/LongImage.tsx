import { useState } from 'react';
import { loadPdfJs } from '../../lib/pdf';
import { Busy, Button, Note, Panel, Range, Result, Segmented, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import type { ToolProps } from '../types';
import { breathe, canvasBlob, closeDoc, FileBar, PdfInput, renderPage, StartAgain, type LoadedPdf } from './common';
import './pages.css';

type Fmt = 'jpg' | 'png';
const MAX_SIDE = 16000;
const MAX_AREA = 120e6;

export default function LongImage({ tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const [width, setWidth] = useState(1240);
  const [gap, setGap] = useState(8);
  const [fmt, setFmt] = useState<Fmt>('jpg');
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const [warn, setWarn] = useState<string | null>(null);
  const task = useTask();

  const run = () =>
    task.run(async () => {
      setWarn(null);
      const doc = await loadPdfJs(file!.blob, file!.password);
      try {
        // page sizes at scale 1, as shown (rotation included)
        const sizes: { w: number; h: number }[] = [];
        for (let n = 1; n <= doc.numPages; n++) {
          const p = await doc.getPage(n);
          const v = p.getViewport({ scale: 1 });
          sizes.push({ w: v.width, h: v.height });
        }
        let W = width;
        const heightAt = (w: number) => sizes.reduce((s, p) => s + (p.h * w) / p.w, 0) + gap * (sizes.length - 1);
        let H = heightAt(W);
        if (H > MAX_SIDE || W * H > MAX_AREA) {
          const k = Math.min(MAX_SIDE / H, Math.sqrt(MAX_AREA / (W * H)));
          // gaps do not scale, so step down until it fits
          W = Math.floor(W * k);
          while (W > 50 && (heightAt(W) > MAX_SIDE || W * heightAt(W) > MAX_AREA)) W = Math.floor(W * 0.97);
          H = heightAt(W);
          setWarn(`All ${sizes.length} pages would be too tall for one image, so it was made ${W} px wide instead of ${width} px.`);
        }
        const big = document.createElement('canvas');
        big.width = Math.round(W);
        big.height = Math.round(H);
        const ctx = big.getContext('2d');
        if (!ctx) throw new Error('This browser cannot make an image that big. Try a smaller width.');
        ctx.fillStyle = gap ? '#d4d4d8' : '#ffffff';
        ctx.fillRect(0, 0, big.width, big.height);
        let y = 0;
        for (let n = 1; n <= doc.numPages; n++) {
          task.setLabel(`Page ${n} of ${doc.numPages}…`);
          task.setProgress((n - 1) / doc.numPages);
          await breathe();
          const s = sizes[n - 1];
          const scale = W / s.w;
          const c = await renderPage(doc, n, scale);
          const h = (s.h * W) / s.w;
          ctx.drawImage(c, 0, Math.round(y), big.width, Math.round(h));
          c.width = c.height = 0;
          y += h + gap;
        }
        task.setLabel('Saving the image…');
        const blob = await canvasBlob(big, fmt === 'png' ? 'image/png' : 'image/jpeg', 0.88);
        big.width = big.height = 0;
        setOut([{ name: `${baseName(file!.name)} long.${fmt}`, blob }]);
      } finally {
        closeDoc(doc);
      }
    }, 'Stitching pages…');

  if (out)
    return (
      <>
        {warn ? <Note icon="warning">{warn}</Note> : null}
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
      <Panel title="Image">
        <div className="pdf-stack">
          <Segmented<number>
            value={width}
            onChange={setWidth}
            options={[
              { value: 800, label: 'Small' },
              { value: 1240, label: 'Medium' },
              { value: 1800, label: 'Large' },
            ]}
          />
          <p className="muted">{width} px wide. Very long PDFs are made narrower to fit in one image (about 16,000 px tall at most).</p>
          <Segmented<Fmt>
            value={fmt}
            onChange={setFmt}
            options={[
              { value: 'jpg', label: 'JPG' },
              { value: 'png', label: 'PNG' },
            ]}
          />
          <Range label="Gap between pages" value={gap} min={0} max={40} onChange={setGap} suffix=" px" />
        </div>
      </Panel>
      <Busy task={task} />
      <Button icon="view_day" disabled={task.busy} onClick={() => void run()}>
        Make long image
      </Button>
    </div>
  );
}
