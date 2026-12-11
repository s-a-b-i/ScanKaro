import { useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, Note, Panel, Result, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { FileBar, PdfInput, StartAgain, openLib, saveLib, type LoadedPdf } from './common';

export default function LockPdf({ tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();

  const reset = () => {
    setFile(null);
    setOut(null);
    setPw('');
    setPw2('');
    task.setError(null);
  };

  const mismatch = pw2.length > 0 && pw !== pw2;
  const lock = () =>
    task.run(async () => {
      if (!file) return;
      if (pw.length < 4) throw new Error('Use a password of at least 4 characters');
      if (pw !== pw2) throw new Error('The two passwords are not the same');
      const doc = await openLib(file.blob, file.password);
      doc.encrypt({
        userPassword: pw,
        ownerPassword: pw,
        permissions: {
          printing: 'highResolution',
          modifying: true,
          copying: true,
          annotating: true,
          fillingForms: true,
          contentAccessibility: true,
          documentAssembly: true,
        },
      });
      const blob = await saveLib(doc, false);
      setOut([{ name: `${baseName(file.name)} (locked).pdf`, blob }]);
    }, 'Locking…');

  if (out)
    return (
      <>
        <Note icon="lock">Keep the password safe. Without it, the PDF cannot be opened.</Note>
        <Result files={out} source={tool.label} />
        <StartAgain onClick={reset} />
      </>
    );

  if (!file) return <PdfInput onReady={setFile} />;

  return (
    <div className="pdf-stack">
      <FileBar file={file} onChange={reset} />
      <Panel title="Password">
        <div className="pdf-stack">
          <Field label="Password">
            <input type={show ? 'text' : 'password'} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
          </Field>
          <Field label="Type it again" hint={mismatch ? 'The passwords are not the same' : undefined}>
            <input type={show ? 'text' : 'password'} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
          </Field>
          <label className="pdf-row">
            <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show password
          </label>
        </div>
      </Panel>
      <Note>The PDF is encrypted with AES-256. Anyone opening it will need this password.</Note>
      <Busy task={task} />
      <Button icon="lock" onClick={() => void lock()} disabled={task.busy || !pw || pw !== pw2}>
        Lock PDF
      </Button>
    </div>
  );
}
