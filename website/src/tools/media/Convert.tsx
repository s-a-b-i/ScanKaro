// One-file converters: Save as MP3, Audio speed, Video to audio, Compress video,
// Change resolution, Rotate video and Change speed. Mode comes from tool.key.
import { useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, Note, Panel, Range, Result, Segmented, type PickedFile } from '../../lib/ui';
import { formatSize } from '../../lib/store';
import { baseName } from '../../lib/download';
import { ffJob, type MediaInfo } from './engine';
import { FileHead, PickOne, StartAgain, StopButton, fmtTime, useEngineTask, useObjectUrl, useOneFile } from './common';
import { audioArgs, evenSize, x264 } from './encode';

type Mode = 'saveAsMp3' | 'audioSpeed' | 'videoToAudio' | 'compressVideo' | 'changeResolution' | 'rotateVideo' | 'changeSpeed';

const META: Record<Mode, { accept: string; action: string; icon: string; pickLabel: string }> = {
  saveAsMp3: { accept: 'audio/*,video/*', action: 'Save as MP3', icon: 'library_music', pickLabel: 'Choose an audio or video file' },
  audioSpeed: { accept: 'audio/*', action: 'Change speed', icon: 'speed', pickLabel: 'Choose an audio file' },
  videoToAudio: { accept: 'video/*', action: 'Save the audio', icon: 'audio_file', pickLabel: 'Choose a video' },
  compressVideo: { accept: 'video/*', action: 'Compress', icon: 'compress', pickLabel: 'Choose a video' },
  changeResolution: { accept: 'video/*', action: 'Resize', icon: 'hd', pickLabel: 'Choose a video' },
  rotateVideo: { accept: 'video/*', action: 'Rotate', icon: 'rotate_right', pickLabel: 'Choose a video' },
  changeSpeed: { accept: 'video/*', action: 'Change speed', icon: 'slow_motion_video', pickLabel: 'Choose a video' },
};

const COMPRESS = {
  high: { label: 'High', crf: 24, short: 1080, audio: '128k', hint: 'Looks almost the same, a bit smaller' },
  medium: { label: 'Medium', crf: 28, short: 720, audio: '128k', hint: 'Good for sending, about 720p' },
  small: { label: 'Smallest', crf: 32, short: 480, audio: '96k', hint: 'Smallest file, about 480p' },
};
type Preset = keyof typeof COMPRESS;

const RESOLUTIONS = [1080, 720, 480, 360];
const VIDEO_SPEEDS = [0.25, 0.5, 0.75, 1.25, 1.5, 2, 3, 4];

/** atempo only takes 0.5 to 2 on older builds, so chain it. */
function atempoChain(speed: number): string {
  const parts: string[] = [];
  let s = speed;
  while (s > 2) {
    parts.push('atempo=2');
    s /= 2;
  }
  while (s < 0.5) {
    parts.push('atempo=0.5');
    s /= 0.5;
  }
  parts.push(`atempo=${s.toFixed(4)}`);
  return parts.join(',');
}

const AUDIO_OUT: Record<string, { ext: string; codec: string[]; type: string }> = {
  mp3: { ext: 'mp3', codec: ['-c:a', 'libmp3lame', '-b:a', '192k'], type: 'audio/mpeg' },
  m4a: { ext: 'm4a', codec: ['-c:a', 'aac', '-b:a', '192k'], type: 'audio/mp4' },
  aac: { ext: 'm4a', codec: ['-c:a', 'aac', '-b:a', '192k'], type: 'audio/mp4' },
  wav: { ext: 'wav', codec: ['-c:a', 'pcm_s16le'], type: 'audio/wav' },
  flac: { ext: 'flac', codec: ['-c:a', 'flac'], type: 'audio/flac' },
};
const extOf = (n: string) => n.split('.').pop()?.toLowerCase() ?? '';
const fmtSpeed = (s: number) => `${s}×`;

export default function Convert({ tool }: ToolProps) {
  const mode = tool.key as Mode;
  const meta = META[mode];
  const [file, setFile] = useOneFile();
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const [sizes, setSizes] = useState<[number, number] | null>(null);
  const task = useEngineTask();

  // options
  const [bitrate, setBitrate] = useState(192);
  const [aSpeed, setASpeed] = useState(1.25);
  const [audioFmt, setAudioFmt] = useState<'m4a' | 'mp3'>('m4a');
  const [preset, setPreset] = useState<Preset>('medium');
  const [res, setRes] = useState(720);
  const [turn, setTurn] = useState<'right' | 'half' | 'left'>('right');
  const [vSpeed, setVSpeed] = useState(2);
  const [keepSound, setKeepSound] = useState(true);
  const [meta2, setMeta2] = useState<{ w: number; h: number; duration: number } | null>(null);

  const url = useObjectUrl(file?.blob);
  const mediaRef = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const isVideoFile = !!file && (file.blob.type.startsWith('video/') || /\.(mp4|webm|mov|mkv|avi|3gp|m4v)$/i.test(file.name));
  const short = meta2 ? Math.min(meta2.w, meta2.h) : 0;
  const resOptions = RESOLUTIONS.filter((r) => !short || r < short);

  useEffect(() => {
    setMeta2(null);
  }, [file]);
  useEffect(() => {
    if (mode === 'changeResolution' && resOptions.length && !resOptions.includes(res)) setRes(resOptions[0]);
  }, [mode, res, resOptions]);
  useEffect(() => () => mediaRef.current?.pause(), []);

  const reset = () => {
    setFile(null);
    setOut(null);
    setSizes(null);
    task.setError(null);
  };

  const start = () =>
    file &&
    void task.run(async () => {
      mediaRef.current?.pause();
      const name = baseName(file.name);
      const blob = await ffJob(task, [file], async (ctx) => {
        const input = ctx.ins[0];
        const info: MediaInfo = await ctx.probe(input);
        switch (mode) {
          case 'saveAsMp3': {
            if (!info.audio) throw new Error('This file has no sound to save.');
            await ctx.exec(['-i', input, '-map', '0:a:0', '-vn', '-c:a', 'libmp3lame', '-b:a', `${bitrate}k`, 'out.mp3'], {
              label: 'Making the MP3…',
            });
            return { blob: await ctx.read('out.mp3', 'audio/mpeg'), name: `${name}.mp3` };
          }
          case 'audioSpeed': {
            if (!info.audio) throw new Error('This file has no sound.');
            const o = AUDIO_OUT[extOf(file.name)] ?? AUDIO_OUT.mp3;
            const outName = `out.${o.ext}`;
            await ctx.exec(['-i', input, '-vn', '-filter:a', atempoChain(aSpeed), ...o.codec, outName], {
              label: 'Changing the speed…',
              duration: info.duration / aSpeed,
            });
            return { blob: await ctx.read(outName, o.type), name: `${name} (${aSpeed}x).${o.ext}` };
          }
          case 'videoToAudio': {
            if (!info.audio) throw new Error('This video has no sound.');
            if (audioFmt === 'm4a') {
              const copy = info.audio.codec === 'aac';
              await ctx.exec(['-i', input, '-map', '0:a:0', '-vn', ...(copy ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k']), 'out.m4a'], {
                label: copy ? 'Copying the sound…' : 'Saving the sound…',
              });
              return { blob: await ctx.read('out.m4a', 'audio/mp4'), name: `${name}.m4a` };
            }
            await ctx.exec(['-i', input, '-map', '0:a:0', '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', 'out.mp3'], { label: 'Making the MP3…' });
            return { blob: await ctx.read('out.mp3', 'audio/mpeg'), name: `${name}.mp3` };
          }
          case 'compressVideo': {
            if (!info.video) throw new Error('No video found in this file.');
            const p = COMPRESS[preset];
            const size = evenSize(info.video.width, info.video.height, p.short);
            const vf = size ? ['-vf', `scale=${size[0]}:${size[1]}`] : [];
            await ctx.exec(
              ['-i', input, ...vf, ...x264(p.crf, 'veryfast'), ...(info.audio ? ['-c:a', 'aac', '-b:a', p.audio] : ['-an']), 'out.mp4'],
              { label: 'Compressing… this can take a while' },
            );
            return { blob: await ctx.read('out.mp4', 'video/mp4'), name: `${name} compressed.mp4` };
          }
          case 'changeResolution': {
            if (!info.video) throw new Error('No video found in this file.');
            const size = evenSize(info.video.width, info.video.height, res);
            if (!size) throw new Error(`This video is already ${Math.min(info.video.width, info.video.height)}p or smaller.`);
            await ctx.exec(['-i', input, '-vf', `scale=${size[0]}:${size[1]}`, ...x264(23, 'veryfast'), ...audioArgs(info), 'out.mp4'], {
              label: `Resizing to ${res}p…`,
            });
            return { blob: await ctx.read('out.mp4', 'video/mp4'), name: `${name} ${res}p.mp4` };
          }
          case 'rotateVideo': {
            if (!info.video) throw new Error('No video found in this file.');
            const vf = turn === 'right' ? 'transpose=1' : turn === 'left' ? 'transpose=2' : 'hflip,vflip';
            await ctx.exec(['-i', input, '-vf', vf, ...x264(20, 'ultrafast'), ...audioArgs(info), 'out.mp4'], { label: 'Rotating…' });
            return { blob: await ctx.read('out.mp4', 'video/mp4'), name: `${name} rotated.mp4` };
          }
          case 'changeSpeed': {
            if (!info.video) throw new Error('No video found in this file.');
            const withSound = keepSound && !!info.audio;
            const args = ['-i', input, '-filter:v', `setpts=PTS/${vSpeed}`];
            if (withSound) args.push('-filter:a', atempoChain(vSpeed), '-c:a', 'aac', '-b:a', '128k');
            else args.push('-an');
            // Fast motion would keep every frame; cap the frame rate so the file stays normal.
            if (vSpeed > 1) args.push('-r', String(Math.min(60, Math.round(info.video.fps ?? 30))));
            await ctx.exec([...args, ...x264(23, 'ultrafast'), 'out.mp4'], {
              label: 'Changing the speed…',
              duration: info.duration / vSpeed,
            });
            return { blob: await ctx.read('out.mp4', 'video/mp4'), name: `${name} (${vSpeed}x).mp4` };
          }
        }
      });
      if (!blob) return;
      setSizes([file.blob.size, blob.blob.size]);
      setOut([{ name: blob.name, blob: blob.blob }]);
    }, 'Working…');

  if (out) {
    const saved = sizes ? Math.round((1 - sizes[1] / sizes[0]) * 100) : 0;
    return (
      <div className="m-stack">
        {mode === 'compressVideo' && sizes ? (
          <Panel>
            <div className="m-compare">
              <div>
                <small className="muted">Before</small>
                <strong>{formatSize(sizes[0])}</strong>
              </div>
              <span className="ms">arrow_forward</span>
              <div>
                <small className="muted">After</small>
                <strong>{formatSize(sizes[1])}</strong>
              </div>
              <div className={`m-badge${saved > 0 ? ' good' : ''}`}>{saved > 0 ? `${saved}% smaller` : 'Not smaller'}</div>
            </div>
            {saved <= 0 ? <Note>This video was already well compressed. Try a smaller preset.</Note> : null}
          </Panel>
        ) : null}
        <OutPreview file={out[0]} />
        <Result files={out} source={tool.label} />
        <StartAgain onClick={reset} />
      </div>
    );
  }

  if (!file) return <PickOne accept={meta.accept} onPick={setFile} label={meta.pickLabel} />;

  const duration = meta2?.duration ?? NaN;

  return (
    <div className="m-stack">
      <Panel>
        <FileHead file={file} onChange={task.busy ? undefined : reset} icon={isVideoFile ? 'movie' : 'music_note'} />
        {url ? (
          isVideoFile ? (
            <video
              ref={mediaRef}
              className="m-video"
              src={url}
              controls
              playsInline
              onLoadedMetadata={(e) =>
                setMeta2({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight, duration: e.currentTarget.duration })
              }
            />
          ) : (
            <audio
              ref={mediaRef}
              className="m-audio"
              src={url}
              controls
              onLoadedMetadata={(e) => setMeta2({ w: 0, h: 0, duration: e.currentTarget.duration })}
            />
          )
        ) : null}
        <p className="muted m-small">
          {formatSize(file.blob.size)}
          {Number.isFinite(duration) ? ` · ${fmtTime(duration)}` : ''}
          {meta2?.w ? ` · ${meta2.w}×${meta2.h}` : ''}
        </p>
      </Panel>

      <Panel title="Options">
        {mode === 'saveAsMp3' ? (
          <Field label="Quality" hint="Higher is clearer but makes a bigger file.">
            <Segmented
              options={[128, 192, 320].map((v) => ({ value: v, label: `${v} kbps` }))}
              value={bitrate}
              onChange={setBitrate}
            />
          </Field>
        ) : null}
        {mode === 'audioSpeed' ? (
          <>
            <Range label="Speed" value={aSpeed} min={0.5} max={2} step={0.05} onChange={setASpeed} suffix="×" />
            <div className="m-chips">
              {[0.5, 0.75, 1.25, 1.5, 2].map((v) => (
                <button key={v} type="button" className={`m-chip${aSpeed === v ? ' on' : ''}`} onClick={() => setASpeed(v)}>
                  {fmtSpeed(v)}
                </button>
              ))}
            </div>
            <p className="muted m-small">
              The pitch stays the same.
              {Number.isFinite(duration) ? ` ${fmtTime(duration)} becomes ${fmtTime(duration / aSpeed)}.` : ''}
            </p>
          </>
        ) : null}
        {mode === 'videoToAudio' ? (
          <Field label="Format" hint={audioFmt === 'm4a' ? 'M4A keeps the original sound when it can, so it is quick and lossless.' : 'MP3 plays everywhere.'}>
            <Segmented
              options={[
                { value: 'm4a', label: 'M4A' },
                { value: 'mp3', label: 'MP3' },
              ]}
              value={audioFmt}
              onChange={setAudioFmt}
            />
          </Field>
        ) : null}
        {mode === 'compressVideo' ? (
          <Field label="Quality" hint={COMPRESS[preset].hint}>
            <Segmented
              options={(Object.keys(COMPRESS) as Preset[]).map((k) => ({ value: k, label: COMPRESS[k].label }))}
              value={preset}
              onChange={setPreset}
            />
          </Field>
        ) : null}
        {mode === 'changeResolution' ? (
          resOptions.length ? (
            <Field label="Resolution" hint="Videos are never made bigger than they are.">
              <Segmented options={resOptions.map((r) => ({ value: r, label: `${r}p` }))} value={res} onChange={setRes} />
            </Field>
          ) : (
            <Note>This video is already 360p or smaller.</Note>
          )
        ) : null}
        {mode === 'rotateVideo' ? (
          <Field label="Turn">
            <Segmented
              options={[
                { value: 'right', label: '90° right', icon: 'rotate_right' },
                { value: 'half', label: '180°', icon: 'sync' },
                { value: 'left', label: '90° left', icon: 'rotate_left' },
              ]}
              value={turn}
              onChange={setTurn}
            />
          </Field>
        ) : null}
        {mode === 'changeSpeed' ? (
          <>
            <Field label="Speed" hint={vSpeed < 1 ? 'Slow motion' : 'Fast forward'}>
              <div className="m-chips">
                {VIDEO_SPEEDS.map((v) => (
                  <button key={v} type="button" className={`m-chip${vSpeed === v ? ' on' : ''}`} onClick={() => setVSpeed(v)}>
                    {fmtSpeed(v)}
                  </button>
                ))}
              </div>
            </Field>
            <label className="m-check">
              <input type="checkbox" checked={keepSound} onChange={(e) => setKeepSound(e.target.checked)} />
              Keep the sound
            </label>
            {keepSound && (vSpeed <= 0.25 || vSpeed >= 4) ? (
              <Note>At {fmtSpeed(vSpeed)} the sound can be hard to follow. Turn the sound off for a silent clip.</Note>
            ) : null}
            {Number.isFinite(duration) ? (
              <p className="muted m-small">
                {fmtTime(duration)} becomes {fmtTime(duration / vSpeed)}.
              </p>
            ) : null}
          </>
        ) : null}
        {isVideoFile && mode !== 'videoToAudio' && mode !== 'saveAsMp3' ? (
          <p className="muted m-small">Video work runs on this device, so long videos can take several minutes.</p>
        ) : null}
      </Panel>

      <Busy task={task} />
      <StopButton task={task} />
      <Button icon={meta.icon} onClick={start} disabled={task.busy || (mode === 'changeResolution' && !resOptions.length)}>
        {meta.action}
      </Button>
    </div>
  );
}

export function OutPreview({ file }: { file: PickedFile }) {
  const url = useObjectUrl(file.blob);
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  useEffect(() => () => ref.current?.pause(), []);
  if (!url) return null;
  if (file.blob.type.startsWith('video/')) return <video ref={ref} className="m-video" src={url} controls playsInline />;
  if (file.blob.type.startsWith('audio/')) return <audio ref={ref} className="m-audio" src={url} controls />;
  if (file.blob.type.startsWith('image/')) return <img className="m-video" src={url} alt="" />;
  return null;
}
