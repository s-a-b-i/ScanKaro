import { useState } from 'react';
import { degrees } from '@cantoo/pdf-lib';
import { Busy, Button, Icon, Panel, Result, Segmented, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import type { ToolProps } from '../types';
import { FileBar, openLib, PageThumb, PdfInput, saveLib, StartAgain, usePdfDoc, type LoadedPdf } from './common';
import './pages.css';

type Scope = 'all' | 'some';

export default function RotatePdf({ tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const doc = usePdfDoc(file);
  const [scope, setScope] = useState<Scope>('all');
  const [angle, setAngle] = useState(90);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();

  const applies = (n: number) => scope === 'all' || chosen.has(n);

  const rotate = () =>
    task.run(async () => {
      const pdf = await openLib(file!.blob, file!.password);
      pdf.getPages().forEach((p, i) => {
        if (applies(i + 1)) p.setRotation(degrees((p.getRotation().angle + angle) % 360));
      });
      setOut([{ name: `${baseName(file!.name)} rotated.pdf`, blob: await saveLib(pdf) }]);
    }, 'Rotating…');

  if (out)
    return (
      <>
        <Result files={out} source={tool.label} />
        <StartAgain
          onClick={() => {
            setOut(null);
            setFile(null);
            setChosen(new Set());
          }}
        />
      </>
    );
  if (!file) return <PdfInput onReady={setFile} />;

  const count = scope === 'all' ? file.pages : chosen.size;
  return (
    <div className="pdf-stack">
      <FileBar file={file} onChange={() => setFile(null)} />
      <Panel>
        <div className="pdf-stack">
          <Segmented<number>
            value={angle}
            onChange={setAngle}
            options={[
              { value: 90, label: '90° right', icon: 'rotate_right' },
              { value: 180, label: '180°' },
              { value: 270, label: '90° left', icon: 'rotate_left' },
            ]}
          />
          <Segmented<Scope>
            value={scope}
            onChange={setScope}
            options={[
              { value: 'all', label: 'All pages' },
              { value: 'some', label: 'Chosen pages' },
            ]}
          />
          {scope === 'some' ? <p className="muted">Tap the pages to turn.</p> : null}
        </div>
      </Panel>
      {doc ? (
        <div className="pgrid">
          {Array.from({ length: file.pages }, (_, i) => i + 1).map((n) => {
            const on = applies(n);
            return (
              <button
                key={n}
                type="button"
                className={`pgrid-item${scope === 'some' && on ? ' on' : ''}`}
                disabled={scope === 'all'}
                onClick={() =>
                  setChosen((c) => {
                    const next = new Set(c);
                    if (next.has(n)) next.delete(n);
                    else next.add(n);
                    return next;
                  })
                }
              >
                <PageThumb doc={doc} page={n} width={110} rotation={on ? angle : 0} />
                <span className="pgrid-num">{n}</span>
                {scope === 'some' && on ? <Icon name="check_circle" className="pgrid-check" /> : null}
              </button>
            );
          })}
        </div>
      ) : (
        <span className="spinner" />
      )}
      <div className="pages-sticky">
        <Busy task={task} />
        <Button icon="rotate_right" disabled={!count || task.busy} onClick={() => void rotate()}>
          Rotate {count} page{count === 1 ? '' : 's'}
        </Button>
      </div>
    </div>
  );
}
