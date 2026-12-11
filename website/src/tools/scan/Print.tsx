import { useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, FileList, FilePicker, Note, Panel, Segmented, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { isPdf, renderPdfPage } from './ocr';
import { loadPdfJs } from '../../lib/pdf';
import { canvasToJpeg } from './core';
import './scan.css';

function printHtml(urls: string[], margin: 'none' | 'small', fit: 'fit' | 'fill') {
  const pad = margin === 'none' ? '0' : '10mm';
  const imgs = urls.map((u) => `<div class="pg"><img src="${u}"></div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Print</title><style>
@page{margin:0;size:auto}
html,body{margin:0;padding:0;background:#fff}
.pg{box-sizing:border-box;width:100vw;height:100vh;padding:${pad};display:flex;align-items:center;justify-content:center;break-after:page;page-break-after:always;overflow:hidden}
.pg:last-child{break-after:auto;page-break-after:auto}
.pg img{${fit === 'fit' ? 'max-width:100%;max-height:100%' : 'width:100%;height:100%;object-fit:cover'};display:block}
@media screen{.pg{height:auto;min-height:0;border-bottom:1px solid #ccc}}
</style></head><body>${imgs}</body></html>`;
}

export default function Print(_props: ToolProps) {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [margin, setMargin] = useState<'none' | 'small'>('small');
  const [fit, setFit] = useState<'fit' | 'fill'>('fit');
  const task = useTask();
  const initial = useInitialFiles();
  const urls = useRef<string[]>([]);
  const frame = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (initial?.length) setFiles(initial);
  }, [initial]);
  const cleanup = () => {
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    urls.current = [];
    frame.current?.remove();
    frame.current = null;
  };
  useEffect(() => cleanup, []);

  /** Every page as an image URL (PDF pages rendered at about 150 dpi). */
  const pageUrls = async () => {
    cleanup();
    const out: string[] = [];
    let done = 0;
    for (const f of files) {
      if (isPdf(f)) {
        const doc = await loadPdfJs(f.blob);
        for (let i = 1; i <= doc.numPages; i++) {
          task.setLabel(`Preparing page ${++done}`);
          const page = await doc.getPage(i);
          const c = await renderPdfPage(page, 2.1);
          page.cleanup();
          out.push(URL.createObjectURL(await canvasToJpeg(c, 0.92)));
        }
        void doc.loadingTask.destroy();
      } else {
        task.setLabel(`Preparing page ${++done}`);
        out.push(URL.createObjectURL(f.blob));
      }
    }
    urls.current = out;
    return out;
  };

  const printHere = () =>
    void task.run(async () => {
      const list = await pageUrls();
      task.setLabel('Opening the print dialog…');
      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
      document.body.appendChild(iframe);
      frame.current = iframe;
      const doc = iframe.contentDocument!;
      doc.open();
      doc.write(printHtml(list, margin, fit));
      doc.close();
      const imgs = Array.from(doc.images);
      await Promise.all(imgs.map((i) => i.decode().catch(() => undefined)));
      iframe.contentWindow!.focus();
      iframe.contentWindow!.print();
    }, 'Preparing…');

  const printWindow = () => {
    const win = window.open('', '_blank');
    if (!win) {
      task.setError('The print window was blocked. Allow pop-ups for this site, or use Print.');
      return;
    }
    win.document.write('<p style="font-family:sans-serif;padding:20px">Preparing pages…</p>');
    void task.run(async () => {
      const list = await pageUrls();
      win.document.open();
      win.document.write(printHtml(list, margin, fit));
      win.document.close();
      await Promise.all(Array.from(win.document.images).map((i) => i.decode().catch(() => undefined)));
      win.focus();
      win.print();
    }, 'Preparing…');
  };

  return (
    <div className="sk-tool">
      {files.length ? (
        <Panel>
          <FileList files={files} onChange={setFiles} reorder />
          <FilePicker accept="image/*,application/pdf,.pdf" multiple compact label="Add more" onPick={(f) => setFiles((x) => [...x, ...f])} />
        </Panel>
      ) : (
        <FilePicker accept="image/*,application/pdf,.pdf" multiple onPick={setFiles} label="Choose a PDF or images" hint="Each image prints on its own page" />
      )}
      <Panel>
        <Field label="Margin">
          <Segmented
            value={margin}
            onChange={setMargin}
            options={[
              { value: 'small', label: 'Small' },
              { value: 'none', label: 'None' },
            ]}
          />
        </Field>
        <Field label="Images">
          <Segmented
            value={fit}
            onChange={setFit}
            options={[
              { value: 'fit', label: 'Fit on page' },
              { value: 'fill', label: 'Fill page' },
            ]}
          />
        </Field>
        <div className="sk-row wrap">
          <Button icon="print" onClick={printHere} disabled={!files.length || task.busy}>
            Print
          </Button>
          <Button kind="ghost" icon="open_in_new" onClick={printWindow} disabled={!files.length || task.busy}>
            Open print view
          </Button>
        </div>
        <Note>Pick your printer, or Save as PDF, in the print dialog. If nothing opens on your phone, use Open print view.</Note>
      </Panel>
      <Busy task={task} />
    </div>
  );
}
