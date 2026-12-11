import { useState } from 'react';
import type { ToolProps } from '../types';
import { Note, Panel, Range } from '../../lib/ui';
import { canvasToBlob } from '../../lib/image';
import { withExt } from '../../lib/download';
import { BatchTool } from './Batch';
import { IMAGE_ACCEPT, flatten } from './common';

const TARGET: Record<string, { type: string; ext: string; accept: string; name: string }> = {
  toJpg: { type: 'image/jpeg', ext: 'jpg', accept: IMAGE_ACCEPT, name: 'JPG' },
  toPng: { type: 'image/png', ext: 'png', accept: IMAGE_ACCEPT, name: 'PNG' },
  toWebp: { type: 'image/webp', ext: 'webp', accept: IMAGE_ACCEPT, name: 'WebP' },
  pngToJpg: { type: 'image/jpeg', ext: 'jpg', accept: 'image/png,.png', name: 'JPG' },
  jpgToPng: { type: 'image/png', ext: 'png', accept: 'image/jpeg,.jpg,.jpeg', name: 'PNG' },
};

export default function Convert({ tool }: ToolProps) {
  const t = TARGET[tool.key] ?? TARGET.toJpg;
  const lossy = t.type !== 'image/png';
  const [quality, setQuality] = useState(90);

  return (
    <BatchTool
      tool={tool}
      accept={t.accept}
      runLabel={`Convert to ${t.name}`}
      runIcon="swap_horiz"
      process={async (canvas, f) => {
        const src = t.type === 'image/jpeg' ? flatten(canvas) : canvas;
        const blob = await canvasToBlob(src, t.type, quality / 100);
        if (t.type === 'image/webp' && blob.type !== 'image/webp') throw new Error('This browser cannot make WebP images. Try Chrome, Edge or Firefox.');
        return { name: withExt(f.name, t.ext), blob };
      }}
    >
      <Panel>
        {lossy ? <Range label="Quality" value={quality} min={40} max={100} onChange={setQuality} suffix="%" /> : null}
        {t.type === 'image/jpeg' ? <p className="muted ik-small">JPG has no transparency, so clear parts become white.</p> : null}
        {t.type === 'image/png' ? <p className="muted ik-small">PNG keeps every pixel and any transparency. Files can be larger.</p> : null}
      </Panel>
      <Note>HEIC photos from iPhones can't be opened in most browsers. Share them as JPG first if one fails.</Note>
    </BatchTool>
  );
}
