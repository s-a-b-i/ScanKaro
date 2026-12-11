// Find songs: search the iTunes catalogue and listen to 30-second previews.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ToolProps } from '../types';
import { Button, Icon, Note } from '../../lib/ui';
import { fmtTime } from './common';

type Song = {
  trackId: number;
  trackName: string;
  artistName: string;
  collectionName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackViewUrl?: string;
  trackTimeMillis?: number;
  releaseDate?: string;
  primaryGenreName?: string;
};

let jsonpSeq = 0;
function jsonp<T>(url: string, timeout = 12000): Promise<T> {
  return new Promise((resolve, reject) => {
    const name = `__doitallItunes${++jsonpSeq}`;
    const script = document.createElement('script');
    const w = window as unknown as Record<string, unknown>;
    const done = () => {
      clearTimeout(timer);
      delete w[name];
      script.remove();
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error('timeout'));
    }, timeout);
    w[name] = (data: T) => {
      done();
      resolve(data);
    };
    script.onerror = () => {
      done();
      reject(new Error('network'));
    };
    script.src = `${url}&callback=${name}`;
    document.head.appendChild(script);
  });
}

async function search(term: string): Promise<Song[]> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&limit=30`;
  let data: { results: Song[] };
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(String(r.status));
    data = await r.json();
  } catch {
    data = await jsonp<{ results: Song[] }>(url);
  }
  return (data.results ?? []).filter((s) => s.trackName);
}

export default function FindSongs(_: ToolProps) {
  const [term, setTerm] = useState('');
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  const [current, setCurrent] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const audio = useRef<HTMLAudioElement>(null);
  const currentRef = useRef<number | null>(null);

  useEffect(() => () => audio.current?.pause(), []);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    const t = term.trim();
    if (!t) return;
    setLoading(true);
    setError(null);
    try {
      const list = await search(t);
      setSongs(list);
    } catch {
      setError('Could not search right now. Check your internet connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const play = (s: Song) => {
    const a = audio.current;
    if (!a || !s.previewUrl) return;
    if (current === s.trackId) {
      if (a.paused) void a.play();
      else a.pause();
      return;
    }
    setCurrent(s.trackId);
    currentRef.current = s.trackId;
    setProgress(0);
    a.src = s.previewUrl;
    void a.play().catch(() => setPlaying(null));
  };

  return (
    <div className="m-stack">
      <audio
        ref={audio}
        onPlay={() => setPlaying(currentRef.current)}
        onPause={() => setPlaying(null)}
        onEnded={() => {
          setPlaying(null);
          setProgress(0);
        }}
        onTimeUpdate={(e) => {
          const a = e.currentTarget;
          setProgress(a.duration ? a.currentTime / a.duration : 0);
        }}
      />
      <form className="m-row" onSubmit={(e) => void submit(e)}>
        <input
          className="m-input m-grow"
          type="search"
          placeholder="Song, artist or album"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          autoFocus
          enterKeyHint="search"
        />
        <Button type="submit" icon="search" disabled={loading || !term.trim()}>
          Search
        </Button>
      </form>
      <Note>These are 30-second previews. Use the link on a song to hear the full track on Apple Music.</Note>
      {loading ? (
        <div className="busy">
          <span className="spinner" />
          <span>Searching…</span>
        </div>
      ) : null}
      {error ? <div className="note error">{error}</div> : null}
      {songs && !loading ? (
        songs.length ? (
          <div className="m-list">
            {songs.map((s) => {
              const on = current === s.trackId;
              const isPlaying = playing === s.trackId;
              return (
                <div key={s.trackId} className={`m-song${on ? ' on' : ''}`}>
                  <button
                    type="button"
                    className="m-cover"
                    onClick={() => play(s)}
                    disabled={!s.previewUrl}
                    aria-label={isPlaying ? `Pause ${s.trackName}` : `Play ${s.trackName}`}
                  >
                    {s.artworkUrl100 ? <img src={s.artworkUrl100.replace('100x100bb', '200x200bb')} alt="" loading="lazy" /> : null}
                    <span className="m-cover-btn">
                      <Icon name={isPlaying ? 'pause' : 'play_arrow'} />
                    </span>
                  </button>
                  <div className="m-item-text">
                    <strong className="m-ellipsis">{s.trackName}</strong>
                    <span className="m-ellipsis">{s.artistName}</span>
                    <small className="muted m-ellipsis">
                      {[s.collectionName, s.releaseDate?.slice(0, 4), s.trackTimeMillis ? fmtTime(s.trackTimeMillis / 1000) : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                    {on ? (
                      <div className="m-mini-bar">
                        <i style={{ width: `${progress * 100}%` }} />
                      </div>
                    ) : null}
                  </div>
                  {s.trackViewUrl ? (
                    <a className="icon-btn" href={s.trackViewUrl} target="_blank" rel="noopener noreferrer" aria-label="Full song" title="Full song">
                      <Icon name="open_in_new" />
                    </a>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="muted">No songs found. Try other words.</p>
        )
      ) : null}
    </div>
  );
}
