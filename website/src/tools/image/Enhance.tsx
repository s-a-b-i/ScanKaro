import { useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, FilePicker, Panel, Range, Result, useTask, type PickedFile } from '../../lib/ui';
import { IMAGE_ACCEPT, CanvasView, Compare, StartAgain, cloneCanvas, openImage, usePicked } from './common';
import { NO_ENHANCE, applyEnhance, findLevels, getData, putData, type EnhanceParams } from './pixels';
import { encodeLike } from './Resize';

const PREVIEW = 1100;

function Editor({ file, onDone }: { file: PickedFile; onDone: (f: PickedFile) => void }) {
  const [small, setSmall] = useState<HTMLCanvasElement | null>(null);
  const [before, setBefore] = useState('');
  const [after, setAfter] = useState<HTMLCanvasElement | null>(null);
  const [ver, setVer] = useState(0);
  const [p, setP] = useState<EnhanceParams>(NO_ENHANCE);
  const task = useTask();
  const job = useRef(0);

  useEffect(() => {
    void task.run(async () => {
      const c = await openImage(file, PREVIEW);
      setSmall(c);
      setBefore(c.toDataURL('image/jpeg', 0.9));
      setAfter(cloneCanvas(c));
    }, 'Opening…');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  // Live preview, a little after the last change.
  useEffect(() => {
    if (!small) return;
    const id = ++job.current;
    const t = setTimeout(async () => {
      const img = getData(small);
      await applyEnhance(img, p);
      if (id !== job.current) return;
      const c = cloneCanvas(small);
      putData(c, img);
      setAfter(c);
      setVer((v) => v + 1);
    }, 60);
    return () => clearTimeout(t);
  }, [small, p]);

  const set = (k: keyof EnhanceParams) => (v: number) => setP((x) => ({ ...x, [k]: v }));
  const auto = () => {
    if (!small) return;
    setP({ brightness: 0, contrast: 12, saturation: 14, warmth: 0, sharpness: 25, shadows: 15, levels: findLevels(getData(small), 0.005, false) });
  };

  const save = () =>
    task.run(async () => {
      const full = await openImage(file);
      const img = getData(full);
      await applyEnhance(img, p);
      putData(full, img);
      onDone(await encodeLike(full, file));
    }, 'Saving at full size…');

  if (!small || !after) return <Busy task={task} />;
  const changed = JSON.stringify(p) !== JSON.stringify(NO_ENHANCE);

  return (
    <div className="ik-stack">
      <Compare before={before} width={small.width} height={small.height}>
        <CanvasView canvas={after} version={ver} />
      </Compare>
      <div className="ik-row">
        <Button icon="auto_fix_high" kind="soft" onClick={auto}>
          Auto
        </Button>
        <Button icon="undo" kind="ghost" disabled={!changed} onClick={() => setP(NO_ENHANCE)}>
          Reset
        </Button>
      </div>
      <Panel>
        <Range label="Brightness" value={p.brightness} min={-100} max={100} onChange={set('brightness')} />
        <Range label="Contrast" value={p.contrast} min={-100} max={100} onChange={set('contrast')} />
        <Range label="Saturation" value={p.saturation} min={-100} max={100} onChange={set('saturation')} />
        <Range label="Warmth" value={p.warmth} min={-100} max={100} onChange={set('warmth')} />
        <Range label="Sharpness" value={p.sharpness} min={0} max={100} onChange={set('sharpness')} />
        <Range label="Shadows" value={p.shadows} min={0} max={100} onChange={set('shadows')} />
      </Panel>
      <Busy task={task} />
      <div className="ik-row">
        <Button icon="check" disabled={task.busy || !changed} onClick={() => void save()}>
          Save
        </Button>
      </div>
    </div>
  );
}

export default function Enhance({ tool }: ToolProps) {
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
