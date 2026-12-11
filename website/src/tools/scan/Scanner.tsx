// One scanner for every scan mode: uploaded photos -> corners -> filters -> PDF or images. (The website does not open the camera; camera.tsx is unused.)
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Tool } from '../../data';
import { Busy, Button, Field, FilePicker, Icon, Note, Panel, Range, Result, Segmented, toast, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { imagesToPdf } from '../../lib/pdf';
import { blobToCanvas, makeCanvas } from '../../lib/image';
import { baseName, stampName } from '../../lib/download';
import { CameraView, useCamera } from './camera';
import CornerEditor from './CornerEditor';
import {
  FILTERS,
  applyFilter,
  canvasToJpeg,
  copyCanvas,
  detectQuad,
  drawStamp,
  formatStamp,
  fullQuad,
  nextTick,
  quadSize,
  rotateCanvas,
  scaleQuad,
  warp,
  type FilterKey,
  type Quad,
  type StampPos,
} from './core';
import { canvasesToSizedPdf, LangSelect, StartAgain } from './common';
import { ocrCanvas, releaseOcr } from './ocr';
import { makeVcf, parseCard, type Contact } from './card';
import './scan.css';

export type ScanMode = 'general' | 'idCards' | 'book' | 'whiteboard' | 'slides' | 'timestamp' | 'receipt' | 'card';

type ModeCfg = {
  filter: FilterKey;
  filters: FilterKey[];
  fit: 'A4' | 'image';
  aspect?: number;
  maxPages?: number;
  prompts?: string[];
  prefix: string;
  hint: string;
};

const BASIC: FilterKey[] = ['original', 'enhance', 'auto', 'gray', 'bw', 'whiteboard'];
const CARD_ASPECT = 85.6 / 54;

const MODES: Record<ScanMode, ModeCfg> = {
  general: { filter: 'enhance', filters: BASIC, fit: 'A4', prefix: 'Scan', hint: 'Lay the page on a darker surface and fill the frame.' },
  idCards: {
    filter: 'enhance',
    filters: BASIC,
    fit: 'A4',
    aspect: CARD_ASPECT,
    maxPages: 2,
    prompts: ['Front side', 'Back side'],
    prefix: 'ID card',
    hint: 'Scan the front, then the back. Both go on one A4 page at real size.',
  },
  book: { filter: 'enhance', filters: BASIC, fit: 'A4', prefix: 'Book', hint: 'Take each two-page spread. You can move the split line after.' },
  whiteboard: { filter: 'whiteboard', filters: BASIC, fit: 'image', prefix: 'Whiteboard', hint: 'Stand square to the board. Glare and shadows are cleaned up.' },
  slides: { filter: 'contrast', filters: ['original', 'enhance', 'auto', 'contrast', 'gray', 'bw'], fit: 'image', prefix: 'Slides', hint: 'Aim at the screen. The corners square it up.' },
  timestamp: { filter: 'enhance', filters: BASIC, fit: 'A4', prefix: 'Scan', hint: 'Each page gets the date and time it was taken.' },
  receipt: { filter: 'receipt', filters: ['original', 'gray', 'receipt', 'bw'], fit: 'image', prefix: 'Receipt', hint: 'Flatten the receipt. Long ones are kept whole.' },
  card: { filter: 'enhance', filters: BASIC, fit: 'image', aspect: CARD_ASPECT, maxPages: 1, prefix: 'Card', hint: 'Fill the frame with the card. Its details become a contact.' },
};

type Page = {
  id: string;
  src: HTMLCanvasElement;
  quad: Quad;
  rot: number;
  filter: FilterKey;
  time: number;
  gutter: number;
  thumb?: string;
  v: number;
};

const uid = () => Math.random().toString(36).slice(2, 10);

/** Warp, rotate, filter and stamp one page. maxSide caps the output (small for previews). */
async function processPage(p: Page, cfg: ModeCfg, maxSide: number, stamp: StampPos | null): Promise<HTMLCanvasElement> {
  const { w, h } = quadSize(p.quad);
  let outW = w;
  let outH = h;
  if (cfg.aspect) {
    if (w >= h) outH = w / cfg.aspect;
    else outW = h / cfg.aspect;
  }
  const s = Math.min(1, maxSide / Math.max(outW, outH));
  let src = p.src;
  let q = p.quad;
  if (s < 0.95) {
    src = copyCanvas(p.src, Math.max(p.src.width, p.src.height) * s);
    q = scaleQuad(p.quad, src.width / p.src.width);
  }
  let c = await warp(src, q, outW * s, outH * s);
  // Trim a hair off every edge: detected corners often sit a pixel or two outside the paper, leaving a dark sliver.
  if (p.quad !== undefined) {
    const t = Math.round(Math.min(c.width, c.height) * 0.006);
    if (t > 0) {
      const [tc, tctx] = makeCanvas(c.width - 2 * t, c.height - 2 * t);
      tctx.drawImage(c, -t, -t);
      c = tc;
    }
  }
  c = rotateCanvas(c, p.rot);
  await nextTick();
  c = applyFilter(c, p.filter);
  if (stamp) c = drawStamp(c, formatStamp(p.time), stamp);
  return c;
}

/** Both sides of an ID card at real size (85.6 x 54 mm) on one A4 page, 200 dpi. */
function composeId(cards: HTMLCanvasElement[]) {
  const mm = 200 / 25.4;
  const [page, ctx] = makeCanvas(210 * mm, 297 * mm);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, page.width, page.height);
  const cw = 85.6 * mm;
  const ch = 54 * mm;
  cards.forEach((c, i) => {
    const x = (page.width - cw) / 2;
    const y = (40 + i * (54 + 20)) * mm;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(c, x, y, cw, ch);
    ctx.strokeStyle = '#d0d0d0';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, cw, ch);
  });
  return page;
}

type Step = 'capture' | 'crop' | 'pages' | 'card' | 'done';

export default function Scanner({ tool, mode }: { tool: Tool; mode: ScanMode }) {
  const cfg = MODES[mode];
  const [pages, setPages] = useState<Page[]>([]);
  const [step, setStep] = useState<Step>('capture');
  const [queue, setQueue] = useState<string[]>([]);
  const [draft, setDraft] = useState<Quad | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [replaceId, setReplaceId] = useState<string | null>(null);
  const [input, setInput] = useState<'camera' | 'upload'>('upload');
  const [stamp, setStamp] = useState<StampPos>('br');
  const [format, setFormat] = useState<'pdf' | 'images'>('pdf');
  const [fit, setFit] = useState<'A4' | 'image'>(cfg.fit);
  const [name, setName] = useState(() => baseName(stampName(cfg.prefix, 'pdf')));
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [flash, setFlash] = useState(false);
  const [contact, setContact] = useState<Contact | null>(null);
  const [cardImg, setCardImg] = useState<HTMLCanvasElement | null>(null);
  const [langs, setLangs] = useState('eng');
  const task = useTask();

  // Scanning animation: a laser sweeps over the photo while the page is found, cleaned up and saved.
  const [fx, setFx] = useState<{ src: string; stages: string[]; at: number } | null>(null);
  const fxTimers = useRef<number[]>([]);
  const fxClear = () => {
    fxTimers.current.forEach((t) => clearTimeout(t));
    fxTimers.current = [];
  };
  const fxShow = (c: HTMLCanvasElement, stages: string[], stepMs = 650) => {
    fxClear();
    setFx({ src: copyCanvas(c, 900).toDataURL('image/jpeg', 0.8), stages, at: 0 });
    stages.forEach((_, i) => {
      if (i) fxTimers.current.push(window.setTimeout(() => setFx((f) => (f ? { ...f, at: i } : f)), i * stepMs));
    });
    return Date.now();
  };
  const fxHide = async (started: number, minMs: number) => {
    const left = minMs - (Date.now() - started);
    if (left > 0) await new Promise((res) => setTimeout(res, left));
    fxClear();
    setFx(null);
  };
  useEffect(() => fxClear, []);
  useEffect(() => {
    if (task.error) {
      fxClear();
      setFx(null);
    }
  }, [task.error]);
  const full = cfg.maxPages != null && pages.length >= cfg.maxPages && !replaceId;
  const cam = useCamera(step === 'capture' && input === 'camera' && !full);
  const initial = useInitialFiles();
  const stampPos = mode === 'timestamp' ? stamp : null;

  useEffect(() => () => releaseOcr(), []);

  // add photos -> detect corners -> crop queue
  const addPhotos = async (canvases: HTMLCanvasElement[], times: number[]) => {
    const limit = cfg.maxPages != null && !replaceId ? cfg.maxPages - pages.length : Infinity;
    const list = canvases.slice(0, Math.max(0, limit));
    if (!list.length) return;
    const made: Page[] = [];
    for (const [i, c] of list.entries()) {
      const src = copyCanvas(c, 3200);
      await nextTick();
      made.push({ id: uid(), src, quad: detectQuad(src), rot: 0, filter: cfg.filter, time: times[i] ?? Date.now(), gutter: 0.5, v: 0 });
    }
    if (replaceId) {
      const nw = { ...made[0], filter: pages.find((p) => p.id === replaceId)?.filter ?? cfg.filter };
      setPages((ps) => ps.map((p) => (p.id === replaceId ? nw : p)));
      setReplaceId(null);
      setQueue([nw.id]);
      setDraft(nw.quad);
      setStep('crop');
      return made;
    }
    setPages((ps) => [...ps, ...made]);
    return made;
  };

  const startCrop = (ids: string[], all: Page[]) => {
    if (!ids.length) return setStep(all.length ? 'pages' : 'capture');
    setQueue(ids);
    setDraft(all.find((p) => p.id === ids[0])!.quad);
    setStep('crop');
  };

  const pendingRef = useRef<string[]>([]);

  const onUpload = (picked: PickedFile[]) =>
    void task.run(async () => {
      const cs: HTMLCanvasElement[] = [];
      const ts: number[] = [];
      for (const f of picked) {
        if (!f.blob.type.startsWith('image/') && !/\.(jpe?g|png|webp|gif|bmp|heic|avif)$/i.test(f.name)) continue;
        try {
          cs.push(await blobToCanvas(f.blob));
          ts.push(f.blob instanceof File ? f.blob.lastModified : Date.now());
        } catch {
          toast(`Could not open ${f.name}`);
        }
      }
      const wasReplace = !!replaceId;
      const t0 = cs.length ? fxShow(cs[0], ['Reading the photo', 'Finding the page edges', 'Ready to crop']) : 0;
      const made = await addPhotos(cs, ts);
      if (t0) await fxHide(t0, 1900);
      if (made && !wasReplace) startCrop(made.map((p) => p.id), [...pages, ...made]);
    }, 'Finding the page…');

  useEffect(() => {
    if (initial?.length) onUpload(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  const capture = () =>
    void task.run(async () => {
      const c = cam.grab();
      if (!c) return;
      setFlash(true);
      setTimeout(() => setFlash(false), 180);
      navigator.vibrate?.(30);
      const wasReplace = !!replaceId;
      const made = await addPhotos([c], [Date.now()]);
      if (!made || wasReplace) return;
      pendingRef.current = [...pendingRef.current, ...made.map((p) => p.id)];
      const total = pages.length + made.length;
      if (cfg.maxPages != null && total >= cfg.maxPages) {
        const ids = pendingRef.current;
        pendingRef.current = [];
        startCrop(ids, [...pages, ...made]);
      }
    }, 'Finding the page…');

  const finishCapture = () => {
    const ids = pendingRef.current;
    pendingRef.current = [];
    startCrop(ids, pages);
  };

  const confirmCrop = (all = false) => {
    const [id, ...rest] = queue;
    setPages((ps) => ps.map((p) => (p.id === id && draft ? { ...p, quad: draft, thumb: undefined, v: p.v + 1 } : p)));
    if (!all && rest.length) {
      setQueue(rest);
      setDraft(pages.find((p) => p.id === rest[0])!.quad);
      return;
    }
    setQueue([]);
    setSelected(id);
    setStep('pages');
    const page = pages.find((p) => p.id === id);
    if (page) void fxHide(fxShow(page.src, ['Straightening the page', 'Removing shadows', 'Sharpening the text'], 700), 2100);
  };

  const update = (id: string, patch: Partial<Page>) =>
    setPages((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch, thumb: undefined, v: p.v + 1 } : p)));

  // previews, one page at a time
  useEffect(() => {
    const p = pages.find((x) => x.thumb === undefined);
    if (!p) return;
    let alive = true;
    void (async () => {
      await nextTick();
      let url = '';
      try {
        const c = await processPage(p, cfg, 900, stampPos);
        url = c.toDataURL('image/jpeg', 0.82);
      } catch (e) {
        console.error(e);
      }
      if (alive) setPages((ps) => ps.map((x) => (x.id === p.id && x.v === p.v ? { ...x, thumb: url } : x)));
    })();
    return () => {
      alive = false;
    };
  }, [pages, cfg, stampPos]);

  const setStampPos = (s: StampPos) => {
    setStamp(s);
    setPages((ps) => ps.map((p) => ({ ...p, thumb: undefined, v: p.v + 1 })));
  };

  const sel = pages.find((p) => p.id === selected) ?? pages[0];
  const selIndex = sel ? pages.indexOf(sel) : -1;

  const move = (d: number) => {
    if (selIndex < 0) return;
    const j = selIndex + d;
    if (j < 0 || j >= pages.length) return;
    const next = [...pages];
    [next[selIndex], next[j]] = [next[j], next[selIndex]];
    setPages(next);
  };

  const remove = () => {
    if (!sel) return;
    const next = pages.filter((p) => p.id !== sel.id);
    setPages(next);
    setSelected(next[Math.max(0, selIndex - 1)]?.id ?? null);
    if (!next.length) setStep('capture');
  };

  const save = () =>
    void task.run(async () => {
      const t0 = fxShow(pages[0].src, ['Enhancing your pages', 'Making the text crisp', 'Building your file'], 800);
      const out: HTMLCanvasElement[] = [];
      for (const [i, p] of pages.entries()) {
        task.setLabel(`Page ${i + 1} of ${pages.length}`);
        task.setProgress(i / pages.length);
        await nextTick();
        const c = await processPage(p, cfg, 3000, stampPos);
        if (mode === 'book') {
          const cut = Math.round(c.width * p.gutter);
          const [l, lc] = makeCanvas(cut, c.height);
          lc.drawImage(c, 0, 0);
          const [r, rc] = makeCanvas(c.width - cut, c.height);
          rc.drawImage(c, -cut, 0);
          out.push(l, r);
        } else out.push(c);
      }
      task.setProgress(1);
      task.setLabel('Saving…');
      const base = name.trim() || cfg.prefix;
      let result: PickedFile[];
      if (mode === 'idCards') {
        const page = composeId(out);
        result =
          format === 'pdf'
            ? [{ name: `${base}.pdf`, blob: await canvasesToSizedPdf([page], [[595.28, 841.89]]) }]
            : [{ name: `${base}.jpg`, blob: await canvasToJpeg(page, 0.92) }];
      } else if (format === 'pdf') {
        const blob =
          fit === 'A4'
            ? await imagesToPdf(out, { size: 'A4', fit: 'page', margin: 18, quality: 0.88 })
            : await canvasesToSizedPdf(
                out,
                out.map((c) => [(c.width * 72) / 200, (c.height * 72) / 200]),
              );
        result = [{ name: `${base}.pdf`, blob }];
      } else {
        result = [];
        for (const [i, c] of out.entries())
          result.push({ name: out.length > 1 ? `${base} ${i + 1}.jpg` : `${base}.jpg`, blob: await canvasToJpeg(c, 0.92) });
      }
      await fxHide(t0, 2000);
      setFiles(result);
      setStep('done');
    }, 'Making your file…');

  const readCard = () =>
    void task.run(async () => {
      const p = pages[0];
      if (!p) return;
      const c = await processPage(p, cfg, 2000, null);
      setCardImg(c);
      task.setLabel('Reading the card…');
      const r = await ocrCanvas(c, langs, (f) => task.setProgress(f));
      const parsed = parseCard(r.text, r.lines);
      setContact(parsed);
      setStep('card');
    }, 'Reading the card…');

  const saveCard = () =>
    void task.run(async () => {
      if (!contact || !cardImg) return;
      const base = (contact.name || contact.company || 'Contact').replace(/[\\/:*?"<>|]/g, '').trim() || 'Contact';
      setFiles([
        { name: `${base}.vcf`, blob: new Blob([makeVcf(contact)], { type: 'text/vcard' }) },
        { name: `${base} card.jpg`, blob: await canvasToJpeg(cardImg, 0.92) },
      ]);
      setStep('done');
    }, 'Saving…');

  const reset = () => {
    setPages([]);
    setFiles([]);
    setQueue([]);
    setContact(null);
    setCardImg(null);
    setReplaceId(null);
    pendingRef.current = [];
    setName(baseName(stampName(cfg.prefix, 'pdf')));
    setStep('capture');
  };

  const filterOptions = useMemo(() => FILTERS.filter((f) => cfg.filters.includes(f.key)), [cfg]);

  // ------------------------------------------------------------ views
  if (fx) return <ScanFx src={fx.src} stages={fx.stages} at={fx.at} />;

  if (step === 'done')
    return (
      <div className="sk-tool">
        <Result files={files} source={tool.label} />
        <StartAgain onClick={reset} />
      </div>
    );

  if (step === 'crop' && queue.length && draft) {
    const page = pages.find((p) => p.id === queue[0]);
    if (page) {
      const n = pages.indexOf(page) + 1;
      return (
        <div className="sk-tool">
          <Panel>
            <div className="sk-row between wrap">
              <strong>
                {cfg.prompts?.[n - 1] ?? `Page ${n}`} · adjust the corners
              </strong>
              <div className="sk-row wrap">
                <Button small kind="ghost" icon="auto_fix_high" onClick={() => setDraft(detectQuad(page.src))}>
                  Auto
                </Button>
                <Button small kind="ghost" icon="fullscreen" onClick={() => setDraft(fullQuad(page.src.width, page.src.height))}>
                  Whole photo
                </Button>
              </div>
            </div>
            <CornerEditor src={page.src} quad={draft} onChange={setDraft} />
            <p className="muted sk-small">Drag the round handles onto the corners of the {mode === 'card' || mode === 'idCards' ? 'card' : 'page'}.</p>
            <div className="sk-row wrap end">
              {queue.length > 1 ? (
                <Button kind="ghost" onClick={() => confirmCrop(true)}>
                  Use detected for the rest
                </Button>
              ) : null}
              <Button icon={queue.length > 1 ? 'arrow_forward' : 'check'} onClick={() => confirmCrop(false)}>
                {queue.length > 1 ? `Next (${queue.length - 1} left)` : 'Done'}
              </Button>
            </div>
          </Panel>
        </div>
      );
    }
  }

  if (step === 'card' && contact)
    return (
      <div className="sk-tool">
        <Panel title="Contact details">
          {cardImg ? <img className="sk-card-img" src={cardImg.toDataURL('image/jpeg', 0.8)} alt="Scanned card" /> : null}
          <p className="muted sk-small">Check what was read and fix anything that is wrong.</p>
          <div className="sk-grid2">
            {(
              [
                ['name', 'Name'],
                ['title', 'Job title'],
                ['company', 'Company'],
                ['email', 'Email'],
                ['website', 'Website'],
              ] as [keyof Contact, string][]
            ).map(([k, label]) => (
              <Field key={k} label={label}>
                <input value={contact[k]} onChange={(e) => setContact({ ...contact, [k]: e.target.value })} />
              </Field>
            ))}
            <Field label="Phones" hint="One per line">
              <textarea rows={3} value={contact.phones} onChange={(e) => setContact({ ...contact, phones: e.target.value })} />
            </Field>
          </div>
          <Field label="Address">
            <textarea rows={2} value={contact.address} onChange={(e) => setContact({ ...contact, address: e.target.value })} />
          </Field>
          <div className="sk-row wrap end">
            <Button kind="ghost" icon="arrow_back" onClick={() => setStep('pages')}>
              Back
            </Button>
            <Button icon="person_add" onClick={saveCard} disabled={task.busy}>
              Save contact
            </Button>
          </div>
        </Panel>
        <Busy task={task} />
      </div>
    );

  if (step === 'pages' && pages.length)
    return (
      <div className="sk-tool">
        <div className="sk-pages-layout">
          <Panel>
            <div className="sk-preview">
              {sel?.thumb ? (
                <div className="sk-preview-box">
                  <img src={sel.thumb} alt={`Page ${selIndex + 1}`} />
                  {mode === 'book' ? <div className="sk-gutter" style={{ left: `${sel.gutter * 100}%` }} /> : null}
                </div>
              ) : (
                <div className="sk-preview-wait">
                  <span className="spinner" />
                </div>
              )}
            </div>
            {mode === 'book' && sel ? (
              <Range label="Split line" value={Math.round(sel.gutter * 100)} min={25} max={75} suffix="%" onChange={(v) => update(sel.id, { gutter: v / 100 })} />
            ) : null}
            {sel ? (
              <>
                <div className="sk-chips" role="radiogroup" aria-label="Filter">
                  {filterOptions.map((f) => (
                    <button key={f.key} role="radio" aria-checked={sel.filter === f.key} className={sel.filter === f.key ? 'on' : ''} onClick={() => update(sel.id, { filter: f.key })}>
                      {f.label}
                    </button>
                  ))}
                </div>
                <div className="sk-row wrap">
                  <button className="icon-btn" title="Move left" aria-label="Move left" disabled={selIndex === 0} onClick={() => move(-1)}>
                    <Icon name="chevron_left" />
                  </button>
                  <button className="icon-btn" title="Move right" aria-label="Move right" disabled={selIndex === pages.length - 1} onClick={() => move(1)}>
                    <Icon name="chevron_right" />
                  </button>
                  <button className="icon-btn" title="Rotate" aria-label="Rotate" onClick={() => update(sel.id, { rot: (sel.rot + 90) % 360 })}>
                    <Icon name="rotate_right" />
                  </button>
                  <button
                    className="icon-btn"
                    title="Adjust corners"
                    aria-label="Adjust corners"
                    onClick={() => {
                      setQueue([sel.id]);
                      setDraft(sel.quad);
                      setStep('crop');
                    }}
                  >
                    <Icon name="crop_free" />
                  </button>
                  <button
                    className="icon-btn"
                    title="Retake"
                    aria-label="Retake"
                    onClick={() => {
                      setReplaceId(sel.id);
                      setStep('capture');
                    }}
                  >
                    <Icon name="replay" />
                  </button>
                  <button className="icon-btn" title="Delete" aria-label="Delete" onClick={remove}>
                    <Icon name="delete" />
                  </button>
                  {pages.length > 1 ? (
                    <Button
                      small
                      kind="ghost"
                      onClick={() => {
                        setPages((ps) => ps.map((p) => (p.filter === sel.filter ? p : { ...p, filter: sel.filter, thumb: undefined, v: p.v + 1 })));
                        toast('Filter used on every page');
                      }}
                    >
                      Use on all
                    </Button>
                  ) : null}
                </div>
              </>
            ) : null}
          </Panel>

          <div className="sk-side">
            <Panel title={`Pages (${pages.length})`}>
              <div className="sk-strip">
                {pages.map((p, i) => (
                  <button key={p.id} className={`sk-thumb${p === sel ? ' on' : ''}`} onClick={() => setSelected(p.id)} aria-label={`Page ${i + 1}`}>
                    {p.thumb ? <img src={p.thumb} alt="" /> : <span className="spinner" />}
                    <b>{cfg.prompts?.[i] ?? i + 1}</b>
                  </button>
                ))}
                {!full ? (
                  <button className="sk-thumb add" onClick={() => setStep('capture')} aria-label="Add page">
                    <Icon name="add_a_photo" />
                    <b>Add</b>
                  </button>
                ) : null}
              </div>
            </Panel>

            {mode === 'card' ? (
              <Panel title="Read the card">
                <LangSelect value={langs} onChange={setLangs} />
                <Button icon="contact_page" onClick={readCard} disabled={task.busy || !pages.length}>
                  Read card
                </Button>
              </Panel>
            ) : (
              <Panel title="Save">
                {mode === 'timestamp' ? (
                  <Field label="Stamp position">
                    <Segmented
                      value={stamp}
                      onChange={setStampPos}
                      options={[
                        { value: 'tl', label: 'Top left' },
                        { value: 'tr', label: 'Top right' },
                        { value: 'bl', label: 'Bottom left' },
                        { value: 'br', label: 'Bottom right' },
                      ]}
                    />
                  </Field>
                ) : null}
                <Field label="File name">
                  <input value={name} onChange={(e) => setName(e.target.value)} />
                </Field>
                <Field label="Save as">
                  <Segmented
                    value={format}
                    onChange={setFormat}
                    options={[
                      { value: 'pdf', label: 'PDF', icon: 'picture_as_pdf' },
                      { value: 'images', label: mode === 'idCards' ? 'Image' : 'Images', icon: 'image' },
                    ]}
                  />
                </Field>
                {format === 'pdf' && mode !== 'idCards' ? (
                  <Field label="Page size">
                    <Segmented
                      value={fit}
                      onChange={setFit}
                      options={[
                        { value: 'A4', label: 'A4' },
                        { value: 'image', label: 'Fit to image' },
                      ]}
                    />
                  </Field>
                ) : null}
                {mode === 'idCards' && pages.length < 2 ? <Note>Add the back side too, or save with the front only.</Note> : null}
                <Button icon="save" onClick={save} disabled={task.busy || pages.some((p) => p.thumb === undefined)}>
                  Save {mode === 'book' ? `${pages.length * 2} pages` : ''}
                </Button>
              </Panel>
            )}
          </div>
        </div>
        <Busy task={task} />
      </div>
    );

  // capture
  const prompt = cfg.prompts?.[replaceId ? pages.findIndex((p) => p.id === replaceId) : pages.length];
  return (
    <div className="sk-tool">
      <div className="sk-row between wrap">
        <span />
        {pages.length && !replaceId ? (
          <Button kind="ghost" small icon="arrow_forward" onClick={finishCapture}>
            Review pages
          </Button>
        ) : null}
        {replaceId ? (
          <Button
            kind="ghost"
            small
            icon="close"
            onClick={() => {
              setReplaceId(null);
              setStep('pages');
            }}
          >
            Cancel retake
          </Button>
        ) : null}
      </div>
      {prompt ? (
        <Note icon="badge">
          <strong>{prompt}</strong>
        </Note>
      ) : (
        <p className="muted sk-small">{cfg.hint}</p>
      )}
      {full ? <Note>All sides are scanned. Review the pages to continue.</Note> : null}

      {input === 'camera' && !full ? (
        cam.error ? (
          <>
            <Note icon="no_photography">{cam.error}</Note>
            <FilePicker accept="image/*" multiple={!cfg.maxPages && !replaceId} onPick={onUpload} label="Upload photos" />
          </>
        ) : (
          <CameraView
            cam={cam}
            controls={
              <>
                <span className="sk-count">{pendingRef.current.length ? `${pendingRef.current.length} new` : ''}</span>
                <button className="sk-shutter" onClick={capture} disabled={!cam.ready || task.busy} aria-label="Take photo" />
                <span className="sk-count right">
                  {pendingRef.current.length && !cfg.maxPages ? (
                    <Button small onClick={finishCapture}>
                      Done
                    </Button>
                  ) : null}
                </span>
              </>
            }
          >
            {cfg.aspect ? <div className="sk-guide card" /> : <div className="sk-guide" />}
            {flash ? <div className="sk-flash" /> : null}
          </CameraView>
        )
      ) : null}
      {input === 'upload' && !full ? (
        <FilePicker accept="image/*" multiple={!cfg.maxPages && !replaceId} onPick={onUpload} label={replaceId ? 'Choose a new photo' : 'Choose photos'} hint="JPG, PNG or WebP photos of your pages" />
      ) : null}
      <Busy task={task} />
    </div>
  );
}

/** The scanning animation: the photo, corner brackets, a sweeping laser line and the steps underneath. */
function ScanFx({ src, stages, at }: { src: string; stages: string[]; at: number }) {
  return (
    <div className="sk-fx" role="status" aria-live="polite">
      <div className="sk-fx-stage">
        <img src={src} alt="" />
        <span className="sk-fx-grid" />
        <span className="sk-fx-laser" />
        <i className="c tl" />
        <i className="c tr" />
        <i className="c bl" />
        <i className="c br" />
      </div>
      <ol className="sk-fx-steps">
        {stages.map((s, i) => (
          <li key={s} className={i < at ? 'done' : i === at ? 'now' : ''}>
            {i < at ? <Icon name="check_circle" /> : i === at ? <span className="spinner" /> : <Icon name="radio_button_unchecked" />}
            {s}
          </li>
        ))}
      </ol>
    </div>
  );
}
