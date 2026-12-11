// Shell for tools that take many images and give one file back per image.
import { useState, type ReactNode } from 'react';
import { Busy, Button, FileList, FilePicker, Note, Result, useTask, type PickedFile } from '../../lib/ui';
import type { Tool } from '../../data';
import { IMAGE_ACCEPT, StartAgain, openImage, usePicked } from './common';

export type BatchOut = { file: PickedFile; inSize: number };

export function BatchTool({
  tool,
  accept = IMAGE_ACCEPT,
  hint,
  children,
  preview,
  process,
  runLabel,
  runIcon = 'play_arrow',
  summary,
}: {
  tool: Tool;
  accept?: string;
  hint?: string;
  children?: ReactNode;
  preview?: (first: PickedFile) => ReactNode;
  process: (canvas: HTMLCanvasElement, file: PickedFile) => Promise<PickedFile>;
  runLabel: string;
  runIcon?: string;
  summary?: (out: BatchOut[]) => ReactNode;
}) {
  const [files, setFiles] = usePicked();
  const [out, setOut] = useState<BatchOut[] | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const task = useTask();

  const reset = () => {
    setFiles([]);
    setOut(null);
    setFailed([]);
    task.setError(null);
  };

  const run = () =>
    task.run(async () => {
      const done: BatchOut[] = [];
      const bad: string[] = [];
      for (const [i, f] of files.entries()) {
        task.setLabel(files.length > 1 ? `Working on ${i + 1} of ${files.length}…` : 'Working…');
        task.setProgress(i / files.length);
        try {
          const canvas = await openImage(f);
          done.push({ file: await process(canvas, f), inSize: f.blob.size });
        } catch (e) {
          bad.push(e instanceof Error ? e.message : `${f.name}: ${String(e)}`);
        }
      }
      setFailed(bad);
      if (!done.length) throw new Error(bad[0] ?? 'Nothing was made');
      setOut(done);
    }, 'Working…');

  if (out)
    return (
      <div className="ik-stack">
        {summary?.(out)}
        {failed.length ? (
          <Note icon="warning">
            {failed.length} file{failed.length === 1 ? '' : 's'} skipped. {failed[0]}
          </Note>
        ) : null}
        <Result files={out.map((o) => o.file)} source={tool.label} />
        <StartAgain onClick={reset} />
      </div>
    );

  if (!files.length) return <FilePicker accept={accept} multiple onPick={setFiles} label="Choose images" hint={hint} />;

  return (
    <div className="ik-stack">
      <FileList files={files} onChange={setFiles} />
      <FilePicker compact accept={accept} multiple onPick={(more) => setFiles([...files, ...more])} label="Add more images" />
      {preview ? preview(files[0]) : null}
      {children}
      <Busy task={task} />
      <div className="ik-row">
        <Button icon={runIcon} disabled={task.busy} onClick={() => void run()}>
          {runLabel}
          {files.length > 1 ? ` (${files.length})` : ''}
        </Button>
        <Button kind="ghost" disabled={task.busy} onClick={reset}>
          Clear
        </Button>
      </div>
    </div>
  );
}
