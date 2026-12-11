// Video downloader, Pick the quality, Audio only and Share to download.
// Direct media links and HLS (.m3u8) streams are fetched by the browser. Video sites (YouTube, Instagram,
// TikTok, Facebook, X, Vimeo...) go through the DoItAll download service (server/downloader.mjs, yt-dlp).
// Limits kept: public posts only, no logins, no playlists, no DRM.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Icon, Note, Panel, Result, Segmented, toast, type PickedFile } from '../../lib/ui';
import { formatSize } from '../../lib/store';
import { baseName, stampName } from '../../lib/download';
import { useRoute } from '../../lib/router';
import { cancelEngine, ffJob } from './engine';
import { ServiceDown, getInfo, prepareSiteDownload, saveFromUrl, type SiteInfo } from './dlService';
import { StartAgain, fmtTime, useEngineTask } from './common';
import { OutPreview } from './Convert';
import {
  BLOCKED,
  BlockedError,
  DOWNLOAD_SOURCE,
  downloadDirect,
  downloadSegments,
  loadMediaPlaylist,
  normalizeLink,
  parseMaster,
  parseMedia,
  probeLink,
  type AudioRendition,
  type MediaPlaylist,
  type Variant,
} from './fetchMedia';

type Found =
  | { kind: 'direct'; url: string; type: string; size: number | null; name: string }
  | { kind: 'hls'; url: string; variants: Variant[]; audio: AudioRendition[]; duration: number; single?: MediaPlaylist }
  | { kind: 'site'; info: SiteInfo };

const VIDEO_SITES = /(^|\.)(youtube\.com|youtu\.be|instagram\.com|tiktok\.com|facebook\.com|fb\.watch|x\.com|twitter\.com|vimeo\.com|dailymotion\.com|reddit\.com|soundcloud\.com|twitch\.tv|pinterest\.[a-z.]+|linkedin\.com|threads\.net|bilibili\.com|snapchat\.com|tumblr\.com)$/i;

const mbps = (bw: number) => (bw >= 1e6 ? `${(bw / 1e6).toFixed(1)} Mbps` : `${Math.round(bw / 1000)} kbps`);
const isAudioOnly = (v: Variant) => !v.height && !!v.codecs && !/avc|hvc|hev|vp0?9|av01/i.test(v.codecs);
const qualityName = (v: Variant) => (isAudioOnly(v) ? 'Audio only' : v.height ? (v.height >= 2160 ? `4K (${v.height}p)` : `${v.height}p`) : 'Video');
const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/** Index of the best video quality at or below 1080p (the list is highest first). */
const bestUpTo1080 = (info: SiteInfo) => Math.max(0, info.video.findIndex((o) => Number(o.id) <= 1080));

export default function Downloader({ tool }: ToolProps) {
  const mode = tool.key;
  const route = useRoute();
  const [link, setLink] = useState(() => route.query.get('url') ?? route.query.get('text') ?? '');
  const [kind, setKind] = useState<'video' | 'audio'>(mode === 'audioOnly' ? 'audio' : 'video');
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [choice, setChoice] = useState(0);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const [saved, setSaved] = useState<{ name: string; size: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const task = useEngineTask();

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (route.query.get('url') || route.query.get('text')) void check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (!t.trim()) return toast('The clipboard is empty');
      setLink(t.trim());
      void check(undefined, t.trim());
    } catch {
      toast('Allow clipboard access, or paste into the box yourself');
    }
  };

  const check = async (e?: FormEvent, direct?: string) => {
    e?.preventDefault();
    setProblem(null);
    setFound(null);
    setOut(null);
    task.setError(null);
    const url = normalizeLink(direct ?? link);
    if (!url) {
      setProblem('That does not look like a link. Copy the full address, starting with https://');
      return;
    }
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setChecking(true);
    const viaService = async () => {
      const info = await getInfo(url, ctrl.signal);
      setFound({ kind: 'site', info });
      setChoice(kind === 'audio' ? 0 : bestUpTo1080(info));
    };
    try {
      if (VIDEO_SITES.test(hostOf(url))) {
        await viaService();
        return;
      }
      let p: Awaited<ReturnType<typeof probeLink>>;
      try {
        p = await probeLink(url, ctrl.signal);
      } catch (err) {
        if (err instanceof BlockedError) {
          await viaService();
          return;
        }
        throw err;
      }
      if (p.kind === 'page') {
        await viaService();
      } else if (p.kind === 'direct') {
        setFound(p);
      } else {
        const master = parseMaster(p.text, p.url);
        if (master && master.variants.length) {
          let duration = 0;
          try {
            duration = (await loadMediaPlaylist(master.variants[0].url, ctrl.signal)).duration;
          } catch {
            /* sizes stay unknown */
          }
          setFound({ kind: 'hls', url: p.url, variants: master.variants, audio: master.audio, duration });
          // Audio only: the smallest stream usually has the same sound.
          setChoice(kind === 'audio' ? master.variants.length - 1 : 0);
        } else {
          const single = parseMedia(p.text, p.url);
          if (!single.segments.length) throw new Error('This playlist has nothing to download.');
          setFound({ kind: 'hls', url: p.url, variants: [{ url: p.url, bandwidth: 0 }], audio: [], duration: single.duration, single });
          setChoice(0);
        }
      }
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setProblem(err instanceof ServiceDown || err instanceof BlockedError ? err.message : err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  };

  const stop = () => {
    abort.current?.abort();
    cancelEngine();
  };

  const start = () =>
    found &&
    void task.run(async () => {
      const ctrl = new AbortController();
      abort.current = ctrl;
      const signal = ctrl.signal;
      const audio = kind === 'audio';
      try {
        if (found.kind === 'site') {
          const opts = audio ? found.info.audio : found.info.video;
          const opt = opts[Math.min(choice, opts.length - 1)];
          task.setLabel('Preparing your file…');
          task.setProgress(0);
          const file = await prepareSiteDownload(found.info, audio ? 'audio' : 'video', opt?.id ?? '', signal, (f, label) => {
            task.setLabel(label);
            task.setProgress(f);
          });
          saveFromUrl(file.href, file.name);
          setSaved({ name: file.name, size: file.size });
          return;
        }
        if (found.kind === 'direct') {
          task.setLabel('Downloading…');
          task.setProgress(found.size ? 0 : null);
          const blob = await downloadDirect(found.url, found.type, signal, (got, total) => {
            const t = total ?? found.size;
            task.setLabel(`Downloading… ${formatSize(got)}${t ? ` of ${formatSize(t)} (${Math.round((got / t) * 100)}%)` : ''}`);
            if (t) task.setProgress(Math.min(1, got / t));
          });
          const already = blob.type === 'audio/mpeg' || /\.mp3$/i.test(found.name);
          if (!audio || already) {
            setOut([{ name: found.name, blob }]);
            return;
          }
          const mp3 = await ffJob(task, [{ name: found.name, blob }], async (ctx) => {
            const info = await ctx.probe(ctx.ins[0]);
            if (!info.audio) throw new Error('This file has no sound.');
            await ctx.exec(['-i', ctx.ins[0], '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', 'out.mp3'], { label: 'Saving the sound as MP3…' });
            return ctx.read('out.mp3', 'audio/mpeg');
          });
          setOut([{ name: `${baseName(found.name)}.mp3`, blob: mp3 }]);
          return;
        }

        // HLS
        const v = found.variants[choice];
        const rendition =
          v.audioGroup && found.audio.length
            ? found.audio.find((a) => a.group === v.audioGroup && a.isDefault) ?? found.audio.find((a) => a.group === v.audioGroup)
            : undefined;
        const fetchList = async (url: string, from: number, to: number, what: string) => {
          task.setLabel(`Reading the ${what} stream…`);
          const pl = found.single && url === found.url ? found.single : await loadMediaPlaylist(url, signal);
          if (pl.live) throw new Error('This is a live stream. Only finished videos can be saved.');
          const parts = await downloadSegments(pl, signal, (done, total, bytes) => {
            task.setLabel(`Downloading ${what}… ${done} of ${total} parts, ${formatSize(bytes)}`);
            task.setProgress(from + (to - from) * (done / total));
          });
          return { blob: new Blob(parts, { type: pl.init ? 'video/mp4' : 'video/mp2t' }), ext: pl.init ? 'mp4' : 'ts' };
        };

        const base = stampName(`${audio ? 'Audio' : 'Video'} from ${hostOf(found.url) || 'link'}`, audio ? 'mp3' : 'mp4');
        if (audio) {
          const src = rendition ? await fetchList(rendition.url, 0, 1, 'audio') : await fetchList(v.url, 0, 1, 'audio');
          const mp3 = await ffJob(task, [{ name: `a.${src.ext}`, blob: src.blob }], async (ctx) => {
            await ctx.exec(['-i', ctx.ins[0], '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', 'out.mp3'], { label: 'Saving the sound as MP3…' });
            return ctx.read('out.mp3', 'audio/mpeg');
          });
          setOut([{ name: base, blob: mp3 }]);
          return;
        }
        const vid = await fetchList(v.url, 0, rendition ? 0.8 : 1, 'video');
        const aud = rendition ? await fetchList(rendition.url, 0.8, 1, 'audio') : null;
        const inputs = [{ name: `v.${vid.ext}`, blob: vid.blob }, ...(aud ? [{ name: `a.${aud.ext}`, blob: aud.blob }] : [])];
        const mp4 = await ffJob(task, inputs, async (ctx) => {
          const args = aud
            ? ['-i', ctx.ins[0], '-i', ctx.ins[1], '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-movflags', '+faststart', 'out.mp4']
            : ['-i', ctx.ins[0], '-map', '0:v?', '-map', '0:a?', '-c', 'copy', '-movflags', '+faststart', 'out.mp4'];
          await ctx.exec(args, { label: 'Putting the video together…', duration: found.duration || undefined });
          return ctx.read('out.mp4', 'video/mp4');
        });
        setOut([{ name: base, blob: mp4 }]);
      } catch (err) {
        if (signal.aborted) throw new Error('Download stopped');
        throw err;
      }
    }, 'Downloading…');

  const reset = () => {
    setOut(null);
    setSaved(null);
    setFound(null);
    setLink('');
    setProblem(null);
    task.setError(null);
  };

  if (saved)
    return (
      <div className="m-stack">
        <div className="note" style={{ alignItems: 'center' }}>
          <Icon name="download_done" />
          <span>
            <strong>Your download has started.</strong> {saved.name} ({formatSize(saved.size)}) is being saved to your Downloads folder.
          </span>
        </div>
        <StartAgain onClick={reset} />
      </div>
    );

  if (out)
    return (
      <div className="m-stack">
        <OutPreview file={out[0]} />
        <Result files={out} source={DOWNLOAD_SOURCE} title="Downloaded" />
        <StartAgain onClick={reset} />
      </div>
    );

  return (
    <div className="m-stack">
      {mode === 'shareToDownload' ? (
        <Panel title="How to share a link here">
          <ol className="m-steps">
            <li>
              In the other app, open the video and tap <b>Share</b>.
            </li>
            <li>
              Tap <b>Copy link</b>.
            </li>
            <li>
              Come back here and tap <b>Paste</b>, then <b>Check link</b>.
            </li>
          </ol>
          <p className="muted m-small">
            Works with links from YouTube, Instagram, TikTok, Facebook, X, Vimeo and many other apps, and with direct video and audio
            links. Public posts only.
          </p>
        </Panel>
      ) : null}

      <Panel>
        <form className="m-stack" onSubmit={(e) => void check(e)}>
          <div className="m-row">
            <input
              className="m-input m-grow"
              type="url"
              inputMode="url"
              placeholder="Paste a link from YouTube, Instagram, TikTok, Facebook, X or any video page"
              value={link}
              onChange={(e) => {
                setLink(e.target.value);
                setFound(null);
                setProblem(null);
              }}
              aria-label="Link"
              onPaste={(e) => {
                const t = e.clipboardData.getData('text').trim();
                if (t) {
                  e.preventDefault();
                  setLink(t);
                  void check(undefined, t);
                }
              }}
            />
            <Button kind="ghost" icon="content_paste" onClick={() => void paste()}>
              Paste
            </Button>
          </div>
          <Segmented
            options={[
              { value: 'video', label: 'Video', icon: 'movie' },
              { value: 'audio', label: 'Audio only', icon: 'music_note' },
            ]}
            value={kind}
            onChange={(k) => {
              setKind(k);
              setChoice(k === 'video' && found?.kind === 'site' ? bestUpTo1080(found.info) : 0);
            }}
          />
          <Button type="submit" icon="link" disabled={checking || task.busy || !link.trim()}>
            {checking ? 'Checking…' : 'Check link'}
          </Button>
        </form>
      </Panel>

      {problem ? (
        <div className="note error">
          <Icon name="block" /> <span>{problem}</span>
        </div>
      ) : null}

      {found?.kind === 'direct' ? (
        <Panel title="Found">
          <div className="m-found">
            <span className={`m-art small${found.type.startsWith('video') ? ' video' : ''}`}>
              <Icon name={found.type.startsWith('video') ? 'movie' : 'music_note'} />
            </span>
            <div className="m-item-text">
              <strong className="m-ellipsis">{found.name}</strong>
              <small className="muted">
                {found.size ? formatSize(found.size) : 'Size unknown'} · {found.type}
              </small>
            </div>
          </div>
          {kind === 'audio' && !found.type.includes('mpeg') ? <p className="muted m-small">The sound will be saved as MP3 after downloading.</p> : null}
        </Panel>
      ) : null}

      {found?.kind === 'site' ? (
        <Panel title={kind === 'audio' ? 'Pick the audio format' : 'Pick the quality'}>
          <div className="m-found">
            {found.info.thumbnail ? (
              <img src={found.info.thumbnail} alt="" style={{ width: 132, aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 10, flexShrink: 0 }} referrerPolicy="no-referrer" />
            ) : (
              <span className="m-art small video">
                <Icon name="movie" />
              </span>
            )}
            <div className="m-item-text">
              <strong className="m-ellipsis">{found.info.title}</strong>
              <small className="muted">
                {[found.info.uploader, found.info.site, found.info.duration ? fmtTime(found.info.duration) : ''].filter(Boolean).join(' · ')}
              </small>
            </div>
          </div>
          <div className="m-list">
            {(kind === 'audio' ? found.info.audio : found.info.video).map((o, i) => (
              <label key={o.id} className={`m-quality${choice === i ? ' on' : ''}`}>
                <input type="radio" name="quality" checked={choice === i} onChange={() => setChoice(i)} />
                <strong>{o.label}</strong>
                <span className="muted m-small">{o.detail}</span>
                <span className="m-push m-small">{o.size ? `about ${formatSize(o.size)}` : ''}</span>
              </label>
            ))}
          </div>
          {kind === 'video' && !found.info.video.length ? <p className="muted m-small">This post has no video. Switch to Audio only.</p> : null}
        </Panel>
      ) : null}

      {found?.kind === 'hls' ? (
        <Panel title={found.variants.length > 1 ? 'Pick the quality' : 'Found a stream'}>
          {found.duration ? <p className="muted m-small">Length {fmtTime(found.duration)}</p> : null}
          <div className="m-list">
            {found.variants.map((v, i) => {
              const est = v.bandwidth && found.duration ? (v.bandwidth * found.duration) / 8 : 0;
              return (
                <label key={v.url} className={`m-quality${choice === i ? ' on' : ''}`}>
                  <input type="radio" name="quality" checked={choice === i} onChange={() => setChoice(i)} />
                  <strong>{found.single ? 'Original' : qualityName(v)}</strong>
                  <span className="muted m-small">
                    {[v.width && v.height ? `${v.width}×${v.height}` : '', v.bandwidth ? mbps(v.bandwidth) : ''].filter(Boolean).join(' · ')}
                  </span>
                  <span className="m-push m-small">{est ? `about ${formatSize(est)}` : ''}</span>
                </label>
              );
            })}
          </div>
          {kind === 'audio' ? (
            <p className="muted m-small">
              {found.audio.length ? 'Only the sound track is downloaded, then saved as MP3.' : 'The smallest stream usually has the same sound. It is saved as MP3.'}
            </p>
          ) : null}
        </Panel>
      ) : null}

      {found ? (
        <>
          <Busy task={task} />
          {task.busy ? (
            <div className="m-row m-end">
              <Button kind="ghost" small icon="stop_circle" onClick={stop}>
                Stop
              </Button>
            </div>
          ) : null}
          <Button icon="download" disabled={task.busy} onClick={start}>
            {found.kind === 'site' ? (kind === 'audio' ? 'Download audio' : 'Download video') : kind === 'audio' ? 'Download audio' : 'Download'}
          </Button>
        </>
      ) : null}

      {!found && !problem && mode !== 'shareToDownload' ? (
        <Note>
          Works with YouTube, Instagram, TikTok, Facebook, X, Vimeo, Reddit, SoundCloud and many more, plus direct video and audio links and
          streams. Every available quality is listed with its size before you download. Public posts only: private posts, live streams and
          protected (DRM) videos can't be saved.
        </Note>
      ) : null}
    </div>
  );
}
