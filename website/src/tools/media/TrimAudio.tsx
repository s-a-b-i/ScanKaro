// Trim audio: waveform, two handles, preview, fades, same format or MP3.
import { useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, Icon, Panel, Result, Segmented, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { ffJob } from './engine';
import { FileHead, PickOne, RangeBar, StartAgain, StopButton, fmtTime, useEngineTask, useObjectUrl, useOneFile } from './common';
import { OutPreview } from './Convert';

const FORMATS: Record<string, { ext: string; codec: string[]; type: string }> = {
  mp3: { ext: 'mp3', codec: ['-c:a', 'libmp3lame', '-b:a', '192k'], type: 'audio/mpeg' },
  m4a: { ext: 'm4a', codec: ['-c:a', 'aac', '-b:a', '192k'], type: 'audio/mp4' },
  aac: { ext: 'm4a', codec: ['-c:a', 'aac', '-b:a', '192k'], type: 'audio/mp4' },
  wav: { ext: 'wav', codec: ['-c:a', 'pcm_s16le'], type: 'audio/wav' },
  flac: { ext: 'flac', codec: ['-c:a', 'flac'], type: 'audio/flac' },
};

async function peaksOf(blob: Blob, buckets = 800): Promise<{ peaks: Float32Array; duration: number }> {
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const peaks = new Float32Array(buckets);
    const size = Math.max(1, Math.floor(buf.length / buckets));
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const data = buf.getChannelData(c);
      for (let b = 0; b < buckets; b++) {
        let max = 0;
        const end = Math.min(data.length, (b + 1) * size);
        for (let i = b * size; i < end; i += 4) {
          const v = Math.abs(data[i]);
          if (v > max) max = v;
        }
        if (max > peaks[b]) peaks[b] = max;
      }
    }
    let top = 0;
    peaks.forEach((p) => (top = Math.max(top, p)));
    if (top > 0) for (let i = 0; i < peaks.length; i++) peaks[i] /= top;
    return { peaks, duration: buf.duration };
  } finally {
    void ctx.close();
  }
}

export default function TrimAudio({ tool }: ToolProps) {
  const [file, setFile] = useOneFile();
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useEngineTask();
  const url = useObjectUrl(file?.blob);
  const audio = useRef<HTMLAudioElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [wave, setWave] = useState<{ peaks: Float32Array; duration: number } | null>(null);
  const [waveError, setWaveError] = useState(false);
  const [duration, setDuration] = useState(0);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const stopAt = useRef<number | null>(null);
  const [fadeIn, setFadeIn] = useState(false);
  const [fadeOut, setFadeOut] = useState(false);
  const [fadeLen, setFadeLen] = useState(2);
  const [fmt, setFmt] = useState<'same' | 'mp3'>('same');

  const ext = file ? (file.name.split('.').pop() ?? '').toLowerCase() : '';
  const sameOk = !!FORMATS[ext];

  useEffect(() => () => audio.current?.pause(), []);

  useEffect(() => {
    setWave(null);
    setWaveError(false);
    setDuration(0);
    if (!file) return;
    let alive = true;
    peaksOf(file.blob)
      .then((w) => {
        if (!alive) return;
        setWave(w);
        setDuration((d) => d || w.duration);
        setRange([0, w.duration]);
      })
      .catch(() => alive && setWaveError(true));
    return () => {
      alive = false;
    };
  }, [file]);

  // Draw the waveform.
  useEffect(() => {
    const c = canvas.current;
    if (!c || !wave) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    const css = getComputedStyle(c);
    const primary = css.getPropertyValue('--primary').trim() || '#2563eb';
    const muted = css.getPropertyValue('--muted').trim() || '#94a3b8';
    const d = duration || wave.duration;
    const bars = Math.min(wave.peaks.length, Math.floor(w / 3));
    const bw = w / bars;
    for (let i = 0; i < bars; i++) {
      const p = wave.peaks[Math.floor((i / bars) * wave.peaks.length)];
      const t = (i / bars) * d;
      const bh = Math.max(2, p * (h - 4));
      g.fillStyle = t >= range[0] && t <= range[1] ? primary : muted;
      g.globalAlpha = t >= range[0] && t <= range[1] ? 1 : 0.35;
      g.fillRect(i * bw + 0.5, (h - bh) / 2, Math.max(1, bw - 1), bh);
    }
    g.globalAlpha = 1;
  }, [wave, range, duration]);

  const seek = (t: number) => {
    const a = audio.current;
    if (!a) return;
    stopAt.current = null;
    a.currentTime = t;
    setNow(t);
  };
  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    stopAt.current = null;
    if (a.paused) void a.play();
    else a.pause();
  };
  const playPart = () => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = range[0];
    stopAt.current = range[1];
    void a.play();
  };

  const reset = () => {
    setFile(null);
    setOut(null);
    task.setError(null);
  };

  const start = () =>
    file &&
    void task.run(async () => {
      audio.current?.pause();
      const [s, e] = range;
      const len = e - s;
      const f = fmt === 'same' && sameOk ? FORMATS[ext] : FORMATS.mp3;
      const fades: string[] = [];
      const fl = Math.min(fadeLen, len / 2);
      if (fadeIn) fades.push(`afade=t=in:st=0:d=${fl.toFixed(2)}`);
      if (fadeOut) fades.push(`afade=t=out:st=${(len - fl).toFixed(3)}:d=${fl.toFixed(2)}`);
      const copy = !fades.length && fmt === 'same' && sameOk;
      const outName = `out.${f.ext}`;
      const result = await ffJob(task, [file], async (ctx) => {
        await ctx.exec(
          [
            '-ss',
            s.toFixed(3),
            '-i',
            ctx.ins[0],
            '-t',
            len.toFixed(3),
            '-vn',
            ...(fades.length ? ['-af', fades.join(',')] : []),
            ...(copy ? ['-c:a', 'copy'] : f.codec),
            outName,
          ],
          { label: 'Trimming…', duration: len },
        );
        return ctx.read(outName, f.type);
      });
      if (result) setOut([{ name: `${baseName(file.name)} trimmed.${f.ext}`, blob: result }]);
    });

  if (out)
    return (
      <div className="m-stack">
        <OutPreview file={out[0]} />
        <Result files={out} source={tool.label} />
        <StartAgain onClick={reset} />
      </div>
    );

  if (!file) return <PickOne accept="audio/*" onPick={setFile} label="Choose an audio file" />;

  const [s, e] = range;

  return (
    <div className="m-stack">
      <Panel>
        <FileHead file={file} onChange={task.busy ? undefined : reset} icon="music_note" />
        {url ? (
          <audio
            ref={audio}
            src={url}
            preload="auto"
            onLoadedMetadata={(ev) => {
              const d = ev.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) {
                setDuration(d);
                setRange((r) => (r[1] > 0 ? r : [0, d]));
              }
            }}
            onTimeUpdate={(ev) => {
              const a = ev.currentTarget;
              setNow(a.currentTime);
              if (stopAt.current != null && a.currentTime >= stopAt.current) {
                a.pause();
                stopAt.current = null;
              }
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
          />
        ) : null}
        <div className="m-wave">
          {wave ? <canvas ref={canvas} /> : <div className="m-wave-empty muted">{waveError ? 'Could not draw the waveform, but you can still trim.' : 'Drawing the waveform…'}</div>}
        </div>
        {duration > 0 ? (
          <>
            <RangeBar
              duration={duration}
              start={s}
              end={e}
              current={now}
              onSeek={seek}
              onChange={(a, b) => {
                setRange([a, b]);
                seek(a !== s ? a : b);
              }}
            />
            <div className="m-row m-between">
              <button type="button" className="icon-btn" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
                <Icon name={playing ? 'pause' : 'play_arrow'} />
              </button>
              <span className="m-mono">
                {fmtTime(now, true)} / {fmtTime(duration)}
              </span>
              <Button small kind="ghost" icon="play_circle" onClick={playPart}>
                Play the part
              </Button>
            </div>
            <div className="m-row m-wrap">
              <Button small kind="soft" icon="first_page" onClick={() => setRange([Math.min(now, e - 0.2), e])}>
                Start here
              </Button>
              <Button small kind="soft" icon="last_page" onClick={() => setRange([s, Math.max(now, s + 0.2)])}>
                End here
              </Button>
            </div>
          </>
        ) : null}
      </Panel>

      <Panel title="Options">
        <div className="m-row m-wrap">
          <label className="m-check">
            <input type="checkbox" checked={fadeIn} onChange={(ev) => setFadeIn(ev.target.checked)} />
            Fade in
          </label>
          <label className="m-check">
            <input type="checkbox" checked={fadeOut} onChange={(ev) => setFadeOut(ev.target.checked)} />
            Fade out
          </label>
        </div>
        {fadeIn || fadeOut ? (
          <Field label="Fade length">
            <Segmented options={[1, 2, 3, 5].map((v) => ({ value: v, label: `${v} s` }))} value={fadeLen} onChange={setFadeLen} />
          </Field>
        ) : null}
        <Field label="Save as" hint={!sameOk ? 'This format is saved as MP3.' : undefined}>
          <Segmented
            options={[
              { value: 'same', label: sameOk ? `Same (${ext.toUpperCase()})` : 'Same' },
              { value: 'mp3', label: 'MP3' },
            ]}
            value={sameOk ? fmt : 'mp3'}
            onChange={setFmt}
          />
        </Field>
      </Panel>

      <Busy task={task} />
      <StopButton task={task} />
      <Button icon="content_cut" disabled={task.busy || !duration || e - s <= 0} onClick={start}>
        Trim
      </Button>
    </div>
  );
}
