import { useEffect, useState } from 'react';
import { degrees } from '@cantoo/pdf-lib';
import { PDFDocument } from '../../lib/pdf';
import { Busy, Button, Icon, Note, Result, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import type { ToolProps } from '../types';
import { breathe, FileBar, openLib, PageThumb, PdfInput, saveLib, StartAgain, usePdfDoc, type LoadedPdf } from './common';
import './pages.css';

type Item = { key: number; src: number; rot: number };
let nextKey = 1;

export default function OrganizePages({ tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const doc = usePdfDoc(file);
  const [items, setItems] = useState<Item[]>([]);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();

  useEffect(() => {
    if (file) setItems(Array.from({ length: file.pages }, (_, i) => ({ key: nextKey++, src: i + 1, rot: 0 })));
  }, [file]);

  const move = (from: number, to: number) =>
    setItems((cur) => {
      if (to < 0 || to >= cur.length || from === to) return cur;
      const next = [...cur];
      const [x] = next.splice(from, 1);
      next.splice(to, 0, x);
      return next;
    });
  const patch = (i: number, fn: (it: Item) => Item | Item[] | null) =>
    setItems((cur) => cur.flatMap((it, j) => (j === i ? (fn(it) ?? []) : [it])));

  const changed = items.some((it, i) => it.src !== i + 1 || it.rot) || items.length !== file?.pages;

  const save = () =>
    task.run(async () => {
      const src = await openLib(file!.blob, file!.password);
      const outDoc = await PDFDocument.create();
      const copied = await outDoc.copyPages(
        src,
        items.map((it) => it.src - 1),
      );
      for (const [i, p] of copied.entries()) {
        const it = items[i];
        if (it.rot) p.setRotation(degrees((p.getRotation().angle + it.rot) % 360));
        outDoc.addPage(p);
        if (i % 20 === 0) {
          task.setProgress(i / copied.length);
          await breathe();
        }
      }
      setOut([{ name: `${baseName(file!.name)} organized.pdf`, blob: await saveLib(outDoc) }]);
    }, 'Saving…');

  if (out)
    return (
      <>
        <Result files={out} source={tool.label} />
        <StartAgain
          onClick={() => {
            setOut(null);
            setFile(null);
          }}
        />
      </>
    );
  if (!file) return <PdfInput onReady={setFile} />;

  return (
    <div className="pdf-stack">
      <FileBar file={file} onChange={() => setFile(null)} />
      <p className="muted">Drag pages to reorder them, or use the arrows. {items.length} pages.</p>
      {!items.length ? <Note icon="warning">Every page is deleted. Start again to get them back.</Note> : null}
      {doc ? (
        <div className="org-grid">
          {items.map((it, i) => (
            <div
              key={it.key}
              className={`org-item${drag === i ? ' dragging' : ''}${over === i && drag !== i ? ' over' : ''}`}
              draggable
              onDragStart={(e) => {
                setDrag(i);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(i));
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(i);
              }}
              onDragLeave={() => setOver((o) => (o === i ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                if (drag != null) move(drag, i);
                setDrag(null);
                setOver(null);
              }}
              onDragEnd={() => {
                setDrag(null);
                setOver(null);
              }}
            >
              <PageThumb doc={doc} page={it.src} width={120} rotation={it.rot} />
              <span className="org-num">
                {i + 1}
                {it.src !== i + 1 ? <small className="muted"> (was {it.src})</small> : null}
              </span>
              <div className="org-actions">
                <button className="icon-btn" aria-label="Move earlier" disabled={i === 0} onClick={() => move(i, i - 1)}>
                  <Icon name="chevron_left" />
                </button>
                <button className="icon-btn" aria-label="Rotate" onClick={() => patch(i, (x) => ({ ...x, rot: (x.rot + 90) % 360 }))}>
                  <Icon name="rotate_right" />
                </button>
                <button className="icon-btn" aria-label="Duplicate" onClick={() => patch(i, (x) => [x, { ...x, key: nextKey++ }])}>
                  <Icon name="content_copy" />
                </button>
                <button className="icon-btn" aria-label="Delete" onClick={() => patch(i, () => null)}>
                  <Icon name="delete" />
                </button>
                <button className="icon-btn" aria-label="Move later" disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>
                  <Icon name="chevron_right" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <span className="spinner" />
      )}
      <div className="pages-sticky">
        <Busy task={task} />
        <div className="pdf-row">
          <Button icon="save" disabled={!items.length || !changed || task.busy} onClick={() => void save()}>
            Save PDF
          </Button>
          <Button
            kind="ghost"
            icon="undo"
            disabled={!changed}
            onClick={() => setItems(Array.from({ length: file.pages }, (_, i) => ({ key: nextKey++, src: i + 1, rot: 0 })))}
          >
            Reset
          </Button>
        </div>
      </div>
    </div>
  );
}
