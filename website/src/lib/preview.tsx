// Real previews of files: the first page of a PDF, the photo itself, a frame of a video. Used in pickers,
// results and My files. PDFs are drawn page by page with pdf.js, because phone browsers can't show them inline.
import { useEffect, useRef, useState } from 'react';
import { download } from './download';
import { Skeleton } from './loaders';
import { formatSize, kindOf } from './store';
import { Button, FileIcon, Icon } from './ui';

const thumbCache = new WeakMap<Blob, string>();

async function makeThumb(blob: Blob, kind: string, width: number): Promise<string | null> {
  const hit = thumbCache.get(blob);
  if (hit) return hit;
  let url: string | null = null;
  if (kind === 'pdf') {
    const { pdfThumb } = await import('./pdf');
    url = await pdfThumb(blob, width * 2);
  } else if (kind === 'image') {
    const bmp = await createImageBitmap(blob);
    const s = Math.min(1, (width * 2) / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * s));
    c.height = Math.max(1, Math.round(bmp.height * s));
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    url = c.toDataURL(blob.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.8);
  } else if (kind === 'video') {
    url = await videoFrame(blob, width * 2);
  }
  if (url) thumbCache.set(blob, url);
  return url;
}

function videoFrame(blob: Blob, width: number): Promise<string | null> {
  return new Promise((resolve) => {
    const src = URL.createObjectURL(blob);
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'metadata';
    v.src = src;
    const done = (r: string | null) => {
      URL.revokeObjectURL(src);
      resolve(r);
    };
    v.onloadeddata = () => (v.currentTime = Math.min(1, (v.duration || 2) / 3));
    v.onseeked = () => {
      const s = Math.min(1, width / (v.videoWidth || width));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(v.videoWidth * s));
      c.height = Math.max(1, Math.round(v.videoHeight * s));
      c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
      done(c.toDataURL('image/jpeg', 0.75));
    };
    v.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
  });
}

/** Thumbnail of any file: real first page, photo or video frame; an icon for other types. */
export function FileThumb({ blob, name, size = 48, onClick }: { blob: Blob; name: string; size?: number; onClick?: () => void }) {
  const kind = kindOf(blob.type, name);
  const can = kind === 'pdf' || kind === 'image' || kind === 'video';
  const [src, setSrc] = useState<string | null>(() => thumbCache.get(blob) ?? null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!can || src) return;
    let alive = true;
    makeThumb(blob, kind, size)
      .then((u) => alive && (u ? setSrc(u) : setFailed(true)))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [blob, kind, can, size, src]);

  const body = !can || failed ? (
    <FileIcon kind={kind} />
  ) : src ? (
    <span className={`fthumb${kind === 'pdf' ? ' page' : ''}`} style={{ width: size, height: size }}>
      <img src={src} alt="" />
      {kind === 'video' ? <Icon name="play_circle" className="fthumb-play" /> : null}
    </span>
  ) : (
    <Skeleton w={size} h={size} r={8} />
  );
  return onClick ? (
    <button type="button" className="fthumb-btn" onClick={onClick} aria-label={`Preview ${name}`}>
      {body}
    </button>
  ) : (
    body
  );
}

/** Every page of a PDF, drawn as it really looks, loading as you scroll. */
export function PdfPages({ blob, maxPages = 60 }: { blob: Blob; maxPages?: number }) {
  const [pages, setPages] = useState<{ w: number; h: number }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const doc = useRef<Awaited<ReturnType<typeof import('./pdf')['loadPdfJs']>> | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const { loadPdfJs } = await import('./pdf');
        const d = await loadPdfJs(blob);
        if (!alive) return void d.loadingTask.destroy();
        doc.current = d;
        const sizes: { w: number; h: number }[] = [];
        for (let i = 1; i <= Math.min(d.numPages, maxPages); i++) {
          const vp = (await d.getPage(i)).getViewport({ scale: 1 });
          sizes.push({ w: vp.width, h: vp.height });
        }
        if (alive) setPages(sizes);
      } catch (e) {
        if (alive) setError(e instanceof Error && /password/i.test(e.message) ? 'This PDF is locked with a password.' : 'Could not show this PDF.');
      }
    })();
    return () => {
      alive = false;
      void doc.current?.loadingTask.destroy();
      doc.current = null;
    };
  }, [blob, maxPages]);

  if (error) return <div className="note error">{error}</div>;
  if (!pages)
    return (
      <div className="pdf-pages">
        <Skeleton w="min(560px, 100%)" h={560} r={6} />
      </div>
    );
  const total = doc.current?.numPages ?? pages.length;
  return (
    <div className="pdf-pages">
      {pages.map((p, i) => (
        <PdfPage key={i} n={i + 1} ratio={p.h / p.w} getDoc={() => doc.current} />
      ))}
      {total > pages.length ? <p className="muted">Showing the first {pages.length} of {total} pages.</p> : null}
    </div>
  );
}

function PdfPage({ n, ratio, getDoc }: { n: number; ratio: number; getDoc: () => any }) {
  const box = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let started = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (started || !entries.some((e) => e.isIntersecting)) return;
        started = true;
        io.disconnect();
        void (async () => {
          const d = getDoc();
          if (!d) return;
          const page = await d.getPage(n);
          const width = Math.min(1400, el.clientWidth * Math.min(2, window.devicePixelRatio || 1));
          const vp = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
          const c = document.createElement('canvas');
          c.width = Math.ceil(vp.width);
          c.height = Math.ceil(vp.height);
          const ctx = c.getContext('2d')!;
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, c.width, c.height);
          await page.render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
          setSrc(c.toDataURL('image/jpeg', 0.88));
        })();
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [n, getDoc]);
  return (
    <div className="pdf-page" ref={box} style={{ aspectRatio: `1 / ${ratio}` }}>
      {src ? <img src={src} alt={`Page ${n}`} /> : <Skeleton w="100%" h="100%" r={0} />}
      <span className="pdf-page-n">{n}</span>
    </div>
  );
}

/** Full preview of a file in a window: PDF pages, photo, video, audio or text. */
export function PreviewModal({ blob, name, onClose }: { blob: Blob; name: string; onClose: () => void }) {
  const kind = kindOf(blob.type, name);
  const [url] = useState(() => URL.createObjectURL(blob));
  const [text, setText] = useState<string | null>(null);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  useEffect(() => {
    if (blob.type.startsWith('text/') || /\.(txt|csv|vcf|json|md)$/i.test(name)) void blob.text().then((t) => setText(t.slice(0, 200_000)));
  }, [blob, name]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', on);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', on);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal wide preview-modal" role="dialog" aria-label={name} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div style={{ minWidth: 0 }}>
            <h3>{name}</h3>
            <small className="muted">{formatSize(blob.size)}</small>
          </div>
          <div className="actions">
            <Button small icon="download" onClick={() => download(blob, name)}>
              Download
            </Button>
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <Icon name="close" />
            </button>
          </div>
        </div>
        <div className="modal-body preview-body">
          {kind === 'pdf' ? (
            <PdfPages blob={blob} />
          ) : kind === 'image' ? (
            <img className="preview-img" src={url} alt={name} />
          ) : kind === 'video' ? (
            <video className="preview-img" src={url} controls autoPlay playsInline />
          ) : kind === 'audio' ? (
            <div className="preview-audio">
              <FileIcon kind="audio" />
              <audio src={url} controls autoPlay />
            </div>
          ) : text != null ? (
            <pre className="preview-text">{text}</pre>
          ) : (
            <div className="empty-state">
              <Icon name="draft" />
              <span>No preview for this file type. Download it to open it.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
