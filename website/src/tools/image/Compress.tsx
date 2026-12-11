import { useState } from 'react';
import type { ToolProps } from '../types';
import { Field, Panel, Range, Segmented } from '../../lib/ui';
import { canvasToBlob } from '../../lib/image';
import { withExt } from '../../lib/download';
import { formatSize } from '../../lib/store';
import { BatchTool, type BatchOut } from './Batch';
import { flatten, scaleCanvas } from './common';

export function SizeSummary({ out }: { out: BatchOut[] }) {
  const before = out.reduce((s, o) => s + o.inSize, 0);
  const after = out.reduce((s, o) => s + o.file.blob.size, 0);
  const saved = before ? Math.round((1 - after / before) * 100) : 0;
  return (
    <div className="ik-stats">
      <div>
        <small className="muted">Before</small>
        <strong>{formatSize(before)}</strong>
      </div>
      <div>
        <small className="muted">After</small>
        <strong>{formatSize(after)}</strong>
      </div>
      <div>
        <small className="muted">Saved</small>
        <strong>{saved > 0 ? `${saved}%` : '0%'}</strong>
      </div>
    </div>
  );
}

export function fitInside(w: number, h: number, maxW: number, maxH: number): [number, number] {
  const s = Math.min(1, maxW > 0 ? maxW / w : 1, maxH > 0 ? maxH / h : 1);
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}

export default function Compress({ tool }: ToolProps) {
  const [quality, setQuality] = useState(70);
  const [format, setFormat] = useState<'image/jpeg' | 'image/webp'>('image/jpeg');
  const [maxW, setMaxW] = useState('');
  const [maxH, setMaxH] = useState('');

  return (
    <BatchTool
      tool={tool}
      runLabel="Compress"
      runIcon="compress"
      summary={(out) => <SizeSummary out={out} />}
      process={async (canvas, f) => {
        const [w, h] = fitInside(canvas.width, canvas.height, Number(maxW) || 0, Number(maxH) || 0);
        let c = w !== canvas.width || h !== canvas.height ? scaleCanvas(canvas, w, h) : canvas;
        if (format === 'image/jpeg') c = flatten(c);
        let blob = await canvasToBlob(c, format, quality / 100);
        const ext = format === 'image/jpeg' ? 'jpg' : 'webp';
        // Never hand back a bigger file of the same kind and size.
        if (blob.size >= f.blob.size && f.blob.type === format && c.width === canvas.width) blob = f.blob;
        return { name: withExt(f.name, ext), blob };
      }}
    >
      <Panel>
        <Range label="Quality" value={quality} min={10} max={95} onChange={setQuality} suffix="%" />
        <Field label="Save as">
          <Segmented
            value={format}
            onChange={setFormat}
            options={[
              { value: 'image/jpeg', label: 'JPG' },
              { value: 'image/webp', label: 'WebP (smaller)' },
            ]}
          />
        </Field>
        <div className="ik-grid2">
          <Field label="Max width (optional)">
            <input type="number" min={1} inputMode="numeric" placeholder="Any" value={maxW} onChange={(e) => setMaxW(e.target.value)} />
          </Field>
          <Field label="Max height (optional)">
            <input type="number" min={1} inputMode="numeric" placeholder="Any" value={maxH} onChange={(e) => setMaxH(e.target.value)} />
          </Field>
        </div>
        <p className="muted ik-small">Lower quality and a smaller size give smaller files. 60 to 80% looks good for most photos.</p>
      </Panel>
    </BatchTool>
  );
}
