import { useEffect, useRef, useState } from 'react';
import { EXT_BUILD } from '../../lib/build';
import type { ToolProps } from '../types';
import { Busy, Button, FileList, FilePicker, Note, Panel, Result, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { extractPages, releaseOcr } from './ocr';
import { LangSelect, StartAgain, TextBox, textBlob } from './common';
import './scan.css';

export const DOC_ACCEPT = 'image/*,application/pdf,.pdf';

export default function ExtractText({ tool }: ToolProps) {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [langs, setLangs] = useState('eng');
  const [text, setText] = useState<string | null>(null);
  const [info, setInfo] = useState('');
  const [saved, setSaved] = useState<PickedFile[] | null>(null);
  const task = useTask();
  const initial = useInitialFiles();
  const stop = useRef({ cancelled: false });

  useEffect(() => {
    if (initial?.length) setFiles(initial);
  }, [initial]);
  useEffect(() => () => releaseOcr(), []);

  const run = () =>
    void task.run(async () => {
      stop.current = { cancelled: false };
      const pages = await extractPages(files, {
        langs,
        signal: stop.current,
        onProgress: (label, f) => {
          task.setLabel(label);
          task.setProgress(f);
        },
      });
      const multi = pages.length > 1;
      setText(pages.map((p) => (multi ? `--- ${p.name} ---\n${p.text}` : p.text)).join('\n\n').trim());
      const ocr = pages.filter((p) => p.ocr).length;
      setInfo(`${pages.length} page${pages.length === 1 ? '' : 's'} read${ocr && ocr < pages.length ? `, ${ocr} by OCR` : ocr ? ' by OCR' : ' from the PDF text'}.`);
    }, 'Getting ready…');

  const reset = () => {
    setFiles([]);
    setText(null);
    setSaved(null);
  };

  const name = `${files[0] ? baseName(files[0].name) : 'Text'}.txt`;

  if (saved)
    return (
      <div className="sk-tool">
        <Result files={saved} source={tool.label} />
        <StartAgain onClick={reset} />
      </div>
    );

  if (text != null)
    return (
      <div className="sk-tool">
        <Panel title="Text">
          <p className="muted sk-small">{info} You can edit it before saving.</p>
          {!text.trim() ? <Note icon="warning">No text was found. Try another language or a sharper scan.</Note> : null}
          <TextBox value={text} onChange={setText} name={name} rows={16} />
          <div className="sk-row wrap" style={{ marginTop: 8 }}>
            <Button icon="save" onClick={() => setSaved([{ name, blob: textBlob(text) }])} disabled={!text.trim()}>
              {EXT_BUILD ? 'Save' : 'Save to Files'}
            </Button>
          </div>
        </Panel>
        <StartAgain onClick={reset} />
      </div>
    );

  return (
    <div className="sk-tool">
      {files.length ? (
        <Panel>
          <FileList files={files} onChange={setFiles} reorder />
          <FilePicker accept={DOC_ACCEPT} multiple onPick={(f) => setFiles((x) => [...x, ...f])} compact label="Add more" />
        </Panel>
      ) : (
        <FilePicker accept={DOC_ACCEPT} multiple onPick={setFiles} label="Choose images or PDFs" hint="Photos, scans or PDF files" />
      )}
      <Panel>
        <LangSelect value={langs} onChange={setLangs} />
        <p className="muted sk-small">PDF pages that already have text are read directly. Scanned pages are read with OCR in your browser; the language data downloads the first time.</p>
        <div className="sk-row wrap">
          <Button icon="text_snippet" onClick={run} disabled={!files.length || task.busy}>
            Extract text
          </Button>
          {task.busy ? (
            <Button kind="ghost" onClick={() => (stop.current.cancelled = true)}>
              Stop
            </Button>
          ) : null}
        </div>
      </Panel>
      <Busy task={task} />
    </div>
  );
}
