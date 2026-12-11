import { useEffect, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, FilePicker, Icon, Panel, Result, Segmented, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { imagesToPdf } from '../../lib/pdf';
import { blobToCanvas } from '../../lib/image';
import { baseName, stampName } from '../../lib/download';
import { rotateCanvas } from './core';
import { canvasesToSizedPdf, StartAgain } from './common';
import './scan.css';

type Item = { id: string; file: PickedFile; url: string; rot: number };
const uid = () => Math.random().toString(36).slice(2, 10);

export default function ImportImages({ tool }: ToolProps) {
  const [items, setItems] = useState<Item[]>([]);
  const [size, setSize] = useState<'A4' | 'Letter' | 'fit'>('A4');
  const [margin, setMargin] = useState<'none' | 'small'>('small');
  const [name, setName] = useState(() => baseName(stampName('Document', 'pdf')));
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();
  const initial = useInitialFiles();

  const add = (files: PickedFile[]) =>
    setItems((xs) => [...xs, ...files.filter((f) => f.blob.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name)).map((f) => ({ id: uid(), file: f, url: URL.createObjectURL(f.blob), rot: 0 }))]);

  useEffect(() => {
    if (initial?.length) add(initial);
  }, [initial]);
  useEffect(() => () => items.forEach((i) => URL.revokeObjectURL(i.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const move = (i: number, d: number) =>
    setItems((xs) => {
      const n = [...xs];
      const [x] = n.splice(i, 1);
      n.splice(i + d, 0, x);
      return n;
    });

  const run = () =>
    void task.run(async () => {
      const canvases: HTMLCanvasElement[] = [];
      for (const [i, it] of items.entries()) {
        task.setLabel(`Image ${i + 1} of ${items.length}`);
        task.setProgress(i / items.length);
        canvases.push(rotateCanvas(await blobToCanvas(it.file.blob, 3000), it.rot));
      }
      task.setLabel('Making the PDF…');
      const blob =
        size === 'fit'
          ? await canvasesToSizedPdf(canvases, canvases.map((c) => [(c.width * 72) / 200, (c.height * 72) / 200]))
          : await imagesToPdf(canvases, { size, fit: 'page', margin: margin === 'none' ? 0 : 24, quality: 0.88 });
      setOut([{ name: `${name.trim() || 'Document'}.pdf`, blob }]);
    }, 'Getting ready…');

  if (out)
    return (
      <div className="sk-tool">
        <Result files={out} source={tool.label} />
        <StartAgain
          onClick={() => {
            setOut(null);
            setItems([]);
            setName(baseName(stampName('Document', 'pdf')));
          }}
        />
      </div>
    );

  return (
    <div className="sk-tool">
      {items.length ? (
        <Panel title={`Pages (${items.length})`}>
          <div className="sk-grid-thumbs">
            {items.map((it, i) => (
              <figure key={it.id}>
                <img src={it.url} alt={it.file.name} style={{ transform: `rotate(${it.rot}deg)` }} />
                <figcaption>{i + 1}</figcaption>
                <div className="sk-thumb-actions">
                  <button aria-label="Move earlier" disabled={i === 0} onClick={() => move(i, -1)}>
                    <Icon name="chevron_left" />
                  </button>
                  <button aria-label="Rotate" onClick={() => setItems((xs) => xs.map((x) => (x.id === it.id ? { ...x, rot: (x.rot + 90) % 360 } : x)))}>
                    <Icon name="rotate_right" />
                  </button>
                  <button
                    aria-label="Remove"
                    onClick={() => {
                      URL.revokeObjectURL(it.url);
                      setItems((xs) => xs.filter((x) => x.id !== it.id));
                    }}
                  >
                    <Icon name="close" />
                  </button>
                  <button aria-label="Move later" disabled={i === items.length - 1} onClick={() => move(i, 1)}>
                    <Icon name="chevron_right" />
                  </button>
                </div>
              </figure>
            ))}
          </div>
          <div style={{ marginTop: 10 }}>
            <FilePicker accept="image/*" multiple compact label="Add more photos" onPick={add} />
          </div>
        </Panel>
      ) : (
        <FilePicker accept="image/*" multiple onPick={add} label="Choose photos" hint="They become the pages of one PDF, in order" />
      )}
      <Panel>
        <Field label="File name">
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Page size">
          <Segmented
            value={size}
            onChange={setSize}
            options={[
              { value: 'A4', label: 'A4' },
              { value: 'Letter', label: 'Letter' },
              { value: 'fit', label: 'Fit to image' },
            ]}
          />
        </Field>
        {size !== 'fit' ? (
          <Field label="Margin">
            <Segmented
              value={margin}
              onChange={setMargin}
              options={[
                { value: 'small', label: 'Small' },
                { value: 'none', label: 'None' },
              ]}
            />
          </Field>
        ) : null}
        <Button icon="picture_as_pdf" onClick={run} disabled={!items.length || task.busy}>
          Make PDF
        </Button>
      </Panel>
      <Busy task={task} />
    </div>
  );
}
