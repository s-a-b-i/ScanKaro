import { useEffect, useRef, useState } from 'react';
import { PDFDocument, PAGE_SIZES } from '../../lib/pdf';
import { Busy, Button, FileList, FilePicker, Note, Result, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { stampName } from '../../lib/download';
import type { ToolProps } from '../types';
import { breathe, imageForPdf, isImageFile, isPdfFile, openLib, saveLib, StartAgain, usePdfOpener, type LoadedPdf } from './common';
import './pages.css';

type Item = PickedFile & { password?: string };

export default function MergePdfs({ tool }: ToolProps) {
  const initial = useInitialFiles();
  const [files, setFiles] = useState<Item[]>([]);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const [adding, setAdding] = useState(false);
  const task = useTask();
  const { open, modal } = usePdfOpener();
  const took = useRef(false);

  const add = async (picked: PickedFile[]) => {
    setAdding(true);
    task.setError(null);
    const ok: Item[] = [];
    for (const f of picked) {
      if (isImageFile(f)) ok.push(f);
      else if (isPdfFile(f)) {
        try {
          const r: LoadedPdf | null = await open(f);
          if (r) ok.push(r);
        } catch (e) {
          task.setError(e instanceof Error ? e.message : String(e));
        }
      }
    }
    setFiles((cur) => [...cur, ...ok]);
    setAdding(false);
  };

  useEffect(() => {
    if (took.current || !initial?.length) return;
    took.current = true;
    void add(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  const merge = () =>
    task.run(async () => {
      const outDoc = await PDFDocument.create();
      for (const [i, f] of files.entries()) {
        task.setProgress(i / files.length);
        task.setLabel(`Adding ${f.name}…`);
        await breathe();
        if (isPdfFile(f)) {
          const src = await openLib(f.blob, f.password);
          const pages = await outDoc.copyPages(src, src.getPageIndices());
          pages.forEach((p) => outDoc.addPage(p));
        } else {
          const img = await imageForPdf(f.blob);
          const emb = img.kind === 'png' ? await outDoc.embedPng(img.bytes) : await outDoc.embedJpg(img.bytes);
          let [w, h] = PAGE_SIZES.A4;
          if (img.width > img.height) [w, h] = [h, w];
          const page = outDoc.addPage([w, h]);
          const m = 20;
          const s = Math.min((w - 2 * m) / img.width, (h - 2 * m) / img.height);
          page.drawImage(emb, { x: (w - img.width * s) / 2, y: (h - img.height * s) / 2, width: img.width * s, height: img.height * s });
        }
      }
      task.setLabel('Saving…');
      task.setProgress(1);
      setOut([{ name: stampName('Merged', 'pdf'), blob: await saveLib(outDoc) }]);
    }, 'Merging…');

  if (out)
    return (
      <>
        <Result files={out} source={tool.label} />
        <StartAgain
          onClick={() => {
            setOut(null);
            setFiles([]);
          }}
        />
      </>
    );

  return (
    <div className="pdf-stack">
      <FilePicker
        accept="application/pdf,.pdf,image/*"
        multiple
        compact={files.length > 0}
        label={files.length ? 'Add more files' : 'Choose PDFs'}
        hint="PDFs and images, in any order"
        onPick={(fs) => void add(fs)}
      />
      {adding ? (
        <div className="busy">
          <span className="spinner" /> <span>Opening…</span>
        </div>
      ) : null}
      {files.length ? (
        <>
          <FileList files={files} onChange={setFiles} reorder />
          {files.length < 2 ? <Note>Add at least one more file to merge.</Note> : null}
          <Busy task={task} />
          <Button icon="call_merge" disabled={files.length < 2 || task.busy} onClick={() => void merge()}>
            Merge {files.length} files
          </Button>
        </>
      ) : null}
      {modal}
    </div>
  );
}
