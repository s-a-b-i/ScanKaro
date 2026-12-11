// Video player: videos in Files plus ones added from the device.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Button, Icon, Panel, toast, useInitialFiles } from '../../lib/ui';
import { addFile, formatDate, formatSize, getFile, listFiles, onFilesChanged, type StoredFile } from '../../lib/store';
import { baseName } from '../../lib/download';
import { fmtTime, useDevicePicker, useObjectUrl } from './common';
import { snapshot, stampTime } from './VideoThumbnail';

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export default function VideoPlayer({ tool }: ToolProps) {
  const [library, setLibrary] = useState<StoredFile[] | null>(null);
  const [current, setCurrent] = useState<{ id?: string; name: string; blob: Blob } | null>(null);
  const [query, setQuery] = useState('');
  const url = useObjectUrl(current?.blob);
  const video = useRef<HTMLVideoElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(false);
  const [now, setNow] = useState(0);
  const [duration, setDuration] = useState(0);
  const initial = useInitialFiles();

  const refresh = useCallback(() => {
    void listFiles().then((all) => setLibrary(all.filter((f) => f.kind === 'video')));
  }, []);
  useEffect(() => {
    refresh();
    return onFilesChanged(refresh);
  }, [refresh]);
  useEffect(() => {
    if (initial?.length) setCurrent(initial[0]);
  }, [initial]);
  useEffect(() => () => video.current?.pause(), []);
  useEffect(() => {
    if (video.current) video.current.playbackRate = speed;
  }, [speed, url]);

  const picker = useDevicePicker('video/*', (files) => {
    void (async () => {
      let first: StoredFile | null = null;
      for (const f of files) {
        const rec = await addFile(f, f.name, { source: tool.label });
        first ??= rec;
      }
      if (first) setCurrent({ id: first.id, name: files[0].name, blob: files[0] });
      toast(files.length > 1 ? `${files.length} videos added to Files` : 'Added to Files');
    })();
  });

  const open = async (f: StoredFile) => {
    const full = await getFile(f.id);
    if (full) setCurrent({ id: full.id, name: full.name, blob: full.blob });
  };

  const skip = (d: number) => {
    const v = video.current;
    if (v) v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + d));
  };

  const pip = async () => {
    const v = video.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch {
      toast('Picture-in-picture is not available in this browser');
    }
  };

  const fullscreen = () => {
    const el = wrap.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (el.requestFullscreen) void el.requestFullscreen().catch(() => toast('Full screen is not available'));
    else (video.current as HTMLVideoElement & { webkitEnterFullscreen?: () => void })?.webkitEnterFullscreen?.();
  };

  const snap = async () => {
    const v = video.current;
    if (!v || !current) return;
    try {
      const blob = await snapshot(v, 'image/png');
      const name = `${baseName(current.name)} ${stampTime(v.currentTime)}.png`;
      await addFile(blob, name, { source: tool.label });
      toast('Frame saved to Files as PNG');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save the frame');
    }
  };

  const shown = (library ?? []).filter((f) => f.name.toLowerCase().includes(query.trim().toLowerCase()));
  const pipOk = typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled;

  return (
    <div className="m-stack">
      {picker.input}
      {current && url ? (
        <Panel>
          <div ref={wrap} className="m-player">
            <video
              ref={video}
              src={url}
              className="m-video"
              controls
              autoPlay
              playsInline
              loop={loop}
              onLoadedMetadata={(e) => {
                e.currentTarget.playbackRate = speed;
                setDuration(e.currentTarget.duration);
              }}
              onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
            />
          </div>
          <div className="m-ellipsis m-title">{current.name}</div>
          <div className="m-controls">
            <button type="button" className="icon-btn" onClick={() => skip(-10)} aria-label="Back 10 seconds" title="Back 10 s">
              <Icon name="replay_10" />
            </button>
            <button type="button" className="icon-btn" onClick={() => skip(10)} aria-label="Forward 10 seconds" title="Forward 10 s">
              <Icon name="forward_10" />
            </button>
            <button
              type="button"
              className={`icon-btn${loop ? ' m-on' : ''}`}
              onClick={() => setLoop(!loop)}
              aria-pressed={loop}
              aria-label="Loop"
              title="Loop"
            >
              <Icon name="repeat" />
            </button>
            {pipOk ? (
              <button type="button" className="icon-btn" onClick={() => void pip()} aria-label="Picture in picture" title="Picture in picture">
                <Icon name="picture_in_picture_alt" />
              </button>
            ) : null}
            <button type="button" className="icon-btn" onClick={fullscreen} aria-label="Full screen" title="Full screen">
              <Icon name="fullscreen" />
            </button>
            <button type="button" className="icon-btn" onClick={() => void snap()} aria-label="Save this frame" title="Save this frame as PNG">
              <Icon name="photo_camera" />
            </button>
            <select className="m-select" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Speed">
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
            <span className="m-mono muted m-push">
              {fmtTime(now)} / {fmtTime(duration)}
            </span>
          </div>
        </Panel>
      ) : null}

      <Panel title="Your videos">
        <div className="m-row m-wrap">
          <input className="m-input m-grow" type="search" placeholder="Search videos" value={query} onChange={(e) => setQuery(e.target.value)} />
          <Button icon="add" onClick={picker.open}>
            Add videos
          </Button>
        </div>
        {library === null ? (
          <p className="muted">Loading…</p>
        ) : !library.length ? (
          <p className="muted">No videos in Files yet. Add some from your device.</p>
        ) : !shown.length ? (
          <p className="muted">No videos match.</p>
        ) : (
          <div className="m-list">
            {shown.map((f) => (
              <button key={f.id} type="button" className={`m-item${current?.id === f.id ? ' on' : ''}`} onClick={() => void open(f)}>
                <span className="m-art small video">
                  <Icon name={current?.id === f.id ? 'equalizer' : 'movie'} />
                </span>
                <span className="m-item-text">
                  <strong className="m-ellipsis">{f.name}</strong>
                  <small className="muted">
                    {formatSize(f.size)} · {formatDate(f.created)}
                  </small>
                </span>
              </button>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
