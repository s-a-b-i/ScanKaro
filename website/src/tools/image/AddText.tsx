import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, FilePicker, Icon, Panel, Range, Result, Segmented, useTask, type PickedFile } from '../../lib/ui';
import { IMAGE_ACCEPT, StartAgain, openImage, usePicked } from './common';
import { encodeLike } from './Resize';

type Effect = 'none' | 'outline' | 'shadow';
type Item = { id: number; text: string; x: number; y: number; size: number; font: string; color: string; bold: boolean; effect: Effect };

const FONTS = [
  { value: 'Inter, sans-serif', label: 'Inter' },
  { value: "'Inter Tight', sans-serif", label: 'Inter Tight' },
  { value: 'Arial, Helvetica, sans-serif', label: 'Arial' },
  { value: 'Georgia, serif', label: 'Georgia' },
  { value: "'Times New Roman', Times, serif", label: 'Times' },
  { value: "'Courier New', Courier, monospace", label: 'Courier' },
  { value: "Impact, 'Arial Black', sans-serif", label: 'Impact' },
];

const light = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 140;
};

function drawItems(c: HTMLCanvasElement, items: Item[]) {
  const ctx = c.getContext('2d')!;
  for (const it of items) {
    if (!it.text.trim()) continue;
    const fs = it.size * c.width;
    ctx.save();
    ctx.font = `${it.bold ? 700 : 400} ${fs}px ${it.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = it.text.split('\n');
    const lh = fs * 1.2;
    const y0 = it.y * c.height - ((lines.length - 1) * lh) / 2;
    lines.forEach((line, i) => {
      const x = it.x * c.width;
      const y = y0 + i * lh;
      if (it.effect === 'shadow') {
        ctx.shadowColor = 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = fs * 0.15;
        ctx.shadowOffsetY = fs * 0.05;
      }
      if (it.effect === 'outline') {
        ctx.lineJoin = 'round';
        ctx.lineWidth = fs * 0.12;
        ctx.strokeStyle = light(it.color) ? '#000' : '#fff';
        ctx.strokeText(line, x, y);
      }
      ctx.fillStyle = it.color;
      ctx.fillText(line, x, y);
    });
    ctx.restore();
  }
}

function Editor({ file, onDone }: { file: PickedFile; onDone: (f: PickedFile) => void }) {
  const task = useTask();
  const [full, setFull] = useState<HTMLCanvasElement | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [boxW, setBoxW] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; px: number; py: number; x: number; y: number; moved: boolean } | null>(null);
  const nextId = useRef(1);
  const url = useMemo(() => URL.createObjectURL(file.blob), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  useEffect(() => {
    void task.run(async () => setFull(await openImage(file)), 'Opening…');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [full]);

  const cur = items.find((i) => i.id === sel) ?? null;
  const update = (patch: Partial<Item>) => setItems((list) => list.map((i) => (i.id === sel ? { ...i, ...patch } : i)));

  const add = (x: number, y: number) => {
    const id = nextId.current++;
    const last = items[items.length - 1];
    setItems([
      ...items,
      { id, text: 'Your text', x, y, size: last?.size ?? 0.07, font: last?.font ?? FONTS[0].value, color: last?.color ?? '#ffffff', bold: last?.bold ?? true, effect: last?.effect ?? 'shadow' },
    ]);
    setSel(id);
  };

  const onBoxClick = (e: React.MouseEvent) => {
    const r = box.current!.getBoundingClientRect();
    if (sel != null) {
      setSel(null);
      return;
    }
    add((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };

  const onItemDown = (e: React.PointerEvent, it: Item) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setSel(it.id);
    drag.current = { id: it.id, px: e.clientX, py: e.clientY, x: it.x, y: it.y, moved: false };
  };
  const onItemMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const r = box.current!.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, d.x + (e.clientX - d.px) / r.width));
    const ny = Math.max(0, Math.min(1, d.y + (e.clientY - d.py) / r.height));
    d.moved = true;
    setItems((list) => list.map((i) => (i.id === d.id ? { ...i, x: nx, y: ny } : i)));
  };

  const save = () =>
    task.run(async () => {
      if (!full) return;
      await Promise.all(items.map((i) => document.fonts.load(`${i.bold ? 700 : 400} 40px ${i.font}`).catch(() => [])));
      const c = document.createElement('canvas');
      c.width = full.width;
      c.height = full.height;
      c.getContext('2d')!.drawImage(full, 0, 0);
      drawItems(c, items);
      onDone(await encodeLike(c, file));
    }, 'Saving…');

  if (!full) return <Busy task={task} />;

  return (
    <div className="ik-stack">
      <div className="ik-text-wrap">
        <div ref={box} className="ik-text-stage" onClick={onBoxClick}>
          <img src={url} alt="" draggable={false} />
          {items.map((it) => {
            const fs = it.size * boxW;
            const stroke = it.effect === 'outline' ? `${fs * 0.12}px ${light(it.color) ? '#000' : '#fff'}` : undefined;
            return (
              <div
                key={it.id}
                className={`ik-text-item${it.id === sel ? ' on' : ''}`}
                style={{
                  left: `${it.x * 100}%`,
                  top: `${it.y * 100}%`,
                  fontSize: fs,
                  fontFamily: it.font,
                  fontWeight: it.bold ? 700 : 400,
                  color: it.color,
                  WebkitTextStroke: stroke,
                  paintOrder: 'stroke fill',
                  textShadow: it.effect === 'shadow' ? `0 ${fs * 0.05}px ${fs * 0.15}px rgba(0,0,0,0.6)` : undefined,
                }}
                onPointerDown={(e) => onItemDown(e, it)}
                onPointerMove={onItemMove}
                onPointerUp={() => (drag.current = null)}
                onPointerCancel={() => (drag.current = null)}
                onClick={(e) => e.stopPropagation()}
              >
                {it.text || ' '}
              </div>
            );
          })}
        </div>
      </div>
      <p className="muted ik-small">
        <Icon name="touch_app" /> Tap the image to add text. Drag text to move it.
      </p>
      {cur ? (
        <Panel>
          <Field label="Text">
            <textarea rows={2} value={cur.text} onChange={(e) => update({ text: e.target.value })} />
          </Field>
          <div className="ik-grid2">
            <Field label="Font">
              <select value={cur.font} onChange={(e) => update({ font: e.target.value })}>
                {FONTS.map((f) => (
                  <option key={f.label} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Colour">
              <input type="color" value={cur.color} onChange={(e) => update({ color: e.target.value })} />
            </Field>
          </div>
          <Range label="Size" value={Math.round(cur.size * 1000)} min={15} max={300} onChange={(v) => update({ size: v / 1000 })} />
          <Field label="Style">
            <Segmented
              value={cur.effect}
              onChange={(v) => update({ effect: v })}
              options={[
                { value: 'none', label: 'Plain' },
                { value: 'outline', label: 'Outline' },
                { value: 'shadow', label: 'Shadow' },
              ]}
            />
          </Field>
          <div className="ik-row">
            <Button kind={cur.bold ? 'primary' : 'soft'} small icon="format_bold" onClick={() => update({ bold: !cur.bold })}>
              Bold
            </Button>
            <Button
              kind="danger"
              small
              icon="delete"
              onClick={() => {
                setItems(items.filter((i) => i.id !== sel));
                setSel(null);
              }}
            >
              Delete
            </Button>
            <Button kind="ghost" small onClick={() => setSel(null)}>
              Done
            </Button>
          </div>
        </Panel>
      ) : (
        <div className="ik-row">
          <Button kind="soft" icon="add" onClick={() => add(0.5, 0.5)}>
            Add text
          </Button>
        </div>
      )}
      <Busy task={task} />
      <div className="ik-row">
        <Button icon="check" disabled={task.busy || !items.some((i) => i.text.trim())} onClick={() => void save()}>
          Save
        </Button>
      </div>
    </div>
  );
}

export default function AddText({ tool }: ToolProps) {
  const [files, setFiles] = usePicked();
  const [out, setOut] = useState<PickedFile | null>(null);
  const reset = () => {
    setFiles([]);
    setOut(null);
  };
  if (out)
    return (
      <div className="ik-stack">
        <Result files={[out]} source={tool.label} />
        <StartAgain onClick={reset} />
      </div>
    );
  if (!files.length) return <FilePicker accept={IMAGE_ACCEPT} onPick={setFiles} label="Choose an image" />;
  return <Editor file={files[0]} onDone={setOut} />;
}
