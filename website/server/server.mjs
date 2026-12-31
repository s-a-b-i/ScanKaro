// DoItAll production server. One process serves:
//   - the built website (dist/), with long caching for hashed assets, gzip and security headers
//   - the download API under /api/dl, which runs yt-dlp (and ffmpeg for merging and MP3) so visitors can
//     save video and audio from YouTube, Instagram, TikTok, Facebook, X, Vimeo and more, straight from a link.
//
//   npm start            (from website/, after npm run build; listens on PORT, default 8787)
//
// yt-dlp and ffmpeg are found from: YTDLP / FFMPEG env vars, `yt-dlp` / `ffmpeg` on PATH, server/bin/, or Python
// with the yt-dlp and imageio-ffmpeg packages. With YTDLP_AUTO_INSTALL=1, a missing yt-dlp is downloaded once from
// the official GitHub release into server/bin/ (the Docker image installs both, so it does not need this).
//
// Limits, kept on purpose: public posts only (no cookies or logins), no playlists, no DRM, a size cap,
// and a few jobs at a time. Links to local or private network addresses are refused.
//
// API (all under /api/dl):
//   GET  /health                      -> { ok, version, ffmpeg }
//   GET  /info?url=                   -> title, site, duration, thumbnail, video and audio options
//   GET  /profile?url=&limit=         -> { title, uploader, site, items: [{ id, url, title, duration, views, thumbnail }], mayHaveMore }
//   GET  /search?q=                   -> { items: [{ id, url, title, channel, duration, views, thumbnail }] }
//   GET  /stream?url=&kind=audio|video -> the media itself (Range supported), for the in-page players
//   POST /start  { url, kind, quality }  kind 'video' (quality = height) | 'audio' (quality 'mp3' | 'm4a')
//   GET  /job/:id                     -> { state, percent, label, error, name, size }
//   GET  /file/:id                    -> the finished file (deleted afterwards)
//   DELETE /job/:id                   -> stop and clean up

import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';

const PORT = Number(process.env.PORT || 8787);
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN || '*';
const MAX_JOBS = Number(process.env.MAX_JOBS || 3);
const MAX_FILESIZE = process.env.MAX_FILESIZE || '2G';
const MAX_DURATION = Number(process.env.MAX_DURATION_SECONDS || 4 * 3600);
const JOB_TTL_MS = 30 * 60 * 1000;
const HERE = dirname(fileURLToPath(import.meta.url));
const BIN = join(HERE, 'bin');
const DIST = resolve(process.env.STATIC_DIR || join(HERE, '..', 'dist'));
const LOCAL_YTDLP = join(BIN, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');

// ------------------------------------------------------------------ find yt-dlp and ffmpeg
function works(cmd, args) {
  try {
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20000, windowsHide: true });
    return r.status === 0 ? r.stdout.trim() : null;
  } catch {
    return null;
  }
}

function pythonCandidates() {
  const list = [process.env.PYTHON, 'python3', 'python', 'py'].filter(Boolean);
  const local = process.env.LOCALAPPDATA;
  if (local) {
    const base = join(local, 'Python');
    if (existsSync(base)) for (const d of readdirSync(base)) if (d.startsWith('pythoncore')) list.push(join(base, d, 'python.exe'));
  }
  return list;
}

function findTools() {
  let ytdlp = null;
  let version = null;
  let python = null;
  if (process.env.YTDLP && (version = works(process.env.YTDLP, ['--version']))) ytdlp = [process.env.YTDLP];
  else if (existsSync(LOCAL_YTDLP) && (version = works(LOCAL_YTDLP, ['--version']))) ytdlp = [LOCAL_YTDLP];
  else if ((version = works('yt-dlp', ['--version']))) ytdlp = ['yt-dlp'];
  else {
    for (const py of pythonCandidates()) {
      version = works(py, ['-m', 'yt_dlp', '--version']);
      if (version) {
        ytdlp = [py, '-m', 'yt_dlp'];
        python = py;
        break;
      }
    }
  }
  let ffmpeg = process.env.FFMPEG && works(process.env.FFMPEG, ['-version']) ? process.env.FFMPEG : null;
  if (!ffmpeg && works('ffmpeg', ['-version'])) ffmpeg = 'ffmpeg';
  if (!ffmpeg) {
    for (const py of [python, ...pythonCandidates()].filter(Boolean)) {
      const exe = works(py, ['-c', 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())']);
      if (exe && existsSync(exe)) {
        ffmpeg = exe;
        break;
      }
    }
  }
  return { ytdlp, version, ffmpeg };
}

let tools = findTools();

/** Opt-in (YTDLP_AUTO_INSTALL=1): fetch the official standalone yt-dlp binary when none is installed. */
async function autoInstallYtdlp() {
  if (tools.ytdlp || process.env.YTDLP_AUTO_INSTALL !== '1') return;
  const asset = process.platform === 'win32' ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp_linux';
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`;
  console.log(`  Downloading yt-dlp from ${url} …`);
  mkdirSync(BIN, { recursive: true });
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`yt-dlp download failed: ${res.status}`);
  await new Promise((ok, fail) => Readable.fromWeb(res.body).pipe(createWriteStream(LOCAL_YTDLP)).on('finish', ok).on('error', fail));
  if (process.platform !== 'win32') chmodSync(LOCAL_YTDLP, 0o755);
  tools = findTools();
  console.log(tools.ytdlp ? `  yt-dlp ${tools.version} installed` : '  yt-dlp still not usable');
}

/** Sites change often; keep a self-managed yt-dlp current (once a day). */
function scheduleUpdates() {
  setInterval(() => {
    if (tools.ytdlp && tools.ytdlp[0] === LOCAL_YTDLP) spawn(LOCAL_YTDLP, ['-U'], { stdio: 'ignore', windowsHide: true });
  }, 24 * 3600 * 1000).unref();
}
const refreshTools = () => {
  if (!tools.ytdlp || !tools.ffmpeg) tools = findTools();
  return tools;
};

// ------------------------------------------------------------------ helpers
function badHost(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return 'That is not a valid link.';
  }
  if (!/^https?:$/.test(u.protocol)) return 'Only http and https links can be downloaded.';
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return 'Local addresses cannot be downloaded.';
  if (isIP(h)) {
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h === '::1' || /^f[cd]/.test(h) || /^fe80/.test(h))
      return 'Private network addresses cannot be downloaded.';
  }
  return null;
}

function run(args, { onLine, signal } = {}) {
  return new Promise((resolve, reject) => {
    const [cmd, ...pre] = tools.ytdlp;
    const child = spawn(cmd, [...pre, ...args], { windowsHide: true });
    let out = '';
    let err = '';
    const feed = (buf, isErr) => {
      const s = buf.toString();
      if (isErr) err += s;
      else out += s;
      if (onLine) s.split(/\r?\n|\r/).forEach((l) => l && onLine(l));
    };
    child.stdout.on('data', (b) => feed(b, false));
    child.stderr.on('data', (b) => feed(b, true));
    signal?.addEventListener('abort', () => child.kill('SIGKILL'));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(friendly(err) || `yt-dlp exited with code ${code}`))));
  });
}

/** Turn yt-dlp errors into short sentences people can act on. */
function friendly(err) {
  const line = err.split('\n').reverse().find((l) => l.includes('ERROR')) || err.trim().split('\n').pop() || '';
  const e = line.replace(/^.*ERROR:\s*/, '').replace(/^\[[^\]]+\]\s*[\w-]+:\s*/, '');
  if (/private|login|sign in|log in|cookies|authentication|members-only/i.test(e)) {
    if (/not a bot/i.test(e)) return 'The site asked the download service to prove it is not a bot. Try again in a little while.';
    return 'This post is private or needs an account, so it cannot be downloaded.';
  }
  if (/drm/i.test(e)) return 'This video is protected (DRM) and cannot be downloaded.';
  if (/unsupported url/i.test(e)) return 'This site is not supported, or the link is not a video page.';
  if (/not available|unavailable|removed|deleted|404/i.test(e)) return 'This video is not available. It may have been removed or blocked in this region.';
  if (/live/i.test(e) && /stream|event/i.test(e)) return 'Live streams cannot be downloaded until they end.';
  if (/max-filesize|larger than max/i.test(e)) return `This file is bigger than the ${MAX_FILESIZE}B limit.`;
  return e.slice(0, 220);
}

const MIME = { mp4: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mov: 'video/quicktime', mp3: 'audio/mpeg', m4a: 'audio/mp4', opus: 'audio/ogg', ogg: 'audio/ogg', wav: 'audio/wav' };
const cleanName = (s) => (s || 'video').replace(/[\\/:*?"<>|#%\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'video';

function summarize(info) {
  const formats = Array.isArray(info.formats) ? info.formats : [];
  const duration = Number(info.duration) || 0;
  const sizeOf = (f) => f.filesize || f.filesize_approx || (f.tbr && duration ? (f.tbr * 1000 * duration) / 8 : 0);
  const audios = formats.filter((f) => f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none'));
  const bestAudio = audios.sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0))[0];
  const heights = new Map();
  for (const f of formats) {
    if (!f.height || !f.vcodec || f.vcodec === 'none') continue;
    const h = f.height;
    const withAudio = f.acodec && f.acodec !== 'none';
    const size = sizeOf(f) + (withAudio ? 0 : bestAudio ? sizeOf(bestAudio) : 0);
    const cur = heights.get(h);
    // Prefer an H.264/MP4 estimate, which is what gets downloaded when available.
    const score = (/avc|h264/.test(f.vcodec) ? 2 : 0) + (f.ext === 'mp4' ? 1 : 0);
    if (!cur || score > cur.score) heights.set(h, { size, score });
  }
  const label = (h) => (h >= 2160 ? '4K' : h >= 1440 ? '2K' : `${h}p`);
  const video = [...heights.entries()]
    .sort((a, b) => b[0] - a[0])
    .filter(([h]) => h >= 144)
    .map(([h, v]) => ({ id: String(h), label: label(h), detail: h >= 1440 ? `${h}p` : h >= 720 ? 'HD' : '', size: Math.round(v.size) || null }));
  if (!video.length && formats.some((f) => f.vcodec && f.vcodec !== 'none')) video.push({ id: 'best', label: 'Best', detail: '', size: null });
  const aSize = bestAudio ? sizeOf(bestAudio) : 0;
  const audio = [
    { id: 'mp3', label: 'MP3', detail: '192 kbps', size: duration ? Math.round((192000 * duration) / 8) : null },
    { id: 'm4a', label: 'M4A', detail: 'Original quality', size: aSize ? Math.round(aSize) : null },
  ];
  return {
    title: info.title || 'Video',
    uploader: info.uploader || info.channel || info.uploader_id || '',
    site: info.extractor_key || info.extractor || '',
    duration,
    thumbnail: info.thumbnail || (Array.isArray(info.thumbnails) && info.thumbnails.length ? info.thumbnails[info.thumbnails.length - 1].url : ''),
    url: info.webpage_url || info.original_url,
    isLive: !!info.is_live,
    video,
    audio,
  };
}

// ------------------------------------------------------------------ jobs
/** @type {Map<string, any>} */
const jobs = new Map();
const activeJobs = () => [...jobs.values()].filter((j) => j.state === 'downloading' || j.state === 'processing').length;

function cleanup(job) {
  job.ctrl?.abort();
  try {
    rmSync(job.dir, { recursive: true, force: true });
  } catch {
    /* already gone */
  }
  jobs.delete(job.id);
}
setInterval(() => {
  const now = Date.now();
  for (const j of jobs.values()) if (now - j.created > JOB_TTL_MS) cleanup(j);
}, 60_000).unref();

function startJob({ url, kind, quality, title }) {
  const id = randomUUID();
  const dir = mkdtempSync(join(tmpdir(), 'doitall-dl-'));
  const ctrl = new AbortController();
  const job = { id, dir, ctrl, state: 'downloading', percent: 0, label: 'Starting…', error: null, name: null, size: null, file: null, created: Date.now(), title };
  jobs.set(id, job);

  // yt-dlp wants a real path here. Given a bare `ffmpeg` it carries on without ffmpeg and leaves video and sound unmerged,
  // so when ffmpeg is on PATH let yt-dlp find it by itself.
  const ffmpegArgs = existsSync(tools.ffmpeg) ? ['--ffmpeg-location', tools.ffmpeg] : [];
  const common = ['--no-playlist', '--no-warnings', '--newline', '--no-mtime', '--restrict-filenames', '--max-filesize', MAX_FILESIZE, ...ffmpegArgs, '-o', join(dir, 'media.%(ext)s')];
  let args;
  if (kind === 'audio') {
    args = quality === 'm4a' ? ['-f', 'ba[ext=m4a]/ba/b', '-x', '--audio-format', 'm4a'] : ['-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '192K'];
  } else {
    const h = /^\d+$/.test(String(quality)) ? Number(quality) : null;
    const cap = h ? `[height<=${h}]` : '';
    args = ['-f', `bv*${cap}+ba/b${cap}/bv*+ba/b`, '-S', `${h ? `res:${h},` : ''}vcodec:h264,acodec:m4a`, '--merge-output-format', 'mp4'];
  }
  let part = 0; // video and audio are downloaded one after the other
  run([...common, ...args, url], {
    signal: ctrl.signal,
    onLine: (l) => {
      const m = /\[download\]\s+([\d.]+)%(?:\s+of\s+~?\s*([\d.]+\s*\w+))?/.exec(l);
      if (m) {
        const p = Number(m[1]);
        if (p < job.lastP - 50) part++;
        job.lastP = p;
        const parts = kind === 'video' ? 2 : 1;
        job.percent = Math.min(99, ((Math.min(part, parts - 1) + p / 100) / parts) * 100);
        job.label = `Downloading on the server… ${Math.round(job.percent)}%${m[2] ? ` (${m[2].replace(/\s+/g, ' ')})` : ''}`;
      } else if (/\[(Merger|ExtractAudio|VideoConvertor|FixupM3u8|FixupM4a)\]/.test(l)) {
        job.state = 'processing';
        job.label = kind === 'audio' ? 'Converting the sound…' : 'Putting video and sound together…';
      }
    },
  })
    .then(() => {
      // Only the finished media.<ext>. Unmerged parts are media.f<format id>.<ext> (Instagram ids look like dash-123v).
      const f = readdirSync(dir).filter((x) => /^media\.\w+$/.test(x) && !x.endsWith('.part'));
      const pickFile = f.sort((a, b) => statSync(join(dir, b)).size - statSync(join(dir, a)).size)[0];
      if (!pickFile) throw new Error('The download finished but no file was made.');
      const ext = pickFile.split('.').pop();
      job.file = join(dir, pickFile);
      job.size = statSync(job.file).size;
      job.type = MIME[ext] || 'application/octet-stream';
      job.name = `${cleanName(title)}.${ext}`;
      job.state = 'done';
      job.percent = 100;
      job.label = 'Ready';
    })
    .catch((e) => {
      if (job.state === 'stopped') return;
      job.state = 'error';
      job.error = e.message;
    });
  return job;
}

// ------------------------------------------------------------------ http
function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => {
      s += c;
      if (s.length > 10_000) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(s || '{}'));
      } catch {
        reject(new Error('Bad request'));
      }
    });
    req.on('error', reject);
  });
}

// Small per-address limit on new info/start requests.
const hits = new Map();
function limited(req) {
  const ip = (req.headers['x-forwarded-for']?.toString().split(',')[0] || req.socket.remoteAddress || '').trim();
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(ip, list);
  return list.length > 30;
}

// ------------------------------------------------------------------ static site
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.onnx': 'application/octet-stream', '.xml': 'application/xml',
};
const COMPRESSIBLE = /^(text\/|application\/(json|javascript|manifest\+json|xml|wasm)|image\/svg)/;


// ------------------------------------------------------------------ search and streaming (the in-page players)
const searchCache = new Map(); // query -> { at, items }
const streamCache = new Map(); // key -> { at, url, type }
const STREAM_TTL = 25 * 60 * 1000;

// ---------------------------------------------------------------- profile listing (the videos of a public profile or channel)
// Public pages only, no logins or cookies. Instagram does not show a profile's posts without a login, so listing it fails
// there; the client then offers to paste the post links instead.
const PROFILE_HOSTS = /(^|\.)(tiktok\.com|instagram\.com|youtube\.com|vimeo\.com|dailymotion\.com|soundcloud\.com|twitch\.tv|facebook\.com|x\.com|twitter\.com)$/i;
const SINGLE_VIDEO = /(tiktok\.com\/@[^/]+\/(video|photo)\/|instagram\.com\/(p|reel|reels|tv)\/[^/]+|youtube\.com\/(watch|shorts\/|live\/)|youtu\.be\/|vimeo\.com\/\d+|dailymotion\.com\/video\/|(x|twitter)\.com\/[^/]+\/status\/)/i;
const PROFILE_MAX = 60;
const profileCache = new Map(); // url|limit -> { at, data }

async function listProfile(rawUrl, limit) {
  let u = new URL(rawUrl);
  if (!PROFILE_HOSTS.test(u.hostname)) throw Object.assign(new Error('Profiles can be listed for TikTok, Instagram, YouTube, Vimeo, Dailymotion, SoundCloud, Twitch, Facebook and X.'), { status: 400 });
  if (SINGLE_VIDEO.test(rawUrl)) throw Object.assign(new Error('That is a link to one video, not a profile. Use the Video downloader, or paste several links.'), { status: 400 });
  // A YouTube channel page lists its tabs; the videos tab is what is wanted.
  if (/youtube\.com$/i.test(u.hostname) && /^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)\/?$/.test(u.pathname)) u = new URL(u.pathname.replace(/\/?$/, '/videos'), u.origin);
  const key = u.href + '|' + limit;
  const hit = profileCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.data;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 90_000);
  let out;
  try {
    out = await run(['-J', '--flat-playlist', '--playlist-end', String(limit), '--no-warnings', '--skip-download', u.href], { signal: ac.signal });
  } catch (e) {
    if (ac.signal.aborted) throw Object.assign(new Error('Listing this profile took too long. Try again, or paste the video links instead.'), { status: 504 });
    if (/instagram\.com$/i.test(u.hostname)) throw Object.assign(new Error('Instagram only shows a profile\'s posts to people who are logged in, and DoItAll never uses logins. Open the profile, copy the links of the reels or posts you want, and paste them in “Paste links”.'), { status: 422, instagram: true });
    if (/Unable to extract|empty media|login|rate-limit|too many requests/i.test(String(e.message))) throw Object.assign(new Error('This profile could not be read. It may be private, empty, or the site is limiting requests right now. Try again in a minute.'), { status: 422 });
    throw e;
  } finally {
    clearTimeout(timer);
  }
  const data = JSON.parse(out);
  const flat = (data.entries || []).flatMap((e) => (e && e._type === 'playlist' ? e.entries || [] : [e]));
  const items = flat
    .filter((e) => e && (e.url || e.webpage_url) && !e.is_live)
    .map((e) => {
      const thumbs = Array.isArray(e.thumbnails) ? e.thumbnails : [];
      return {
        id: String(e.id || e.url),
        url: e.webpage_url || e.url,
        title: String(e.title || e.description || 'Video').replace(/\s+/g, ' ').slice(0, 140),
        duration: Number(e.duration) || 0,
        views: Number(e.view_count) || 0,
        thumbnail: e.thumbnail || thumbs[thumbs.length - 1]?.url || '',
      };
    })
    .filter((e) => /^https?:/.test(e.url));
  const result = {
    title: String(data.title || data.uploader || data.channel || '').replace(/ - Videos$/, ''),
    uploader: String(data.uploader || data.channel || data.uploader_id || ''),
    site: u.hostname.replace(/^www\./, ''),
    items,
    mayHaveMore: items.length >= limit,
  };
  if (profileCache.size > 100) profileCache.clear();
  profileCache.set(key, { at: Date.now(), data: result });
  return result;
}

async function searchMedia(q) {
  const key = q.toLowerCase();
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.items;
  const out = await run(['-J', '--flat-playlist', '--no-warnings', '--skip-download', `ytsearch14:${q}`]);
  const data = JSON.parse(out);
  const items = (data.entries || [])
    .filter((e) => e && e.id && !e.is_live && (e.duration || 0) < MAX_DURATION)
    .map((e) => ({
      id: e.id,
      url: `https://www.youtube.com/watch?v=${e.id}`,
      title: e.title || 'Untitled',
      channel: e.channel || e.uploader || '',
      duration: e.duration || 0,
      views: e.view_count || 0,
      thumbnail: `https://i.ytimg.com/vi/${e.id}/hqdefault.jpg`,
    }));
  if (searchCache.size > 200) searchCache.clear();
  searchCache.set(key, { at: Date.now(), items });
  return items;
}

async function resolveStream(url, kind) {
  const key = kind + '|' + url;
  const hit = streamCache.get(key);
  if (hit && Date.now() - hit.at < STREAM_TTL) return hit;
  const format = kind === 'audio' ? 'bestaudio[ext=m4a]/bestaudio' : 'best[ext=mp4][height<=720]/best[height<=720]/best';
  const out = await run(['-g', '-f', format, '--no-playlist', '--no-warnings', url]);
  const direct = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0];
  if (!direct || !/^https?:/.test(direct)) throw new Error('Could not find a playable stream for this link.');
  const type = kind === 'audio' ? (/mime=audio%2Fwebm|mime=audio\/webm/.test(direct) ? 'audio/webm' : 'audio/mp4') : 'video/mp4';
  const entry = { at: Date.now(), url: direct, type };
  if (streamCache.size > 300) streamCache.clear();
  streamCache.set(key, entry);
  return entry;
}

/** Pipe the media file to the browser, passing Range through so seeking works. */
async function pipeStream(req, res, entry) {
  const ac = new AbortController();
  res.on('close', () => ac.abort());
  const headers = {};
  if (req.headers.range) headers.Range = req.headers.range;
  const up = await fetch(entry.url, { headers, signal: ac.signal });
  const pass = { 'Content-Type': up.headers.get('content-type') || entry.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  for (const h of ['content-length', 'content-range']) if (up.headers.get(h)) pass[h] = up.headers.get(h);
  res.writeHead(up.status === 206 ? 206 : up.ok ? 200 : up.status, pass);
  if (!up.body) return res.end();
  Readable.fromWeb(up.body).on('error', () => res.destroy()).pipe(res);
}

function serveStatic(req, res, pathname) {
  if (!existsSync(DIST)) return send(res, 404, { error: 'The website is not built. Run npm run build.' });
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = normalize(join(DIST, rel));
  if (file !== DIST && !file.startsWith(DIST + sep)) return send(res, 403, { error: 'Forbidden' });
  let target = existsSync(file) && statSync(file).isFile() ? file : join(DIST, 'index.html'); // hash routes: always index.html
  const type = TYPES[extname(target).toLowerCase()] || 'application/octet-stream';
  const immutable = target.includes(`${sep}assets${sep}`);
  const headers = {
    'Content-Type': type,
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : target.endsWith('index.html') ? 'no-cache' : 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
  if (process.env.HSTS === '1') headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  const gzip = COMPRESSIBLE.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  if (gzip) {
    headers['Content-Encoding'] = 'gzip';
    headers.Vary = 'Accept-Encoding';
  } else headers['Content-Length'] = statSync(target).size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(target);
  (gzip ? stream.pipe(createGzip()) : stream).pipe(res);
}

const server = createServer(async (req, res) => {
  if (!(req.url || '').startsWith('/api/dl')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' });
    return serveStatic(req, res, new URL(req.url || '/', 'http://x').pathname);
  }
  res.setHeader('Access-Control-Allow-Origin', ALLOW_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Disposition, X-File-Name');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();

  const u = new URL(req.url || '/', 'http://x');
  const path = u.pathname.replace(/^\/api\/dl/, '') || '/';
  try {
    if (path === '/health') {
      const t = refreshTools();
      return send(res, t.ytdlp && t.ffmpeg ? 200 : 503, { ok: !!(t.ytdlp && t.ffmpeg), version: t.version, ffmpeg: !!t.ffmpeg });
    }
    if (!refreshTools().ytdlp || !tools.ffmpeg) return send(res, 503, { error: 'The download service is not set up on the server (yt-dlp or ffmpeg is missing).' });

    if (path === '/info' && req.method === 'GET') {
      if (limited(req)) return send(res, 429, { error: 'Too many requests. Wait a minute and try again.' });
      const url = u.searchParams.get('url') || '';
      const bad = badHost(url);
      if (bad) return send(res, 400, { error: bad });
      const out = await run(['-J', '--no-playlist', '--no-warnings', '--skip-download', url]);
      const info = summarize(JSON.parse(out));
      if (info.isLive) return send(res, 400, { error: 'Live streams cannot be downloaded until they end.' });
      if (info.duration > MAX_DURATION) return send(res, 400, { error: `This video is longer than ${Math.round(MAX_DURATION / 3600)} hours, which is the limit.` });
      return send(res, 200, info);
    }

    if (path === '/start' && req.method === 'POST') {
      if (limited(req)) return send(res, 429, { error: 'Too many requests. Wait a minute and try again.' });
      if (activeJobs() >= MAX_JOBS) return send(res, 429, { error: 'The download service is busy. Try again in a minute.' });
      const body = await readJson(req);
      const bad = badHost(body.url || '');
      if (bad) return send(res, 400, { error: bad });
      const job = startJob({ url: body.url, kind: body.kind === 'audio' ? 'audio' : 'video', quality: String(body.quality || ''), title: String(body.title || '') });
      return send(res, 200, { id: job.id });
    }

    if (path === '/profile' && req.method === 'GET') {
      if (limited(req)) return send(res, 429, { error: 'Too many requests. Wait a minute and try again.' });
      const url = (u.searchParams.get('url') || '').trim();
      const bad = badHost(url);
      if (bad) return send(res, 400, { error: bad });
      const limit = Math.max(1, Math.min(PROFILE_MAX, Number(u.searchParams.get('limit')) || 24));
      try {
        return send(res, 200, await listProfile(url, limit));
      } catch (e) {
        if (e && e.status) return send(res, e.status, { error: e.message });
        throw e;
      }
    }

    if (path === '/search' && req.method === 'GET') {
      if (limited(req)) return send(res, 429, { error: 'Too many searches. Wait a minute and try again.' });
      const q = (u.searchParams.get('q') || '').trim().slice(0, 120);
      if (q.length < 2) return send(res, 400, { error: 'Type at least two letters to search.' });
      return send(res, 200, { items: await searchMedia(q) });
    }

    if (path === '/stream' && req.method === 'GET') {
      const url = u.searchParams.get('url') || '';
      const bad = badHost(url);
      if (bad) return send(res, 400, { error: bad });
      const kind = u.searchParams.get('kind') === 'video' ? 'video' : 'audio';
      if (!streamCache.has(kind + '|' + url) && limited(req)) return send(res, 429, { error: 'Too many requests. Wait a minute and try again.' });
      return await pipeStream(req, res, await resolveStream(url, kind));
    }

    const m = /^\/(job|file)\/([\w-]+)$/.exec(path);
    const job = m && jobs.get(m[2]);
    if (m && !job) return send(res, 404, { error: 'This download has expired. Start it again.' });

    if (m?.[1] === 'job' && req.method === 'GET') {
      const { state, percent, label, error, name, size } = job;
      return send(res, 200, { state, percent, label, error, name, size });
    }
    if (m?.[1] === 'job' && req.method === 'DELETE') {
      job.state = 'stopped';
      cleanup(job);
      return send(res, 200, { ok: true });
    }
    if (m?.[1] === 'file' && req.method === 'GET') {
      if (job.state !== 'done') return send(res, 409, { error: 'Not ready yet.' });
      res.writeHead(200, {
        'Content-Type': job.type,
        'Content-Length': job.size,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(job.name)}`,
        'X-File-Name': encodeURIComponent(job.name),
        'Cache-Control': 'no-store',
      });
      const stream = createReadStream(job.file);
      stream.pipe(res);
      stream.on('close', () => cleanup(job));
      return;
    }
    return send(res, 404, { error: 'Not found' });
  } catch (e) {
    return send(res, 502, { error: e instanceof Error ? e.message : String(e) });
  }
});

await autoInstallYtdlp().catch((e) => console.error('  ' + e.message));
scheduleUpdates();

server.listen(PORT, () => {
  const t = tools;
  console.log(`DoItAll on http://localhost:${PORT}  (website from ${existsSync(DIST) ? DIST : 'dist/ (not built yet)'}, download API at /api/dl)`);
  console.log(t.ytdlp ? `  yt-dlp ${t.version} (${t.ytdlp.join(' ')})` : '  yt-dlp: NOT FOUND. Install it (pip install yt-dlp), or start with YTDLP_AUTO_INSTALL=1');
  console.log(t.ffmpeg ? `  ffmpeg: ${t.ffmpeg}` : '  ffmpeg: NOT FOUND. Install it: pip install imageio-ffmpeg');
});
