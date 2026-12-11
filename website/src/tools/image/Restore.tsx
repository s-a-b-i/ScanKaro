import { useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, FilePicker, Note, Panel, Range, Result, useTask, type PickedFile } from '../../lib/ui';
import { IMAGE_ACCEPT, CanvasView, Compare, StartAgain, cloneCanvas, openImage, usePicked } from './common';
import { applyRestore, getData, putData } from './pixels';
import { encodeLike } from './Resize';

function Editor({ file, onDone }: { file: PickedFile; onDone: (f: PickedFile) => void }) {
  const [small, setSmall] = useState<HTMLCanvasElement | null>(null);
  const [before, setBefore] = useState('');
  const [after, setAfter] = useState<HTMLCanvasElement | null>(null);
  const [ver, setVer] = useState(0);
  const [strength, setStrength] = useState(80);
  const [working, setWorking] = useState(false);
  const task = useTask();
  const job = useRef(0);

  useEffect(() => {
    void task.run(async () => {
      const c = await openImage(file, 1100);
      setSmall(c);
      setBefore(c.toDataURL('image/jpeg', 0.9));
    }, 'Opening…');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  useEffect(() => {
    if (!small) return;
    const id = ++job.current;
    setWorking(true);
    const t = setTimeout(async () => {
      const img = getData(small);
      await applyRestore(img, strength / 100);
      if (id !== job.current) return;
      const c = cloneCanvas(small);
      putData(c, img);
      setAfter(c);
      setVer((v) => v + 1);
      setWorking(false);
    }, 80);
    return () => clearTimeout(t);
  }, [small, strength]);

  const save = () =>
    task.run(async () => {
      const full = await openImage(file);
      const img = getData(full);
      await applyRestore(img, strength / 100);
      putData(full, img);
      onDone(await encodeLike(full, file));
    }, 'Restoring at full size…');

  if (!small) return <Busy task={task} />;

  return (
    <div className="ik-stack">
      <Compare before={before} width={small.width} height={small.height}>
        <CanvasView canvas={after ?? small} version={ver} />
      </Compare>
      <Panel>
        <Range label="Strength" value={strength} min={0} max={100} step={5} onChange={setStrength} suffix="%" />
        <p className="muted ik-small">{working ? 'Updating the preview…' : 'Fixes colour casts and fading, cleans up grain and sharpens.'}</p>
      </Panel>
      <Note>Works best on scans or clear photos of prints. Tears and scratches are not filled in.</Note>
      <Busy task={task} />
      <div className="ik-row">
        <Button icon="check" disabled={task.busy || strength === 0} onClick={() => void save()}>
          Save
        </Button>
      </div>
    </div>
  );
}

export default function Restore({ tool }: ToolProps) {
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
  if (!files.length) return <FilePicker accept={IMAGE_ACCEPT} onPick={setFiles} label="Choose an old photo" />;
  return <Editor file={files[0]} onDone={setOut} />;
}
