// Join audio and Join videos: several files, in an order you choose, into one.
import { useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, FileList, FilePicker, Note, Panel, Result, Segmented, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { ffJob, type MediaInfo } from './engine';
import { StartAgain, StopButton, useEngineTask, useManyFiles } from './common';
import { OutPreview } from './Convert';
import { x264 } from './encode';

const NORM_AUDIO = 'aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo';

export default function JoinMedia({ tool }: ToolProps) {
  const video = tool.key === 'joinVideos';
  const accept = video ? 'video/*' : 'audio/*';
  const [files, setFiles] = useManyFiles();
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const [fmt, setFmt] = useState<'mp3' | 'm4a'>('mp3');
  const task = useEngineTask();

  const reset = () => {
    setFiles([]);
    setOut(null);
    task.setError(null);
  };

  const start = () =>
    void task.run(async () => {
      const first = baseName(files[0].name);
      const result = await ffJob(
        task,
        files,
        async (ctx) => {
          const infos: MediaInfo[] = [];
          for (const name of ctx.ins) infos.push(await ctx.probe(name));
          const total = infos.reduce((t, i) => t + (i.duration > 0 ? i.duration : 0), 0);
          const inputs = ctx.ins.flatMap((n) => ['-i', n]);

          if (!video) {
            infos.forEach((info, i) => {
              if (!info.audio) throw new Error(`${files[i].name} has no sound.`);
            });
            const f = ctx.ins.map((_, i) => `[${i}:a]${NORM_AUDIO}[a${i}]`);
            f.push(`${ctx.ins.map((_, i) => `[a${i}]`).join('')}concat=n=${ctx.ins.length}:v=0:a=1[a]`);
            const outName = `out.${fmt}`;
            const codec = fmt === 'mp3' ? ['-c:a', 'libmp3lame', '-b:a', '192k'] : ['-c:a', 'aac', '-b:a', '192k'];
            await ctx.exec([...inputs, '-filter_complex', f.join(';'), '-map', '[a]', ...codec, outName], {
              label: 'Joining…',
              duration: total,
            });
            return { blob: await ctx.read(outName, fmt === 'mp3' ? 'audio/mpeg' : 'audio/mp4'), name: `${first} joined.${fmt}` };
          }

          infos.forEach((info, i) => {
            if (!info.video) throw new Error(`${files[i].name} has no video.`);
          });
          const base = infos[0].video!;
          const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
          const W = even(base.width);
          const H = even(base.height);
          const fps = Math.min(60, Math.max(10, Math.round(base.fps ?? 30)));
          const anyAudio = infos.some((i) => i.audio);
          const f: string[] = [];
          const segs: string[] = [];
          infos.forEach((info, i) => {
            f.push(
              `[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p[v${i}]`,
            );
            if (anyAudio) {
              if (info.audio) f.push(`[${i}:a]${NORM_AUDIO}[a${i}]`);
              else f.push(`anullsrc=r=44100:cl=stereo,atrim=duration=${Math.max(0.1, info.duration || 0.1).toFixed(3)}[a${i}]`);
              segs.push(`[v${i}][a${i}]`);
            } else segs.push(`[v${i}]`);
          });
          f.push(`${segs.join('')}concat=n=${infos.length}:v=1:a=${anyAudio ? 1 : 0}[v]${anyAudio ? '[a]' : ''}`);
          await ctx.exec(
            [
              ...inputs,
              '-filter_complex',
              f.join(';'),
              '-map',
              '[v]',
              ...(anyAudio ? ['-map', '[a]', '-c:a', 'aac', '-b:a', '160k'] : ['-an']),
              ...x264(23, 'veryfast'),
              'out.mp4',
            ],
            { label: 'Joining… this can take a while', duration: total },
          );
          return { blob: await ctx.read('out.mp4', 'video/mp4'), name: `${first} joined.mp4` };
        },
        'Joining…',
      );
      if (result) setOut([{ name: result.name, blob: result.blob }]);
    });

  if (out)
    return (
      <div className="m-stack">
        <OutPreview file={out[0]} />
        <Result files={out} source={tool.label} />
        <StartAgain onClick={reset} />
      </div>
    );

  if (!files.length)
    return (
      <FilePicker
        accept={accept}
        multiple
        onPick={setFiles}
        label={video ? 'Choose videos' : 'Choose audio files'}
        hint="Pick two or more. You can change the order next."
      />
    );

  return (
    <div className="m-stack">
      <Panel title={`${files.length} file${files.length === 1 ? '' : 's'}, in this order`}>
        <FileList files={files} onChange={setFiles} reorder />
        {video ? <p className="muted m-small">The first video sets the size of the joined video.</p> : null}
      </Panel>
      <FilePicker compact accept={accept} multiple onPick={(more) => setFiles([...files, ...more])} label={video ? 'Add videos' : 'Add audio files'} />
      {!video ? (
        <Panel title="Output">
          <Field label="Format">
            <Segmented
              options={[
                { value: 'mp3', label: 'MP3' },
                { value: 'm4a', label: 'M4A' },
              ]}
              value={fmt}
              onChange={setFmt}
            />
          </Field>
        </Panel>
      ) : null}
      {files.length < 2 ? <Note>Add at least one more file to join.</Note> : null}
      <Busy task={task} />
      <StopButton task={task} />
      <Button icon={video ? 'video_library' : 'merge'} disabled={task.busy || files.length < 2} onClick={start}>
        Join
      </Button>
    </div>
  );
}
