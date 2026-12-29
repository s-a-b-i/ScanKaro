// Profile downloader: find the public videos of a TikTok or YouTube profile (and more), pick the ones you want and save
// them one after another. Instagram does not list a profile's posts without a login, so there you paste the links.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ToolProps } from '../types';
import { Button, Field, Icon, Note, Segmented, toast } from '../../lib/ui';
import { fmtTime } from './common';
import { ServiceDown, getProfile, prepareSiteDownload, saveFromUrl, serviceDownText, type ProfileItem, type SiteInfo } from './dlService';
import './profile.css';

type Platform = 'tiktok' | 'instagram' | 'youtube' | 'link';
const PLATFORMS: { value: Platform; label: string; icon: string; hint: string; sample: string }[] = [
  { value: 'tiktok', label: 'TikTok', icon: 'music_video', hint: '@username or a profile link', sample: '@khaby.lame' },
  { value: 'instagram', label: 'Instagram', icon: 'photo_camera', hint: '@username or a profile link', sample: '@natgeo' },
  { value: 'youtube', label: 'YouTube', icon: 'smart_display', hint: '@handle or a channel link', sample: '@MrBeast' },
  { value: 'link', label: 'Other link', icon: 'link', hint: 'A profile link from Vimeo, Dailymotion, SoundCloud, Twitch, Facebook or X', sample: 'https://vimeo.com/username' },
];
const compact = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));

/** "@name", "name" or a link to the address of the profile page. */
function profileUrl(p: Platform, text: string): string {
  const t = text.trim();
  if (/^https?:\/\//i.test(t)) return t;
  const name = t.replace(/^@/, '').replace(/\/+$/, '');
  if (p === 'tiktok') return `https://www.tiktok.com/@${name}`;
  if (p === 'instagram') return `https://www.instagram.com/${name}/`;
  if (p === 'youtube') return `https://www.youtube.com/@${name}/videos`;
  return t;
}
const asItem = (url: string, i: number): ProfileItem => ({ id: `${i}:${url}`, url, title: url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 90), duration: 0, views: 0, thumbnail: '' });

export default function ProfileDownloader(_: ToolProps) {
  const [mode, setMode] = useState<'profile' | 'links'>('profile');
  const [platform, setPlatform] = useState<Platform>('tiktok');
  const [text, setText] = useState('');
  const [links, setLinks] = useState('');
  const [limit, setLimit] = useState(24);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [igHelp, setIgHelp] = useState(false);
  const [found, setFound] = useState<{ title: string; site: string; items: ProfileItem[]; more: boolean } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [kind, setKind] = useState<'video' | 'audio'>('video');
  const [run, setRun] = useState<{ n: number; total: number; label: string; pct: number; done: number; failed: string[] } | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const show = (title: string, site: string, items: ProfileItem[], more: boolean) => {
    setFound({ title, site, items, more });
    setPicked(new Set(items.map((i) => i.id)));
  };

  const find = async (e?: FormEvent) => {
    e?.preventDefault();
    setError(''); setIgHelp(false); setRun(null);
    if (mode === 'links') {
      const list = [...new Set(links.split(/\s+/).map((l) => l.trim()).filter((l) => /^https?:\/\//i.test(l)))].slice(0, 100);
      if (!list.length) return setError('Paste one or more links, one on each line.');
      return show('Your links', '', list.map(asItem), false);
    }
    if (!text.trim()) return setError('Type a username or paste a profile link.');
    const ac = (abort.current = new AbortController());
    setBusy(true); setFound(null);
    try {
      const r = await getProfile(profileUrl(platform, text), limit, ac.signal);
      if (!r.items.length) setError('No public videos were found on this profile.');
      else show(r.title || r.uploader || text, r.site, r.items, r.mayHaveMore);
    } catch (err) {
      if (ac.signal.aborted) return;
      const msg = err instanceof ServiceDown ? err.message || serviceDownText() : err instanceof Error ? err.message : 'Could not read this profile.';
      setError(msg);
      if (/instagram/i.test(msg) || platform === 'instagram') setIgHelp(true);
    } finally {
      if (!ac.signal.aborted) setBusy(false);
    }
  };

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const download = async () => {
    if (!found) return;
    const list = found.items.filter((i) => picked.has(i.id));
    if (!list.length) return;
    const ac = (abort.current = new AbortController());
    const failed: string[] = [];
    let done = 0;
    for (const [i, it] of list.entries()) {
      if (ac.signal.aborted) break;
      setRun({ n: i + 1, total: list.length, label: it.title, pct: 0, done, failed });
      try {
        const info: SiteInfo = { title: it.title.replace(/#\S+/g, '').trim() || 'video', uploader: found.title, site: found.site, duration: it.duration, thumbnail: it.thumbnail, url: it.url, video: [], audio: [] };
        const f = await prepareSiteDownload(info, kind, kind === 'audio' ? 'mp3' : '720', ac.signal, (p) => setRun((r) => (r ? { ...r, pct: p ?? 0 } : r)));
        saveFromUrl(f.href, f.name);
        done++;
        await new Promise((r) => setTimeout(r, 700)); // lets the browser start each download
      } catch (err) {
        if (ac.signal.aborted) break;
        failed.push(`${it.title.slice(0, 50)}: ${err instanceof Error ? err.message : 'failed'}`);
      }
    }
    const stopped = ac.signal.aborted;
    setRun({ n: list.length, total: list.length, label: '', pct: 1, done, failed });
    toast(stopped ? `Stopped after ${done} saved` : `${done} of ${list.length} saved`);
  };
  const stop = () => abort.current?.abort();
  const running = !!run && run.n <= run.total && !(run.label === '' && run.pct === 1);
  const finished = !!run && !running;
  const p = PLATFORMS.find((x) => x.value === platform)!;

  return (
    <div className="pd">
      <Segmented value={mode} onChange={(m) => { setMode(m); setError(''); setIgHelp(false); }} options={[{ value: 'profile', label: 'Find a profile', icon: 'person_search' }, { value: 'links', label: 'Paste links', icon: 'link' }]} />

      <form className="pd-form" onSubmit={(e) => void find(e)}>
        {mode === 'profile' ? (
          <>
            <div className="pd-plat" role="radiogroup" aria-label="Site">
              {PLATFORMS.map((x) => (
                <button key={x.value} type="button" role="radio" aria-checked={platform === x.value} className={platform === x.value ? 'on' : ''} onClick={() => setPlatform(x.value)}>
                  <Icon name={x.icon} />
                  {x.label}
                </button>
              ))}
            </div>
            <Field label="Profile" hint={p.hint}>
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder={p.sample} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
            </Field>
            <label className="pd-limit">
              How many of the latest videos
              <select value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
                {[12, 24, 36, 60].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </>
        ) : (
          <Field label="Video links, one on each line" hint="Reels, posts, TikToks, YouTube videos and more. Up to 100.">
            <textarea rows={6} value={links} onChange={(e) => setLinks(e.target.value)} placeholder={'https://www.instagram.com/reel/…\nhttps://www.tiktok.com/@user/video/…'} spellCheck={false} />
          </Field>
        )}
        <Button type="submit" icon={mode === 'profile' ? 'search' : 'playlist_add_check'} disabled={busy}>{busy ? 'Looking…' : mode === 'profile' ? 'Find videos' : 'Check links'}</Button>
      </form>

      {busy ? <p className="muted pd-wait"><span className="pd-spin" /> Reading the profile. This can take up to a minute.</p> : null}
      {error ? (
        <div className="pd-error" role="alert">
          <Icon name="error" />
          <div>
            <p>{error}</p>
            {igHelp || platform === 'instagram' && error ? (
              <Button small kind="ghost" icon="link" onClick={() => { setMode('links'); setError(''); setIgHelp(false); }}>Paste Instagram links instead</Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {found ? (
        <section className="pd-found">
          <div className="pd-head">
            <div>
              <strong>{found.title}</strong>
              <span className="muted"> {found.items.length} video{found.items.length === 1 ? '' : 's'}{found.site ? ` · ${found.site}` : ''}{found.more ? ' (latest)' : ''}</span>
            </div>
            <div className="pd-actions">
              <button type="button" className="pd-link" onClick={() => setPicked(new Set(found.items.map((i) => i.id)))}>All</button>
              <button type="button" className="pd-link" onClick={() => setPicked(new Set())}>None</button>
              <Segmented value={kind} onChange={setKind} options={[{ value: 'video', label: 'Video', icon: 'movie' }, { value: 'audio', label: 'MP3', icon: 'music_note' }]} />
            </div>
          </div>

          <div className="pd-grid">
            {found.items.map((it) => (
              <label key={it.id} className={`pd-card${picked.has(it.id) ? ' on' : ''}`}>
                <span className="pd-thumb">
                  {it.thumbnail ? <img src={it.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} /> : null}
                  <Icon name="movie" />
                  {it.duration ? <span className="pd-dur">{fmtTime(it.duration)}</span> : null}
                  <input type="checkbox" checked={picked.has(it.id)} onChange={() => toggle(it.id)} aria-label={`Select ${it.title}`} />
                </span>
                <strong>{it.title}</strong>
                {it.views ? <small className="muted">{compact(it.views)} views</small> : null}
              </label>
            ))}
          </div>

          <div className="pd-bar">
            {running ? (
              <>
                <div className="pd-progress">
                  <div className="pd-track"><i style={{ width: `${(((run!.n - 1) + run!.pct) / run!.total) * 100}%` }} /></div>
                  <small>Video {run!.n} of {run!.total}: {run!.label.slice(0, 60)}</small>
                </div>
                <Button kind="ghost" icon="stop" onClick={stop}>Stop</Button>
              </>
            ) : (
              <Button icon="download" disabled={!picked.size} onClick={() => void download()}>
                Download {picked.size} {kind === 'audio' ? 'as MP3' : picked.size === 1 ? 'video' : 'videos'}
              </Button>
            )}
          </div>
          {finished ? (
            <div className="pd-done">
              <p className="kit-good"><Icon name="check_circle" /> {run!.done} saved to your Downloads folder.</p>
              {run!.failed.length ? (
                <details>
                  <summary>{run!.failed.length} could not be saved</summary>
                  <ul>{run!.failed.map((f, i) => <li key={i}>{f}</li>)}</ul>
                </details>
              ) : null}
            </div>
          ) : null}
          <p className="muted pd-note">If your browser asks to allow multiple downloads, choose Allow. Files are saved one after another.</p>
        </section>
      ) : null}

      <Note icon="info">Only public videos can be listed or saved. Private accounts, logins and protected videos are not supported. Please save only videos you have the right to keep, and do not repost other people's work as your own.</Note>
    </div>
  );
}
