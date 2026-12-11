import { useEffect, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, FileList, FilePicker, Panel, Result, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { extractPages, median, releaseOcr } from './ocr';
import { LangSelect, StartAgain } from './common';
import { canvasToJpeg, copyCanvas } from './core';
import './scan.css';

const ACCEPT = 'image/*,application/pdf,.pdf';

export default function ToWord({ tool }: ToolProps) {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [langs, setLangs] = useState('eng');
  const [images, setImages] = useState(false);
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
        keepImage: images ? 1.5 : 0,
        onProgress: (label, f) => {
          task.setLabel(label);
          task.setProgress(f);
        },
      });
      task.setLabel('Making the Word file…');
      const { Document, Packer, Paragraph, TextRun, ImageRun, HeadingLevel, PageBreak } = await import('docx');
      const children: InstanceType<typeof Paragraph>[] = [];
      for (const [i, p] of pages.entries()) {
        if (i > 0) children.push(new Paragraph({ children: [new PageBreak()] }));
        if (images && p.image) {
          const c = copyCanvas(p.image, 1600);
          const ratio = c.height / c.width;
          let w = 600;
          let h = w * ratio;
          if (h > 850) {
            h = 850;
            w = h / ratio;
          }
          const data = new Uint8Array(await (await canvasToJpeg(c, 0.85)).arrayBuffer());
          children.push(new Paragraph({ children: [new ImageRun({ type: 'jpg', data, transformation: { width: Math.round(w), height: Math.round(h) } })] }));
        }
        const med = median(p.paras.map((x) => x.size)) || 1;
        for (const para of p.paras) {
          const heading = para.size > med * 1.35 && para.text.length < 140;
          children.push(
            new Paragraph({
              heading: heading ? (para.size > med * 1.8 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2) : undefined,
              spacing: { after: 120 },
              children: [new TextRun(para.text)],
            }),
          );
        }
        if (!p.paras.length && !(images && p.image)) children.push(new Paragraph({ children: [new TextRun({ text: '(No text found on this page)', italics: true })] }));
      }
      const doc = new Document({
        creator: 'DoItAll',
        sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children }],
      });
      const blob = await Packer.toBlob(doc);
      setOut([{ name: `${files[0] ? baseName(files[0].name) : 'Document'}.docx`, blob }]);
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
        <FilePicker accept={ACCEPT} multiple onPick={setFiles} label="Choose a PDF or scanned pages" hint="Text PDFs keep their text; scans are read with OCR" />
      )}
      <Panel>
        <LangSelect value={langs} onChange={setLangs} />
        <label className="sk-check">
          <input type="checkbox" checked={images} onChange={(e) => setImages(e.target.checked)} /> Include page images
        </label>
        <p className="muted sk-small">Text is kept as editable paragraphs and headings. Complex layouts may need tidying in Word.</p>
        <Button icon="description" onClick={run} disabled={!files.length || task.busy}>
          Make Word file
        </Button>
      </Panel>
      <Busy task={task} />
    </div>
  );
}
