import { useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, FileIcon, FilePicker, Icon, useTask, type PickedFile } from '../../lib/ui';
import { addFile, formatSize } from '../../lib/store';
import { go, openTool } from '../../lib/router';
import { StartAgain } from './common';
import './pdf.css';
import './docs.css';

type Imported = { id: string; name: string; size: number };

async function looksLikePdf(blob: Blob) {
  const head = new TextDecoder('latin1').decode(await blob.slice(0, 1024).arrayBuffer());
  return head.includes('%PDF-');
}

export default function ImportPdf({ tool: _tool }: ToolProps) {
  const [done, setDone] = useState<Imported[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const task = useTask();

  const take = (files: PickedFile[]) =>
    task.run(async () => {
      const ok: Imported[] = [];
      const bad: string[] = [];
      for (const [i, f] of files.entries()) {
        task.setProgress(i / files.length);
        if (f.id) {
          // Already in Files.
          ok.push({ id: f.id, name: f.name, size: f.blob.size });
          continue;
        }
        if (!(await looksLikePdf(f.blob))) {
          bad.push(f.name);
          continue;
        }
        const blob = f.blob.type === 'application/pdf' ? f.blob : new Blob([f.blob], { type: 'application/pdf' });
        const saved = await addFile(blob, f.name, { source: 'Import PDF' });
        ok.push({ id: saved.id, name: saved.name, size: saved.size });
      }
      setDone((d) => [...ok, ...d]);
      setSkipped(bad);
    }, 'Adding to Files…');

  return (
    <div className="pdf-stack">
      <FilePicker
        accept="application/pdf,.pdf"
        multiple
        onPick={(fs) => void take(fs)}
        label="Choose PDFs to add"
        hint="They are kept in Files on this device. Nothing is uploaded."
        compact={done.length > 0}
      />
      <Busy task={task} />
      {skipped.length ? (
        <div className="note error">
          <Icon name="error" /> Not a PDF, so not added: {skipped.join(', ')}
        </div>
      ) : null}
      {done.length ? (
        <section className="result">
          <div className="result-head">
            <Icon name="check_circle" />
            <strong>
              Added {done.length} PDF{done.length === 1 ? '' : 's'}
            </strong>
            <span className="muted">In Files</span>
          </div>
          <div className="pdf-imported">
            {done.map((f) => (
              <div key={f.id} className="pdf-imported-row">
                <FileIcon kind="pdf" />
                <span className="pick-name">{f.name}</span>
                <small className="muted">{formatSize(f.size)}</small>
                <Button small kind="ghost" icon="visibility" onClick={() => openTool('openPdf', [f.id])}>
                  Open
                </Button>
                <button className="icon-btn" title="Show in Files" aria-label="Show in Files" onClick={() => go(`/files?show=${f.id}`)}>
                  <Icon name="folder_open" />
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {done.length ? (
        <StartAgain
          onClick={() => {
            setDone([]);
            setSkipped([]);
          }}
        />
      ) : null}
    </div>
  );
}
