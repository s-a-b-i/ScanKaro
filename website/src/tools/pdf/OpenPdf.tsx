import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { TOOLS } from '../../data';
import { Busy, Button, Icon, Panel, toast, useTask } from '../../lib/ui';
import { pdfjs } from '../../lib/pdf';
import { download } from '../../lib/download';
import { addFile } from '../../lib/store';
import { openTool } from '../../lib/router';
import { FileBar, PageThumb, PdfInput, usePdfDoc, type LoadedPdf, type PdfJsDoc } from './common';
import './docs.css';

type Size = { w: number; h: number };
/** A search hit, in page units at zoom 1 (CSS px = PDF points). */
type Hit = { page: number; x: number; y: number; w: number; h: number };

const OPEN_WITH = ['editPdf', 'sign', 'organizePages', 'compressPdf', 'pdfToImages', 'searchablePdf', 'watermarkPdf', 'pdfDetails'];
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

function PageView({
  doc,
  n,
  size,
  zoom,
  hits,
  current,
  root,
  setRef,
}: {
  doc: PdfJsDoc;
  n: number;
  size: Size;
  zoom: number;
  hits: Hit[];
  current: Hit | null;
  root: HTMLElement | null;
  setRef: (el: HTMLDivElement | null) => void;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [drawn, setDrawn] = useState(0);

  useEffect(() => {
    const el = box.current;
    if (!el || !root) return;
    const io = new IntersectionObserver((es) => setNear(es.some((e) => e.isIntersecting)), { root, rootMargin: '800px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    if (!near || drawn === zoom) return;
    let alive = true;
    let task: { cancel: () => void } | null = null;
    const t = window.setTimeout(async () => {
      try {
        const page = await doc.getPage(n);
        if (!alive || !canvas.current) return;
        const dpr = window.devicePixelRatio || 1;
        // Cap the canvas so deep zoom on big pages stays within browser limits.
        const s = Math.min(zoom * dpr, 4096 / Math.max(size.w, size.h));
        const vp = page.getViewport({ scale: s });
        const off = document.createElement('canvas');
        off.width = Math.ceil(vp.width);
        off.height = Math.ceil(vp.height);
        const ctx = off.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, off.width, off.height);
        const rt = page.render({ canvasContext: ctx, viewport: vp, canvas: off });
        task = rt;
        await rt.promise;
        if (!alive || !canvas.current) return;
        const c = canvas.current;
        c.width = off.width;
        c.height = off.height;
        c.getContext('2d')!.drawImage(off, 0, 0);
        setDrawn(zoom);
      } catch {
        /* cancelled */
      }
    }, 120);
    return () => {
      alive = false;
      clearTimeout(t);
      task?.cancel();
    };
  }, [near, zoom, doc, n, size, drawn]);

  // Free memory of pages far away.
  useEffect(() => {
    if (!near && drawn && canvas.current) {
      canvas.current.width = canvas.current.height = 1;
      setDrawn(0);
    }
  }, [near, drawn]);

  return (
    <div
      ref={(el) => {
        box.current = el;
        setRef(el);
      }}
      className="viewer-page"
      style={{ width: size.w * zoom, height: size.h * zoom }}
      data-page={n}
    >
      <canvas ref={canvas} />
      {!drawn ? <span className="spinner" /> : null}
      {hits.map((h, i) => (
        <i
          key={i}
          className={`viewer-hl${h === current ? ' cur' : ''}`}
          style={{ left: h.x * zoom, top: h.y * zoom, width: h.w * zoom, height: h.h * zoom }}
        />
      ))}
    </div>
  );
}

export default function OpenPdf({ tool: _tool }: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const doc = usePdfDoc(file);
  const [sizes, setSizes] = useState<Size[] | null>(null);
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(true);
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [thumbs, setThumbs] = useState(() => window.innerWidth > 640);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [hitIdx, setHitIdx] = useState(0);
  const [savedId, setSavedId] = useState<string | undefined>(undefined);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const pageEls = useRef<(HTMLDivElement | null)[]>([]);
  const texts = useRef<Map<number, { str: string; tx: number[]; width: number }[]>>(new Map());
  const task = useTask();

  useEffect(() => {
    setSavedId(file?.id);
    setHits(null);
    setQuery('');
    texts.current = new Map();
    setPage(1);
    setPageInput('1');
  }, [file]);

  // Page sizes at zoom 1.
  useEffect(() => {
    setSizes(null);
    if (!doc) return;
    let alive = true;
    void (async () => {
      const out: Size[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const p = await doc.getPage(n);
        const vp = p.getViewport({ scale: 1 });
        out.push({ w: vp.width, h: vp.height });
        if (!alive) return;
      }
      setSizes(out);
    })();
    return () => {
      alive = false;
    };
  }, [doc]);

  const maxW = useMemo(() => (sizes ? Math.max(...sizes.map((s) => s.w)) : 600), [sizes]);

  const fitZoom = useCallback(() => {
    if (!scroller) return 1;
    return Math.max(0.2, Math.min(4, (scroller.clientWidth - 24) / maxW));
  }, [scroller, maxW]);

  useLayoutEffect(() => {
    if (!fit || !scroller) return;
    const apply = () => setZoom(fitZoom());
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [fit, scroller, fitZoom]);

  // Track the page in view.
  useEffect(() => {
    if (!scroller) return;
    const on = () => {
      const mid = scroller.scrollTop + scroller.clientHeight / 3;
      let cur = 1;
      pageEls.current.forEach((el, i) => {
        if (el && el.offsetTop <= mid) cur = i + 1;
      });
      setPage(cur);
      setPageInput((v) => (Number(v) === cur ? v : String(cur)));
    };
    scroller.addEventListener('scroll', on, { passive: true });
    return () => scroller.removeEventListener('scroll', on);
  }, [scroller, sizes]);

  const goTo = (n: number, y = 0) => {
    if (!sizes) return;
    const p = Math.max(1, Math.min(sizes.length, n));
    const el = pageEls.current[p - 1];
    if (el && scroller) scroller.scrollTo({ top: el.offsetTop - 8 + y, behavior: 'smooth' });
    setPage(p);
    setPageInput(String(p));
  };

  const changeZoom = (dir: 1 | -1) => {
    setFit(false);
    const z = zoom;
    const next = dir > 0 ? ZOOMS.find((v) => v > z + 0.01) ?? 4 : [...ZOOMS].reverse().find((v) => v < z - 0.01) ?? 0.25;
    const keep = page;
    setZoom(next);
    requestAnimationFrame(() => goTo(keep));
  };

  const search = () =>
    task.run(async () => {
      if (!doc) return;
      const q = query.trim().toLowerCase();
      if (!q) {
        setHits(null);
        return;
      }
      const found: Hit[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        let items = texts.current.get(n);
        if (!items) {
          const p = await doc.getPage(n);
          const vp = p.getViewport({ scale: 1 });
          const tc = await p.getTextContent();
          items = [];
          for (const it of tc.items) {
            if (!('str' in it) || !it.str) continue;
            items.push({ str: it.str, tx: pdfjs.Util.transform(vp.transform, it.transform) as number[], width: it.width });
          }
          texts.current.set(n, items);
        }
        for (const it of items) {
          const s = it.str.toLowerCase();
          let i = s.indexOf(q);
          while (i >= 0) {
            const [a, b, c, d, e, f] = it.tx;
            const len = Math.hypot(a, b) ? it.width : 0;
            const ang = Math.atan2(b, a);
            const dir = [Math.cos(ang), Math.sin(ang)];
            const up = [dir[1], -dir[0]];
            const fh = Math.hypot(c, d) || 10;
            const t0 = (i / s.length) * len;
            const t1 = ((i + q.length) / s.length) * len;
            const pts = [t0, t1].flatMap((t) => [
              [e + dir[0] * t - up[0] * fh * 0.25, f + dir[1] * t - up[1] * fh * 0.25],
              [e + dir[0] * t + up[0] * fh, f + dir[1] * t + up[1] * fh],
            ]);
            const xs = pts.map((p) => p[0]);
            const ys = pts.map((p) => p[1]);
            const x = Math.min(...xs);
            const y = Math.min(...ys);
            found.push({ page: n, x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y });
            i = s.indexOf(q, i + q.length);
          }
        }
        if (n % 10 === 0) task.setProgress(n / doc.numPages);
      }
      setHits(found);
      setHitIdx(0);
      if (found.length) showHit(found[0]);
      else toast('No matches');
    }, 'Searching…');

  const showHit = (h: Hit) => {
    const el = pageEls.current[h.page - 1];
    if (el && scroller) {
      scroller.scrollTo({ top: el.offsetTop + h.y * zoom - scroller.clientHeight / 3, behavior: 'smooth' });
      setPage(h.page);
      setPageInput(String(h.page));
    }
  };
  const stepHit = (d: number) => {
    if (!hits?.length) return;
    const i = (hitIdx + d + hits.length) % hits.length;
    setHitIdx(i);
    showHit(hits[i]);
  };

  const hitsByPage = useMemo(() => {
    const m = new Map<number, Hit[]>();
    for (const h of hits ?? []) m.set(h.page, [...(m.get(h.page) ?? []), h]);
    return m;
  }, [hits]);

  if (!file) return <PdfInput onReady={setFile} label="Choose a PDF to read" />;

  const saveToFiles = async () => {
    const f = await addFile(file.blob, file.name, { source: 'Open PDF' });
    setSavedId(f.id);
    toast('Saved to Files');
  };

  const openWith = OPEN_WITH.map((k) => TOOLS.find((t) => t.key === k)).filter((t): t is (typeof TOOLS)[number] => !!t);
  const current = hits?.[hitIdx] ?? null;

  return (
    <div className="viewer">
      <FileBar file={file} onChange={() => setFile(null)} />
      <div className="viewer-bar">
        <button className="icon-btn" onClick={() => setThumbs((t) => !t)} aria-label="Page list" title="Page list">
          <Icon name={thumbs ? 'view_sidebar' : 'grid_view'} />
        </button>
        <button className="icon-btn" onClick={() => goTo(page - 1)} disabled={page <= 1} aria-label="Previous page">
          <Icon name="keyboard_arrow_up" />
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            goTo(Number(pageInput) || 1);
          }}
        >
          <input
            type="number"
            min={1}
            max={sizes?.length ?? 1}
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            aria-label="Page"
          />
        </form>
        <span className="muted">/ {sizes?.length ?? '…'}</span>
        <button className="icon-btn" onClick={() => goTo(page + 1)} disabled={!sizes || page >= sizes.length} aria-label="Next page">
          <Icon name="keyboard_arrow_down" />
        </button>
        <span className="sep" />
        <button className="icon-btn" onClick={() => changeZoom(-1)} aria-label="Zoom out" title="Zoom out">
          <Icon name="zoom_out" />
        </button>
        <span className="zoom">{Math.round(zoom * 100)}%</span>
        <button className="icon-btn" onClick={() => changeZoom(1)} aria-label="Zoom in" title="Zoom in">
          <Icon name="zoom_in" />
        </button>
        <button
          className="icon-btn"
          onClick={() => {
            setFit(true);
            setZoom(fitZoom());
          }}
          aria-label="Fit width"
          title="Fit width"
        >
          <Icon name="fit_width" />
        </button>
        <button className="icon-btn" onClick={() => download(file.blob, file.name)} aria-label="Download" title="Download">
          <Icon name="download" />
        </button>
      </div>
      <form
        className="viewer-search"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <input type="search" placeholder="Search in this PDF" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Button small type="submit" icon="search" disabled={!doc || task.busy}>
          Find
        </Button>
        {hits ? (
          <>
            <span className="muted">{hits.length ? `${hitIdx + 1} of ${hits.length}` : 'No matches'}</span>
            <button className="icon-btn" onClick={() => stepHit(-1)} disabled={!hits.length} type="button" aria-label="Previous match">
              <Icon name="keyboard_arrow_up" />
            </button>
            <button className="icon-btn" onClick={() => stepHit(1)} disabled={!hits.length} type="button" aria-label="Next match">
              <Icon name="keyboard_arrow_down" />
            </button>
            <button
              className="icon-btn"
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setHits(null);
                setQuery('');
              }}
            >
              <Icon name="close" />
            </button>
          </>
        ) : null}
      </form>
      <Busy task={task} />
      {!doc || !sizes ? (
        <div className="busy">
          <span className="spinner" /> <span>Opening…</span>
        </div>
      ) : null}
      <div className="viewer-body">
        {thumbs && doc && sizes ? (
          <div className="viewer-thumbs">
            {sizes.map((_, i) => (
              <button key={i} className={page === i + 1 ? 'on' : ''} onClick={() => goTo(i + 1)}>
                <PageThumb doc={doc} page={i + 1} width={96} />
                {i + 1}
              </button>
            ))}
          </div>
        ) : null}
        <div className="viewer-pages" ref={setScroller}>
          {doc && sizes
            ? sizes.map((s, i) => (
                <PageView
                  key={i}
                  doc={doc}
                  n={i + 1}
                  size={s}
                  zoom={zoom}
                  hits={hitsByPage.get(i + 1) ?? []}
                  current={current}
                  root={scroller}
                  setRef={(el) => {
                    pageEls.current[i] = el;
                  }}
                />
              ))
            : null}
        </div>
      </div>
      <Panel title="Open with">
        {savedId ? (
          <div className="viewer-open">
            {openWith.map((t) => (
              <Button key={t.key} small kind="soft" icon={t.icon} onClick={() => openTool(t.key, [savedId])}>
                {t.label}
              </Button>
            ))}
          </div>
        ) : (
          <div className="pdf-row">
            <span className="muted pdf-grow">Save this PDF to Files to open it in other tools.</span>
            <Button small icon="save" onClick={() => void saveToFiles()}>
              Save to Files
            </Button>
          </div>
        )}
      </Panel>
    </div>
  );
}
