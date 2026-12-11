// Video thumbnail: scrub to any frame and save it as PNG or JPG, using a canvas.
import { useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Button, Field, Icon, Panel, Result, Segmented, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { FileHead, PickOne, StartAgain, fmtTime, useObjectUrl, useOneFile } from './common';

export function snapshot(v: HTMLVideoElement, type: 'image/png' | 'image/jpeg' = 'image/png'): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = v.videoWidth;
  c.height = v.videoHeight;
  const g = c.getContext('2d');
  if (!g || !c.width) return Promise.reject(new Error('The video is not ready yet.'));
  g.drawImage(v, 0, 0, c.width, c.height);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the frame.'))), type, 0.92));
}

export const stampTime = (t: number) => fmtTime(t, true).replace(/:/g, '.');

export default function VideoThumbnail({ tool }: ToolProps) {
  const [file, setFile] = useOneFile();
  const url = useObjectUrl(file?.blob);
  const video = useRef<HTMLVideoElement>(null);
  const [duration, setDuration] = useState(0);
  const [now, setNow] = useState(0);
  const [fmt, setFmt] = useState<'png' | 'jpg'>('jpg');
  const [shots, setShots] = useState<{ id: number; files: PickedFile[] }[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => video.current?.pause(), []);

  const seek = (t: number) => {
    const v = video.current;
    if (!v) return;
    v.pause();
    v.currentTime = Math.max(0, Math.min(duration, t));
  };

  const capture = async () => {
    const v = video.current;
    if (!v || !file) return;
    try {
      setError(null);
      const blob = await snapshot(v, fmt === 'png' ? 'image/png' : 'image/jpeg');
      const name = `${baseName(file.name)} ${stampTime(v.currentTime)}.${fmt}`;
      setShots((s) => [{ id: Date.now(), files: [{ name, blob }] }, ...s]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  if (!file) return <PickOne accept="video/*" onPick={setFile} label="Choose a video" />;

  const step = 1 / 30;

  return (
    <div className="m-stack">
      <Panel>
        <FileHead
          file={file}
          onChange={() => {
            setFile(null);
            setShots([]);
          }}
        />
        {url ? (
          <video
            ref={video}
            className="m-video"
            src={url}
            playsInline
            preload="auto"
            controls
            onLoadedMetadata={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
            onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
            onSeeked={(e) => setNow(e.currentTarget.currentTime)}
          />
        ) : null}
        {duration > 0 ? (
          <>
            <input
              className="m-seek"
              type="range"
              min={0}
              max={duration}
              step={0.01}
              value={now}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label="Frame"
            />
            <div className="m-row m-between">
              <button type="button" className="icon-btn" onClick={() => seek(now - step)} aria-label="Previous frame">
                <Icon name="navigate_before" />
              </button>
              <span className="m-mono">
                {fmtTime(now, true)} / {fmtTime(duration)}
              </span>
              <button type="button" className="icon-btn" onClick={() => seek(now + step)} aria-label="Next frame">
                <Icon name="navigate_next" />
              </button>
            </div>
          </>
        ) : null}
        <Field label="Format">
          <Segmented
            options={[
              { value: 'jpg', label: 'JPG' },
              { value: 'png', label: 'PNG' },
            ]}
            value={fmt}
            onChange={setFmt}
          />
        </Field>
      </Panel>
      {error ? <div className="note error">{error}</div> : null}
      <Button icon="photo_camera" disabled={!duration} onClick={() => void capture()}>
        Save this frame
      </Button>
      {shots.map((s) => (
        <Result key={s.id} files={s.files} source={tool.label} title="Frame saved" />
      ))}
      {shots.length ? (
        <StartAgain
          onClick={() => {
            setFile(null);
            setShots([]);
          }}
        />
      ) : null}
    </div>
  );
}
