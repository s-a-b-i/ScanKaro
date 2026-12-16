// One shared ffmpeg.wasm instance for every music and video tool.
// The single-thread core loads from a CDN as blob URLs, so no cross-origin isolation headers are needed.
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';
// Vite bundles the ffmpeg class worker into one file, so it works in dev and in the built site.
import classWorkerURL from '@ffmpeg/ffmpeg/worker?worker&url';
import { IN_EXTENSION, extUrl } from '../../lib/ext';
import { EXT_BUILD } from '../../lib/build';

const CORE_VERSION = '0.12.10';
// The extension never loads the engine from the web (Chrome does not allow remotely hosted code): it ships it.
const CDNS = EXT_BUILD
  ? []
  : [`https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist/esm`, `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm`];
const WASM_SIZE_GUESS = 32 * 1024 * 1024;

export const ENGINE_LOADING = 'Loading the video engine (first time only, about 30 MB)';

/** What a tool's useTask() gives us to report on. */
export type Reporter = { setLabel: (s: string) => void; setProgress: (p: number | null) => void };

export type Input = { name: string; blob: Blob };

let instance: FFmpeg | null = null;
let loading: Promise<FFmpeg> | null = null;
let urls: { coreURL: string; wasmURL: string } | null = null;
let running = 0;

async function fetchCore(onProgress: (p: number) => void) {
  if (urls) return urls;
  // The extension ships the engine, and extension pages may not run scripts from the web or blob: addresses.
  if (IN_EXTENSION) return (urls = { coreURL: extUrl('./ffmpeg/ffmpeg-core.js'), wasmURL: extUrl('./ffmpeg/ffmpeg-core.wasm') });
  let lastError: unknown = null;
  for (const base of CDNS) {
    try {
      const coreURL = await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript');
      const wasmURL = await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm', true, (e) => {
        const total = e.total > 0 ? e.total : WASM_SIZE_GUESS;
        onProgress(Math.min(0.99, e.received / total));
      });
      urls = { coreURL, wasmURL };
      return urls;
    } catch (e) {
      lastError = e;
    }
  }
  console.error(lastError);
  throw new Error('Could not load the video engine. Check your internet connection and try again.');
}

async function getEngine(rep: Reporter): Promise<FFmpeg> {
  if (instance?.loaded) return instance;
  if (!loading) {
    loading = (async () => {
      rep.setLabel(ENGINE_LOADING);
      rep.setProgress(urls ? null : 0);
      const u = await fetchCore((p) => rep.setProgress(p));
      rep.setProgress(null);
      rep.setLabel('Starting the video engine…');
      const ff = new FFmpeg();
      await ff.load({ ...u, classWorkerURL });
      instance = ff;
      return ff;
    })().finally(() => {
      loading = null;
    });
  }
  return loading;
}

/** Stop whatever ffmpeg is doing. The next job starts a fresh engine (the download is kept). */
export function cancelEngine() {
  if (instance) {
    try {
      instance.terminate();
    } catch {
      /* already gone */
    }
  }
  instance = null;
}

export const engineBusy = () => running > 0;

// ---------------------------------------------------------------- parsing helpers
export function parseClock(s: string): number {
  const m = /(-?\d+):(\d+):(\d+(?:\.\d+)?)/.exec(s);
  if (!m) return NaN;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

export type StreamInfo = { index: string; type: 'Video' | 'Audio' | 'Subtitle' | 'Data' | string; codec: string; text: string };
export type MediaInfo = {
  format: string;
  duration: number; // seconds, NaN when unknown
  bitrate: number | null; // kb/s
  streams: StreamInfo[];
  video?: { codec: string; width: number; height: number; fps: number | null; rotation: number };
  audio?: { codec: string; sampleRate: number | null; channels: string; bitrate: number | null };
  tags: Record<string, string>;
};

/** Read ffmpeg's `-i` banner. */
export function parseInfo(log: string[]): MediaInfo {
  const info: MediaInfo = { format: '', duration: NaN, bitrate: null, streams: [], tags: {} };
  let section: 'input' | 'stream' | 'none' = 'none';
  let inMeta = false;
  for (const raw of log) {
    const line = raw.replace(/\r/g, '');
    const input = /^Input #0, (.+?), from/.exec(line);
    if (input) {
      info.format = input[1];
      section = 'input';
      inMeta = false;
      continue;
    }
    if (/^Input #[1-9]/.test(line) || /^Output #/.test(line)) break;
    const dur = /Duration: ([\d:.]+|N\/A)(?:, start: [-\d.]+)?, bitrate: (\d+|N\/A)/.exec(line);
    if (dur) {
      info.duration = parseClock(dur[1]);
      info.bitrate = dur[2] === 'N/A' ? null : Number(dur[2]);
      inMeta = false;
      continue;
    }
    const st = /Stream #0:(\d+)(?:\[[^\]]*\])?(?:\([^)]*\))?: (\w+): (.+)$/.exec(line);
    if (st) {
      section = 'stream';
      inMeta = false;
      const [, index, type, rest] = st;
      const codec = rest.split(/[ ,]/)[0];
      info.streams.push({ index, type, codec, text: rest });
      if (type === 'Video' && !info.video && !/attached pic/.test(rest)) {
        const size = /, (\d{2,5})x(\d{2,5})/.exec(rest);
        const fps = /([\d.]+) fps/.exec(rest);
        info.video = {
          codec,
          width: size ? Number(size[1]) : 0,
          height: size ? Number(size[2]) : 0,
          fps: fps ? Number(fps[1]) : null,
          rotation: 0,
        };
      }
      if (type === 'Audio' && !info.audio) {
        const hz = /(\d+) Hz/.exec(rest);
        const ch = /Hz, ([^,]+)/.exec(rest);
        const br = /(\d+) kb\/s/.exec(rest);
        info.audio = { codec, sampleRate: hz ? Number(hz[1]) : null, channels: ch ? ch[1].trim() : '', bitrate: br ? Number(br[1]) : null };
      }
      continue;
    }
    if (/^\s+Metadata:/.test(line)) {
      inMeta = true;
      continue;
    }
    const rot = /rotate\s*:\s*(-?\d+)/.exec(line) ?? /rotation of (-?[\d.]+) degrees/.exec(line);
    if (rot && info.video) info.video.rotation = Math.round(Number(rot[1]));
    if (inMeta && section === 'input') {
      const kv = /^\s+([^:]+?)\s*:\s?(.*)$/.exec(line);
      if (kv && kv[1].trim()) info.tags[kv[1].trim()] = kv[2].trim();
    }
  }
  // A 90 / 270 degree rotation means the picture shows the other way round.
  if (info.video && Math.abs(info.video.rotation) % 180 === 90) {
    const { width, height } = info.video;
    info.video.width = height;
    info.video.height = width;
  }
  return info;
}

// ---------------------------------------------------------------- jobs
export type JobContext = {
  /** Virtual names of the inputs, in order (in0.mp4, in1.mp3…). */
  ins: string[];
  /** Run one ffmpeg command. Throws with ffmpeg's last lines if it fails. */
  exec: (args: string[], opts?: { duration?: number; label?: string; from?: number; to?: number }) => Promise<void>;
  /** ffmpeg -i on a virtual file. */
  probe: (name: string) => Promise<MediaInfo>;
  write: (name: string, data: Uint8Array | string) => Promise<void>;
  read: (name: string, type: string) => Promise<Blob>;
};

let queue: Promise<unknown> = Promise.resolve();
let seq = 0;

const extOf = (name: string) => {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name);
  return m ? m[1].toLowerCase() : 'bin';
};

/**
 * Load the engine if needed, write the inputs, run `fn`, then clean the virtual files up.
 * Jobs run one at a time. `from`/`to` in exec map that command's progress into part of the bar.
 */
export function ffJob<T>(rep: Reporter, inputs: Input[], fn: (ctx: JobContext) => Promise<T>, label = 'Working…'): Promise<T> {
  const job = async () => {
    running++;
    const ff = await getEngine(rep);
    const id = ++seq;
    const files: string[] = [];
    const ins = inputs.map((f, i) => `j${id}_in${i}.${extOf(f.name)}`);
    let log: string[] = [];
    let duration = NaN;
    let span: [number, number] = [0, 1];
    const onLog = ({ message }: { message: string }) => {
      log.push(message);
      if (log.length > 400) log = log.slice(-300);
      if (Number.isNaN(duration)) {
        const d = /Duration: ([\d:.]+)/.exec(message);
        if (d) duration = parseClock(d[1]);
      }
      const t = /time=\s*([\d:.]+)/.exec(message);
      if (t && duration > 0) {
        const p = Math.max(0, Math.min(1, parseClock(t[1]) / duration));
        rep.setProgress(span[0] + (span[1] - span[0]) * p);
      }
    };
    ff.on('log', onLog);
    const ctx: JobContext = {
      ins,
      async write(name, data) {
        await ff.writeFile(name, data);
        files.push(name);
      },
      async read(name, type) {
        const data = await ff.readFile(name);
        if (typeof data === 'string') return new Blob([data], { type });
        return new Blob([data as Uint8Array<ArrayBuffer>], { type });
      },
      async probe(name) {
        log = [];
        await ff.exec(['-hide_banner', '-i', name]);
        return parseInfo(log.flatMap((l) => l.split('\n')));
      },
      async exec(args, opts = {}) {
        log = [];
        duration = opts.duration && opts.duration > 0 ? opts.duration : NaN;
        span = [opts.from ?? 0, opts.to ?? 1];
        if (opts.label) rep.setLabel(opts.label);
        rep.setProgress(span[0]);
        // Track outputs so they are deleted afterwards.
        const out = args[args.length - 1];
        if (out && !out.startsWith('-') && !files.includes(out)) files.push(out);
        const code = await ff.exec(['-hide_banner', '-nostdin', '-y', ...args]);
        if (code !== 0) {
          const tail = log
            .filter((l) => !/^\s*(frame=|size=|Stream mapping|Press \[q\])/.test(l))
            .slice(-4)
            .join(' ')
            .trim();
          console.warn('ffmpeg failed', args, log.slice(-30));
          throw new Error(`Could not process this file. ${tail ? `(${tail.slice(0, 220)})` : ''}`.trim());
        }
      },
    };
    try {
      rep.setLabel('Reading the file…');
      rep.setProgress(null);
      for (const [i, f] of inputs.entries()) {
        await ctx.write(ins[i], new Uint8Array(await f.blob.arrayBuffer()));
      }
      rep.setLabel(label);
      return await fn(ctx);
    } catch (e) {
      if (!instance || (e instanceof Error && /terminat/i.test(e.message))) throw new Error('Stopped');
      if (e instanceof Error && /memory|abort|RuntimeError/i.test(e.message)) {
        cancelEngine();
        throw new Error('The file is too big for the browser to process. Try a shorter or smaller file.');
      }
      throw e;
    } finally {
      ff.off('log', onLog);
      if (instance === ff) {
        for (const f of files) await ff.deleteFile(f).catch(() => undefined);
      }
      running--;
    }
  };
  const p = queue.then(job, job);
  queue = p.catch(() => undefined);
  return p;
}

/** Duration of a media blob using the browser, no engine needed. NaN if unknown. */
export function browserDuration(blob: Blob, kind: 'audio' | 'video' = 'video'): Promise<number> {
  return new Promise((resolve) => {
    const el = document.createElement(kind);
    const url = URL.createObjectURL(blob);
    const done = (v: number) => {
      URL.revokeObjectURL(url);
      el.removeAttribute('src');
      resolve(v);
    };
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      if (el.duration === Infinity) {
        // Some webm files only know their length after seeking to the end.
        el.currentTime = 1e9;
        el.ontimeupdate = () => {
          el.ontimeupdate = null;
          done(el.duration);
        };
      } else done(el.duration);
    };
    el.onerror = () => done(NaN);
    el.src = url;
  });
}
