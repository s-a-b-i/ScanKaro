import { useEffect, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, Panel, Result, useTask, type PickedFile } from '../../lib/ui';
import { FileBar, PdfInput, StartAgain, openLib, saveLib, type LoadedPdf } from './common';

type Info = { title: string; author: string; subject: string; keywords: string; creator: string };
const EMPTY: Info = { title: '', author: '', subject: '', keywords: '', creator: '' };

export default function EditInfo({ tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const [info, setInfo] = useState<Info>(EMPTY);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();

  useEffect(() => {
    if (!file) return;
    void task.run(async () => {
      const doc = await openLib(file.blob, file.password);
      setInfo({
        title: doc.getTitle() ?? '',
        author: doc.getAuthor() ?? '',
        subject: doc.getSubject() ?? '',
        keywords: doc.getKeywords() ?? '',
        creator: doc.getCreator() ?? '',
      });
    }, 'Reading…');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const reset = () => {
    setFile(null);
    setInfo(EMPTY);
    setOut(null);
    task.setError(null);
  };

  const save = () =>
    task.run(async () => {
      if (!file) return;
      const doc = await openLib(file.blob, file.password);
      doc.setTitle(info.title.trim());
      doc.setAuthor(info.author.trim());
      doc.setSubject(info.subject.trim());
      doc.setKeywords(
        info.keywords
          .split(/[,;]/)
          .map((k) => k.trim())
          .filter(Boolean),
      );
      doc.setCreator(info.creator.trim());
      doc.setModificationDate(new Date());
      const blob = await saveLib(doc);
      setOut([{ name: file.name, blob }]);
    }, 'Saving…');

  if (out)
    return (
      <>
        <Result files={out} source={tool.label} />
        <StartAgain onClick={reset} />
      </>
    );

  if (!file) return <PdfInput onReady={setFile} />;

  const set = (k: keyof Info) => (e: { target: { value: string } }) => setInfo((i) => ({ ...i, [k]: e.target.value }));
  return (
    <div className="pdf-stack">
      <FileBar file={file} onChange={reset} />
      <Panel title="Document info">
        <div className="pdf-stack">
          <Field label="Title">
            <input value={info.title} onChange={set('title')} />
          </Field>
          <Field label="Author">
            <input value={info.author} onChange={set('author')} />
          </Field>
          <Field label="Subject">
            <input value={info.subject} onChange={set('subject')} />
          </Field>
          <Field label="Keywords" hint="Separate with commas">
            <input value={info.keywords} onChange={set('keywords')} />
          </Field>
          <Field label="Creator" hint="The app the document was made with">
            <input value={info.creator} onChange={set('creator')} />
          </Field>
        </div>
      </Panel>
      <Busy task={task} />
      <Button icon="save" onClick={() => void save()} disabled={task.busy}>
        Save info
      </Button>
    </div>
  );
}
