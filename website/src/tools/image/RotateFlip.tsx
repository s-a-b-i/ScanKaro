import { useEffect, useState } from 'react';
import type { ToolProps } from '../types';
import { Button, Panel, type PickedFile } from '../../lib/ui';
import { makeCanvas } from '../../lib/image';
import { BatchTool } from './Batch';
import { CanvasView, openImage } from './common';
import { encodeLike } from './Resize';

type T = { rot: number; fh: boolean; fv: boolean };

function transform(src: HTMLCanvasElement, t: T): HTMLCanvasElement {
  const side = t.rot % 180 !== 0;
  const [c, ctx] = makeCanvas(side ? src.height : src.width, side ? src.width : src.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((t.rot * Math.PI) / 180);
  ctx.scale(t.fh ? -1 : 1, t.fv ? -1 : 1);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

function Preview({ file, t }: { file: PickedFile; t: T }) {
  const [small, setSmall] = useState<HTMLCanvasElement | null>(null);
  useEffect(() => {
    void openImage(file, 900).then(setSmall).catch(() => setSmall(null));
  }, [file]);
  if (!small) return null;
  return (
    <div className="ik-preview">
      <CanvasView canvas={transform(small, t)} version={t.rot * 4 + (t.fh ? 1 : 0) + (t.fv ? 2 : 0)} />
    </div>
  );
}

export default function RotateFlip({ tool }: ToolProps) {
  const [t, setT] = useState<T>({ rot: 0, fh: false, fv: false });
  // Flips apply in the image's own frame, before the rotation.
  const rotate = (d: number) => setT((x) => ({ ...x, rot: (x.rot + d + 360) % 360 }));
  const changed = t.rot !== 0 || t.fh || t.fv;

  return (
    <BatchTool
      tool={tool}
      runLabel="Save"
      runIcon="check"
      preview={(first) => <Preview file={first} t={t} />}
      process={async (canvas, f) => {
        if (!changed) throw new Error('Turn or flip the image first');
        return encodeLike(transform(canvas, t), f);
      }}
    >
      <Panel>
        <div className="ik-tools">
          <Button kind="soft" icon="rotate_left" onClick={() => rotate(-90)}>
            Left
          </Button>
          <Button kind="soft" icon="rotate_right" onClick={() => rotate(90)}>
            Right
          </Button>
          <Button kind="soft" icon="sync" onClick={() => rotate(180)}>
            180°
          </Button>
          <Button kind="soft" icon="flip" onClick={() => setT((x) => (x.rot % 180 ? { ...x, fv: !x.fv } : { ...x, fh: !x.fh }))}>
            Flip horizontally
          </Button>
          <Button kind="soft" icon="flip" onClick={() => setT((x) => (x.rot % 180 ? { ...x, fh: !x.fh } : { ...x, fv: !x.fv }))}>
            Flip vertically
          </Button>
          <Button kind="ghost" icon="undo" disabled={!changed} onClick={() => setT({ rot: 0, fh: false, fv: false })}>
            Reset
          </Button>
        </div>
        <p className="muted ik-small">The same turn and flip is applied to every image.</p>
      </Panel>
    </BatchTool>
  );
}
