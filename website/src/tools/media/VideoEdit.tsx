// Trim video, Cut out a part and Video to GIF: a preview with a two-handle range bar.
import { useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, Icon, Note, Panel, Result, Segmented, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { guessType } from '../../lib/store';
import { ffJob } from './engine';
import { FileHead, PickOne, RangeBar, StartAgain, StopButton, fmtTime, useEngineTask, useObjectUrl, useOneFile } from './common';
import { OutPreview } from './Convert';
import { x264 } from './encode';

type Mode = 'trimVideo' | 'cutOutAPart' | 'videoToGif';
const GIF_MAX = 15;
const COPY_EXTS = ['mp4', 'mov', 'm4v', 'webm', 'mkv'];

export default function VideoEdit({ tool }: ToolProps) {
  const mode = tool.key as Mode;
  const [file, setFile] = useOneFile();
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useEngineTask();
  const url = useObjectUrl(file?.blob);
  const video = useRef<HTMLVideoElement>(null);
  const [duration, setDuration] = useState(0);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const stopAt = useRef<number | null>(null);
  const jump = useRef<[number, number] | null>(null);
  const [exact, setExact] = useState<'fast' | 'exact'>('fast');
  const [fps, setFps] = useState(10);
  const [width, setWidth] = useState(320);

  const ext = file ? (file.name.split('.').pop() ?? '').toLowerCase() : '';
  const canCopy = COPY_EXTS.includes(ext);

  useEffect(() => () => video.current?.pause(), []);
  useEffect(() => {
    setDuration(0);
    setRange([0, 0]);
    setNow(0);
  }, [file]);

  const onMeta = () => {
    const v = video.current;
    if (!v) return;
    const d = Number.isFinite(v.duration) ? v.duration : 0;
    setDuration(d);
    if (mode === 'videoToGif') setRange([0, Math.min(d, 5)]);
    else if (mode === 'cutOutAPart') setRange([d * 0.4, d * 0.6]);
    else setRange([0, d]);
  };

  const onTime = () => {
    const v = video.current;
    if (!v) return;
    setNow(v.currentTime);
    if (jump.current && v.currentTime >= jump.current[0]) {
      v.currentTime = jump.current[1];
      jump.current = null;
    }
    if (stopAt.current != null && v.currentTime >= stopAt.current) {
      v.pause();
      stopAt.current = null;
    }
  };

  const seek = (t: number) => {
    const v = video.current;
    if (!v) return;
    stopAt.current = null;
    jump.current = null;
    v.currentTime = t;
    setNow(t);
  };

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    stopAt.current = null;
    jump.current = null;
    if (v.paused) void v.play();
    else v.pause();
  };

  const previewPart = () => {
    const v = video.current;
    if (!v) return;
    const [s, e] = range;
    if (mode === 'cutOutAPart') {
      v.currentTime = Math.max(0, s - 3);
      jump.current = [s, e];
      stopAt.current = Math.min(duration, e + 3);
    } else {
      v.currentTime = s;
      jump.current = null;
      stopAt.current = e;
    }
    void v.play();
  };

  const reset = () => {
    setFile(null);
    setOut(null);
    task.setError(null);
  };

  const start = () =>
    file &&
    void task.run(async () => {
      video.current?.pause();
      const [s, e] = range;
      const len = e - s;
      const name = baseName(file.name);
      const useCopy = exact === 'fast' && canCopy;
      const outExt = useCopy ? ext : 'mp4';
      const outType = guessType(`x.${outExt}`);
      const result = await ffJob(task, [file], async (ctx) => {
        const input = ctx.ins[0];
        const info = await ctx.probe(input);
        if (!info.video) throw new Error('No video found in this file.');
        const hasAudio = !!info.audio;
        const maps = ['-map', '0:v:0', ...(hasAudio ? ['-map', '0:a:0'] : [])];
        const enc = [...x264(20, 'veryfast'), ...(hasAudio ? ['-c:a', 'aac', '-b:a', '160k'] : ['-an'])];

        if (mode === 'videoToGif') {
          const vf = `fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`;
          await ctx.exec(['-ss', s.toFixed(3), '-t', len.toFixed(3), '-i', input, '-vf', vf, '-loop', '0', 'out.gif'], {
            label: 'Making the GIF…',
            duration: len,
          });
          return { blob: await ctx.read('out.gif', 'image/gif'), name: `${name}.gif` };
        }

        if (mode === 'trimVideo') {
          const out = `out.${outExt}`;
          const args = ['-ss', s.toFixed(3), '-i', input, '-t', len.toFixed(3), ...maps];
          if (useCopy) args.push('-c', 'copy', '-avoid_negative_ts', 'make_zero');
          else args.push(...enc);
          await ctx.exec([...args, out], { label: 'Trimming…', duration: len });
          return { blob: await ctx.read(out, outType), name: `${name} trimmed.${outExt}` };
        }

        // Cut out a part: keep [0, s] and [e, end].
        const total = info.duration > 0 ? info.duration : duration;
        const keepA = s > 0.05;
        const keepB = e < total - 0.05;
        if (!keepA && !keepB) throw new Error('That would remove the whole video.');
        const out = `out.${outExt}`;
        if (useCopy) {
          const parts: string[] = [];
          if (keepA) {
            await ctx.exec(['-i', input, '-t', s.toFixed(3), ...maps, '-c', 'copy', '-avoid_negative_ts', 'make_zero', `p1.${outExt}`], {
              label: 'Cutting… (1 of 3)',
              duration: s,
              to: 0.4,
            });
            parts.push(`p1.${outExt}`);
          }
          if (keepB) {
            await ctx.exec(['-ss', e.toFixed(3), '-i', input, ...maps, '-c', 'copy', '-avoid_negative_ts', 'make_zero', `p2.${outExt}`], {
              label: 'Cutting… (2 of 3)',
              duration: total - e,
              from: 0.4,
              to: 0.8,
            });
            parts.push(`p2.${outExt}`);
          }
          await ctx.write('list.txt', parts.map((p) => `file '${p}'`).join('\n'));
          await ctx.exec(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', out], {
            label: 'Joining… (3 of 3)',
            duration: total - len,
            from: 0.8,
          });
        } else {
          const segs: string[] = [];
          const f: string[] = [];
          const add = (i: number, trim: string) => {
            f.push(`[0:v]trim=${trim},setpts=PTS-STARTPTS[v${i}]`);
            if (hasAudio) f.push(`[0:a]atrim=${trim},asetpts=PTS-STARTPTS[a${i}]`);
            segs.push(hasAudio ? `[v${i}][a${i}]` : `[v${i}]`);
          };
          if (keepA) add(0, `start=0:end=${s.toFixed(3)}`);
          if (keepB) add(1, `start=${e.toFixed(3)}`);
          f.push(`${segs.join('')}concat=n=${segs.length}:v=1:a=${hasAudio ? 1 : 0}[v]${hasAudio ? '[a]' : ''}`);
          await ctx.exec(
            ['-i', input, '-filter_complex', f.join(';'), '-map', '[v]', ...(hasAudio ? ['-map', '[a]'] : []), ...enc, out],
            { label: 'Cutting out the part…', duration: total - len },
          );
        }
        return { blob: await ctx.read(out, outType), name: `${name} cut.${outExt}` };
      });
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

  if (!file) return <PickOne accept="video/*" onPick={setFile} label="Choose a video" />;

  const [s, e] = range;
  const len = e - s;

  return (
    <div className="m-stack">
      <Panel>
        <FileHead file={file} onChange={task.busy ? undefined : reset} />
        {url ? (
          <video
            ref={video}
            className="m-video"
            src={url}
            playsInline
            preload="auto"
            onLoadedMetadata={onMeta}
            onTimeUpdate={onTime}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onClick={toggle}
          />
        ) : null}
        {duration > 0 ? (
          <>
            <div className="m-row m-between">
              <button type="button" className="icon-btn" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
                <Icon name={playing ? 'pause' : 'play_arrow'} />
              </button>
              <span className="m-mono">
                {fmtTime(now, true)} / {fmtTime(duration)}
              </span>
              <Button small kind="ghost" icon="play_circle" onClick={previewPart}>
                {mode === 'cutOutAPart' ? 'Preview the cut' : 'Play the part'}
              </Button>
            </div>
            <RangeBar
              duration={duration}
              start={s}
              end={e}
              current={now}
              onSeek={seek}
              mode={mode === 'cutOutAPart' ? 'remove' : 'keep'}
              maxLength={mode === 'videoToGif' ? GIF_MAX : undefined}
              onChange={(a, b) => {
                const moved = a !== s ? a : b;
                setRange([a, b]);
                seek(moved);
              }}
            />
            <div className="m-row m-wrap">
              <Button small kind="soft" icon="first_page" onClick={() => setRange([Math.min(now, e - 0.2), mode === 'videoToGif' ? Math.min(e, now + GIF_MAX) : e])}>
                Start here
              </Button>
              <Button small kind="soft" icon="last_page" onClick={() => setRange([mode === 'videoToGif' ? Math.max(s, now - GIF_MAX) : s, Math.max(now, s + 0.2)])}>
                End here
              </Button>
            </div>
          </>
        ) : (
          <p className="muted m-small">Opening the video…</p>
        )}
      </Panel>

      <Panel title={mode === 'videoToGif' ? `GIF (up to ${GIF_MAX} s)` : 'Options'}>
        {mode === 'videoToGif' ? (
          <>
            <Field label="Frames per second" hint="More frames look smoother but make a bigger file.">
              <Segmented options={[5, 10, 15].map((v) => ({ value: v, label: `${v} fps` }))} value={fps} onChange={setFps} />
            </Field>
            <Field label="Width">
              <Segmented options={[240, 320, 480].map((v) => ({ value: v, label: `${v} px` }))} value={width} onChange={setWidth} />
            </Field>
          </>
        ) : canCopy ? (
          <Field
            label="Cut"
            hint={
              exact === 'fast'
                ? 'Quick and keeps the full quality. The cut can land up to a couple of seconds off.'
                : 'Cuts on the exact frame, but takes longer.'
            }
          >
            <Segmented
              options={[
                { value: 'fast', label: 'Fast' },
                { value: 'exact', label: 'Exact' },
              ]}
              value={exact}
              onChange={setExact}
            />
          </Field>
        ) : (
          <Note>This video will be saved as MP4.</Note>
        )}
      </Panel>

      <Busy task={task} />
      <StopButton task={task} />
      <Button
        icon={mode === 'videoToGif' ? 'gif_box' : mode === 'cutOutAPart' ? 'cut' : 'content_cut'}
        disabled={task.busy || !duration || len <= 0}
        onClick={start}
      >
        {mode === 'videoToGif' ? 'Make GIF' : mode === 'cutOutAPart' ? 'Cut it out' : 'Trim'}
      </Button>
    </div>
  );
}
