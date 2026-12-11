import { useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, FilePicker, Note, Panel, Result, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { PDFDocument } from '../../lib/pdf';
import { FileBar, StartAgain, isPdfFile, saveLib } from './common';

/** 'locked' needs a password, 'owner' has restrictions only (opens without one), 'open' has no encryption. */
async function lockState(blob: Blob): Promise<'locked' | 'owner' | 'open'> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const raw = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  if (!raw.isEncrypted) return 'open';
  try {
    await PDFDocument.load(bytes, { password: '', updateMetadata: false });
    return 'owner';
  } catch {
    return 'locked';
  }
}

export default function UnlockPdf({ tool }: ToolProps) {
  const initial = useInitialFiles();
  const took = useRef(false);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [state, setState] = useState<'locked' | 'owner' | 'open' | null>(null);
  const [pw, setPw] = useState('');
  const [wrong, setWrong] = useState(false);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();

  const take = (f: PickedFile) =>
    task.run(async () => {
      setFile(f);
      setState(null);
      setWrong(false);
      try {
        setState(await lockState(f.blob));
      } catch {
        setFile(null);
        throw new Error(`Could not read ${f.name}. It may be damaged or not a PDF.`);
      }
    }, 'Checking…');

  useEffect(() => {
    if (took.current || !initial?.length) return;
    const f = initial.find(isPdfFile);
    if (f) {
      took.current = true;
      void take(f);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  const reset = () => {
    setFile(null);
    setState(null);
    setOut(null);
    setPw('');
    setWrong(false);
    task.setError(null);
  };

  const unlock = () =>
    task.run(async () => {
      if (!file) return;
      setWrong(false);
      const bytes = new Uint8Array(await file.blob.arrayBuffer());
      let doc: PDFDocument;
      try {
        doc = await PDFDocument.load(bytes, { password: state === 'owner' ? '' : pw, updateMetadata: false });
      } catch (e) {
        if (/password/i.test(String((e as Error)?.message))) {
          setWrong(true);
          return;
        }
        throw e;
      }
      const blob = await saveLib(doc);
      setOut([{ name: `${baseName(file.name)} (unlocked).pdf`, blob }]);
    }, 'Unlocking…');

  if (out)
    return (
      <>
        <Result files={out} source={tool.label} />
        <StartAgain onClick={reset} />
      </>
    );

  if (!file)
    return (
      <>
        <FilePicker accept="application/pdf,.pdf" onPick={(fs) => fs[0] && void take(fs[0])} label="Choose a locked PDF" />
        <Busy task={task} />
      </>
    );

  return (
    <div className="pdf-stack">
      <FileBar file={file} onChange={reset} />
      {state === 'open' ? (
        <Note icon="lock_open">This PDF has no password. There is nothing to remove.</Note>
      ) : state === 'owner' ? (
        <>
          <Note>This PDF opens without a password but has limits on printing or copying. Unlocking removes them.</Note>
          <Button icon="lock_open" onClick={() => void unlock()} disabled={task.busy}>
            Remove limits
          </Button>
        </>
      ) : state === 'locked' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void unlock();
          }}
          className="pdf-stack"
        >
          <Panel title="Password">
            <Field label="Password of this PDF">
              <input
                type="password"
                value={pw}
                autoFocus
                autoComplete="off"
                onChange={(e) => {
                  setPw(e.target.value);
                  setWrong(false);
                }}
              />
            </Field>
          </Panel>
          {wrong ? (
            <div className="note error">That password is not right. Check it, including capital letters, and try again.</div>
          ) : null}
          <Button type="submit" icon="lock_open" disabled={task.busy || !pw}>
            Unlock PDF
          </Button>
        </form>
      ) : null}
      <Busy task={task} />
    </div>
  );
}
