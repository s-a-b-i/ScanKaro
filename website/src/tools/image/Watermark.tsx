import { useEffect, useState } from 'react';
import type { ToolProps } from '../types';
import { Field, Panel, Range, Segmented, type PickedFile } from '../../lib/ui';
import { BatchTool } from './Batch';
import { CanvasView, cloneCanvas, openImage } from './common';
import { encodeLike } from './Resize';

type Pos = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br';
type Opts = { text: string; size: number; color: string; opacity: number; angle: number; pos: Pos; tiled: boolean };

const POS: Pos[] = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];

function draw(c: HTMLCanvasElement, o: Opts) {
  const ctx = c.getContext('2d')!;
  const text = o.text.trim();
  if (!text) return;
  const fs = Math.max(8, (o.size / 100) * Math.min(c.width, c.height) * 0.5);
  ctx.save();
  ctx.globalAlpha = o.opacity / 100;
  ctx.fillStyle = o.color;
  ctx.font = `700 ${fs}px Inter, system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0,0,0,0.25)';
  ctx.shadowBlur = fs * 0.08;
  const tw = ctx.measureText(text).width;
  const rad = (o.angle * Math.PI) / 180;
  if (o.tiled) {
    const gx = tw + fs * 2;
    const gy = fs * 3.2;
    const diag = Math.hypot(c.width, c.height);
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(rad);
    let row = 0;
    for (let y = -diag / 2; y < diag / 2; y += gy, row++) {
      for (let x = -diag / 2 + (row % 2 ? gx / 2 : 0); x < diag / 2; x += gx) ctx.fillText(text, x, y);
    }
  } else {
    const m = fs * 0.9;
    // Half the rotated text box, so the text stays inside the edges.
    const hw = (Math.abs(Math.cos(rad)) * tw + Math.abs(Math.sin(rad)) * fs) / 2;
    const hh = (Math.abs(Math.sin(rad)) * tw + Math.abs(Math.cos(rad)) * fs) / 2;
    const col = o.pos[1];
    const row = o.pos[0];
    const x = col === 'l' ? m + hw : col === 'r' ? c.width - m - hw : c.width / 2;
    const y = row === 't' ? m + hh : row === 'b' ? c.height - m - hh : c.height / 2;
    ctx.translate(x, y);
    ctx.rotate(rad);
    ctx.fillText(text, 0, 0);
  }
  ctx.restore();
}

function Preview({ file, o }: { file: PickedFile; o: Opts }) {
  const [small, setSmall] = useState<HTMLCanvasElement | null>(null);
  useEffect(() => {
    void openImage(file, 1000).then(setSmall).catch(() => setSmall(null));
  }, [file]);
  if (!small) return null;
  const c = cloneCanvas(small);
  draw(c, o);
  return (
    <div className="ik-preview">
      <CanvasView canvas={c} version={Math.random()} />
    </div>
  );
}

export default function Watermark({ tool }: ToolProps) {
  const [o, setO] = useState<Opts>({ text: '© Your name', size: 12, color: '#ffffff', opacity: 50, angle: 0, pos: 'br', tiled: false });
  const set = <K extends keyof Opts>(k: K, v: Opts[K]) => setO((x) => ({ ...x, [k]: v }));

  return (
    <BatchTool
      tool={tool}
      runLabel="Add watermark"
      runIcon="branding_watermark"
      preview={(first) => <Preview file={first} o={o} />}
      process={async (canvas, f) => {
        if (!o.text.trim()) throw new Error('Type the watermark text');
        draw(canvas, o);
        return encodeLike(canvas, f);
      }}
    >
      <Panel>
        <Field label="Text">
          <input value={o.text} onChange={(e) => set('text', e.target.value)} maxLength={80} />
        </Field>
        <Range label="Size" value={o.size} min={3} max={40} onChange={(v) => set('size', v)} />
        <Range label="Opacity" value={o.opacity} min={5} max={100} onChange={(v) => set('opacity', v)} suffix="%" />
        <Range label="Rotation" value={o.angle} min={-90} max={90} onChange={(v) => set('angle', v)} suffix="°" />
        <Field label="Colour">
          <div className="ik-swatches">
            {['#ffffff', '#000000', '#ef4444', '#2563eb', '#facc15', '#16a34a'].map((c) => (
              <button
                key={c}
                type="button"
                className={`ik-swatch${o.color === c ? ' on' : ''}`}
                style={{ background: c }}
                onClick={() => set('color', c)}
                aria-label={c}
              />
            ))}
            <input type="color" value={o.color} onChange={(e) => set('color', e.target.value)} aria-label="Pick a colour" />
          </div>
        </Field>
        <Field label="Placement">
          <Segmented
            value={o.tiled ? 'tiled' : 'one'}
            onChange={(v) => set('tiled', v === 'tiled')}
            options={[
              { value: 'one', label: 'One place' },
              { value: 'tiled', label: 'Tiled' },
            ]}
          />
        </Field>
        {!o.tiled ? (
          <div className="ik-pos" role="radiogroup" aria-label="Position">
            {POS.map((p) => (
              <button key={p} type="button" className={o.pos === p ? 'on' : ''} onClick={() => set('pos', p)} aria-label={p}>
                <i />
              </button>
            ))}
          </div>
        ) : null}
      </Panel>
    </BatchTool>
  );
}
