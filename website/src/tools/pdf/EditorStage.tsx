// One page with its items on top. Handles placing, selecting, moving and resizing with pointer
// events (mouse, pen and touch). See editor.ts for the coordinate model.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../lib/ui';
import type { PdfJsDoc } from './common';
import { HIGHLIGHT_OPACITY, LINE, TEXT_FONT, inv, measureText, norm, pageH, pageW, uid, type EdPage, type Item } from './editor';
import './editor.css';

export type EdTool = 'select' | 'text' | 'ink' | 'highlight' | 'cover';
export type StageBg = { kind: 'pdf'; doc: PdfJsDoc } | { kind: 'image'; url: string } | { kind: 'blank' };
export type ToolStyle = { color: string; size: number; width: number; highlight: string; cover: string };

type Drag =
  | { mode: 'move'; id: string; x: number; y: number; cx: number; cy: number }
  | { mode: 'resize'; id: string; x: number; y: number; it: Item }
  | { mode: 'ink'; pts: [number, number][] }
  | { mode: 'rect'; kind: 'highlight' | 'cover'; x: number; y: number; x2: number; y2: number };

export function EditorStage({
  page,
  bg,
  items,
  tool,
  style,
  selected,
  onSelect,
  onBegin,
  onUpdate,
  onCreate,
  onDelete,
  onEditText,
  maxScale = 1.8,
}: {
  page: EdPage;
  bg: StageBg;
  items: Item[];
  tool: EdTool;
  style: ToolStyle;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onBegin: () => void;
  onUpdate: (id: string, patch: Partial<Item>) => void;
  onCreate: (it: Item) => void;
  onDelete: (id: string) => void;
  onEditText?: (id: string) => void;
  maxScale?: number;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [avail, setAvail] = useState(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [rendering, setRendering] = useState(false);
  const begun = useRef(false);
  const pdfDoc = bg.kind === 'pdf' ? bg.doc : null;

  const R = norm(page.rotation);
  const W0 = pageW(page);
  const H0 = pageH(page);
  const dispW = R % 180 ? H0 : W0;
  const dispH = R % 180 ? W0 : H0;
  const s = avail ? Math.min(avail / dispW, maxScale) : 0;

  useLayoutEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => setAvail(el.clientWidth));
    ro.observe(el);
    setAvail(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // Render the page (pdf) behind the items.
  useEffect(() => {
    if (!s || !pdfDoc || page.src == null) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null;
    setRendering(true);
    void (async () => {
      try {
        const p = await pdfDoc.getPage(page.src!);
        if (cancelled) return;
        const dpr = Math.min(2.5, window.devicePixelRatio || 1);
        const vp = p.getViewport({ scale: s * dpr, rotation: R });
        const off = document.createElement('canvas');
        off.width = Math.ceil(vp.width);
        off.height = Math.ceil(vp.height);
        const ctx = off.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, off.width, off.height);
        task = p.render({ canvasContext: ctx, viewport: vp, canvas: off });
        await task.promise;
        if (cancelled || !canvas.current) return;
        const c = canvas.current;
        c.width = off.width;
        c.height = off.height;
        c.getContext('2d')!.drawImage(off, 0, 0);
      } catch {
        // cancelled or failed render: the page stays white
      } finally {
        if (!cancelled) setRendering(false);
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdfDoc, page.src, R, s]);

  /** Display px (inside the stage) -> page unrotated frame, points. */
  const toPage = (dx: number, dy: number): [number, number] => {
    const v = inv(R, [dx - (dispW * s) / 2, dy - (dispH * s) / 2]);
    return [(v[0] + (W0 * s) / 2) / s, (v[1] + (H0 * s) / 2) / s];
  };
  const local = (e: React.PointerEvent): [number, number] => {
    const r = stage.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const setD = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-del]')) return;
    const [x, y] = local(e);
    const handle = target.closest<HTMLElement>('[data-handle]');
    const el = target.closest<HTMLElement>('[data-item]');
    const hit = el ? items.find((i) => i.id === el.dataset.item) : undefined;
    if (handle && hit) {
      e.preventDefault();
      stage.current!.setPointerCapture(e.pointerId);
      begun.current = false;
      setD({ mode: 'resize', id: hit.id, x, y, it: hit });
      return;
    }
    if (hit && (tool === 'select' || (tool === 'text' && hit.kind === 'text'))) {
      e.preventDefault();
      stage.current!.setPointerCapture(e.pointerId);
      onSelect(hit.id);
      begun.current = false;
      setD({ mode: 'move', id: hit.id, x, y, cx: hit.cx, cy: hit.cy });
      return;
    }
    if (tool === 'select') {
      onSelect(null);
      return;
    }
    e.preventDefault();
    stage.current!.setPointerCapture(e.pointerId);
    if (tool === 'text') {
      const size = style.size;
      const text = 'Text';
      const m = measureText(text, size);
      const [px, py] = toPage(x, y - size * s * 0.6);
      const off = inv(R, [m.w / 2, m.h / 2]);
      const it: Item = { id: uid(), page: page.id, kind: 'text', text, size, color: style.color, cx: px + off[0], cy: py + off[1], w: m.w, h: m.h, angle: R };
      onBegin();
      onCreate(it);
      onSelect(it.id);
      onEditText?.(it.id);
      return;
    }
    if (tool === 'ink') setD({ mode: 'ink', pts: [[x, y]] });
    else setD({ mode: 'rect', kind: tool, x, y, x2: x, y2: y });
  };

  const move = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const [x, y] = local(e);
    if ((d.mode === 'move' || d.mode === 'resize') && !begun.current) {
      begun.current = true;
      onBegin();
    }
    if (d.mode === 'move') {
      const v = inv(R, [x - d.x, y - d.y]);
      onUpdate(d.id, { cx: d.cx + v[0] / s, cy: d.cy + v[1] / s });
    } else if (d.mode === 'resize') {
      const it = d.it;
      const [lx, ly] = inv(R - it.angle, [(x - d.x) / s, (y - d.y) / s]);
      let w = Math.max(8, it.w + lx);
      let h = Math.max(6, it.h + ly);
      const patch: Partial<Item> = {};
      if (it.kind === 'text') {
        const k = Math.max(0.2, Math.max(w / it.w, h / it.h));
        const size = Math.max(4, Math.min(300, Math.round((it.size ?? 16) * k * 2) / 2));
        const m = measureText(it.text ?? '', size);
        w = m.w;
        h = m.h;
        patch.size = size;
      } else if (it.kind === 'image') {
        const k = Math.max(w / it.w, h / it.h);
        w = Math.max(8, it.w * k);
        h = Math.max(6, it.h * k);
      }
      const shift = inv(it.angle, [(w - it.w) / 2, (h - it.h) / 2]);
      onUpdate(it.id, { ...patch, w, h, cx: it.cx + shift[0], cy: it.cy + shift[1] });
    } else if (d.mode === 'ink') {
      const last = d.pts[d.pts.length - 1];
      if (Math.hypot(x - last[0], y - last[1]) < 1.5) return;
      setD({ ...d, pts: [...d.pts, [x, y]] });
    } else if (d.mode === 'rect') {
      setD({ ...d, x2: x, y2: y });
    }
  };

  const up = () => {
    const d = dragRef.current;
    setD(null);
    if (!d) return;
    if (d.mode === 'ink') {
      const pad = (style.width * s) / 2 + 1;
      const xs = d.pts.map((p) => p[0]);
      const ys = d.pts.map((p) => p[1]);
      const x0 = Math.min(...xs) - pad;
      const y0 = Math.min(...ys) - pad;
      const bw = Math.max(...xs) + pad - x0;
      const bh = Math.max(...ys) + pad - y0;
      const [cx, cy] = toPage(x0 + bw / 2, y0 + bh / 2);
      onBegin();
      onCreate({
        id: uid(),
        page: page.id,
        kind: 'ink',
        cx,
        cy,
        w: bw / s,
        h: bh / s,
        angle: R,
        color: style.color,
        width: style.width,
        points: d.pts.map(([x, y]) => [(x - x0) / bw, (y - y0) / bh]),
      });
    } else if (d.mode === 'rect') {
      let x0 = Math.min(d.x, d.x2);
      let y0 = Math.min(d.y, d.y2);
      let bw = Math.abs(d.x2 - d.x);
      let bh = Math.abs(d.y2 - d.y);
      if (bw < 6 && bh < 6) {
        // a tap: make a sensible default box
        bw = 140 * s;
        bh = (d.kind === 'highlight' ? 18 : 28) * s;
        x0 = d.x - bw / 2;
        y0 = d.y - bh / 2;
      }
      const [cx, cy] = toPage(x0 + bw / 2, y0 + bh / 2);
      const it: Item = {
        id: uid(),
        page: page.id,
        kind: d.kind,
        cx,
        cy,
        w: Math.max(4, bw / s),
        h: Math.max(4, bh / s),
        angle: R,
        color: d.kind === 'cover' ? style.cover : style.highlight,
      };
      onBegin();
      onCreate(it);
      onSelect(it.id);
    }
  };

  const drawing = tool !== 'select';
  return (
    <div ref={wrap} className="ed-stage-wrap">
      {s ? (
        <div
          ref={stage}
          className={`ed-stage${drawing ? ' drawing' : ''} tool-${tool}`}
          style={{ width: dispW * s, height: dispH * s }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        >
          {bg.kind === 'pdf' ? <canvas ref={canvas} className="ed-canvas" /> : null}
          {bg.kind === 'image' ? <img className="ed-canvas" src={bg.url} alt="" draggable={false} /> : null}
          {rendering ? <span className="spinner ed-spin" /> : null}
          <div
            className="ed-overlay"
            style={{ width: W0 * s, height: H0 * s, transform: `translate(-50%, -50%) rotate(${R}deg)` }}
          >
            {items.map((it) => (
              <ItemView
                key={it.id}
                it={it}
                s={s}
                on={it.id === selected}
                onDelete={() => onDelete(it.id)}
                onDouble={() => it.kind === 'text' && onEditText?.(it.id)}
              />
            ))}
          </div>
          {drag?.mode === 'ink' ? (
            <svg className="ed-live" width={dispW * s} height={dispH * s}>
              <polyline
                points={drag.pts.map((p) => p.join(',')).join(' ')}
                fill="none"
                stroke={style.color}
                strokeWidth={style.width * s}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : null}
          {drag?.mode === 'rect' ? (
            <div
              className={`ed-live-rect ${drag.kind}`}
              style={{
                left: Math.min(drag.x, drag.x2),
                top: Math.min(drag.y, drag.y2),
                width: Math.abs(drag.x2 - drag.x),
                height: Math.abs(drag.y2 - drag.y),
                background: drag.kind === 'cover' ? style.cover : style.highlight,
                opacity: drag.kind === 'highlight' ? HIGHLIGHT_OPACITY : 1,
              }}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ItemView({ it, s, on, onDelete, onDouble }: { it: Item; s: number; on: boolean; onDelete: () => void; onDouble: () => void }) {
  const box: React.CSSProperties = {
    left: (it.cx - it.w / 2) * s,
    top: (it.cy - it.h / 2) * s,
    width: it.w * s,
    height: it.h * s,
    transform: it.angle ? `rotate(${-it.angle}deg)` : undefined,
  };
  let body: React.ReactNode = null;
  if (it.kind === 'text')
    body = (
      <div className="ed-text" style={{ font: `${(it.size ?? 16) * s}px/${LINE} ${TEXT_FONT}`, color: it.color }}>
        {it.text}
      </div>
    );
  else if (it.kind === 'image') body = <img src={it.src} alt="" draggable={false} />;
  else if (it.kind === 'ink')
    body = (
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" width="100%" height="100%">
        <polyline
          points={(it.points ?? []).map((p) => p.join(',')).join(' ')}
          fill="none"
          stroke={it.color}
          strokeWidth={(it.width ?? 2) * s}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  else
    body = (
      <div
        className="ed-fill"
        style={{
          background: it.color,
          opacity: it.kind === 'highlight' ? HIGHLIGHT_OPACITY : 1,
          mixBlendMode: it.kind === 'highlight' ? 'multiply' : undefined,
        }}
      />
    );
  return (
    <div className={`ed-item kind-${it.kind}${on ? ' on' : ''}`} style={box} data-item={it.id} onDoubleClick={onDouble}>
      {body}
      {on ? (
        <>
          <span className="ed-handle" data-handle="1" title="Drag to resize">
            <Icon name="open_in_full" />
          </span>
          <button
            type="button"
            className="ed-del"
            data-del="1"
            aria-label="Delete"
            title="Delete"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
          >
            <Icon name="close" />
          </button>
        </>
      ) : null}
    </div>
  );
}

/** Place an image (signature or picture) in the middle of a page, upright for its current rotation. */
export function centredImage(page: EdPage, src: string, natW: number, natH: number, frac = 0.3): Item {
  const R = norm(page.rotation);
  const dispW = R % 180 ? pageH(page) : pageW(page);
  const w = dispW * frac;
  const h = (w * natH) / natW;
  return { id: uid(), page: page.id, kind: 'image', src, cx: pageW(page) / 2, cy: pageH(page) / 2, w, h, angle: R };
}

