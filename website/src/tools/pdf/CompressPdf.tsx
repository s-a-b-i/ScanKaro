import { useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Icon, Note, Panel, Result, useTask, type PickedFile } from '../../lib/ui';
import { PDFDocument, loadPdfJs } from '../../lib/pdf';
import { baseName } from '../../lib/download';
import { formatSize } from '../../lib/store';
import { FileBar, PdfInput, StartAgain, breathe, canvasBlob, closeDoc, openLib, saveLib, type LoadedPdf } from './common';
import './docs.css';

type Level = 'lossless' | 'light' | 'recommended' | 'strong';
const LEVELS: { value: Level; label: string; desc: string; dpi: number; quality: number }[] = [
  { value: 'light', label: 'Light', desc: 'Sharp pages, smaller file. 150 dpi', dpi: 150, quality: 0.8 },
  { value: 'recommended', label: 'Recommended', desc: 'Good for sending. 110 dpi', dpi: 110, quality: 0.65 },
  { value: 'strong', label: 'Strong', desc: 'Smallest file, softer pages. 72 dpi', dpi: 72, quality: 0.5 },
  { value: 'lossless', label: 'Lossless', desc: 'Same look and text, tidied up. Saves less', dpi: 0, quality: 0 },
];

export default function CompressPdf({ tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const [level, setLevel] = useState<Level>('recommended');
  const [out, setOut] = useState<{ files: PickedFile[]; before: number; after: number; kept: boolean } | null>(null);
  const task = useTask();

  const reset = () => {
    setFile(null);
    setOut(null);
    task.setError(null);
  };

  const run = () =>
    task.run(async () => {
      if (!file) return;
      const lv = LEVELS.find((l) => l.value === level)!;
      let blob: Blob;
      if (level === 'lossless') {
        const doc = await openLib(file.blob, file.password);
        blob = await saveLib(doc, true);
      } else {
        const src = await loadPdfJs(file.blob, file.password);
        try {
          const outDoc = await PDFDocument.create();
          for (let n = 1; n <= src.numPages; n++) {
            task.setLabel(`Page ${n} of ${src.numPages}`);
            const page = await src.getPage(n);
            const base = page.getViewport({ scale: 1 });
            // Keep huge pages within a sane canvas size.
            let scale = lv.dpi / 72;
            const maxSide = 5000;
            if (Math.max(base.width, base.height) * scale > maxSide) scale = maxSide / Math.max(base.width, base.height);
            const vp = page.getViewport({ scale });
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.ceil(vp.width));
            canvas.height = Math.max(1, Math.ceil(vp.height));
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
            page.cleanup();
            const jpg = await canvasBlob(canvas, 'image/jpeg', lv.quality);
            canvas.width = canvas.height = 1;
            const img = await outDoc.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
            const p = outDoc.addPage([base.width, base.height]);
            p.drawImage(img, { x: 0, y: 0, width: base.width, height: base.height });
            task.setProgress(n / src.numPages);
            await breathe();
          }
          // Carry the document info over.
          try {
            const orig = await openLib(file.blob, file.password);
            const t = orig.getTitle();
            const a = orig.getAuthor();
            if (t) outDoc.setTitle(t);
            if (a) outDoc.setAuthor(a);
          } catch {
            /* info is optional */
          }
          task.setLabel('Saving…');
          blob = await saveLib(outDoc, true);
        } finally {
          closeDoc(src);
        }
      }
      const before = file.blob.size;
      const kept = blob.size >= before;
      setOut({
        files: [{ name: `${baseName(file.name)} (compressed).pdf`, blob: kept ? file.blob : blob }],
        before,
        after: blob.size,
        kept,
      });
    }, 'Compressing…');

  if (out) {
    const saved = Math.round((1 - out.after / out.before) * 100);
    return (
      <div className="pdf-stack">
        <Panel>
          <div className="pdf-compare">
            <div>
              <small>Before</small>
              <b>{formatSize(out.before)}</b>
            </div>
            <Icon name="arrow_forward" />
            <div>
              <small>After</small>
              <b>{formatSize(out.kept ? out.before : out.after)}</b>
            </div>
          </div>
        </Panel>
        {out.kept ? (
          <Note>
            This PDF is already well compressed. The new version came out at {formatSize(out.after)}, which is not smaller, so the
            original is kept. Try a stronger level if you need it smaller.
          </Note>
        ) : (
          <Note icon="check">{saved}% smaller.</Note>
        )}
        {out.kept ? null : <Result files={out.files} source={tool.label} />}
        <StartAgain onClick={reset} />
      </div>
    );
  }

  if (!file) return <PdfInput onReady={setFile} />;

  return (
    <div className="pdf-stack">
      <FileBar file={file} onChange={reset} />
      <Panel title="How much">
        <div className="pdf-levels" role="radiogroup">
          {LEVELS.map((l) => (
            <button
              key={l.value}
              type="button"
              role="radio"
              aria-checked={level === l.value}
              className={`pdf-level${level === l.value ? ' on' : ''}`}
              onClick={() => setLevel(l.value)}
            >
              <Icon name={level === l.value ? 'radio_button_checked' : 'radio_button_unchecked'} />
              <span>
                <strong>{l.label}</strong>
                <small>{l.desc}</small>
              </span>
            </button>
          ))}
        </div>
      </Panel>
      {level !== 'lossless' ? (
        <Note>Pages are turned into images, so text can no longer be selected or searched. Use Lossless to keep the text.</Note>
      ) : null}
      <Busy task={task} />
      <Button icon="compress" onClick={() => void run()} disabled={task.busy}>
        Compress
      </Button>
    </div>
  );
}
