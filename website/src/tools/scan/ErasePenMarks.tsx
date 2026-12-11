import { useEffect, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, FilePicker, Panel, Range, Result, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { canvasToBlob } from '../../lib/image';
import { chunked, copyCanvas, ctx2d } from './core';
import { canvasesToSizedPdf, Compare, StartAgain } from './common';
import { closeSource, imageType, openSource, renderSource, type Source } from './source';
import './scan.css';

type Inks = { blue: boolean; red: boolean; green: boolean };
type Settings = { strength: number; inks: Inks };

function hsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max ? d / max : 0, max / 255];
}

/** Paper colour: median of bright, low-saturation pixels. */
function paperColour(d: Uint8ClampedArray): [number, number, number] {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const step = Math.max(1, Math.floor(d.length / 4 / 40000)) * 4;
  for (let i = 0; i < d.length; i += step) {
    const [, s, v] = hsv(d[i], d[i + 1], d[i + 2]);
    if (s < 0.18 && v > 0.55) {
      rs.push(d[i]);
      gs.push(d[i + 1]);
      bs.push(d[i + 2]);
    }
  }
  if (rs.length < 50) return [255, 255, 255];
  const med = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length * 0.6)];
  return [med(rs), med(gs), med(bs)];
}

function isInk(r: number, g: number, b: number, sThr: number, inks: Inks) {
  const [h, s, v] = hsv(r, g, b);
  if (v < 0.22 || s < sThr) return false; // dark print and grey stay
  if (inks.blue && h >= 180 && h <= 275) return true;
  if (inks.red && (h <= 22 || h >= 300)) return true;
  if (inks.green && h >= 70 && h <= 170) return true;
  return false;
}

/** Removes coloured ink. Works on rows in slices so big pages do not freeze the page. */
async function cleanInk(src: HTMLCanvasElement, st: Settings, sliced: boolean): Promise<HTMLCanvasElement> {
  const c = copyCanvas(src);
  const ctx = ctx2d(c);
  const W = c.width;
  const H = c.height;
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const paper = paperColour(d);
  const sThr = 0.42 - st.strength * 0.0032; // 0 -> 0.42, 100 -> 0.10
  const mask = new Uint8Array(W * H);
  const row = (y: number) => {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (isInk(d[i], d[i + 1], d[i + 2], sThr, st.inks)) mask[y * W + x] = 1;
    }
  };
  if (sliced) await chunked(H, row);
  else for (let y = 0; y < H; y++) row(y);
  // grow by one pixel to catch the soft edge of strokes, but never over dark print
  const grow = (y: number) => {
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      const i = k * 4;
      let hit = mask[k] === 1;
      if (!hit && st.strength > 20) {
        if ((x > 0 && mask[k - 1] === 1) || (x < W - 1 && mask[k + 1] === 1) || (y > 0 && mask[k - W] === 1) || (y < H - 1 && mask[k + W] === 1)) {
          const [, s, v] = hsv(d[i], d[i + 1], d[i + 2]);
          hit = v > 0.35 && s > sThr * 0.45;
        }
      }
      if (hit) {
        d[i] = paper[0];
        d[i + 1] = paper[1];
        d[i + 2] = paper[2];
      }
    }
  };
  if (sliced) await chunked(H, grow);
  else for (let y = 0; y < H; y++) grow(y);
  ctx.putImageData(img, 0, 0);
  return c;
}

export default function ErasePenMarks({ tool }: ToolProps) {
  const [src, setSrc] = useState<Source | null>(null);
  const [page, setPage] = useState(0);
  const [preview, setPreview] = useState<HTMLCanvasElement | null>(null);
  const [cleaned, setCleaned] = useState<string | null>(null);
  const [strength, setStrength] = useState(60);
  const [inks, setInks] = useState<Inks>({ blue: true, red: true, green: true });
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();
  const initial = useInitialFiles();

  const pick = (files: PickedFile[]) =>
    void task.run(async () => {
      closeSource(src);
      const s = await openSource(files[0]);
      setSrc(s);
      setPage(0);
      setPreview(await renderSource(s, 0, 1100));
    }, 'Opening…');

  useEffect(() => {
    if (initial?.[0]) pick(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);
  useEffect(() => () => closeSource(src), [src]);

  // live preview on a small copy
  useEffect(() => {
    if (!preview) return;
    let alive = true;
    const t = setTimeout(() => {
      void cleanInk(preview, { strength, inks }, false).then((c) => alive && setCleaned(c.toDataURL('image/jpeg', 0.85)));
    }, 120);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [preview, strength, inks]);

  const save = () =>
    void task.run(async () => {
      if (!src) return;
      const st = { strength, inks };
      const base = baseName(src.file.name);
      if (src.pdf) {
        const pages: HTMLCanvasElement[] = [];
        for (let i = 0; i < src.count; i++) {
          task.setLabel(`Page ${i + 1} of ${src.count}`);
          task.setProgress(i / src.count);
          pages.push(await cleanInk(await renderSource(src, i, 2200), st, true));
        }
        task.setLabel('Making the PDF…');
        setOut([{ name: `${base} clean.pdf`, blob: await canvasesToSizedPdf(pages, src.sizes) }]);
      } else {
        const full = await renderSource(src, 0, 6000);
        const c = await cleanInk(full, st, true);
        const t = imageType(src.file);
        setOut([{ name: `${base} clean.${t.ext}`, blob: await canvasToBlob(c, t.mime, 0.92) }]);
      }
    }, 'Cleaning…');

  const reset = () => {
    closeSource(src);
    setSrc(null);
    setPreview(null);
    setCleaned(null);
    setOut(null);
  };

  if (out)
    return (
      <div className="sk-tool">
        <Result files={out} source={tool.label} />
        <StartAgain onClick={reset} />
      </div>
    );

  if (!src || !preview)
    return (
      <div className="sk-tool">
        <FilePicker accept="image/*,application/pdf,.pdf" onPick={pick} label="Choose an image or PDF" hint="A printed page with pen or highlighter marks" />
        <Busy task={task} />
      </div>
    );

  return (
    <div className="sk-tool">
      <div className="sk-pages-layout">
        <Panel>
          {cleaned ? <Compare before={preview.toDataURL('image/jpeg', 0.85)} after={cleaned} /> : <span className="spinner" />}
        </Panel>
        <div className="sk-side">
          <Panel title="Settings">
            {src.pdf && src.count > 1 ? (
              <Field label={`Preview page (1 to ${src.count})`}>
                <input
                  type="number"
                  min={1}
                  max={src.count}
                  value={page + 1}
                  onChange={(e) => {
                    const i = Math.max(0, Math.min(src.count - 1, Number(e.target.value) - 1));
                    if (isNaN(i) || i === page) return;
                    setPage(i);
                    void task.run(async () => setPreview(await renderSource(src, i, 1100)), 'Opening page…');
                  }}
                />
              </Field>
            ) : null}
            <Range label="Strength" value={strength} min={0} max={100} suffix="%" onChange={setStrength} />
            <Field label="Ink to remove">
              <div className="sk-row wrap" style={{ gap: 16 }}>
                {(['blue', 'red', 'green'] as const).map((k) => (
                  <label key={k} className="sk-check">
                    <input type="checkbox" checked={inks[k]} onChange={(e) => setInks({ ...inks, [k]: e.target.checked })} /> {k[0].toUpperCase() + k.slice(1)}
                  </label>
                ))}
              </div>
            </Field>
            <p className="muted sk-small">Black print is kept. Raise the strength for faint ink; lower it if coloured print is being removed.</p>
            <Button icon="format_color_reset" onClick={save} disabled={task.busy || (!inks.blue && !inks.red && !inks.green)}>
              Save {src.pdf ? `${src.count} page${src.count === 1 ? '' : 's'}` : 'image'}
            </Button>
          </Panel>
        </div>
      </div>
      <Busy task={task} />
      <StartAgain onClick={reset} />
    </div>
  );
}
