import { useEffect, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, FileList, FilePicker, Note, Panel, Result, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { imagesToPdf } from '../../lib/pdf';
import { baseName } from '../../lib/download';
import { htmlToPageCanvases } from './htmlPages';
import { StartAgain } from './common';
import './scan.css';

const ACCEPT = '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export default function WordToPdf({ tool }: ToolProps) {
  const [file, setFile] = useState<PickedFile | null>(null);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const [warnings, setWarnings] = useState(0);
  const task = useTask();
  const initial = useInitialFiles();
  useEffect(() => {
    if (initial?.[0]) setFile(initial[0]);
  }, [initial]);

  const run = () =>
    void task.run(async () => {
      if (!file) return;
      if (/\.doc$/i.test(file.name)) throw new Error('Old .doc files are not supported. Save it as .docx first.');
      const mod = (await import('mammoth')) as unknown as { convertToHtml?: typeof import('mammoth').convertToHtml; default?: typeof import('mammoth') };
      const convert = mod.convertToHtml ?? mod.default!.convertToHtml;
      task.setLabel('Reading the document…');
      const res = await convert({ arrayBuffer: await file.blob.arrayBuffer() });
      setWarnings(res.messages.filter((m) => m.type === 'warning').length);
      if (!res.value.trim()) throw new Error('This document looks empty.');
      task.setLabel('Laying out pages…');
      const pages = await htmlToPageCanvases(res.value, {
        onPage: (d, t) => {
          task.setLabel(`Page ${d} of ${t}`);
          task.setProgress(d / t);
        },
      });
      task.setLabel('Making the PDF…');
      const blob = await imagesToPdf(pages, { size: 'A4', fit: 'page', margin: 0, quality: 0.9 });
      setOut([{ name: `${baseName(file.name)}.pdf`, blob }]);
    }, 'Getting ready…');

  if (out)
    return (
      <div className="sk-tool">
        <Result files={out} source={tool.label} />
        {warnings ? <Note>Some parts of the document (like text boxes or special fonts) may look a little different.</Note> : null}
        <StartAgain
          onClick={() => {
            setOut(null);
            setFile(null);
          }}
        />
      </div>
    );

  return (
    <div className="sk-tool">
      {file ? (
        <Panel>
          <FileList files={[file]} onChange={(f) => setFile(f[0] ?? null)} />
        </Panel>
      ) : (
        <FilePicker accept={ACCEPT} onPick={(f) => setFile(f[0])} label="Choose a Word file" hint=".docx files" />
      )}
      <Panel>
        <p className="muted sk-small">Headings, lists, tables and pictures are kept. Pages are made in your browser; text in the PDF is an image.</p>
        <Button icon="picture_as_pdf" onClick={run} disabled={!file || task.busy}>
          Convert to PDF
        </Button>
      </Panel>
      <Busy task={task} />
    </div>
  );
}
