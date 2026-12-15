// Create a fillable PDF: draw text boxes, checkboxes and dropdowns on any PDF, then save it as a real form
// (AcroForm) that can be filled in DoItAll, Acrobat and other readers.
import { useEffect, useRef, useState } from 'react';
import { PDFDocument, pdfBlob, renderPages } from '../../lib/pdf';
import { baseName } from '../../lib/download';
import { go } from '../../lib/router';
import { Busy, Button, FilePicker, Icon, Note, Result, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import type { ToolProps } from '../types';
import './createform.css';

type Kind = 'text' | 'multiline' | 'check' | 'choice';
type Box = { id: number; page: number; kind: Kind; name: string; options: string; x: number; y: number; w: number; h: number };
type PageImg = { src: string; w: number; h: number };

const KINDS: { kind: Kind; label: string; icon: string }[] = [
  { kind: 'text', label: 'Text box', icon: 'text_fields' },
  { kind: 'multiline', label: 'Big text box', icon: 'notes' },
  { kind: 'check', label: 'Checkbox', icon: 'check_box' },
  { kind: 'choice', label: 'Dropdown', icon: 'arrow_drop_down_circle' },
];
const BASE: Record<Kind, string> = { text: 'Text', multiline: 'Notes', check: 'Check', choice: 'Choice' };

export default function CreateForm(_: ToolProps) {
  const initial = useInitialFiles();
  const task = useTask();
  const [file, setFile] = useState<PickedFile | null>(null);
  const [pages, setPages] = useState<PageImg[]>([]);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [kind, setKind] = useState<Kind>('text');
  const [sel, setSel] = useState<number | null>(null);
  type Draft = { page: number; x0: number; y0: number; x1: number; y1: number } | null;
  const [draft, setDraftState] = useState<Draft>(null);
  // Kept in a ref too: fast pointer events (down, move, up) can arrive before React has re-rendered with the new state.
  const draftRef = useRef<Draft>(null);
  const setDraft = (d: Draft) => {
    draftRef.current = d;
    setDraftState(d);
  };
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const nextId = useRef(1);
  const took = useRef(false);

  const open = (f: PickedFile) =>
    void task.run(async () => {
      setOut(null);
      const doc = await PDFDocument.load(new Uint8Array(await f.blob.arrayBuffer()), { ignoreEncryption: true });
      if (doc.isEncrypted) throw new Error('This PDF is locked with a password. Remove it first with Unlock PDF.');
      task.setLabel('Showing the pages…');
      const canvases = await renderPages(f.blob, { scale: 2, onPage: (d, t) => task.setProgress(d / t) });
      setPages(canvases.map((c) => ({ src: c.toDataURL('image/jpeg', 0.9), w: c.width, h: c.height })));
      setBoxes([]);
      setSel(null);
      setFile(f);
    }, 'Opening the PDF…');

  useEffect(() => {
    if (took.current || !initial?.length) return;
    took.current = true;
    open(initial[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  const frac = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  const uniqueName = (k: Kind, list: Box[]) => {
    let n = list.filter((b) => b.kind === k).length + 1;
    while (list.some((b) => b.name === `${BASE[k]} ${n}`)) n++;
    return `${BASE[k]} ${n}`;
  };

  const finish = (pi: number, pg: PageImg) => {
    const d = draftRef.current;
    if (!d) return;
    let { x0, y0, x1, y1 } = d;
    setDraft(null);
    let w = Math.abs(x1 - x0);
    let h = Math.abs(y1 - y0);
    // A plain click makes a default-sized box.
    if (w * pg.w < 14 && h * pg.h < 14) {
      w = kind === 'check' ? 0.03 : 0.24;
      h = kind === 'check' ? (0.03 * pg.w) / pg.h : kind === 'multiline' ? 0.1 : 0.03;
      x1 = x0 + w;
      y1 = y0 + h;
    }
    if (kind === 'check') {
      const side = Math.min(Math.max(w * pg.w, h * pg.h), 40);
      w = side / pg.w;
      h = side / pg.h;
    }
    const x = Math.min(x0, x1);
    const y = Math.min(y0, y1);
    const box: Box = {
      id: nextId.current++, page: pi, kind, name: '', options: kind === 'choice' ? 'Option 1, Option 2' : '',
      x: Math.min(x, 1 - w), y: Math.min(y, 1 - h), w, h,
    };
    setBoxes((list) => [...list, { ...box, name: uniqueName(kind, list) }]);
    setSel(box.id);
  };

  const patch = (id: number, p: Partial<Box>) => setBoxes((l) => l.map((b) => (b.id === id ? { ...b, ...p } : b)));
  const remove = (id: number) => {
    setBoxes((l) => l.filter((b) => b.id !== id));
    setSel(null);
  };
  const selected = boxes.find((b) => b.id === sel) ?? null;

  // Moving and resizing: pointer events on a field or one of its handles, tracked on the window so the drag keeps
  // going when the pointer leaves the page.
  type Mode = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
  const drag = useRef<{ id: number; mode: Mode; x: number; y: number; box: Box; w: number; h: number; pw: number; ph: number } | null>(null);
  const MIN_PX = 14;

  const startDrag = (e: React.PointerEvent, b: Box, mode: Mode) => {
    e.stopPropagation();
    e.preventDefault();
    const page = (e.currentTarget as HTMLElement).closest('.cf-page') as HTMLElement;
    const r = page.getBoundingClientRect();
    drag.current = { id: b.id, mode, x: e.clientX, y: e.clientY, box: { ...b }, w: r.width, h: r.height, pw: pages[b.page].w, ph: pages[b.page].h };
    setSel(b.id);
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = (e.clientX - d.x) / d.w;
      const dy = (e.clientY - d.y) / d.h;
      const minW = MIN_PX / d.w;
      const minH = MIN_PX / d.h;
      let { x, y, w, h } = d.box;
      if (d.mode === 'move') {
        x = Math.min(1 - w, Math.max(0, x + dx));
        y = Math.min(1 - h, Math.max(0, y + dy));
      } else {
        const right = x + w;
        const bottom = y + h;
        if (d.mode.includes('e')) w = Math.min(1 - x, Math.max(minW, w + dx));
        if (d.mode.includes('s')) h = Math.min(1 - y, Math.max(minH, h + dy));
        if (d.mode.includes('w')) {
          x = Math.min(right - minW, Math.max(0, x + dx));
          w = right - x;
        }
        if (d.mode.includes('n')) {
          y = Math.min(bottom - minH, Math.max(0, y + dy));
          h = bottom - y;
        }
      }
      setBoxes((l) => l.map((b) => (b.id === d.id ? { ...b, x, y, w, h } : b)));
    };
    const up = () => {
      drag.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);

  // Keyboard: Delete removes the selected field, arrows nudge it.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (sel == null) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        setBoxes((l) => l.filter((b) => b.id !== sel));
        setSel(null);
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const step = e.shiftKey ? 0.01 : 0.002;
        setBoxes((l) =>
          l.map((b) =>
            b.id !== sel
              ? b
              : {
                  ...b,
                  x: Math.min(1 - b.w, Math.max(0, b.x + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0))),
                  y: Math.min(1 - b.h, Math.max(0, b.y + (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0))),
                },
          ),
        );
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sel]);

  const save = () =>
    file &&
    void task.run(async () => {
      const names = new Set<string>();
      for (const b of boxes) {
        const n = b.name.trim();
        if (!n) throw new Error('Every field needs a name.');
        if (names.has(n)) throw new Error(`Two fields are named "${n}". Give each one its own name.`);
        names.add(n);
      }
      const doc = await PDFDocument.load(new Uint8Array(await file.blob.arrayBuffer()), { ignoreEncryption: true });
      const form = doc.getForm();
      const existing = new Set(form.getFields().map((f) => f.getName()));
      for (const n of names) if (existing.has(n)) throw new Error(`The PDF already has a field named "${n}". Rename the new one.`);
      const docPages = doc.getPages();
      for (const b of boxes) {
        const page = docPages[b.page];
        const crop = page.getCropBox();
        const rot = ((page.getRotation().angle % 360) + 360) % 360;
        // Shown-page fractions -> unrotated page fractions (a across, b down from the top).
        const corner = (u: number, v: number) =>
          rot === 90 ? { a: v, b: 1 - u } : rot === 180 ? { a: 1 - u, b: 1 - v } : rot === 270 ? { a: 1 - v, b: u } : { a: u, b: v };
        const p = corner(b.x, b.y);
        const q = corner(b.x + b.w, b.y + b.h);
        const aMin = Math.min(p.a, q.a);
        const aMax = Math.max(p.a, q.a);
        const bMin = Math.min(p.b, q.b);
        const bMax = Math.max(p.b, q.b);
        const rect = {
          x: crop.x + aMin * crop.width,
          y: crop.y + (1 - bMax) * crop.height,
          width: (aMax - aMin) * crop.width,
          height: (bMax - bMin) * crop.height,
        };
        const name = b.name.trim();
        const look = { ...rect, borderWidth: 1, borderColor: undefined, backgroundColor: undefined };
        if (b.kind === 'check') {
          form.createCheckBox(name).addToPage(page, look);
        } else if (b.kind === 'choice') {
          const dd = form.createDropdown(name);
          const opts = b.options.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
          dd.addOptions(opts.length ? opts : ['Option 1']);
          dd.addToPage(page, look);
        } else {
          const tf = form.createTextField(name);
          if (b.kind === 'multiline') tf.enableMultiline();
          tf.addToPage(page, { ...look, textColor: undefined });
          tf.setFontSize(b.kind === 'multiline' ? 11 : Math.max(8, Math.min(14, rect.height * 0.6)));
        }
      }
      doc.setProducer('DoItAll');
      setOut([{ name: `${baseName(file.name)} (fillable).pdf`, blob: pdfBlob(await doc.save()) }]);
    }, 'Building the form…');

  if (out)
    return (
      <div className="cf">
        <Result files={out} source="Create fillable PDF" title="Fillable PDF ready" />
        <div className="actions">
          <Button kind="ghost" icon="edit" onClick={() => setOut(null)}>
            Keep editing
          </Button>
          <Button icon="edit_note" onClick={() => go('/tool/fillForm')}>
            Fill it now
          </Button>
        </div>
      </div>
    );

  if (!file)
    return (
      <div className="cf">
        <FilePicker accept="application/pdf,.pdf" onPick={(f) => f[0] && open(f[0])} label="Choose a PDF" hint="Any PDF: you draw the fields on it" />
        <Busy task={task} />
      </div>
    );

  return (
    <div className="cf">
      <div className="cf-bar">
        <div className="cf-kinds" role="radiogroup" aria-label="Field type">
          {KINDS.map((k) => (
            <button key={k.kind} role="radio" aria-checked={kind === k.kind} className={`cf-kind${kind === k.kind ? ' on' : ''}`} onClick={() => setKind(k.kind)}>
              <Icon name={k.icon} />
              {k.label}
            </button>
          ))}
        </div>
        <div className="actions">
          <Button kind="ghost" small icon="folder_open" onClick={() => (setFile(null), setPages([]), setBoxes([]))}>
            Other PDF
          </Button>
          <Button small icon="save" onClick={save} disabled={task.busy || !boxes.length}>
            Save fillable PDF
          </Button>
        </div>
      </div>
      <Note icon="info">
        Pick a field type, then drag on the page to draw it (or click to drop one at the default size). Drag a field to move it, pull its handles to resize, and press the ✕ to remove it.
      </Note>
      <Busy task={task} />

      {/* Always the same height, so the page below does not jump when a field is selected or not. */}
      <div className="cf-panel">
        {selected ? (
          <>
          <label>
            Field name
            <input value={selected.name} onChange={(e) => patch(selected.id, { name: e.target.value })} />
          </label>
          {selected.kind === 'choice' ? (
            <label>
              Choices, separated by commas
              <input value={selected.options} onChange={(e) => patch(selected.id, { options: e.target.value })} />
            </label>
          ) : null}
          <Button kind="ghost" small icon="delete" onClick={() => remove(selected.id)}>
            Delete field
          </Button>
          </>
        ) : (
          <p className="muted cf-none">{boxes.length ? 'Click a field to rename it, or draw another.' : 'Draw your first field on the page below.'}</p>
        )}
      </div>

      <div className="cf-pages">
        {pages.map((pg, pi) => (
          <div
            key={pi}
            className="cf-page"
            style={{ aspectRatio: `${pg.w} / ${pg.h}` }}
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('.cf-box')) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              const p = frac(e);
              setSel(null);
              setDraft({ page: pi, x0: p.x, y0: p.y, x1: p.x, y1: p.y });
            }}
            onPointerMove={(e) => {
              const d = draftRef.current;
              if (d?.page !== pi) return;
              const p = frac(e);
              setDraft({ ...d, x1: p.x, y1: p.y });
            }}
            onPointerUp={() => draftRef.current?.page === pi && finish(pi, pg)}
            onPointerCancel={() => setDraft(null)}
          >
            <img src={pg.src} alt={`Page ${pi + 1}`} draggable={false} />
            {boxes
              .filter((b) => b.page === pi)
              .map((b) => (
                <div
                  key={b.id}
                  className={`cf-box cf-${b.kind}${sel === b.id ? ' on' : ''}`}
                  style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
                  title={`${b.name}: drag to move`}
                  role="group"
                  aria-label={`${b.name}, ${b.kind}`}
                  tabIndex={0}
                  onPointerDown={(e) => startDrag(e, b, 'move')}
                  onFocus={() => setSel(b.id)}
                >
                  <span>{b.name}</span>
                  {sel === b.id ? (
                    <>
                      {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const).map((m) => (
                        <i key={m} className={`cf-h cf-h-${m}`} onPointerDown={(e) => startDrag(e, b, m)} />
                      ))}
                      <button
                        type="button"
                        className="cf-x"
                        aria-label={`Remove ${b.name}`}
                        title="Remove"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          remove(b.id);
                        }}
                      >
                        <Icon name="close" />
                      </button>
                    </>
                  ) : null}
                </div>
              ))}
            {draft?.page === pi ? (
              <div
                className="cf-draft"
                style={{
                  left: `${Math.min(draft.x0, draft.x1) * 100}%`,
                  top: `${Math.min(draft.y0, draft.y1) * 100}%`,
                  width: `${Math.abs(draft.x1 - draft.x0) * 100}%`,
                  height: `${Math.abs(draft.y1 - draft.y0) * 100}%`,
                }}
              />
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
