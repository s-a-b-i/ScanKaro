import { useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, FilePicker, Note, Panel, Range, Result, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { canvasToBlob } from '../../lib/image';
import { copyCanvas, ctx2d, nextTick, type Pt } from './core';
import { Compare, StartAgain } from './common';
import { closeSource, imageType, openSource, renderSource, replacePdfPages, type Source } from './source';
import './scan.css';

const WORK_MAX = 2000;
type Stroke = { pts: Pt[]; r: number };

/**
 * Fills mask==1 pixels from their surroundings: onion-peel fill from the edge inwards,
 * then smoothing passes (diffusion). Runs in time slices.
 */
async function inpaint(src: HTMLCanvasElement, maskFull: Uint8Array, onProgress: (f: number) => void): Promise<HTMLCanvasElement> {
  const W = src.width;
  const H = src.height;
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (maskFull[y * W + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  const out = copyCanvas(src);
  if (x1 < 0) return out;
  const pad = 3;
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(W - 1, x1 + pad);
  y1 = Math.min(H - 1, y1 + pad);
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const ctx = ctx2d(out);
  const img = ctx.getImageData(x0, y0, w, h);
  const d = img.data;
  const n = w * h;
  const R = new Float32Array(n);
  const G = new Float32Array(n);
  const B = new Float32Array(n);
  const mask = new Uint8Array(n);
  const known = new Uint8Array(n);
  let todo = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      R[i] = d[i * 4];
      G[i] = d[i * 4 + 1];
      B[i] = d[i * 4 + 2];
      mask[i] = maskFull[(y + y0) * W + x + x0];
      known[i] = mask[i] ? 0 : 1;
      if (mask[i]) todo++;
    }
  const total = todo;
  let t = performance.now();
  const breathe = async (f: number) => {
    if (performance.now() - t > 16) {
      onProgress(f);
      await nextTick();
      t = performance.now();
    }
  };
  // onion peel
  while (todo > 0) {
    const layer: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (known[i]) continue;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let sw = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if ((!dx && !dy) || xx < 0 || xx >= w) continue;
            const j = yy * w + xx;
            if (!known[j]) continue;
            const wt = dx && dy ? 0.7 : 1;
            sr += R[j] * wt;
            sg += G[j] * wt;
            sb += B[j] * wt;
            sw += wt;
          }
        }
        if (sw) {
          R[i] = sr / sw;
          G[i] = sg / sw;
          B[i] = sb / sw;
          layer.push(i);
        }
      }
      await breathe(((total - todo) / total) * 0.5);
    }
    if (!layer.length) break;
    for (const i of layer) known[i] = 1;
    todo -= layer.length;
  }
  // diffusion passes over the filled area
  const passes = Math.min(120, 30 + Math.round(Math.sqrt(total) / 2));
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!mask[i]) continue;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let c = 0;
        if (x > 0) (sr += R[i - 1], sg += G[i - 1], sb += B[i - 1], c++);
        if (x < w - 1) (sr += R[i + 1], sg += G[i + 1], sb += B[i + 1], c++);
        if (y > 0) (sr += R[i - w], sg += G[i - w], sb += B[i - w], c++);
        if (y < h - 1) (sr += R[i + w], sg += G[i + w], sb += B[i + w], c++);
        R[i] = sr / c;
        G[i] = sg / c;
        B[i] = sb / c;
      }
      await breathe(0.5 + (p / passes) * 0.5);
    }
  }
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    // a little grain so the patch does not look plastic
    const g = (Math.random() - 0.5) * 3;
    d[i * 4] = R[i] + g;
    d[i * 4 + 1] = G[i] + g;
    d[i * 4 + 2] = B[i] + g;
  }
  ctx.putImageData(img, x0, y0);
  onProgress(1);
  return out;
}

export default function SmartErase({ tool }: ToolProps) {
  const [src, setSrc] = useState<Source | null>(null);
  const [page, setPage] = useState(0);
  const [original, setOriginal] = useState<HTMLCanvasElement | null>(null);
  const [history, setHistory] = useState<HTMLCanvasElement[]>([]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [brush, setBrush] = useState(36);
  const [compare, setCompare] = useState(false);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();
  const initial = useInitialFiles();
  const viewRef = useRef<HTMLCanvasElement>(null);
  const maskRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drawing = useRef<Stroke | null>(null);
  const current = history[history.length - 1] ?? original;

  const pick = (files: PickedFile[]) =>
    void task.run(async () => {
      closeSource(src);
      const s = await openSource(files[0]);
      setSrc(s);
      setPage(0);
      await loadPage(s, 0);
    }, 'Opening…');

  const loadPage = async (s: Source, i: number) => {
    const c = await renderSource(s, i, WORK_MAX);
    setOriginal(c);
    setHistory([]);
    setStrokes([]);
  };

  useEffect(() => {
    if (initial?.[0]) pick(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);
  useEffect(() => () => closeSource(src), [src]);

  // draw the current image
  useEffect(() => {
    const v = viewRef.current;
    const m = maskRef.current;
    if (!v || !m || !current) return;
    v.width = current.width;
    v.height = current.height;
    v.getContext('2d')!.drawImage(current, 0, 0);
    m.width = current.width;
    m.height = current.height;
  }, [current, compare]);

  // draw the mask
  useEffect(() => {
    const m = maskRef.current;
    if (!m) return;
    const g = m.getContext('2d')!;
    g.clearRect(0, 0, m.width, m.height);
    g.strokeStyle = '#ff1f5a';
    g.fillStyle = '#ff1f5a';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const s of strokes) {
      if (s.pts.length === 1) {
        g.beginPath();
        g.arc(s.pts[0].x, s.pts[0].y, s.r, 0, Math.PI * 2);
        g.fill();
        continue;
      }
      g.lineWidth = s.r * 2;
      g.beginPath();
      s.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.stroke();
    }
  }, [strokes, current, compare]);

  const toImg = (e: React.PointerEvent) => {
    const rect = wrapRef.current!.getBoundingClientRect();
    const W = current!.width;
    return { x: ((e.clientX - rect.left) / rect.width) * W, y: ((e.clientY - rect.top) / rect.height) * current!.height, k: W / rect.width };
  };

  const erase = () =>
    void task.run(async () => {
      const m = maskRef.current;
      if (!m || !current || !strokes.length) return;
      const a = m.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, m.width, m.height).data;
      const mask = new Uint8Array(m.width * m.height);
      for (let i = 0; i < mask.length; i++) mask[i] = a[i * 4 + 3] > 20 ? 1 : 0;
      const result = await inpaint(current, mask, (f) => task.setProgress(f));
      setHistory((h) => [...h, result]);
      setStrokes([]);
    }, 'Filling in…');

  const undo = () => {
    if (strokes.length) setStrokes((s) => s.slice(0, -1));
    else setHistory((h) => h.slice(0, -1));
  };

  const save = () =>
    void task.run(async () => {
      if (!src || !current) return;
      const base = baseName(src.file.name);
      if (src.pdf) {
        const blob = await replacePdfPages(src, new Map([[page, current]]));
        setOut([{ name: `${base} erased.pdf`, blob }]);
      } else {
        const t = imageType(src.file);
        setOut([{ name: `${base} erased.${t.ext}`, blob: await canvasToBlob(current, t.mime, 0.92) }]);
      }
    }, 'Saving…');

  const reset = () => {
    closeSource(src);
    setSrc(null);
    setOriginal(null);
    setHistory([]);
    setStrokes([]);
    setOut(null);
  };

  if (out)
    return (
      <div className="sk-tool">
        <Result files={out} source={tool.label} />
        <StartAgain onClick={reset} />
      </div>
    );

  if (!src || !current)
    return (
      <div className="sk-tool">
        <FilePicker accept="image/*,application/pdf,.pdf" onPick={pick} label="Choose an image or PDF" hint="Paint over marks, stains or objects and they are filled in" />
        <Busy task={task} />
      </div>
    );

  return (
    <div className="sk-tool">
      <Panel>
        {src.pdf && src.count > 1 ? (
          <Field label={`Page (1 to ${src.count})`}>
            <input
              type="number"
              min={1}
              max={src.count}
              value={page + 1}
              onChange={(e) => {
                const i = Math.max(0, Math.min(src.count - 1, Number(e.target.value) - 1));
                if (i === page || isNaN(i)) return;
                if (history.length && !confirm('Changes on this page will be lost. Switch page?')) return;
                setPage(i);
                void task.run(() => loadPage(src, i), 'Opening page…');
              }}
            />
          </Field>
        ) : null}
        {compare && original ? (
          <Compare before={original.toDataURL('image/jpeg', 0.85)} after={current.toDataURL('image/jpeg', 0.85)} />
        ) : (
          <div
            className="sk-paint"
            ref={wrapRef}
            onPointerDown={(e) => {
              if (task.busy) return;
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              const p = toImg(e);
              drawing.current = { pts: [{ x: p.x, y: p.y }], r: (brush / 2) * p.k };
              setStrokes((s) => [...s, drawing.current!]);
            }}
            onPointerMove={(e) => {
              const rect = wrapRef.current!.getBoundingClientRect();
              setCursor({ x: e.clientX - rect.left, y: e.clientY - rect.top });
              if (!drawing.current) return;
              const p = toImg(e);
              const st = drawing.current;
              const last = st.pts[st.pts.length - 1];
              if (Math.hypot(p.x - last.x, p.y - last.y) < st.r * 0.25) return;
              const next = { ...st, pts: [...st.pts, { x: p.x, y: p.y }] };
              drawing.current = next;
              setStrokes((s) => [...s.slice(0, -1), next]);
            }}
            onPointerUp={() => (drawing.current = null)}
            onPointerCancel={() => (drawing.current = null)}
            onPointerLeave={() => setCursor(null)}
          >
            <canvas ref={viewRef} className="top" />
            <canvas ref={maskRef} className="mask" />
            {cursor ? <div className="sk-brush" style={{ left: cursor.x, top: cursor.y, width: brush, height: brush }} /> : null}
          </div>
        )}
        <p className="muted sk-small">Paint over what you want gone, then tap Erase. Repeat for a cleaner result.</p>
        <Range label="Brush size" value={brush} min={8} max={100} suffix=" px" onChange={setBrush} />
        <div className="sk-row wrap">
          <Button icon="auto_fix_normal" onClick={erase} disabled={!strokes.length || task.busy || compare}>
            Erase
          </Button>
          <Button kind="ghost" icon="undo" onClick={undo} disabled={(!strokes.length && !history.length) || task.busy}>
            Undo
          </Button>
          <Button kind="ghost" icon="compare" onClick={() => setCompare((c) => !c)} disabled={!history.length}>
            {compare ? 'Back to brush' : 'Before and after'}
          </Button>
          <Button kind="soft" icon="save" onClick={save} disabled={!history.length || task.busy}>
            Save
          </Button>
        </div>
        {src.pdf ? <Note>Only the edited page changes; the rest of the PDF stays as it was.</Note> : null}
      </Panel>
      <Busy task={task} />
      <StartAgain onClick={reset} />
    </div>
  );
}
