import { useEffect, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, FileList, FilePicker, Panel, Result, Segmented, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { extractPages, releaseOcr } from './ocr';
import { LangSelect, StartAgain } from './common';
import { copyCanvas } from './core';
import './scan.css';

const ACCEPT = 'image/*,application/pdf,.pdf';

export default function ToPpt({ tool }: ToolProps) {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [langs, setLangs] = useState('eng');
  const [ocr, setOcr] = useState(false);
  const [shape, setShape] = useState<'wide' | 'page'>('wide');
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();
  const initial = useInitialFiles();
  useEffect(() => {
    if (initial?.length) setFiles(initial);
  }, [initial]);
  useEffect(() => () => releaseOcr(), []);

  const run = () =>
    void task.run(async () => {
      const pages = await extractPages(files, {
        langs,
        ocr,
        keepImage: 2,
        onProgress: (label, f) => {
          task.setLabel(label);
          task.setProgress(f);
        },
      });
      task.setLabel('Making the slides…');
      const mod = await import('pptxgenjs');
      const PptxGenJS = mod.default;
      const pptx = new PptxGenJS();
      let W = 10;
      let H = 5.625;
      if (shape === 'page' && pages[0]) {
        const r = pages[0].height / pages[0].width;
        if (r > 1) {
          H = 10;
          W = 10 / r;
        } else H = 10 * r;
        pptx.defineLayout({ name: 'PAGE', width: W, height: H });
        pptx.layout = 'PAGE';
      } else pptx.layout = 'LAYOUT_16x9';
      for (const p of pages) {
        const slide = pptx.addSlide();
        slide.background = { color: 'FFFFFF' };
        if (p.image) {
          const c = copyCanvas(p.image, 2000);
          const s = Math.min(W / c.width, H / c.height);
          const w = c.width * s;
          const h = c.height * s;
          slide.addImage({ data: c.toDataURL('image/jpeg', 0.85), x: (W - w) / 2, y: (H - h) / 2, w, h });
        }
        if (p.text.trim()) slide.addNotes(p.text);
      }
      const blob = (await pptx.write({ outputType: 'blob' })) as Blob;
      setOut([{ name: `${files[0] ? baseName(files[0].name) : 'Slides'}.pptx`, blob }]);
    }, 'Getting ready…');

  if (out)
    return (
      <div className="sk-tool">
        <Result files={out} source={tool.label} />
        <StartAgain
          onClick={() => {
            setOut(null);
            setFiles([]);
          }}
        />
      </div>
    );

  return (
    <div className="sk-tool">
      {files.length ? (
        <Panel>
          <FileList files={files} onChange={setFiles} reorder />
          <FilePicker accept={ACCEPT} multiple compact label="Add more" onPick={(f) => setFiles((x) => [...x, ...f])} />
        </Panel>
      ) : (
        <FilePicker accept={ACCEPT} multiple onPick={setFiles} label="Choose a PDF or images" hint="Each page becomes one slide" />
      )}
      <Panel>
        <Field label="Slide shape">
          <Segmented
            value={shape}
            onChange={setShape}
            options={[
              { value: 'wide', label: 'Widescreen 16:9' },
              { value: 'page', label: 'Same as page' },
            ]}
          />
        </Field>
        <label className="sk-check">
          <input type="checkbox" checked={ocr} onChange={(e) => setOcr(e.target.checked)} /> Read scanned pages for the notes (slower)
        </label>
        {ocr ? <LangSelect value={langs} onChange={setLangs} /> : null}
        <p className="muted sk-small">Each slide shows the page image. Its text goes in the speaker notes.</p>
        <Button icon="slideshow" onClick={run} disabled={!files.length || task.busy}>
          Make PowerPoint
        </Button>
      </Panel>
      <Busy task={task} />
    </div>
  );
}
