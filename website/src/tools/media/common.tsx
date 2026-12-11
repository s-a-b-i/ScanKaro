// Small pieces shared by the music, video and download tools.
import { useEffect, useRef, useState, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import { Button, FilePicker, Icon, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { cancelEngine, engineBusy } from './engine';
import './media.css';

export function fmtTime(sec: number, tenths = false): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const t = tenths ? `.${Math.floor((sec * 10) % 10)}` : '';
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}${t}` : `${m}:${ss}${t}`;
}

/** An object URL for a blob, revoked when the blob changes or the screen closes. */
export function useObjectUrl(blob: Blob | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return setUrl(null);
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

/** One picked file, preloaded from the route when another screen sent one. */
export function useOneFile(): [PickedFile | null, (f: PickedFile | null) => void] {
  const initial = useInitialFiles();
  const [file, setFile] = useState<PickedFile | null>(null);
  useEffect(() => {
    if (initial?.length) setFile(initial[0]);
  }, [initial]);
  return [file, setFile];
}

export function useManyFiles(): [PickedFile[], (f: PickedFile[]) => void] {
  const initial = useInitialFiles();
  const [files, setFiles] = useState<PickedFile[]>([]);
  useEffect(() => {
    if (initial?.length) setFiles(initial);
  }, [initial]);
  return [files, setFiles];
}

/** useTask plus a stop button, and stops ffmpeg if the screen closes mid-job. */
export function useEngineTask() {
  const task = useTask();
  const busyRef = useRef(false);
  busyRef.current = task.busy;
  useEffect(
    () => () => {
      if (busyRef.current && engineBusy()) cancelEngine();
    },
    [],
  );
  return task;
}

export function StopButton({ task }: { task: ReturnType<typeof useTask> }) {
  if (!task.busy) return null;
  return (
    <div className="m-row m-end">
      <Button kind="ghost" small icon="stop_circle" onClick={() => cancelEngine()}>
        Stop
      </Button>
    </div>
  );
}

export function PickOne({ accept, onPick, label, hint }: { accept: string; onPick: (f: PickedFile) => void; label?: string; hint?: string }) {
  return <FilePicker accept={accept} onPick={(f) => f[0] && onPick(f[0])} label={label} hint={hint} />;
}

export function FileHead({ file, onChange, icon = 'movie' }: { file: PickedFile; onChange?: () => void; icon?: string }) {
  return (
    <div className="m-filehead">
      <Icon name={icon} />
      <span className="m-ellipsis">{file.name}</span>
      {onChange ? (
        <Button small kind="ghost" icon="swap_horiz" onClick={onChange}>
          Change
        </Button>
      ) : null}
    </div>
  );
}

export function StartAgain({ onClick }: { onClick: () => void }) {
  return (
    <div className="m-row m-center">
      <Button kind="soft" icon="restart_alt" onClick={onClick}>
        Start again
      </Button>
    </div>
  );
}

/**
 * A range bar with two handles (start / end) and a playhead. Drag the handles to pick the part,
 * tap the bar to move the playhead.
 */
export function RangeBar({
  duration,
  start,
  end,
  onChange,
  current,
  onSeek,
  mode = 'keep',
  maxLength,
}: {
  duration: number;
  start: number;
  end: number;
  onChange: (start: number, end: number) => void;
  current?: number;
  onSeek?: (t: number) => void;
  mode?: 'keep' | 'remove';
  maxLength?: number;
}) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<'start' | 'end' | 'seek' | null>(null);
  const d = duration > 0 ? duration : 1;
  const pct = (t: number) => `${(Math.max(0, Math.min(d, t)) / d) * 100}%`;

  const timeAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return Math.max(0, Math.min(d, ((clientX - r.left) / r.width) * d));
  };
  const minGap = Math.min(0.2, d / 10);
  const setStart = (t: number) => {
    let s = Math.min(t, end - minGap);
    let e = end;
    if (maxLength && e - s > maxLength) e = s + maxLength;
    s = Math.max(0, s);
    onChange(s, Math.min(d, e));
  };
  const setEnd = (t: number) => {
    let e = Math.max(t, start + minGap);
    let s = start;
    if (maxLength && e - s > maxLength) s = e - maxLength;
    e = Math.min(d, e);
    onChange(Math.max(0, s), e);
  };
  const move = (e: RPointerEvent) => {
    if (!drag.current) return;
    const t = timeAt(e.clientX);
    if (drag.current === 'start') setStart(t);
    else if (drag.current === 'end') setEnd(t);
    else onSeek?.(t);
  };
  const down = (which: 'start' | 'end' | 'seek') => (e: RPointerEvent) => {
    e.stopPropagation();
    drag.current = which;
    track.current?.setPointerCapture(e.pointerId);
    if (which === 'seek') onSeek?.(timeAt(e.clientX));
  };
  const key = (which: 'start' | 'end') => (e: RKeyboardEvent) => {
    const step = e.shiftKey ? 5 : 0.5;
    const delta = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : 0;
    if (!delta) return;
    e.preventDefault();
    if (which === 'start') setStart(start + delta);
    else setEnd(end + delta);
  };

  return (
    <div className="m-range">
      <div
        ref={track}
        className={`m-range-track${mode === 'remove' ? ' remove' : ''}`}
        onPointerDown={down('seek')}
        onPointerMove={move}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <div className="m-range-sel" style={{ left: pct(start), width: `calc(${pct(end)} - ${pct(start)})` }} />
        {current != null ? <div className="m-range-head" style={{ left: pct(current) }} /> : null}
        <button
          type="button"
          className="m-range-handle"
          style={{ left: pct(start) }}
          aria-label="Start"
          onPointerDown={down('start')}
          onKeyDown={key('start')}
        />
        <button
          type="button"
          className="m-range-handle"
          style={{ left: pct(end) }}
          aria-label="End"
          onPointerDown={down('end')}
          onKeyDown={key('end')}
        />
      </div>
      <div className="m-range-times">
        <span>{fmtTime(start, true)}</span>
        <span className="muted">
          {mode === 'remove' ? 'Removing' : 'Keeping'} {fmtTime(end - start, true)}
        </span>
        <span>{fmtTime(end, true)}</span>
      </div>
    </div>
  );
}

/** Trigger a hidden <input type=file> for adding device files. */
export function useDevicePicker(accept: string, onFiles: (files: File[]) => void) {
  const ref = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={ref}
      type="file"
      hidden
      multiple
      accept={accept}
      onChange={(e) => {
        if (e.target.files?.length) onFiles(Array.from(e.target.files));
        e.target.value = '';
      }}
    />
  );
  return { open: () => ref.current?.click(), input };
}
