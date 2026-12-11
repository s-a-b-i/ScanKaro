import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, FilePicker, Panel, Result, Segmented, useTask, type PickedFile } from '../../lib/ui';
import { makeCanvas } from '../../lib/image';
import { IMAGE_ACCEPT, StartAgain, openImage, usePicked } from './common';
import { encodeLike } from './Resize';

type R = { x: number; y: number; w: number; h: number };
const RATIOS: { value: string; label: string; r: number | null }[] = [
  { value: 'free', label: 'Free', r: null },
  { value: '1:1', label: '1:1', r: 1 },
  { value: '4:3', label: '4:3', r: 4 / 3 },
  { value: '3:4', label: '3:4', r: 3 / 4 },
  { value: '16:9', label: '16:9', r: 16 / 9 },
  { value: '9:16', label: '9:16', r: 9 / 16 },
  { value: '4:5', label: '4:5', r: 4 / 5 },
];
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function centered(W: number, H: number, r: number | null, frac = 0.8): R {
  let w = W * frac;
  let h = H * frac;
  if (r) {
    if (w / h > r) w = h * r;
    else h = w / r;
  }
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

function resize(s: R, hd: string, dx: number, dy: number, ratio: number | null, W: number, H: number): R {
  const min = Math.max(8, Math.min(W, H) * 0.03);
  let l = s.x;
  let t = s.y;
  let r = s.x + s.w;
  let b = s.y + s.h;
  if (hd.includes('w')) l = clamp(l + dx, 0, r - min);
  if (hd.includes('e')) r = clamp(r + dx, l + min, W);
  if (hd.includes('n')) t = clamp(t + dy, 0, b - min);
  if (hd.includes('s')) b = clamp(b + dy, t + min, H);
  if (!ratio) return { x: l, y: t, w: r - l, h: b - t };
  let nw = r - l;
  let nh = b - t;
  if (hd === 'e' || hd === 'w') nh = nw / ratio;
  else if (hd === 'n' || hd === 's') nw = nh * ratio;
  else if (nw / nh > ratio) nh = nw / ratio;
  else nw = nh * ratio;
  // Which side stays put.
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2;
  const ax = hd.includes('w') ? 'r' : hd.includes('e') ? 'l' : 'c';
  const ay = hd.includes('n') ? 'b' : hd.includes('s') ? 't' : 'c';
  const right = s.x + s.w;
  const bottom = s.y + s.h;
  const maxW = ax === 'r' ? right : ax === 'l' ? W - s.x : 2 * Math.min(cx, W - cx);
  const maxH = ay === 'b' ? bottom : ay === 't' ? H - s.y : 2 * Math.min(cy, H - cy);
  const k = Math.min(1, maxW / nw, maxH / nh);
  nw *= k;
  nh *= k;
  if (nw < min || nh < min) return s;
  const x = ax === 'r' ? right - nw : ax === 'l' ? s.x : cx - nw / 2;
  const y = ay === 'b' ? bottom - nh : ay === 't' ? s.y : cy - nh / 2;
  return { x, y, w: nw, h: nh };
}

function Editor({ file, onDone }: { file: PickedFile; onDone: (f: PickedFile) => void }) {
  const [full, setFull] = useState<HTMLCanvasElement | null>(null);
  const [ratio, setRatio] = useState('free');
  const [rect, setRect] = useState<R | null>(null);
  const task = useTask();
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ hd: string; px: number; py: number; start: R } | null>(null);
  const url = useMemo(() => URL.createObjectURL(file.blob), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  useEffect(() => {
    void task.run(async () => {
      const c = await openImage(file);
      setFull(c);
      setRect(centered(c.width, c.height, null, 0.9));
    }, 'Opening…');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const r = RATIOS.find((x) => x.value === ratio)!.r;
  const W = full?.width ?? 1;
  const H = full?.height ?? 1;

  const onDown = (e: React.PointerEvent, hd: string) => {
    if (!rect) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { hd, px: e.clientX, py: e.clientY, start: rect };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !box.current) return;
    const scale = W / box.current.getBoundingClientRect().width;
    const dx = (e.clientX - d.px) * scale;
    const dy = (e.clientY - d.py) * scale;
    if (d.hd === 'move') setRect({ ...d.start, x: clamp(d.start.x + dx, 0, W - d.start.w), y: clamp(d.start.y + dy, 0, H - d.start.h) });
    else setRect(resize(d.start, d.hd, dx, dy, r, W, H));
  };
  const onUp = () => (drag.current = null);

  const save = () =>
    task.run(async () => {
      if (!full || !rect) return;
      const [c, ctx] = makeCanvas(rect.w, rect.h);
      ctx.drawImage(full, rect.x, rect.y, rect.w, rect.h, 0, 0, c.width, c.height);
      onDone(await encodeLike(c, file));
    }, 'Cropping…');

  if (!full || !rect) return <Busy task={task} />;
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;

  return (
    <div className="ik-stack">
      <div className="ik-crop-wrap">
        <div ref={box} className="ik-crop" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <img src={url} alt="" draggable={false} />
          <div
            className="ik-crop-box"
            style={{ left: pct(rect.x, W), top: pct(rect.y, H), width: pct(rect.w, W), height: pct(rect.h, H) }}
            onPointerDown={(e) => onDown(e, 'move')}
          >
            <i className="ik-third v1" />
            <i className="ik-third v2" />
            <i className="ik-third h1" />
            <i className="ik-third h2" />
            {HANDLES.map((hd) => (
              <span key={hd} className={`ik-h ik-h-${hd}`} onPointerDown={(e) => onDown(e, hd)} />
            ))}
          </div>
        </div>
      </div>
      <Panel>
        <Segmented
          value={ratio}
          onChange={(v) => {
            setRatio(v);
            setRect(centered(W, H, RATIOS.find((x) => x.value === v)!.r, 0.9));
          }}
          options={RATIOS.map(({ value, label }) => ({ value, label }))}
        />
        <p className="muted ik-small">
          {Math.round(rect.w)} × {Math.round(rect.h)} px. Drag the box or its edges.
        </p>
      </Panel>
      <Busy task={task} />
      <div className="ik-row">
        <Button icon="crop" disabled={task.busy} onClick={() => void save()}>
          Crop
        </Button>
        <Button kind="ghost" icon="fit_screen" onClick={() => setRect(centered(W, H, r, 1))}>
          Whole image
        </Button>
      </div>
    </div>
  );
}

export default function Crop({ tool }: ToolProps) {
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
