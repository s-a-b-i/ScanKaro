// Find songs / Watch videos: search online, play in the page with the artwork front and centre, keep going
// through the results like a queue, and save the song or video to the device.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { ToolProps } from '../types';
import { Icon, toast } from '../../lib/ui';
import { fmtTime } from './common';
import { useRoute } from '../../lib/router';
import { searchMedia, streamUrl, prepareSiteDownload, saveFromUrl, serviceDownText, ServiceDown, type FoundItem } from './dlService';
import './findmedia.css';

const SONG_IDEAS = ['Arijit Singh', 'Atif Aslam', 'Nusrat Fateh Ali Khan', 'Coke Studio', 'Lofi beats', 'Taylor Swift'];
const VIDEO_IDEAS = ['Cricket highlights', 'Cooking recipes', 'Quran recitation', 'Tech reviews', 'Funny clips', 'Documentary'];

const compact = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
const isLink = (s: string) => /^https?:\/\//i.test(s.trim());

/** "Artist - Title (Official Video)" -> a cleaner title for the big heading. */
const clean = (t: string) => t.replace(/\s*[\(\[][^)\]]*(official|lyric|audio|video|full song|hd|4k)[^)\]]*[\)\]]/gi, '').replace(/\s*\|.*$/, '').trim() || t;

export default function FindMedia({ tool }: ToolProps) {
  const video = tool.key === 'watchVideos';
  const kind = video ? 'video' : 'audio';
  const route = useRoute();
  const [q, setQ] = useState(() => route.query.get('q') ?? '');
  const [items, setItems] = useState<FoundItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cur, setCur] = useState<FoundItem | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [volume, setVolume] = useState(1);
  const [repeat, setRepeat] = useState(false);
  const [rate, setRate] = useState(1);
  const [save, setSave] = useState<{ pct: number; label: string } | null>(null);
  const el = useRef<HTMLMediaElement | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);

  const index = useMemo(() => items?.findIndex((i) => i.id === cur?.id) ?? -1, [items, cur]);

  const search = async (text: string) => {
    const term = text.trim();
    if (!term) return;
    setError('');
    if (isLink(term)) {
      // A pasted link plays straight away.
      const item: FoundItem = { id: term, url: term, title: term, channel: '', duration: 0, views: 0, thumbnail: '' };
      setItems([item]);
      return play(item);
    }
    abort.current?.abort();
    const ac = (abort.current = new AbortController());
    setBusy(true);
    try {
      setItems(await searchMedia(term, ac.signal));
    } catch (e) {
      if (ac.signal.aborted) return;
      setItems(null);
      setError(e instanceof ServiceDown ? e.message || serviceDownText() : e instanceof Error ? e.message : 'The search failed.');
    } finally {
      if (!ac.signal.aborted) setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void search(q);
  };

  const play = (item: FoundItem) => {
    setCur(item);
    setLoading(true);
    setTime(0);
    setDur(item.duration);
    setError('');
    requestAnimationFrame(() => stage.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };

  const step = (d: number) => {
    if (!items?.length) return;
    const n = items[(Math.max(index, 0) + d + items.length) % items.length];
    play(n);
  };

  // Keep the browser's media element in step with our controls, and expose lock-screen controls.
  useEffect(() => {
    const m = el.current;
    if (m) m.volume = volume;
  }, [volume, cur]);
  useEffect(() => {
    const m = el.current;
    if (m) m.playbackRate = rate;
  }, [rate, cur]);
  useEffect(() => {
    if (!cur || !('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: clean(cur.title), artist: cur.channel, artwork: cur.thumbnail ? [{ src: cur.thumbnail, sizes: '480x360', type: 'image/jpeg' }] : [] });
    navigator.mediaSession.setActionHandler('play', () => void el.current?.play());
    navigator.mediaSession.setActionHandler('pause', () => el.current?.pause());
    navigator.mediaSession.setActionHandler('nexttrack', () => step(1));
    navigator.mediaSession.setActionHandler('previoustrack', () => step(-1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur, items]);
  useEffect(() => () => el.current?.pause(), []);

  const toggle = () => {
    const m = el.current;
    if (!m) return;
    if (m.paused) void m.play().catch(() => {});
    else m.pause();
  };
  const seek = (v: number) => {
    if (el.current) el.current.currentTime = v;
    setTime(v);
  };

  const download = async () => {
    if (!cur || save) return;
    const ac = new AbortController();
    setSave({ pct: 0, label: 'Starting…' });
    try {
      const info = { title: clean(cur.title), uploader: cur.channel, site: 'YouTube', duration: cur.duration, thumbnail: cur.thumbnail, url: cur.url, video: [], audio: [] };
      const f = await prepareSiteDownload(info, kind, video ? '720' : 'mp3', ac.signal, (p, label) => setSave({ pct: p ?? 0, label }));
      saveFromUrl(f.href, f.name);
      toast(video ? 'Video saved' : 'Song saved as MP3');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save it');
    } finally {
      setSave(null);
    }
  };

  const fullscreen = () => {
    const s = stage.current?.querySelector('.fm-screen') as HTMLElement | null;
    if (!s) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void s.requestFullscreen?.().catch(() => toast('Full screen is not available'));
  };
  const pip = async () => {
    const v = el.current as HTMLVideoElement | null;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await v?.requestPictureInPicture();
    } catch {
      toast('Picture-in-picture is not available in this browser');
    }
  };

  const mediaProps = {
    ref: (n: HTMLMediaElement | null) => void (el.current = n),
    src: cur ? streamUrl(cur.url, kind) : undefined,
    autoPlay: true,
    playsInline: true,
    loop: repeat,
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onWaiting: () => setLoading(true),
    onCanPlay: () => setLoading(false),
    onPlaying: () => setLoading(false),
    onLoadedMetadata: (e: React.SyntheticEvent<HTMLMediaElement>) => setDur(e.currentTarget.duration || cur?.duration || 0),
    onTimeUpdate: (e: React.SyntheticEvent<HTMLMediaElement>) => setTime(e.currentTarget.currentTime),
    onEnded: () => step(1),
    onError: () => {
      setLoading(false);
      setError('This one could not be played. Try another result.');
    },
  };

  // A link like #/tool/findSongs?q=... (from the extension's right-click menu) searches straight away.
  const started = useRef(false);
  useEffect(() => {
    const first = route.query.get('q');
    if (started.current || !first) return;
    started.current = true;
    void search(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ideas = video ? VIDEO_IDEAS : SONG_IDEAS;

  return (
    <div className="fm">
      <form className="fm-search" onSubmit={onSubmit} role="search">
        <Icon name="search" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={video ? 'Search videos or paste a link' : 'Search songs, artists or paste a link'} aria-label="Search" autoFocus />
        <button className="fm-go" type="submit" disabled={busy || q.trim().length < 2}>
          {busy ? 'Searching…' : 'Search'}
        </button>
      </form>

      {!items && !busy ? (
        <div className="fm-ideas">
          <span className="muted">Try</span>
          {ideas.map((i) => (
            <button key={i} type="button" onClick={() => (setQ(i), void search(i))}>
              {i}
            </button>
          ))}
        </div>
      ) : null}

      {error ? (
        <p className="fm-error" role="alert">
          {error}
        </p>
      ) : null}

      {cur ? (
        <div className={`fm-stage ${video ? 'is-video' : 'is-song'}`} ref={stage}>
          <div className="fm-screen">
            {video ? (
              <video {...mediaProps} className="fm-video" poster={cur.thumbnail ? cur.thumbnail.replace('hqdefault', 'mqdefault') : undefined} onClick={toggle} />
            ) : (
              <>
                <audio {...mediaProps} />
                <div className="fm-cover">
                  {cur.thumbnail ? <img src={cur.thumbnail} alt="" /> : <Icon name="music_note" />}
                  {loading ? <span className="fm-spin" aria-label="Loading" /> : null}
                </div>
              </>
            )}
            {video && loading ? <span className="fm-spin fm-spin-big" aria-label="Loading" /> : null}
            {video && !playing && !loading ? (
              <button className="fm-bigplay" onClick={toggle} aria-label="Play">
                <Icon name="play_arrow" />
              </button>
            ) : null}
          </div>

          <div className="fm-info">
            <div className="fm-meta">
              <h2>{clean(cur.title)}</h2>
              <p className="muted">
                {cur.channel}
                {cur.views ? ` · ${compact(cur.views)} views` : ''}
              </p>
            </div>

            <div className="fm-seek">
              <span className="fm-time">{fmtTime(time)}</span>
              <input type="range" min={0} max={dur || 1} step={0.1} value={Math.min(time, dur || 1)} onChange={(e) => seek(Number(e.target.value))} aria-label="Seek" style={{ ['--p' as string]: `${dur ? (time / dur) * 100 : 0}%` }} />
              <span className="fm-time">{fmtTime(dur)}</span>
            </div>

            <div className="fm-controls">
              <button className="fm-ic" onClick={() => step(-1)} aria-label="Previous">
                <Icon name="skip_previous" />
              </button>
              <button className="fm-ic" onClick={() => seek(Math.max(0, time - 10))} aria-label="Back 10 seconds">
                <Icon name="replay_10" />
              </button>
              <button className="fm-play" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
                <Icon name={playing ? 'pause' : 'play_arrow'} />
              </button>
              <button className="fm-ic" onClick={() => seek(Math.min(dur, time + 10))} aria-label="Forward 10 seconds">
                <Icon name="forward_10" />
              </button>
              <button className="fm-ic" onClick={() => step(1)} aria-label="Next">
                <Icon name="skip_next" />
              </button>
            </div>

            <div className="fm-extra">
              <button className={`fm-chip${repeat ? ' on' : ''}`} onClick={() => setRepeat(!repeat)} aria-pressed={repeat}>
                <Icon name="repeat_one" />
                Repeat
              </button>
              <label className="fm-chip">
                <Icon name={volume === 0 ? 'volume_off' : 'volume_up'} />
                <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => setVolume(Number(e.target.value))} aria-label="Volume" />
              </label>
              <select className="fm-chip" value={rate} onChange={(e) => setRate(Number(e.target.value))} aria-label="Speed">
                {[0.75, 1, 1.25, 1.5, 2].map((r) => (
                  <option key={r} value={r}>
                    {r}×
                  </option>
                ))}
              </select>
              {video ? (
                <>
                  <button className="fm-chip" onClick={() => void pip()}>
                    <Icon name="picture_in_picture_alt" />
                    Mini player
                  </button>
                  <button className="fm-chip" onClick={fullscreen}>
                    <Icon name="fullscreen" />
                    Full screen
                  </button>
                </>
              ) : null}
              <button className="fm-chip fm-save" onClick={() => void download()} disabled={!!save}>
                <Icon name="download" />
                {save ? `${Math.round(save.pct * 100)}%` : video ? 'Save video' : 'Save MP3'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {busy ? (
        <div className="fm-grid" aria-busy="true">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="fm-card fm-skel" />
          ))}
        </div>
      ) : items ? (
        items.length ? (
          <>
            <h3 className="fm-head">{cur ? 'Up next' : 'Results'}</h3>
            <div className="fm-grid">
              {items.map((it) => (
                <button key={it.id} type="button" className={`fm-card${cur?.id === it.id ? ' on' : ''}`} onClick={() => play(it)}>
                  <span className="fm-thumb">
                    {it.thumbnail ? <img src={it.thumbnail} alt="" loading="lazy" /> : null}
                    {it.duration ? <span className="fm-dur">{fmtTime(it.duration)}</span> : null}
                    <span className="fm-hover">
                      <Icon name={cur?.id === it.id && playing ? 'equalizer' : 'play_arrow'} />
                    </span>
                  </span>
                  <strong>{clean(it.title)}</strong>
                  <small className="muted">
                    {it.channel}
                    {it.views ? ` · ${compact(it.views)} views` : ''}
                  </small>
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="muted">Nothing found. Try different words.</p>
        )
      ) : null}
    </div>
  );
}
