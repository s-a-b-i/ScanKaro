// Song player: songs in Files plus ones added from the device. Queue, shuffle, repeat, speed,
// volume, and lock-screen / media-key controls through the Media Session API.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Button, Icon, Panel, toast, useInitialFiles } from '../../lib/ui';
import { addFile, formatSize, getFile, listFiles, onFilesChanged, type StoredFile } from '../../lib/store';
import { baseName } from '../../lib/download';
import { fmtTime, useDevicePicker } from './common';

type Repeat = 'off' | 'all' | 'one';
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const PREFS = 'doitall.songPlayer';

function hueOf(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}
function shuffled<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}
function loadPrefs(): { volume: number; rate: number; repeat: Repeat; shuffle: boolean } {
  try {
    return { volume: 1, rate: 1, repeat: 'off', shuffle: false, ...JSON.parse(localStorage.getItem(PREFS) || '{}') };
  } catch {
    return { volume: 1, rate: 1, repeat: 'off', shuffle: false };
  }
}
/** "Artist - Title.mp3" -> title and artist, the way most song files are named. */
function titleOf(name: string): { title: string; artist: string } {
  const b = baseName(name).replace(/_/g, ' ');
  const m = /^(.+?)\s+[-–]\s+(.+)$/.exec(b);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { title: b, artist: '' };
}

export default function SongPlayer({ tool }: ToolProps) {
  const prefs = useMemo(loadPrefs, []);
  const [library, setLibrary] = useState<StoredFile[] | null>(null);
  const [query, setQuery] = useState('');
  const [queue, setQueue] = useState<string[]>([]);
  const [index, setIndex] = useState(-1);
  const [src, setSrc] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(prefs.volume);
  const [rate, setRate] = useState(prefs.rate);
  const [repeat, setRepeat] = useState<Repeat>(prefs.repeat);
  const [shuffle, setShuffle] = useState(prefs.shuffle);
  const [showQueue, setShowQueue] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const autoPlay = useRef(false);
  const initial = useInitialFiles();

  const byId = useMemo(() => new Map((library ?? []).map((f) => [f.id, f])), [library]);
  const currentId = index >= 0 ? queue[index] : undefined;
  const current = currentId ? byId.get(currentId) : undefined;
  const info = current ? titleOf(current.name) : null;

  // ---- library
  const refresh = useCallback(() => {
    void listFiles().then((all) => setLibrary(all.filter((f) => f.kind === 'audio')));
  }, []);
  useEffect(() => {
    refresh();
    return onFilesChanged(refresh);
  }, [refresh]);

  // Drop deleted songs from the queue.
  useEffect(() => {
    if (!library) return;
    const next = queue.filter((id) => byId.has(id));
    if (next.length === queue.length) return;
    const cur = queue[index];
    const ni = cur ? next.indexOf(cur) : -1;
    setQueue(next);
    setIndex(ni >= 0 ? ni : Math.min(index, next.length - 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library, byId]);

  useEffect(() => {
    localStorage.setItem(PREFS, JSON.stringify({ volume, rate, repeat, shuffle }));
  }, [volume, rate, repeat, shuffle]);

  // ---- load the current song
  useEffect(() => {
    if (!currentId) {
      setSrc(null);
      return;
    }
    let url: string | null = null;
    let alive = true;
    void getFile(currentId).then((f) => {
      if (!alive || !f) return;
      url = URL.createObjectURL(f.blob);
      setSrc(url);
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [currentId]);

  useEffect(() => {
    const a = audio.current;
    if (!a || !src) return;
    a.playbackRate = rate;
    a.volume = volume;
    if (autoPlay.current) void a.play().catch(() => setPlaying(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);
  useEffect(() => {
    if (audio.current) audio.current.volume = volume;
  }, [volume]);
  useEffect(() => {
    if (audio.current) audio.current.playbackRate = rate;
  }, [rate]);
  useEffect(() => () => audio.current?.pause(), []);

  // ---- playback actions (kept in a ref so media-session handlers see fresh state)
  const playList = (ids: string[], startId: string) => {
    let q = ids;
    if (shuffle) q = [startId, ...shuffled(ids.filter((i) => i !== startId))];
    autoPlay.current = true;
    setQueue(q);
    setIndex(q.indexOf(startId));
    if (startId === currentId && audio.current) {
      audio.current.currentTime = 0;
      void audio.current.play();
    }
  };

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (!src && library?.length) return playList(library.map((f) => f.id), library[0].id);
    if (a.paused) {
      autoPlay.current = true;
      void a.play();
    } else a.pause();
  };

  const next = (auto = false) => {
    if (!queue.length) return;
    if (auto && repeat === 'one' && audio.current) {
      audio.current.currentTime = 0;
      void audio.current.play();
      return;
    }
    let i = index + 1;
    if (i >= queue.length) {
      if (repeat === 'off' && auto) {
        setPlaying(false);
        return;
      }
      i = 0;
    }
    autoPlay.current = true;
    if (i === index && audio.current) {
      audio.current.currentTime = 0;
      void audio.current.play();
    }
    setIndex(i);
  };

  const prev = () => {
    const a = audio.current;
    if (a && a.currentTime > 3) {
      a.currentTime = 0;
      return;
    }
    if (!queue.length) return;
    autoPlay.current = true;
    setIndex((i) => (i - 1 + queue.length) % queue.length);
  };

  const skip = (d: number) => {
    const a = audio.current;
    if (a) a.currentTime = Math.max(0, Math.min(a.duration || 0, a.currentTime + d));
  };

  const seekTo = (t: number) => {
    const a = audio.current;
    if (a) a.currentTime = t;
    setTime(t);
  };

  const toggleShuffle = () => {
    const on = !shuffle;
    setShuffle(on);
    if (!queue.length) return;
    const cur = queue[index];
    if (on) {
      const q = [cur, ...shuffled(queue.filter((id) => id !== cur))];
      setQueue(q);
      setIndex(0);
    } else {
      // Back to library order.
      const order = (library ?? []).map((f) => f.id).filter((id) => queue.includes(id));
      setQueue(order);
      setIndex(order.indexOf(cur));
    }
  };

  const actions = useRef({ toggle, next, prev, skip, seekTo });
  actions.current = { toggle, next, prev, skip, seekTo };

  // ---- media session
  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms) return;
    const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* not supported */
      }
    };
    set('play', () => {
      if (!audio.current || audio.current.paused) actions.current.toggle();
    });
    set('pause', () => audio.current?.pause());
    set('previoustrack', () => actions.current.prev());
    set('nexttrack', () => actions.current.next());
    set('seekbackward', (d) => actions.current.skip(-(d.seekOffset ?? 10)));
    set('seekforward', (d) => actions.current.skip(d.seekOffset ?? 10));
    set('seekto', (d) => d.seekTime != null && actions.current.seekTo(d.seekTime));
    return () => {
      (['play', 'pause', 'previoustrack', 'nexttrack', 'seekbackward', 'seekforward', 'seekto'] as MediaSessionAction[]).forEach((a) => set(a, null));
      ms.metadata = null;
    };
  }, []);

  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms || !info || typeof MediaMetadata === 'undefined') return;
    ms.metadata = new MediaMetadata({ title: info.title, artist: info.artist || 'DoItAll', album: 'Song player' });
  }, [info?.title, info?.artist]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const ms = navigator.mediaSession;
    if (ms) ms.playbackState = playing ? 'playing' : src ? 'paused' : 'none';
  }, [playing, src]);

  // Keyboard: space, arrows, N / P.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable="true"]') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ' && !t.closest('button')) {
        e.preventDefault();
        actions.current.toggle();
      } else if (e.key === 'ArrowLeft') actions.current.skip(-10);
      else if (e.key === 'ArrowRight') actions.current.skip(10);
      else if (e.key === 'n' || e.key === 'N') actions.current.next();
      else if (e.key === 'p' || e.key === 'P') actions.current.prev();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  // ---- adding songs
  const picker = useDevicePicker('audio/*', (files) => {
    void (async () => {
      const ids: string[] = [];
      for (const f of files) ids.push((await addFile(f, f.name, { source: tool.label })).id);
      toast(files.length > 1 ? `${files.length} songs added` : 'Song added');
      if (!src && ids.length) {
        // Wait for the library to include them, then start.
        const all = (await listFiles()).filter((f) => f.kind === 'audio');
        setLibrary(all);
        playList(ids, ids[0]);
      }
    })();
  });

  // Start on a file sent from Files.
  useEffect(() => {
    if (!initial?.length || !initial[0].id) return;
    const ids = initial.map((f) => f.id!).filter(Boolean);
    autoPlay.current = true;
    setQueue(ids);
    setIndex(0);
  }, [initial]);

  const q = query.trim().toLowerCase();
  const shown = (library ?? []).filter((f) => !q || f.name.toLowerCase().includes(q));
  const hue = hueOf(current?.name ?? 'DoItAll');

  return (
    <div className="m-stack">
      {picker.input}
      <audio
        ref={audio}
        src={src ?? undefined}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => actions.current.next(true)}
        onTimeUpdate={(e) => {
          const a = e.currentTarget;
          setTime(a.currentTime);
          const ms = navigator.mediaSession;
          if (ms?.setPositionState && Number.isFinite(a.duration) && a.duration > 0) {
            try {
              ms.setPositionState({ duration: a.duration, position: Math.min(a.currentTime, a.duration), playbackRate: a.playbackRate });
            } catch {
              /* ignore */
            }
          }
        }}
        onLoadedMetadata={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onError={() => {
          if (src) toast('This song could not be played');
        }}
      />

      <Panel>
        <div className="m-now">
          <div className={`m-disc${playing ? ' spin' : ''}`} style={{ ['--h' as string]: String(hue) }} aria-hidden="true">
            <Icon name="music_note" />
          </div>
          <div className="m-now-text">
            <strong className="m-ellipsis">{info?.title ?? 'Nothing playing'}</strong>
            <span className="muted m-ellipsis">{info ? info.artist || 'Unknown artist' : 'Pick a song below'}</span>
            {playing ? (
              <span className="m-eq" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
            ) : null}
          </div>
        </div>

        <input
          className="m-seek"
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={Math.min(time, duration || 0)}
          disabled={!src}
          onChange={(e) => seekTo(Number(e.target.value))}
          aria-label="Seek"
          style={{ ['--pct' as string]: `${duration ? (time / duration) * 100 : 0}%` }}
        />
        <div className="m-row m-between m-mono m-small">
          <span>{fmtTime(time)}</span>
          <span>{fmtTime(duration)}</span>
        </div>

        <div className="m-transport">
          <button type="button" className={`icon-btn${shuffle ? ' m-on' : ''}`} onClick={toggleShuffle} aria-pressed={shuffle} aria-label="Shuffle" title="Shuffle">
            <Icon name="shuffle" />
          </button>
          <button type="button" className="icon-btn" onClick={prev} aria-label="Previous" title="Previous">
            <Icon name="skip_previous" />
          </button>
          <button type="button" className="icon-btn" onClick={() => skip(-10)} aria-label="Back 10 seconds" title="Back 10 s">
            <Icon name="replay_10" />
          </button>
          <button type="button" className="m-play" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} disabled={!library?.length}>
            <Icon name={playing ? 'pause' : 'play_arrow'} />
          </button>
          <button type="button" className="icon-btn" onClick={() => skip(10)} aria-label="Forward 10 seconds" title="Forward 10 s">
            <Icon name="forward_10" />
          </button>
          <button type="button" className="icon-btn" onClick={() => next()} aria-label="Next" title="Next">
            <Icon name="skip_next" />
          </button>
          <button
            type="button"
            className={`icon-btn${repeat !== 'off' ? ' m-on' : ''}`}
            onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')}
            aria-label={`Repeat ${repeat}`}
            title={repeat === 'off' ? 'Repeat is off' : repeat === 'all' ? 'Repeat all' : 'Repeat this song'}
          >
            <Icon name={repeat === 'one' ? 'repeat_one' : 'repeat'} />
          </button>
        </div>

        <div className="m-row m-wrap m-between">
          <label className="m-vol">
            <Icon name={volume === 0 ? 'volume_off' : volume < 0.5 ? 'volume_down' : 'volume_up'} />
            <input type="range" min={0} max={1} step={0.01} value={volume} onChange={(e) => setVolume(Number(e.target.value))} aria-label="Volume" />
          </label>
          <label className="m-row">
            <Icon name="speed" />
            <select className="m-select" value={rate} onChange={(e) => setRate(Number(e.target.value))} aria-label="Speed">
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
          </label>
          <Button small kind="ghost" icon="queue_music" onClick={() => setShowQueue(!showQueue)}>
            Queue ({queue.length})
          </Button>
        </div>
      </Panel>

      {showQueue ? (
        <Panel title="Queue">
          {!queue.length ? (
            <p className="muted">The queue is empty. Play a song or add one with the + button.</p>
          ) : (
            <div className="m-list">
              {queue.map((id, i) => {
                const f = byId.get(id);
                if (!f) return null;
                const t = titleOf(f.name);
                return (
                  <div key={`${id}-${i}`} className={`m-item${i === index ? ' on' : ''}`}>
                    <button
                      type="button"
                      className="m-item-main"
                      onClick={() => {
                        autoPlay.current = true;
                        setIndex(i);
                      }}
                    >
                      <span className="m-num">{i === index ? <Icon name="equalizer" /> : i + 1}</span>
                      <span className="m-item-text">
                        <strong className="m-ellipsis">{t.title}</strong>
                        {t.artist ? <small className="muted m-ellipsis">{t.artist}</small> : null}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Remove from queue"
                      disabled={i === index}
                      onClick={() => {
                        setQueue(queue.filter((_, j) => j !== i));
                        if (i < index) setIndex(index - 1);
                      }}
                    >
                      <Icon name="close" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      ) : null}

      <Panel title="Your songs">
        <div className="m-row m-wrap">
          <input className="m-input m-grow" type="search" placeholder="Search your songs" value={query} onChange={(e) => setQuery(e.target.value)} />
          <Button icon="add" onClick={picker.open}>
            Add songs
          </Button>
        </div>
        {library === null ? (
          <p className="muted">Loading…</p>
        ) : !library.length ? (
          <p className="muted">No songs in Files yet. Add songs from your device to start.</p>
        ) : !shown.length ? (
          <p className="muted">No songs match “{query}”.</p>
        ) : (
          <>
            <div className="m-row">
              <Button small kind="soft" icon="play_arrow" onClick={() => playList(shown.map((f) => f.id), shown[0].id)}>
                Play all
              </Button>
              <Button
                small
                kind="soft"
                icon="shuffle"
                onClick={() => {
                  const ids = shuffled(shown.map((f) => f.id));
                  autoPlay.current = true;
                  setShuffle(true);
                  setQueue(ids);
                  setIndex(0);
                }}
              >
                Shuffle
              </Button>
            </div>
            <div className="m-list">
              {shown.map((f) => {
                const t = titleOf(f.name);
                const on = f.id === currentId;
                return (
                  <div key={f.id} className={`m-item${on ? ' on' : ''}`}>
                    <button type="button" className="m-item-main" onClick={() => playList(shown.map((x) => x.id), f.id)}>
                      <span className="m-art small" style={{ ['--h' as string]: String(hueOf(f.name)) }}>
                        <Icon name={on && playing ? 'equalizer' : 'music_note'} />
                      </span>
                      <span className="m-item-text">
                        <strong className="m-ellipsis">{t.title}</strong>
                        <small className="muted m-ellipsis">
                          {t.artist ? `${t.artist} · ` : ''}
                          {formatSize(f.size)}
                        </small>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Add to queue"
                      title="Add to queue"
                      onClick={() => {
                        if (!queue.length) playList([f.id], f.id);
                        else {
                          setQueue([...queue, f.id]);
                          toast('Added to the queue');
                        }
                      }}
                    >
                      <Icon name="playlist_add" />
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}
