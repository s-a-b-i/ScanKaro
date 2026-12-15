// Business card maker: pick a template or start blank, upload your own background (or a full card design) for each side,
// then add text boxes, pictures, QR codes and shapes. Everything can be dragged, resized, restyled and removed on the card.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, FilePicker, Icon, Panel, Result, Segmented, useTask, type PickedFile } from '../../lib/ui';
import { canvasToBlob, makeCanvas } from '../../lib/image';
import { PDFDocument, pdfBlob } from '../../lib/pdf';
import { StartAgain, openImage } from './common';
import { ACCENTS, EMPTY_DETAILS, FIELDS, FONTS, H, SAMPLE, TEMPLATES, W, build, newDesign, uid, type Design, type Details, type El, type Side, type Template } from './card/model';
import { drawSide, textHeight } from './card/render';
import './image.css';
import './card/cardmaker.css';

const STORE = 'doitall-card-v2';
type SideKey = 'front' | 'back';
type Tab = 'template' | 'details' | 'edit' | 'background';
type Mode = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

// ---------------------------------------------------------------- saving the design in this browser
function strip(d: Design) {
  const els = (s: Side) => ({ ...s, bg: { ...s.bg, img: null }, els: s.els.map((e) => ({ ...e, img: null })) });
  return { ...d, logo: null, front: els(d.front), back: els(d.back) };
}
const loadCanvas = (src: string) =>
  new Promise<HTMLCanvasElement | null>((res) => {
    const im = new Image();
    im.onload = () => {
      const [c, x] = makeCanvas(im.naturalWidth, im.naturalHeight);
      x.drawImage(im, 0, 0);
      res(c);
    };
    im.onerror = () => res(null);
    im.src = src;
  });
async function rehydrate(d: Design): Promise<Design> {
  const side = async (s: Side): Promise<Side> => ({
    ...s,
    bg: { ...s.bg, img: s.bg.imgData ? await loadCanvas(s.bg.imgData) : null },
    els: await Promise.all(s.els.map(async (e) => (e.imgData ? { ...e, img: await loadCanvas(e.imgData) } : e))),
  });
  return { ...d, logo: d.logoData ? await loadCanvas(d.logoData) : null, front: await side(d.front), back: await side(d.back) };
}
function readSaved(): Design | null {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return null;
    const d = JSON.parse(raw) as Design;
    return d.front && d.back ? { ...newDesign(), ...d, details: { ...EMPTY_DETAILS, ...d.details } } : null;
  } catch {
    return null;
  }
}

/** Opens a picked image; `data` is a compact copy that survives a reload. */
async function pickImage(f: PickedFile, max: number, keepAlpha: boolean) {
  const canvas = await openImage(f, max);
  const data = keepAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.88);
  return { canvas, data };
}

// ---------------------------------------------------------------- A4 sheet of 10 cards with crop marks
async function sheetPdf(front: Blob, back: Blob): Promise<Blob> {
  const pdf = await PDFDocument.create();
  const f = await pdf.embedPng(new Uint8Array(await front.arrayBuffer()));
  const b = await pdf.embedPng(new Uint8Array(await back.arrayBuffer()));
  const [pw, ph] = [595.28, 841.89];
  const cw = 252;
  const chh = 144;
  const cols = 2;
  const rows = 5;
  const x0 = (pw - cols * cw) / 2;
  const y0 = (ph - rows * chh) / 2;
  for (const [img, mirror] of [[f, false], [b, true]] as const) {
    const page = pdf.addPage([pw, ph]);
    for (let r = 0; r < rows; r++)
      for (let col = 0; col < cols; col++) {
        // Back page columns are swapped so they line up when printed on both sides.
        const cc = mirror ? cols - 1 - col : col;
        page.drawImage(img, { x: x0 + cc * cw, y: y0 + r * chh, width: cw, height: chh });
      }
    const mark = 14;
    const gapM = 4;
    const line = (x1: number, y1: number, x2: number, y2: number) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.5 });
    for (let col = 0; col <= cols; col++) {
      const x = x0 + col * cw;
      line(x, y0 - gapM, x, y0 - gapM - mark);
      line(x, y0 + rows * chh + gapM, x, y0 + rows * chh + gapM + mark);
    }
    for (let r = 0; r <= rows; r++) {
      const y = y0 + r * chh;
      line(x0 - gapM, y, x0 - gapM - mark, y);
      line(x0 + cols * cw + gapM, y, x0 + cols * cw + gapM + mark, y);
    }
  }
  return pdfBlob(await pdf.save());
}

export default function CardMaker({ tool }: ToolProps) {
  const [design, setDesign] = useState<Design>(() => readSaved() ?? newDesign());
  const [side, setSide] = useState<SideKey>('front');
  const [sel, setSel] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('template');
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const [fontsReady, setFontsReady] = useState(0);
  const task = useTask();
  const view = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; mode: Mode; x: number; y: number; orig: El; k: number } | null>(null);

  // Pictures come back from storage asynchronously.
  useEffect(() => {
    let live = true;
    void rehydrate(design).then((d) => live && setDesign(d));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORE, JSON.stringify(strip(design)));
      } catch {
        /* storage full: the design just isn't remembered */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [design]);

  useEffect(() => {
    let live = true;
    void Promise.all([400, 500, 600, 700, 800].map((w) => document.fonts.load(`${w} 40px ${design.font}`).catch(() => []))).then(() => live && setFontsReady((n) => n + 1));
    return () => {
      live = false;
    };
  }, [design.font]);

  const filled = Object.values(design.details).some((v) => v.trim());
  const shown: Details = filled ? design.details : SAMPLE;
  const cur = design[side];
  const selected = cur.els.find((e) => e.id === sel) ?? null;

  useEffect(() => {
    if (view.current) drawSide(view.current, cur, design, shown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, side, fontsReady, filled]);

  // ---- editing helpers
  const patchSide = (fn: (s: Side) => Side) => setDesign((d) => ({ ...d, [side]: fn(d[side]) }));
  const patchEl = (id: string, p: Partial<El>) => patchSide((s) => ({ ...s, els: s.els.map((e) => (e.id === id ? { ...e, ...p } : e)) }));
  const add = (e: El) => {
    patchSide((s) => ({ ...s, els: [...s.els, e] }));
    setSel(e.id);
    setTab('edit');
  };
  const remove = (id: string) => {
    patchSide((s) => ({ ...s, els: s.els.filter((e) => e.id !== id) }));
    setSel(null);
  };
  const dup = (id: string) => {
    const e = cur.els.find((x) => x.id === id);
    if (!e) return;
    add({ ...e, id: uid(), x: e.x + 30, y: e.y + 30 });
  };
  const order = (id: string, front: boolean) =>
    patchSide((s) => {
      const e = s.els.find((x) => x.id === id);
      return e ? { ...s, els: front ? [...s.els.filter((x) => x.id !== id), e] : [e, ...s.els.filter((x) => x.id !== id)] } : s;
    });

  const boxOf = (e: El): El => (e.type === 'text' && e.field !== 'contacts' ? { ...e, h: Math.max(textHeight(e, shown), e.size ?? 28) } : e);

  // ---- dragging and resizing on the card
  const start = (ev: React.PointerEvent, e: El, mode: Mode) => {
    ev.stopPropagation();
    ev.preventDefault();
    const r = stage.current!.getBoundingClientRect();
    drag.current = { id: e.id, mode, x: ev.clientX, y: ev.clientY, orig: { ...boxOf(e) }, k: W / r.width };
    setSel(e.id);
    setTab('edit');
  };
  useEffect(() => {
    const SNAP = 8;
    const edit = (id: string, p: Partial<El>) => setDesign((des) => ({ ...des, [side]: { ...des[side], els: des[side].els.map((e) => (e.id === id ? { ...e, ...p } : e)) } }));
    const move = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = (ev.clientX - d.x) * d.k;
      const dy = (ev.clientY - d.y) * d.k;
      const o = d.orig;
      let { x, y, w, h } = o;
      const g: { x?: number; y?: number } = {};
      if (d.mode === 'move') {
        x = o.x + dx;
        y = o.y + dy;
        // snap the centre and edges to the card's centre and edges
        for (const t of [0, W / 2, W]) {
          if (Math.abs(x + w / 2 - t) < SNAP) { x = t - w / 2; g.x = t; }
          else if (Math.abs(x - t) < SNAP) { x = t; g.x = t; }
          else if (Math.abs(x + w - t) < SNAP) { x = t - w; g.x = t; }
        }
        for (const t of [0, H / 2, H]) {
          if (Math.abs(y + h / 2 - t) < SNAP) { y = t - h / 2; g.y = t; }
          else if (Math.abs(y - t) < SNAP) { y = t; g.y = t; }
          else if (Math.abs(y + h - t) < SNAP) { y = t - h; g.y = t; }
        }
        setGuides(g);
        edit(d.id, { x, y });
        return;
      }
      if (o.type === 'text') {
        // Text boxes: the side handles set the width, the corner scales the letters.
        if (d.mode === 'se') edit(d.id, { size: Math.max(10, Math.round((o.size ?? 28) * Math.max(0.3, (o.h + dy) / o.h))) });
        else {
          const right = o.x + o.w;
          if (d.mode.includes('e')) w = Math.max(40, o.w + dx);
          if (d.mode.includes('w')) { x = Math.min(right - 40, o.x + dx); w = right - x; }
          edit(d.id, { x, w, ...(o.field === 'contacts' ? { h: o.h } : {}) });
        }
        return;
      }
      const right = o.x + o.w;
      const bottom = o.y + o.h;
      if (d.mode.includes('e')) w = Math.max(24, o.w + dx);
      if (d.mode.includes('s')) h = Math.max(24, o.h + dy);
      if (d.mode.includes('w')) { x = Math.min(right - 24, o.x + dx); w = right - x; }
      if (d.mode.includes('n')) { y = Math.min(bottom - 24, o.y + dy); h = bottom - y; }
      if (o.type === 'qr') {
        const s = Math.max(w, h);
        if (d.mode.includes('w')) x = right - s;
        if (d.mode.includes('n')) y = bottom - s;
        w = h = s;
      }
      edit(d.id, { x, y, w, h });
    };
    const up = () => {
      drag.current = null;
      setGuides({});
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [side]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!sel || (e.target as HTMLElement).closest('input, textarea, select')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        remove(sel);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        dup(sel);
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const s = e.shiftKey ? 10 : 1;
        const el = cur.els.find((x) => x.id === sel);
        if (el) patchEl(sel, { x: el.x + (e.key === 'ArrowRight' ? s : e.key === 'ArrowLeft' ? -s : 0), y: el.y + (e.key === 'ArrowDown' ? s : e.key === 'ArrowUp' ? -s : 0) });
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  // ---- actions
  const setDetail = (k: keyof Details) => (e: { target: { value: string } }) => setDesign((d) => ({ ...d, details: { ...d.details, [k]: e.target.value } }));
  const applyTemplate = (template: Template, accent = design.accent) => {
    const s = build(template, accent);
    setDesign((d) => ({ ...d, template, accent, front: s.front, back: s.back }));
    setSel(null);
  };
  const same = (a: El[], b: El[]) => JSON.stringify(a.map((e) => ({ ...e, id: 0 }))) === JSON.stringify(b.map((e) => ({ ...e, id: 0 })));
  const setAccent = (accent: string) => {
    // Recolour by rebuilding the template, unless the layout has been changed by hand.
    const pristine = design.template !== 'blank' && same(strip(design).front.els, build(design.template, design.accent).front.els) && same(strip(design).back.els, build(design.template, design.accent).back.els);
    if (pristine) applyTemplate(design.template, accent);
    else setDesign((d) => ({ ...d, accent }));
  };

  const addText = () => add({ id: uid(), type: 'text', text: 'Your text', x: 120, y: 240, w: 500, h: 50, size: 40, weight: 700, color: '#111827', align: 'left' });
  const addShape = () => add({ id: uid(), type: 'shape', shape: 'rect', x: 120, y: 240, w: 300, h: 120, fill: design.accent, radius: 0 });
  const addQr = () => add({ id: uid(), type: 'qr', x: W - 260, y: 300, w: 210, h: 210, qrMode: design.details.website.trim() ? 'website' : 'text', qrText: 'https://example.com', qrColor: '#111827', qrBg: '#ffffff' });
  const addImage = (f: PickedFile) =>
    void task.run(async () => {
      const { canvas, data } = await pickImage(f, 1200, true);
      const k = Math.min(1, 320 / Math.max(canvas.width, canvas.height));
      add({ id: uid(), type: 'image', img: canvas, imgData: data, x: 120, y: 160, w: Math.round(canvas.width * k), h: Math.round(canvas.height * k), fit: 'contain' });
    }, 'Opening…');

  const make = () =>
    task.run(async () => {
      await document.fonts.ready;
      const [fc] = makeCanvas(W, H);
      const [bc] = makeCanvas(W, H);
      drawSide(fc, design.front, design, shown);
      drawSide(bc, design.back, design, shown);
      const front = await canvasToBlob(fc, 'image/png');
      const back = await canvasToBlob(bc, 'image/png');
      const one = await PDFDocument.create();
      for (const blob of [front, back]) {
        const img = await one.embedPng(new Uint8Array(await blob.arrayBuffer()));
        one.addPage([252, 144]).drawImage(img, { x: 0, y: 0, width: 252, height: 144 });
      }
      const base = (design.details.name || 'Business card').replace(/[\\/:*?"<>|]/g, '').trim() || 'Business card';
      setOut([
        { name: `${base} card front.png`, blob: front },
        { name: `${base} card back.png`, blob: back },
        { name: `${base} card.pdf`, blob: pdfBlob(await one.save()) },
        { name: `${base} cards A4 sheet.pdf`, blob: await sheetPdf(front, back) },
      ]);
    }, 'Making your cards…');

  // template thumbnails (drawn with sample text in the chosen colour and font)
  const thumbs = useMemo(() => {
    void fontsReady;
    return TEMPLATES.map((t) => {
      const s = build(t.value, design.accent);
      const c = document.createElement('canvas');
      drawSide(c, s.front, { ...design, front: s.front }, SAMPLE);
      return { ...t, src: c.toDataURL('image/jpeg', 0.7) };
    });
  }, [design.accent, design.font, fontsReady, design.logo]); // eslint-disable-line react-hooks/exhaustive-deps

  if (out)
    return (
      <div className="ik-stack">
        <Result files={out} source={tool.label} />
        <StartAgain onClick={() => setOut(null)} />
      </div>
    );

  // ---------------------------------------------------------------- the card with its editable boxes
  const handlesFor = (e: El): Mode[] => (e.type === 'text' ? ['e', 'w', 'se'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']);
  const pct = (v: number, total: number) => `${(v / total) * 100}%`;

  const cardView = (
    <div className="ik-stack cm-preview">
      <div className="cm-stage" ref={stage} onPointerDown={() => setSel(null)}>
        <canvas ref={view} />
        {guides.x != null ? <i className="cm-guide v" style={{ left: pct(guides.x, W) }} /> : null}
        {guides.y != null ? <i className="cm-guide h" style={{ top: pct(guides.y, H) }} /> : null}
        {cur.els.map((raw) => {
          const e = boxOf(raw);
          const on = e.id === sel;
          const empty = e.type === 'text' && !!e.field && e.field !== 'contacts' && !shown[e.field].trim();
          return (
            <div
              key={e.id}
              className={`cm-el cm-${e.type}${on ? ' on' : ''}${empty ? ' empty' : ''}`}
              style={{ left: pct(e.x, W), top: pct(e.y, H), width: pct(e.w, W), height: pct(e.h, H) }}
              title={e.type === 'text' ? 'Drag to move. Double-click to edit the text.' : 'Drag to move'}
              onPointerDown={(ev) => start(ev, e, 'move')}
              onDoubleClick={() => {
                setSel(e.id);
                setTab('edit');
                setTimeout(() => document.getElementById('cm-text')?.focus(), 30);
              }}
            >
              {on ? (
                <>
                  {handlesFor(e).map((m) => (
                    <b key={m} className={`cm-h cm-h-${m}`} onPointerDown={(ev) => start(ev, e, m)} />
                  ))}
                  <button
                    type="button"
                    className="cm-x"
                    aria-label="Remove"
                    title="Remove"
                    onPointerDown={(ev) => ev.stopPropagation()}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      remove(e.id);
                    }}
                  >
                    <Icon name="close" />
                  </button>
                </>
              ) : null}
            </div>
          );
        })}
      </div>
      <Segmented
        value={side}
        onChange={(v) => {
          setSide(v);
          setSel(null);
        }}
        options={[
          { value: 'front', label: 'Front' },
          { value: 'back', label: 'Back' },
        ]}
      />
      <p className="muted ik-small">3.5 × 2 in, printed at 300 dpi. Drag a box to move it, pull its handles to resize, ✕ removes it. A green line shows when it is centred.</p>
    </div>
  );

  // ---------------------------------------------------------------- panels
  const colorRow = (value: string, onPick: (c: string) => void, extra: string[] = []) => (
    <div className="ik-swatches">
      {[...ACCENTS, ...extra].map((a) => (
        <button key={a} type="button" className={`ik-swatch${value === a ? ' on' : ''}`} style={{ background: a }} onClick={() => onPick(a)} aria-label={a} />
      ))}
      <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onPick(e.target.value)} aria-label="Pick a colour" />
    </div>
  );

  const templatePanel = (
    <Panel title="Template">
      <div className="cm-thumbs">
        {thumbs.map((t) => (
          <button key={t.value} type="button" className={`cm-thumb${design.template === t.value ? ' on' : ''}`} onClick={() => applyTemplate(t.value)}>
            <img src={t.src} alt="" />
            <span>{t.label}</span>
          </button>
        ))}
      </div>
      <p className="muted ik-small">A template replaces the layout of both sides. Then change anything you like.</p>
      <Field label="Accent colour">{colorRow(design.accent, setAccent)}</Field>
      <Field label="Font">
        <select value={design.font} onChange={(e) => setDesign((d) => ({ ...d, font: e.target.value }))}>
          {FONTS.map((f) => (
            <option key={f.label} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Logo">
        {design.logo ? (
          <div className="ik-row">
            <span className="ik-logo-thumb">
              <img src={design.logo.toDataURL()} alt="Logo" />
            </span>
            <Button small kind="ghost" icon="delete" onClick={() => setDesign((d) => ({ ...d, logo: null, logoData: undefined }))}>
              Remove
            </Button>
          </div>
        ) : (
          <FilePicker
            compact
            accept="image/*"
            label="Add a logo"
            onPick={(f) =>
              void task.run(async () => {
                const r = await pickImage(f[0], 600, true);
                setDesign((d) => ({ ...d, logo: r.canvas, logoData: r.data }));
              }, 'Opening…')
            }
          />
        )}
        <p className="muted ik-small">The logo shows where the template has a logo spot. For any other picture use Add a picture on the Edit tab.</p>
      </Field>
    </Panel>
  );

  const detailsPanel = (
    <Panel title="Details">
      <p className="muted ik-small">These fill the text boxes that are linked to them (name, title, contact lines). Add your own text boxes on the Edit tab.</p>
      {FIELDS.map((f) => (
        <Field key={f.key} label={f.label}>
          <input type={f.type ?? 'text'} value={design.details[f.key]} onChange={setDetail(f.key)} placeholder={f.placeholder} />
        </Field>
      ))}
      <Button kind="ghost" icon="restart_alt" onClick={() => setDesign((d) => ({ ...d, details: { ...EMPTY_DETAILS } }))}>
        Clear details
      </Button>
    </Panel>
  );

  const bg = cur.bg;
  const setBg = (p: Partial<typeof bg>) => patchSide((s) => ({ ...s, bg: { ...s.bg, ...p } }));
  const backgroundPanel = (
    <Panel title={`Background: ${side}`}>
      <Field label="Colour">{colorRow(bg.color, (c) => setBg({ color: c }), ['#ffffff', '#f3f4f6'])}</Field>
      <Field label="Picture (a photo, a pattern, or your whole card design)">
        {bg.img ? (
          <div className="ik-stack">
            <div className="ik-row">
              <span className="ik-logo-thumb">
                <img src={bg.imgData ?? bg.img.toDataURL('image/jpeg', 0.5)} alt="" />
              </span>
              <Button small kind="ghost" icon="delete" onClick={() => setBg({ img: null, imgData: undefined })}>
                Remove picture
              </Button>
            </div>
            <Segmented
              value={bg.fit}
              onChange={(v) => setBg({ fit: v })}
              options={[
                { value: 'cover', label: 'Fill the card' },
                { value: 'contain', label: 'Fit inside' },
              ]}
            />
            <label className="cm-range">
              Darken for readable text
              <input type="range" min={0} max={0.8} step={0.05} value={bg.dim} onChange={(e) => setBg({ dim: Number(e.target.value) })} />
            </label>
          </div>
        ) : (
          <FilePicker
            compact
            accept="image/*"
            label={`Upload a ${side} background`}
            onPick={(f) =>
              void task.run(async () => {
                const r = await pickImage(f[0], 1800, false);
                setBg({ img: r.canvas, imgData: r.data, fit: 'cover' });
              }, 'Opening…')
            }
          />
        )}
      </Field>
      <p className="muted ik-small">
        Upload a finished card design here, then put text boxes, a QR code or a logo on top of it from the Edit tab. The {side === 'front' ? 'back' : 'front'} has its own background.
      </p>
    </Panel>
  );

  const slider = (label: string, value: number, min: number, max: number, onChange: (n: number) => void, step = 1) => (
    <label className="cm-range">
      {label}
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );

  const selectedPanel = selected ? (
    <Panel title={selected.type === 'text' ? 'Text' : selected.type === 'qr' ? 'QR code' : selected.type === 'image' ? 'Picture' : 'Shape'}>
      {selected.type === 'text' ? (
        <>
          {selected.field ? (
            <div className="cm-linked">
              <Icon name="link" />
              <span>
                Linked to <b>{selected.field === 'contacts' ? 'phone, email, website and address' : selected.field}</b> in Details.
              </span>
              {selected.field !== 'contacts' ? (
                <Button small kind="ghost" onClick={() => patchEl(selected.id, { field: undefined, text: shown[selected.field as keyof Details] })}>
                  Type my own
                </Button>
              ) : null}
            </div>
          ) : (
            <Field label="Text">
              <textarea id="cm-text" rows={3} value={selected.text ?? ''} onChange={(e) => patchEl(selected.id, { text: e.target.value })} />
            </Field>
          )}
          <div className="ik-grid2">
            <Field label="Font">
              <select value={selected.font ?? ''} onChange={(e) => patchEl(selected.id, { font: e.target.value })}>
                <option value="">Card font</option>
                {FONTS.map((f) => (
                  <option key={f.label} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Weight">
              <select value={selected.weight ?? 400} onChange={(e) => patchEl(selected.id, { weight: Number(e.target.value) })}>
                <option value={400}>Regular</option>
                <option value={500}>Medium</option>
                <option value={700}>Bold</option>
                <option value={800}>Extra bold</option>
              </select>
            </Field>
          </div>
          {slider('Size', selected.size ?? 28, 12, 160, (n) => patchEl(selected.id, { size: n }))}
          <Segmented
            value={selected.align ?? 'left'}
            onChange={(v) => patchEl(selected.id, { align: v })}
            options={[
              { value: 'left', label: 'Left' },
              { value: 'center', label: 'Centre' },
              { value: 'right', label: 'Right' },
            ]}
          />
          <Field label="Colour">{colorRow(selected.color ?? '#111827', (c) => patchEl(selected.id, { color: c }), ['#ffffff'])}</Field>
          {selected.field === 'contacts' ? (
            <div className="ik-row">
              <Button small kind={selected.bullet ? 'primary' : 'ghost'} onClick={() => patchEl(selected.id, { bullet: !selected.bullet })}>
                Dots
              </Button>
              <Button small kind={selected.join ? 'primary' : 'ghost'} onClick={() => patchEl(selected.id, { join: !selected.join })}>
                Two per line
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
      {selected.type === 'qr' ? (
        <>
          <Field label="What the QR code opens">
            <Segmented
              value={selected.qrMode ?? 'website'}
              onChange={(v) => patchEl(selected.id, { qrMode: v })}
              options={[
                { value: 'website', label: 'My website' },
                { value: 'vcard', label: 'Contact card' },
                { value: 'text', label: 'Any link' },
              ]}
            />
          </Field>
          {selected.qrMode === 'text' ? (
            <Field label="Link or text">
              <input value={selected.qrText ?? ''} onChange={(e) => patchEl(selected.id, { qrText: e.target.value })} placeholder="https://" />
            </Field>
          ) : (
            <p className="muted ik-small">{selected.qrMode === 'vcard' ? 'Scanning saves your details as a contact (from the Details tab).' : 'Uses the website from the Details tab.'}</p>
          )}
          <Field label="QR colour">{colorRow(selected.qrColor ?? '#111827', (c) => patchEl(selected.id, { qrColor: c }), ['#ffffff'])}</Field>
          <Segmented
            value={selected.qrBg ? 'solid' : 'clear'}
            onChange={(v) => patchEl(selected.id, { qrBg: v === 'solid' ? '#ffffff' : '' })}
            options={[
              { value: 'solid', label: 'White backing' },
              { value: 'clear', label: 'No backing' },
            ]}
          />
        </>
      ) : null}
      {selected.type === 'image' ? (
        <>
          <Segmented
            value={selected.fit ?? 'contain'}
            onChange={(v) => patchEl(selected.id, { fit: v })}
            options={[
              { value: 'contain', label: 'Fit' },
              { value: 'cover', label: 'Fill' },
            ]}
          />
          <div className="ik-row">
            <Button small kind={selected.round ? 'primary' : 'ghost'} onClick={() => patchEl(selected.id, { round: !selected.round })}>
              Round
            </Button>
          </div>
          {selected.isLogo ? <p className="muted ik-small">This is the logo spot. Add your logo on the Template tab.</p> : null}
        </>
      ) : null}
      {selected.type === 'shape' ? (
        <>
          <Segmented
            value={selected.shape ?? 'rect'}
            onChange={(v) => patchEl(selected.id, { shape: v })}
            options={[
              { value: 'rect', label: 'Rectangle' },
              { value: 'ellipse', label: 'Circle' },
            ]}
          />
          <Field label="Colour">{colorRow(selected.fill ?? design.accent, (c) => patchEl(selected.id, { fill: c }), ['#ffffff'])}</Field>
          {selected.shape !== 'ellipse' ? slider('Rounded corners', selected.radius ?? 0, 0, 120, (n) => patchEl(selected.id, { radius: n })) : null}
        </>
      ) : null}
      {slider('Opacity', Math.round((selected.opacity ?? 1) * 100), 10, 100, (n) => patchEl(selected.id, { opacity: n / 100 }))}
      <div className="ik-row">
        <Button small kind="ghost" icon="content_copy" onClick={() => dup(selected.id)}>
          Duplicate
        </Button>
        <Button small kind="ghost" icon="flip_to_front" onClick={() => order(selected.id, true)}>
          Front
        </Button>
        <Button small kind="ghost" icon="flip_to_back" onClick={() => order(selected.id, false)}>
          Back
        </Button>
        <Button small kind="ghost" icon="delete" onClick={() => remove(selected.id)}>
          Delete
        </Button>
      </div>
    </Panel>
  ) : (
    <p className="muted ik-small">Click anything on the card to edit it, or add something new.</p>
  );

  const editPanel = (
    <>
      <Panel title={`Add to the ${side}`}>
        <div className="cm-adds">
          <Button kind="ghost" icon="title" onClick={addText}>
            Text box
          </Button>
          <Button kind="ghost" icon="qr_code_2" onClick={addQr}>
            QR code
          </Button>
          <Button kind="ghost" icon="rectangle" onClick={addShape}>
            Shape
          </Button>
          <FilePicker compact accept="image/*" label="Add a picture" onPick={(f) => addImage(f[0])} />
        </div>
      </Panel>
      {selectedPanel}
    </>
  );

  return (
    <div className="ik-card-layout">
      {cardView}
      <div className="ik-stack">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'template', label: 'Template' },
            { value: 'details', label: 'Details' },
            { value: 'edit', label: 'Edit' },
            { value: 'background', label: 'Background' },
          ]}
        />
        {tab === 'template' ? templatePanel : tab === 'details' ? detailsPanel : tab === 'edit' ? editPanel : backgroundPanel}
        <Busy task={task} />
        <div className="ik-row">
          <Button icon="download" disabled={task.busy} onClick={() => void make()}>
            Make card files
          </Button>
          <Button
            kind="ghost"
            icon="restart_alt"
            onClick={() => {
              setDesign(newDesign());
              setSel(null);
            }}
          >
            Start over
          </Button>
        </div>
        <p className="muted ik-small">
          <Icon name="info" /> You get PNG front and back, a card PDF, and an A4 sheet of 10 cards with crop marks.
        </p>
      </div>
    </div>
  );
}
