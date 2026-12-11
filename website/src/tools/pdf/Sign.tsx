import { useEffect, useMemo, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, FilePicker, Icon, Result, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { FileBar, StartAgain, canvasBlob, clearInitialFiles, isImageFile, isPdfFile, usePdfDoc, usePdfOpener, type LoadedPdf } from './common';
import { drawItemsOnCanvas, norm, pageH, pageW, saveEdits, uid, type EdPage, type Item } from './editor';
import { EditorStage, centredImage, type StageBg, type ToolStyle } from './EditorStage';
import { SignatureModal, SignatureShelf, type Signature } from './SignaturePad';
import './editor.css';

type Input = { kind: 'pdf'; file: LoadedPdf } | { kind: 'image'; file: PickedFile; url: string; w: number; h: number };

const STYLE: ToolStyle = { color: '#111', size: 16, width: 2, highlight: '#ffeb3b', cover: '#fff' };

export default function Sign(_: ToolProps) {
  const initial = useInitialFiles();
  const { open, modal } = usePdfOpener();
  const task = useTask();
  const [input, setInput] = useState<Input | null>(null);
  const [result, setResult] = useState<PickedFile | null>(null);
  const took = useRef(false);

  const take = (f: PickedFile) =>
    void task.run(async () => {
      if (isPdfFile(f)) {
        const ready = await open(f);
        if (ready) setInput({ kind: 'pdf', file: ready });
      } else if (isImageFile(f)) {
        const bmp = await createImageBitmap(f.blob);
        const w = bmp.width;
        const h = bmp.height;
        bmp.close();
        setInput({ kind: 'image', file: f, url: URL.createObjectURL(f.blob), w, h });
      } else throw new Error('Choose a PDF or an image');
    }, 'Opening…');

  useEffect(() => {
    if (took.current || !initial?.length) return;
    const f = initial.find((x) => isPdfFile(x) || isImageFile(x));
    if (f) {
      took.current = true;
      take(f);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  useEffect(() => () => void (input?.kind === 'image' && URL.revokeObjectURL(input.url)), [input]);

  const reset = () => {
    clearInitialFiles();
    setInput(null);
    setResult(null);
  };

  if (result)
    return (
      <div className="pdf-stack">
        <Result files={[result]} source="Sign" />
        <StartAgain onClick={reset} />
      </div>
    );

  if (!input)
    return (
      <div className="pdf-stack">
        <FilePicker accept="application/pdf,.pdf,image/*" onPick={(fs) => fs[0] && take(fs[0])} label="Choose a PDF or an image" hint="Drop the document you want to sign" />
        <Busy task={task} />
        {modal}
      </div>
    );

  return <Signer input={input} onChange={reset} onDone={setResult} />;
}

function Signer({ input, onChange, onDone }: { input: Input; onChange: () => void; onDone: (f: PickedFile) => void }) {
  const doc = usePdfDoc(input.kind === 'pdf' ? input.file : null);
  const task = useTask();
  const [pages, setPages] = useState<EdPage[] | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [cur, setCur] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [sig, setSig] = useState<'new' | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (input.kind === 'image') {
      setPages([{ id: uid(), src: null, rotation: 0, orig: 0, view: [0, 0, input.w, input.h] }]);
      return;
    }
    if (!doc) return;
    let alive = true;
    void task.run(async () => {
      const list: EdPage[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const p = await doc.getPage(n);
        const v = p.view as number[];
        list.push({ id: uid(), src: n, rotation: p.rotate, orig: p.rotate, view: [v[0], v[1], v[2], v[3]] });
      }
      if (alive) setPages(list);
    }, 'Opening…');
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, input]);

  const bg: StageBg = useMemo(
    () => (input.kind === 'image' ? { kind: 'image', url: input.url } : doc ? { kind: 'pdf', doc } : { kind: 'blank' }),
    [input, doc],
  );

  if (!pages)
    return (
      <div className="pdf-stack">
        <FileBar file={input.file} onChange={onChange} />
        <Busy task={task} />
      </div>
    );

  const page = pages[cur];
  const sel = items.find((i) => i.id === selected);

  const place = (s: Signature) => {
    const it = centredImage(page, s.src, s.w, s.h, input.kind === 'image' ? 0.35 : 0.28);
    setItems((all) => [...all, it]);
    setSelected(it.id);
  };

  const everyPage = () => {
    if (!sel) return;
    const fromPage = pages.find((p) => p.id === sel.page)!;
    const copies = pages
      .filter((p) => p.id !== sel.page)
      .map((p) => ({
        ...sel,
        id: uid(),
        page: p.id,
        cx: (sel.cx / pageW(fromPage)) * pageW(p),
        cy: (sel.cy / pageH(fromPage)) * pageH(p),
        angle: norm(sel.angle + p.rotation - fromPage.rotation),
      }));
    setItems((all) => [...all, ...copies]);
  };

  const save = () =>
    void task.run(async () => {
      if (!items.length) throw new Error('Place a signature first');
      if (input.kind === 'pdf') {
        const blob = await saveEdits(input.file.blob, input.file.password, pages, items, (p) => task.setProgress(p));
        onDone({ name: `${baseName(input.file.name)} signed.pdf`, blob });
      } else {
        const img = new Image();
        img.src = input.url;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = input.w;
        c.height = input.h;
        const ctx = c.getContext('2d')!;
        const png = input.file.blob.type === 'image/png';
        if (!png) {
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, c.width, c.height);
        }
        ctx.drawImage(img, 0, 0);
        await drawItemsOnCanvas(ctx, items);
        const blob = await canvasBlob(c, png ? 'image/png' : 'image/jpeg', 0.92);
        onDone({ name: `${baseName(input.file.name)} signed.${png ? 'png' : 'jpg'}`, blob });
      }
    }, 'Saving…');

  const onPage = items.filter((i) => i.page === page.id);
  return (
    <div className="ed">
      <div className="ed-top">
        <FileBar file={input.file} onChange={onChange} />
        <Button icon="save" onClick={save} disabled={task.busy || !items.length}>
          Save signed {input.kind === 'pdf' ? 'PDF' : 'image'}
        </Button>
      </div>
      <Busy task={task} />

      <section className="panel">
        <h3 className="panel-title">Your signature</h3>
        <SignatureShelf refresh={refresh} onPick={place} onNew={() => setSig('new')} />
        <p className="pdf-hint" style={{ marginTop: 8 }}>
          Tap a signature to place it, drag it where it goes and use the corner handle to resize. You can place it as many times as you need.
        </p>
      </section>

      {sel ? (
        <div className="ed-props">
          <span className="ed-props-label">Selected signature</span>
          {pages.length > 1 ? (
            <Button small kind="ghost" icon="content_copy" onClick={everyPage}>
              Put on every page
            </Button>
          ) : null}
          <Button
            small
            kind="danger"
            icon="delete"
            onClick={() => {
              setItems((all) => all.filter((i) => i.id !== sel.id));
              setSelected(null);
            }}
          >
            Remove
          </Button>
        </div>
      ) : null}

      <div className="ed-main">
        {pages.length > 1 ? (
          <div className="ed-pagebar">
            <button className="icon-btn" disabled={cur === 0} onClick={() => setCur(cur - 1)} aria-label="Previous page">
              <Icon name="chevron_left" />
            </button>
            <select className="sign-page" value={cur} onChange={(e) => setCur(Number(e.target.value))} aria-label="Page">
              {pages.map((p, i) => {
                const n = items.filter((it) => it.page === p.id).length;
                return (
                  <option key={p.id} value={i}>
                    Page {i + 1} of {pages.length}
                    {n ? ` · ${n} signed` : ''}
                  </option>
                );
              })}
            </select>
            <button className="icon-btn" disabled={cur >= pages.length - 1} onClick={() => setCur(cur + 1)} aria-label="Next page">
              <Icon name="chevron_right" />
            </button>
          </div>
        ) : null}
        <EditorStage
          key={page.id}
          page={page}
          bg={bg}
          items={onPage}
          tool="select"
          style={STYLE}
          selected={selected}
          onSelect={setSelected}
          onBegin={() => undefined}
          onUpdate={(id, patch) => setItems((all) => all.map((i) => (i.id === id ? { ...i, ...patch } : i)))}
          onCreate={(it) => setItems((all) => [...all, it])}
          onDelete={(id) => {
            setItems((all) => all.filter((i) => i.id !== id));
            setSelected(null);
          }}
          maxScale={input.kind === 'image' ? 1 : 1.8}
        />
      </div>

      {sig === 'new' ? (
        <SignatureModal
          onClose={() => setSig(null)}
          onDone={(s) => {
            setSig(null);
            setRefresh((n) => n + 1);
            place(s);
          }}
        />
      ) : null}
    </div>
  );
}
