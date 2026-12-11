import { useEffect, useRef, useState } from 'react';
import { PDFDocument, PAGE_SIZES } from '../../lib/pdf';
import { Busy, Button, FileList, FilePicker, Panel, Range, Result, Segmented, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { stampName } from '../../lib/download';
import type { ToolProps } from '../types';
import { breathe, imageForPdf, isImageFile, saveLib, StartAgain } from './common';
import './pages.css';

type Size = 'fit' | 'A4' | 'Letter';
type Orient = 'auto' | 'portrait' | 'landscape';

export default function ImagesToPdf({ tool }: ToolProps) {
  const initial = useInitialFiles();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [size, setSize] = useState<Size>('A4');
  const [orient, setOrient] = useState<Orient>('auto');
  const [margin, setMargin] = useState(20);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();
  const took = useRef(false);

  useEffect(() => {
    if (took.current || !initial?.length) return;
    took.current = true;
    setFiles(initial.filter(isImageFile));
  }, [initial]);

  const make = () =>
    task.run(async () => {
      const pdf = await PDFDocument.create();
      for (const [i, f] of files.entries()) {
        task.setProgress(i / files.length);
        await breathe();
        let img;
        try {
          img = await imageForPdf(f.blob);
        } catch {
          throw new Error(`Could not read ${f.name} as an image`);
        }
        const emb = img.kind === 'png' ? await pdf.embedPng(img.bytes) : await pdf.embedJpg(img.bytes);
        if (size === 'fit') {
          const w = img.width * 0.75;
          const h = img.height * 0.75;
          const m = margin;
          const page = pdf.addPage([w + 2 * m, h + 2 * m]);
          page.drawImage(emb, { x: m, y: m, width: w, height: h });
        } else {
          let [w, h] = PAGE_SIZES[size];
          const land = orient === 'landscape' || (orient === 'auto' && img.width > img.height);
          if (land) [w, h] = [h, w];
          const page = pdf.addPage([w, h]);
          const m = Math.min(margin, w / 4, h / 4);
          const s = Math.min((w - 2 * m) / img.width, (h - 2 * m) / img.height);
          const dw = img.width * s;
          const dh = img.height * s;
          page.drawImage(emb, { x: (w - dw) / 2, y: (h - dh) / 2, width: dw, height: dh });
        }
      }
      task.setProgress(1);
      const blob = await saveLib(pdf);
      setOut([{ name: stampName('Images', 'pdf'), blob }]);
    }, 'Making the PDF…');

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
        accept="image/*"
        multiple
        compact={files.length > 0}
        label={files.length ? 'Add more images' : 'Choose images'}
        onPick={(fs) => setFiles((cur) => [...cur, ...fs])}
      />
      {files.length ? (
        <>
          <FileList files={files} onChange={setFiles} reorder />
          <Panel title="Pages">
            <div className="pdf-stack">
              <Segmented<Size>
                value={size}
                onChange={setSize}
                options={[
                  { value: 'fit', label: 'Fit to image' },
                  { value: 'A4', label: 'A4' },
                  { value: 'Letter', label: 'Letter' },
                ]}
              />
              {size !== 'fit' ? (
                <Segmented<Orient>
                  value={orient}
                  onChange={setOrient}
                  options={[
                    { value: 'auto', label: 'Auto' },
                    { value: 'portrait', label: 'Portrait' },
                    { value: 'landscape', label: 'Landscape' },
                  ]}
                />
              ) : null}
              <Range label="Margin" value={margin} min={0} max={72} onChange={setMargin} suffix=" pt" />
            </div>
          </Panel>
          <Busy task={task} />
          <Button icon="picture_as_pdf" onClick={() => void make()} disabled={task.busy}>
            Make PDF ({files.length} image{files.length === 1 ? '' : 's'})
          </Button>
        </>
      ) : null}
    </div>
  );
}
