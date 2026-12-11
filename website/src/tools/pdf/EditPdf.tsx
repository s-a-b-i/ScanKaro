import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument } from '@cantoo/pdf-lib';
import type { ToolProps } from '../types';
import { Busy, Button, Icon, Modal, Range, Result, toast, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { FileBar, PageThumb, PdfInput, clearInitialFiles, saveLib, usePdfDoc, type LoadedPdf, type PdfJsDoc } from './common';
import { imageToDataUrl, measureText, norm, pageH, pageW, saveEdits, uid, inv, type EdPage, type Item } from './editor';
import { EditorStage, centredImage, type EdTool, type ToolStyle } from './EditorStage';
import { SignatureModal, SignatureShelf, type Signature } from './SignaturePad';
import './editor.css';

type EdState = { pages: EdPage[]; items: Item[] };

const INK_COLORS = ['#111111', '#e11d48', '#2563eb', '#16a34a', '#f59e0b', '#ffffff'];
const HL_COLORS = ['#ffeb3b', '#86efac', '#7dd3fc', '#f9a8d4', '#fdba74'];
const COVER_COLORS = ['#ffffff', '#000000', '#f1f5f9'];

export default function EditPdf(_: ToolProps) {
  const [file, setFile] = useState<LoadedPdf | null>(null);
  const [result, setResult] = useState<PickedFile | null>(null);
  const [editing, setEditing] = useState<EdState | null>(null);
  const [key, setKey] = useState(0);

  const reset = () => {
    clearInitialFiles();
    setFile(null);
    setResult(null);
    setEditing(null);
    setKey((k) => k + 1);
  };

  if (!file)
    return (
      <div className="pdf-stack">
        <PdfInput key={key} onReady={setFile} hint="Drop a PDF here, or start from a blank page" />
        <div className="pdf-again">
          <Button
            kind="ghost"
            icon="note_add"
            onClick={async () => {
              const d = await PDFDocument.create();
              d.addPage([595.28, 841.89]);
              setFile({ name: 'New document.pdf', blob: await saveLib(d), pages: 1 });
            }}
          >
            Start with a blank page
          </Button>
        </div>
      </div>
    );

  if (result)
    return (
      <div className="pdf-stack">
        <Result files={[result]} source="Edit PDF" />
        <div className="pdf-again pdf-row" style={{ justifyContent: 'center' }}>
          <Button kind="ghost" icon="edit" onClick={() => setResult(null)}>
            Keep editing
          </Button>
          <Button kind="ghost" icon="restart_alt" onClick={reset}>
            Start again
          </Button>
        </div>
      </div>
    );

  return (
    <Editor
      file={file}
      initial={editing}
      onChangeFile={reset}
      onSaved={(blob, st) => {
        setEditing(st);
        setResult({ name: `${baseName(file.name)} edited.pdf`, blob });
      }}
    />
  );
}

function Editor({
  file,
  initial,
  onChangeFile,
  onSaved,
}: {
  file: LoadedPdf;
  initial: EdState | null;
  onChangeFile: () => void;
  onSaved: (b: Blob, st: EdState) => void;
}) {
  const doc = usePdfDoc(file);
  const task = useTask();
  const [st, setSt] = useState<EdState | null>(initial);
  const [cur, setCur] = useState(0);
  const [tool, setTool] = useState<EdTool>('select');
  const [selected, setSelected] = useState<string | null>(null);
  const [style, setStyle] = useState<ToolStyle>({ color: '#111111', size: 16, width: 2.5, highlight: HL_COLORS[0], cover: '#ffffff' });
  const [sigOpen, setSigOpen] = useState<'shelf' | 'new' | null>(null);
  const [sigRefresh, setSigRefresh] = useState(0);
  const [, bump] = useState(0);
  const past = useRef<EdState[]>([]);
  const future = useRef<EdState[]>([]);
  const lastSnap = useRef<{ key: string; t: number }>({ key: '', t: 0 });
  const stRef = useRef(st);
  stRef.current = st;
  const textBox = useRef<HTMLTextAreaElement>(null);
  const imgInput = useRef<HTMLInputElement>(null);

  // Read each page's box and rotation once.
  useEffect(() => {
    if (!doc || st) return;
    let alive = true;
    void task.run(async () => {
      const pages: EdPage[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const p = await doc.getPage(n);
        const v = p.view as number[];
        pages.push({ id: uid(), src: n, rotation: p.rotate, orig: p.rotate, view: [v[0], v[1], v[2], v[3]] });
        if (n % 20 === 0) task.setProgress(n / doc.numPages);
      }
      if (alive) setSt({ pages, items: [] });
    }, 'Opening…');
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  // Warn before leaving with unsaved work.
  const dirty = past.current.length > 0;
  useEffect(() => {
    if (!dirty) return;
    const on = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', on);
    return () => window.removeEventListener('beforeunload', on);
  }, [dirty]);

  /** Remember the current state for undo. Calls with the same key close together count as one step. */
  const snapshot = useCallback((key = '') => {
    const now = Date.now();
    if (key && lastSnap.current.key === key && now - lastSnap.current.t < 800) {
      lastSnap.current.t = now;
      return;
    }
    lastSnap.current = { key, t: now };
    if (!stRef.current) return;
    past.current.push(stRef.current);
    if (past.current.length > 120) past.current.shift();
    future.current = [];
    bump((n) => n + 1);
  }, []);
  const update = useCallback((fn: (s: EdState) => EdState) => setSt((s) => (s ? fn(s) : s)), []);
  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (!prev || !stRef.current) return;
    future.current.push(stRef.current);
    lastSnap.current = { key: '', t: 0 };
    setSt(prev);
    setSelected(null);
  }, []);
  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next || !stRef.current) return;
    past.current.push(stRef.current);
    setSt(next);
    setSelected(null);
  }, []);

  const updateItem = useCallback(
    (id: string, patch: Partial<Item>) => update((s) => ({ ...s, items: s.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) })),
    [update],
  );
  const deleteItem = useCallback(
    (id: string) => {
      snapshot();
      update((s) => ({ ...s, items: s.items.filter((i) => i.id !== id) }));
      setSelected(null);
    },
    [snapshot, update],
  );

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable]');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !typing) {
        e.preventDefault();
        redo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !typing) {
        e.preventDefault();
        deleteItem(selected);
      } else if (e.key === 'Escape' && !typing) {
        setSelected(null);
        setTool('select');
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [undo, redo, deleteItem, selected]);

  const bg = useMemo(() => (doc ? ({ kind: 'pdf', doc } as const) : ({ kind: 'blank' } as const)), [doc]);

  if (!st || !doc)
    return (
      <div className="pdf-stack">
        <FileBar file={file} onChange={onChangeFile} />
        <Busy task={task} />
        {!task.busy && !task.error ? (
          <div className="busy">
            <span className="spinner" /> <span>Opening…</span>
          </div>
        ) : null}
      </div>
    );

  const page = st.pages[Math.min(cur, st.pages.length - 1)];
  const pageItems = st.items.filter((i) => i.page === page.id);
  const sel = st.items.find((i) => i.id === selected) ?? null;
  const count = (id: string) => st.items.filter((i) => i.page === id).length;

  const placeImage = (src: string, w: number, h: number, frac: number) => {
    const it = centredImage(page, src, w, h, frac);
    snapshot();
    update((s) => ({ ...s, items: [...s.items, it] }));
    setSelected(it.id);
    setTool('select');
  };
  const placeSignature = (sig: Signature) => {
    setSigOpen(null);
    placeImage(sig.src, sig.w, sig.h, 0.28);
  };

  const editText = (text: string) => {
    if (!sel || sel.kind !== 'text') return;
    snapshot(`text-${sel.id}`);
    const m = measureText(text, sel.size ?? 16);
    const shift = inv(sel.angle, [(m.w - sel.w) / 2, (m.h - sel.h) / 2]);
    updateItem(sel.id, { text, w: m.w, h: m.h, cx: sel.cx + shift[0], cy: sel.cy + shift[1] });
  };
  const setSize = (size: number) => {
    setStyle((s) => ({ ...s, size }));
    if (sel?.kind === 'text') {
      snapshot(`size-${sel.id}`);
      const m = measureText(sel.text ?? '', size);
      const shift = inv(sel.angle, [(m.w - sel.w) / 2, (m.h - sel.h) / 2]);
      updateItem(sel.id, { size, w: m.w, h: m.h, cx: sel.cx + shift[0], cy: sel.cy + shift[1] });
    }
  };
  const setColor = (field: 'color' | 'highlight' | 'cover', color: string) => {
    setStyle((s) => ({ ...s, [field]: color }));
    if (sel && sel.kind !== 'image') {
      snapshot(`color-${sel.id}`);
      updateItem(sel.id, { color });
    }
  };
  const setWidth = (width: number) => {
    setStyle((s) => ({ ...s, width }));
    if (sel?.kind === 'ink') {
      snapshot(`width-${sel.id}`);
      updateItem(sel.id, { width });
    }
  };

  // page actions
  const pageOp = (fn: (pages: EdPage[], items: Item[]) => EdState, nextCur?: number) => {
    snapshot();
    update((s) => fn([...s.pages], s.items));
    if (nextCur != null) setCur(nextCur);
    setSelected(null);
  };
  const rotatePage = (d: number) => pageOp((pages, items) => {
    pages[cur] = { ...page, rotation: norm(page.rotation + d) };
    return { pages, items };
  });
  const movePage = (d: number) => {
    const j = cur + d;
    if (j < 0 || j >= st.pages.length) return;
    pageOp((pages, items) => {
      [pages[cur], pages[j]] = [pages[j], pages[cur]];
      return { pages, items };
    }, j);
  };
  const addBlank = () => {
    const R = norm(page.rotation);
    const w = R % 180 ? pageH(page) : pageW(page);
    const h = R % 180 ? pageW(page) : pageH(page);
    const blank: EdPage = { id: uid(), src: null, rotation: 0, orig: 0, view: [0, 0, w, h] };
    pageOp((pages, items) => {
      pages.splice(cur + 1, 0, blank);
      return { pages, items };
    }, cur + 1);
  };
  const deletePage = () => {
    if (st.pages.length < 2) return toast('A PDF needs at least one page');
    pageOp(
      (pages, items) => ({ pages: pages.filter((p) => p.id !== page.id), items: items.filter((i) => i.page !== page.id) }),
      Math.min(cur, st.pages.length - 2),
    );
  };

  const save = () =>
    void task.run(async () => {
      const blob = await saveEdits(file.blob, file.password, st.pages, st.items, (p) => task.setProgress(p));
      past.current = [];
      onSaved(blob, st);
    }, 'Saving your PDF…');

  const showText = sel?.kind === 'text' || (tool === 'text' && !sel);
  const showInk = sel?.kind === 'ink' || (tool === 'ink' && !sel);
  const showHl = sel?.kind === 'highlight' || (tool === 'highlight' && !sel);
  const showCover = sel?.kind === 'cover' || (tool === 'cover' && !sel);
  const activeColor = sel && sel.kind !== 'image' ? sel.color ?? '' : null;

  const tools: { key: EdTool | 'sign' | 'image'; label: string; icon: string }[] = [
    { key: 'select', label: 'Select', icon: 'arrow_selector_tool' },
    { key: 'text', label: 'Text', icon: 'title' },
    { key: 'ink', label: 'Draw', icon: 'draw' },
    { key: 'highlight', label: 'Highlight', icon: 'ink_highlighter' },
    { key: 'cover', label: 'White-out', icon: 'rectangle' },
    { key: 'sign', label: 'Signature', icon: 'signature' },
    { key: 'image', label: 'Image', icon: 'add_photo_alternate' },
  ];

  return (
    <div className="ed">
      <div className="ed-top">
        <FileBar file={{ ...file, pages: st.pages.length }} onChange={onChangeFile} />
        <Button icon="save" onClick={save} disabled={task.busy}>
          Save PDF
        </Button>
      </div>
      <Busy task={task} />

      <div className="ed-tools" role="toolbar" aria-label="Editing tools">
        {tools.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`ed-tool${tool === t.key ? ' on' : ''}`}
            onClick={() => {
              if (t.key === 'sign') return setSigOpen('shelf');
              if (t.key === 'image') return imgInput.current?.click();
              setTool(t.key);
              if (t.key !== 'select') setSelected(null);
            }}
          >
            <Icon name={t.icon} />
            {t.label}
          </button>
        ))}
        <span className="ed-tool-sep" />
        <button type="button" className="ed-tool" onClick={undo} disabled={!past.current.length}>
          <Icon name="undo" />
          Undo
        </button>
        <button type="button" className="ed-tool" onClick={redo} disabled={!future.current.length}>
          <Icon name="redo" />
          Redo
        </button>
      </div>
      <input
        ref={imgInput}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const img = await imageToDataUrl(f);
            placeImage(img.src, img.w, img.h, 0.5);
          } catch {
            toast('Could not read that image');
          }
        }}
      />

      {showText || showInk || showHl || showCover || sel ? (
        <div className="ed-props">
          {sel?.kind === 'text' ? (
            <textarea
              ref={textBox}
              value={sel.text ?? ''}
              onChange={(e) => editText(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              placeholder="Type your text"
              aria-label="Text"
            />
          ) : null}
          {showText ? (
            <>
              <Range label="Size" value={sel?.kind === 'text' ? sel.size ?? 16 : style.size} min={6} max={96} onChange={setSize} suffix=" pt" />
              <Swatches colors={INK_COLORS} value={activeColor ?? style.color} onPick={(c) => setColor('color', c)} />
            </>
          ) : null}
          {showInk ? (
            <>
              <Range label="Width" value={sel?.kind === 'ink' ? sel.width ?? 2.5 : style.width} min={0.5} max={12} step={0.5} onChange={setWidth} suffix=" pt" />
              <Swatches colors={INK_COLORS} value={activeColor ?? style.color} onPick={(c) => setColor('color', c)} />
            </>
          ) : null}
          {showHl ? <Swatches colors={HL_COLORS} value={activeColor ?? style.highlight} onPick={(c) => setColor('highlight', c)} /> : null}
          {showCover ? <Swatches colors={COVER_COLORS} value={activeColor ?? style.cover} onPick={(c) => setColor('cover', c)} /> : null}
          {!sel && tool !== 'select' ? (
            <span className="ed-props-label">
              {tool === 'text'
                ? 'Tap the page where the text should go.'
                : tool === 'ink'
                  ? 'Draw on the page.'
                  : 'Drag across the page to cover an area.'}
            </span>
          ) : null}
          {sel ? (
            <Button small kind="danger" icon="delete" onClick={() => deleteItem(sel.id)}>
              Delete
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="ed-body">
        <PagePanel
          doc={doc}
          pages={st.pages}
          cur={cur}
          count={count}
          onPick={(i) => {
            setCur(i);
            setSelected(null);
          }}
          onAdd={addBlank}
        />
        <div className="ed-main">
          <div className="ed-pagebar">
            <button className="icon-btn" disabled={cur === 0} onClick={() => setCur(cur - 1)} aria-label="Previous page">
              <Icon name="chevron_left" />
            </button>
            <span className="ed-pnum">
              Page {cur + 1} of {st.pages.length}
            </span>
            <button className="icon-btn" disabled={cur >= st.pages.length - 1} onClick={() => setCur(cur + 1)} aria-label="Next page">
              <Icon name="chevron_right" />
            </button>
            <span className="ed-tool-sep" />
            <button className="icon-btn" title="Rotate left" aria-label="Rotate left" onClick={() => rotatePage(-90)}>
              <Icon name="rotate_left" />
            </button>
            <button className="icon-btn" title="Rotate right" aria-label="Rotate right" onClick={() => rotatePage(90)}>
              <Icon name="rotate_right" />
            </button>
            <button className="icon-btn" title="Move earlier" aria-label="Move page earlier" disabled={cur === 0} onClick={() => movePage(-1)}>
              <Icon name="arrow_upward" />
            </button>
            <button className="icon-btn" title="Move later" aria-label="Move page later" disabled={cur >= st.pages.length - 1} onClick={() => movePage(1)}>
              <Icon name="arrow_downward" />
            </button>
            <button className="icon-btn" title="Add a blank page after this one" aria-label="Add blank page" onClick={addBlank}>
              <Icon name="note_add" />
            </button>
            <button className="icon-btn" title="Delete page" aria-label="Delete page" onClick={deletePage} disabled={st.pages.length < 2}>
              <Icon name="delete" />
            </button>
          </div>
          <EditorStage
            key={page.id}
            page={page}
            bg={page.src != null ? bg : { kind: 'blank' }}
            items={pageItems}
            tool={tool}
            style={style}
            selected={selected}
            onSelect={(id) => {
              setSelected(id);
              if (id) {
                const it = st.items.find((i) => i.id === id);
                if (it?.kind === 'text' && tool === 'text') setTool('select');
              }
            }}
            onBegin={() => snapshot()}
            onUpdate={updateItem}
            onCreate={(it) => {
              update((s) => ({ ...s, items: [...s.items, it] }));
              if (it.kind === 'text') setTool('select');
            }}
            onDelete={deleteItem}
            onEditText={() => setTimeout(() => textBox.current?.focus(), 30)}
          />
        </div>
      </div>

      {sigOpen === 'shelf' ? (
        <Modal title="Signature" onClose={() => setSigOpen(null)}>
          <p className="muted" style={{ marginBottom: 12 }}>
            Tap a signature to put it on this page, then drag it into place.
          </p>
          <SignatureShelf refresh={sigRefresh} onPick={placeSignature} onNew={() => setSigOpen('new')} />
        </Modal>
      ) : null}
      {sigOpen === 'new' ? (
        <SignatureModal
          onClose={() => setSigOpen('shelf')}
          onDone={(sig) => {
            setSigRefresh((n) => n + 1);
            placeSignature(sig);
          }}
        />
      ) : null}
    </div>
  );
}

function Swatches({ colors, value, onPick }: { colors: string[]; value: string; onPick: (c: string) => void }) {
  return (
    <div className="ed-swatches" role="group" aria-label="Colour">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          className={`ed-swatch${c.toLowerCase() === value.toLowerCase() ? ' on' : ''}`}
          style={{ background: c }}
          onClick={() => onPick(c)}
          aria-label={`Colour ${c}`}
        />
      ))}
      <input type="color" className="ed-swatch-input" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onPick(e.target.value)} aria-label="Other colour" />
    </div>
  );
}

function PagePanel({
  doc,
  pages,
  cur,
  count,
  onPick,
  onAdd,
}: {
  doc: PdfJsDoc;
  pages: EdPage[];
  cur: number;
  count: (id: string) => number;
  onPick: (i: number) => void;
  onAdd: () => void;
}) {
  const curRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    curRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [cur]);
  return (
    <div className="ed-pages" aria-label="Pages">
      {pages.map((p, i) => {
        const n = count(p.id);
        const extra = norm(p.rotation - p.orig);
        const R = norm(p.rotation);
        const w = R % 180 ? pageH(p) : pageW(p);
        const h = R % 180 ? pageW(p) : pageH(p);
        const k = 100 / Math.max(w, h);
        return (
          <button key={p.id} ref={i === cur ? curRef : undefined} type="button" className={`ed-page${i === cur ? ' on' : ''}`} onClick={() => onPick(i)}>
            {p.src != null ? (
              <PageThumb doc={doc} page={p.src} width={100} rotation={extra} />
            ) : (
              <div className="pthumb" style={{ width: 100, height: 100 }}>
                <div className="ed-blank" style={{ width: w * k, height: h * k }} />
              </div>
            )}
            <small>{i + 1}</small>
            {n ? <span className="badge">{n}</span> : null}
          </button>
        );
      })}
      <button type="button" className="ed-add-page" onClick={onAdd}>
        <Icon name="add" /> Blank page
      </button>
    </div>
  );
}
