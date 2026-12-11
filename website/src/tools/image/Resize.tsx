import { useEffect, useState } from 'react';
import type { ToolProps } from '../types';
import { Field, Panel, Range, Segmented, type PickedFile } from '../../lib/ui';
import { canvasToBlob, EXT } from '../../lib/image';
import { withExt } from '../../lib/download';
import { BatchTool } from './Batch';
import { flatten, scaleCanvas } from './common';

/** Keep PNG and WebP as they are; everything else becomes JPG. */
export function sameType(f: PickedFile) {
  return f.blob.type === 'image/png' || f.blob.type === 'image/webp' ? f.blob.type : 'image/jpeg';
}

export async function encodeLike(c: HTMLCanvasElement, f: PickedFile) {
  const type = sameType(f);
  const blob = await canvasToBlob(type === 'image/jpeg' ? flatten(c) : c, type, 0.92);
  return { name: withExt(f.name, EXT[blob.type] ?? 'png'), blob };
}

function FirstSize({ file, onSize }: { file: PickedFile; onSize: (w: number, h: number) => void }) {
  useEffect(() => {
    let live = true;
    void createImageBitmap(file.blob)
      .then((b) => {
        if (live) onSize(b.width, b.height);
        b.close();
      })
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);
  return null;
}

export default function Resize({ tool }: ToolProps) {
  const [mode, setMode] = useState<'percent' | 'size'>('percent');
  const [pct, setPct] = useState(50);
  const [w, setW] = useState('');
  const [h, setH] = useState('');
  const [lock, setLock] = useState(true);
  const [ratio, setRatio] = useState(0);
  const [orig, setOrig] = useState<[number, number] | null>(null);

  const changeW = (v: string) => {
    setW(v);
    if (lock && ratio && Number(v)) setH(String(Math.round(Number(v) / ratio)));
  };
  const changeH = (v: string) => {
    setH(v);
    if (lock && ratio && Number(v)) setW(String(Math.round(Number(v) * ratio)));
  };

  return (
    <BatchTool
      tool={tool}
      runLabel="Resize"
      runIcon="photo_size_select_large"
      preview={(first) => (
        <FirstSize
          file={first}
          onSize={(a, b) => {
            setOrig([a, b]);
            setRatio(a / b);
            setW((cur) => cur || String(a));
            setH((cur) => cur || String(b));
          }}
        />
      )}
      process={async (canvas, f) => {
        let tw: number;
        let th: number;
        if (mode === 'percent') {
          tw = (canvas.width * pct) / 100;
          th = (canvas.height * pct) / 100;
        } else {
          const W = Number(w) || 0;
          const H = Number(h) || 0;
          if (!W && !H) throw new Error('Enter a width or a height');
          if (lock) {
            const s = Math.min(W ? W / canvas.width : Infinity, H ? H / canvas.height : Infinity);
            tw = canvas.width * s;
            th = canvas.height * s;
          } else {
            tw = W || canvas.width;
            th = H || canvas.height;
          }
        }
        tw = Math.max(1, Math.round(tw));
        th = Math.max(1, Math.round(th));
        if (tw * th > 16384 * 16384 || tw > 16384 || th > 16384) throw new Error('That size is too big for the browser');
        const out = tw < canvas.width && th < canvas.height ? scaleCanvas(canvas, tw, th) : scaleUp(canvas, tw, th);
        return encodeLike(out, f);
      }}
    >
      <Panel>
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'percent', label: 'By percent' },
            { value: 'size', label: 'Exact size' },
          ]}
        />
        {mode === 'percent' ? (
          <>
            <Range label="Size" value={pct} min={5} max={200} step={5} onChange={setPct} suffix="%" />
            {orig ? (
              <p className="muted ik-small">
                First image: {orig[0]} × {orig[1]} px becomes {Math.round((orig[0] * pct) / 100)} × {Math.round((orig[1] * pct) / 100)} px
              </p>
            ) : null}
          </>
        ) : (
          <>
            <div className="ik-grid2">
              <Field label="Width (px)">
                <input type="number" min={1} inputMode="numeric" value={w} onChange={(e) => changeW(e.target.value)} />
              </Field>
              <Field label="Height (px)">
                <input type="number" min={1} inputMode="numeric" value={h} onChange={(e) => changeH(e.target.value)} />
              </Field>
            </div>
            <label className="ik-check">
              <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} /> Keep the shape (fit inside this size)
            </label>
            {orig ? <p className="muted ik-small">First image is {orig[0]} × {orig[1]} px.</p> : null}
          </>
        )}
      </Panel>
    </BatchTool>
  );
}

function scaleUp(src: HTMLCanvasElement, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  return c;
}
