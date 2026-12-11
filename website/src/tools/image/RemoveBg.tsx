import { useEffect, useMemo, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, FilePicker, Note, Panel, Range, Result, Segmented, useTask, type PickedFile } from '../../lib/ui';
import { blobToCanvas, canvasToBlob, makeCanvas } from '../../lib/image';
import { baseName } from '../../lib/download';
import { IMAGE_ACCEPT, CanvasView, StartAgain, cutOut, openImage, scaleCanvas, usePicked } from './common';

type Mode = 'none' | 'color' | 'blur';
const COLORS = ['#ffffff', '#000000', '#2563eb', '#ef4444', '#16a34a', '#facc15', '#e5e7eb', '#f5d0fe'];

/** Cheap strong blur: shrink, then stretch back with smoothing. */
function blurred(src: HTMLCanvasElement, amount: number): HTMLCanvasElement {
  const f = Math.max(2, Math.round(4 + amount / 6));
  const small = scaleCanvas(src, Math.max(1, src.width / f), Math.max(1, src.height / f));
  const [mid, mctx] = makeCanvas(small.width * 2, small.height * 2);
  mctx.imageSmoothingQuality = 'high';
  mctx.drawImage(small, 0, 0, mid.width, mid.height);
  const [c, ctx] = makeCanvas(src.width, src.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(mid, 0, 0, c.width, c.height);
  return c;
}

export function compose(orig: HTMLCanvasElement, cut: HTMLCanvasElement, mode: Mode, color: string, blur: number): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(cut.width, cut.height);
  if (mode === 'color') {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, c.width, c.height);
  } else if (mode === 'blur') {
    ctx.drawImage(blurred(orig, blur), 0, 0, c.width, c.height);
  }
  ctx.drawImage(cut, 0, 0, c.width, c.height);
  return c;
}

function Editor({ file, onDone }: { file: PickedFile; onDone: (f: PickedFile) => void }) {
  const task = useTask();
  const [orig, setOrig] = useState<HTMLCanvasElement | null>(null);
  const [cut, setCut] = useState<HTMLCanvasElement | null>(null);
  const [mode, setMode] = useState<Mode>('none');
  const [color, setColor] = useState('#ffffff');
  const [blur, setBlur] = useState(40);

  useEffect(() => {
    void task.run(async () => {
      const o = await openImage(file);
      setOrig(o);
      // Send a PNG of the decoded image so any format the browser can open works.
      const png = await canvasToBlob(o, 'image/png');
      const out = await cutOut(png, (label, frac) => {
        task.setLabel(label);
        task.setProgress(frac);
      });
      setCut(await blobToCanvas(out));
    }, 'Getting ready…');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const small = useMemo(() => {
    if (!orig || !cut) return null;
    const pw = Math.min(1000, cut.width);
    const ph = Math.round((cut.height * pw) / cut.width);
    return { o: scaleCanvas(orig, pw, ph), c: scaleCanvas(cut, pw, ph) };
  }, [orig, cut]);

  if (!orig || !cut || !small)
    return (
      <div className="ik-stack">
        <Busy task={task} />
        {task.busy ? <p className="muted ik-small">This runs on your device. The first time, about 40 MB of model files are downloaded and kept.</p> : null}
      </div>
    );

  const preview = compose(small.o, small.c, mode, color, blur);

  const save = () =>
    task.run(async () => {
      const c = compose(orig, cut, mode, color, blur);
      const blob = mode === 'none' ? await canvasToBlob(c, 'image/png') : await canvasToBlob(c, 'image/jpeg', 0.92);
      onDone({ name: `${baseName(file.name)} cutout.${mode === 'none' ? 'png' : 'jpg'}`, blob });
    }, 'Saving…');

  return (
    <div className="ik-stack">
      <div className={`ik-preview${mode === 'none' ? ' ik-checker' : ''}`}>
        <CanvasView canvas={preview} />
      </div>
      <Panel>
        <Field label="Background">
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: 'none', label: 'Transparent' },
              { value: 'color', label: 'Colour' },
              { value: 'blur', label: 'Blurred' },
            ]}
          />
        </Field>
        {mode === 'color' ? (
          <div className="ik-swatches">
            {COLORS.map((c) => (
              <button key={c} type="button" className={`ik-swatch${color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />
            ))}
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Pick a colour" />
          </div>
        ) : null}
        {mode === 'blur' ? <Range label="Blur" value={blur} min={0} max={100} step={5} onChange={setBlur} /> : null}
      </Panel>
      {mode === 'none' ? <Note>Saved as PNG so the background stays clear.</Note> : null}
      <Busy task={task} />
      <div className="ik-row">
        <Button icon="check" disabled={task.busy} onClick={() => void save()}>
          Save
        </Button>
      </div>
    </div>
  );
}

export default function RemoveBg({ tool }: ToolProps) {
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
  if (!files.length) return <FilePicker accept={IMAGE_ACCEPT} onPick={setFiles} label="Choose a photo" />;
  return <Editor file={files[0]} onDone={setOut} />;
}
