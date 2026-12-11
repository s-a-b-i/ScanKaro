// Best-effort .pptx renderer: text boxes, pictures, solid fills and backgrounds drawn on a canvas.
import { useEffect, useState } from 'react';
import type JSZipType from 'jszip';
import type { ToolProps } from '../types';
import { Busy, Button, FileList, FilePicker, Note, Panel, Result, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { canvasesToSizedPdf, StartAgain } from './common';
import { makeCanvas } from '../../lib/image';
import './scan.css';

const ACCEPT = '.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation';
const OUT_W = 1600;
const EMU_PER_PT = 12700;

type Doc = Document;
type Rels = Map<string, string>;
type Ctx = {
  zip: JSZipType;
  theme: Record<string, string>;
  fonts: { major: string; minor: string };
  scale: number;
  sizes: { title: number; body: number; other: number };
};
type Box = { x: number; y: number; w: number; h: number; rot: number };

const kids = (el: Element | null | undefined, name: string) => (el ? Array.from(el.children).filter((c) => c.localName === name) : []);
const kid = (el: Element | null | undefined, ...path: string[]): Element | null => {
  let cur: Element | null | undefined = el;
  for (const p of path) {
    cur = kids(cur, p)[0];
    if (!cur) return null;
  }
  return cur ?? null;
};
const num = (el: Element | null, attr: string, d = 0) => {
  const v = el?.getAttribute(attr);
  return v != null && v !== '' && !isNaN(Number(v)) ? Number(v) : d;
};
const rid = (el: Element | null) => el?.getAttribute('r:embed') ?? el?.getAttribute('r:id') ?? el?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed') ?? null;

function resolvePath(base: string, target: string) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

async function readXml(zip: JSZipType, path: string): Promise<Doc | null> {
  const f = zip.file(path);
  if (!f) return null;
  return new DOMParser().parseFromString(await f.async('text'), 'application/xml');
}

async function readRels(zip: JSZipType, path: string): Promise<Rels> {
  const dir = path.split('/').slice(0, -1).join('/');
  const name = path.split('/').pop();
  const doc = await readXml(zip, `${dir}/_rels/${name}.rels`);
  const m: Rels = new Map();
  if (!doc) return m;
  for (const r of Array.from(doc.getElementsByTagNameNS('*', 'Relationship'))) {
    if (r.getAttribute('TargetMode') === 'External') continue;
    m.set(r.getAttribute('Id') ?? '', resolvePath(path, r.getAttribute('Target') ?? ''));
  }
  return m;
}

function colorOf(holder: Element | null, c: Ctx): string | null {
  if (!holder) return null;
  const fill = holder.localName === 'solidFill' ? holder : kid(holder, 'solidFill');
  if (!fill) return null;
  const el = fill.children[0];
  if (!el) return null;
  let hex: string | null = null;
  if (el.localName === 'srgbClr') hex = el.getAttribute('val');
  else if (el.localName === 'sysClr') hex = el.getAttribute('lastClr') ?? (el.getAttribute('val') === 'window' ? 'FFFFFF' : '000000');
  else if (el.localName === 'schemeClr') {
    const map: Record<string, string> = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' };
    const v = el.getAttribute('val') ?? '';
    hex = c.theme[map[v] ?? v] ?? null;
  } else if (el.localName === 'prstClr') return el.getAttribute('val');
  if (!hex) return null;
  let col = `#${hex}`;
  const lumMod = kid(el, 'lumMod');
  const lumOff = kid(el, 'lumOff');
  if (lumMod || lumOff) {
    const n = parseInt(hex, 16);
    const mod = num(lumMod, 'val', 100000) / 100000;
    const off = num(lumOff, 'val', 0) / 100000;
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * mod + off * 255))));
    col = `rgb(${ch.join(',')})`;
  }
  const alpha = kid(el, 'alpha');
  if (alpha) {
    const a = num(alpha, 'val', 100000) / 100000;
    const n = parseInt(hex, 16);
    col = `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  return col;
}

function xfrmBox(sp: Element, kind: 'spPr' | 'grpSpPr' = 'spPr'): Box | null {
  const x = kid(sp, kind, 'xfrm') ?? kid(sp, 'xfrm');
  if (!x) return null;
  const off = kid(x, 'off');
  const ext = kid(x, 'ext');
  if (!off || !ext) return null;
  return { x: num(off, 'x'), y: num(off, 'y'), w: num(ext, 'cx'), h: num(ext, 'cy'), rot: num(x, 'rot') / 60000 };
}

type Ph = { type: string; idx: string } | null;
function phOf(sp: Element): Ph {
  const ph = kid(sp, 'nvSpPr', 'nvPr', 'ph') ?? kid(sp, 'nvPicPr', 'nvPr', 'ph');
  if (!ph) return null;
  return { type: ph.getAttribute('type') ?? 'body', idx: ph.getAttribute('idx') ?? '' };
}

function findPh(docs: (Doc | null)[], ph: NonNullable<Ph>): Element | null {
  for (const d of docs) {
    if (!d) continue;
    const sps = Array.from(d.getElementsByTagNameNS('*', 'sp'));
    const byIdx = ph.idx ? sps.find((s) => phOf(s)?.idx === ph.idx) : undefined;
    const norm = (t: string) => (t === 'ctrTitle' ? 'title' : t === 'subTitle' ? 'body' : t);
    const byType = sps.find((s) => {
      const p = phOf(s);
      return p && norm(p.type) === norm(ph.type);
    });
    const hit = byIdx ?? byType;
    if (hit) return hit;
  }
  return null;
}

async function loadImage(c: Ctx, path: string): Promise<CanvasImageSource | null> {
  const f = c.zip.file(path);
  if (!f || /\.(emf|wmf|tiff?)$/i.test(path)) return null;
  const blob = await f.async('blob');
  const typed = /\.svg$/i.test(path) ? new Blob([blob], { type: 'image/svg+xml' }) : blob;
  try {
    if (/\.svg$/i.test(path)) {
      const url = URL.createObjectURL(typed);
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    }
    return await createImageBitmap(typed);
  } catch {
    return null;
  }
}

function fontFamily(face: string | null, c: Ctx) {
  let f = face ?? '+mn-lt';
  if (f.startsWith('+mj')) f = c.fonts.major;
  else if (f.startsWith('+mn')) f = c.fonts.minor;
  return `"${f}", Calibri, Carlito, Arial, sans-serif`;
}

type Run = { text: string; size: number; bold: boolean; italic: boolean; color: string; font: string };

function drawText(g: CanvasRenderingContext2D, sp: Element, inherited: Element | null, box: Box, c: Ctx, ph: Ph) {
  const body = kid(sp, 'txBody');
  if (!body) return;
  const bodyPr = kid(body, 'bodyPr');
  const ibodyPr = inherited ? kid(inherited, 'txBody', 'bodyPr') : null;
  const anchor = bodyPr?.getAttribute('anchor') ?? ibodyPr?.getAttribute('anchor') ?? (ph?.type === 'title' || ph?.type === 'ctrTitle' ? 'ctr' : 't');
  const fontScale = num(kid(bodyPr, 'normAutofit'), 'fontScale', 100000) / 100000;
  const s = c.scale;
  const l = num(bodyPr, 'lIns', 91440) * s;
  const r = num(bodyPr, 'rIns', 91440) * s;
  const t = num(bodyPr, 'tIns', 45720) * s;
  const b = num(bodyPr, 'bIns', 45720) * s;
  const isTitle = ph?.type === 'title' || ph?.type === 'ctrTitle';
  const isBody = ph && !isTitle && ph.type !== 'sldNum' && ph.type !== 'dt' && ph.type !== 'ftr';
  const defSize = isTitle ? c.sizes.title : isBody ? c.sizes.body : c.sizes.other;
  const lst = kid(body, 'lstStyle', 'lvl1pPr', 'defRPr') ?? (inherited ? kid(inherited, 'txBody', 'lstStyle', 'lvl1pPr', 'defRPr') : null);
  const baseSize = num(lst, 'sz', defSize * 100) / 100;
  const defColor = colorOf(lst, c) ?? (c.theme.dk1 ? `#${c.theme.dk1}` : '#000000');
  const maxW = box.w * s - l - r;

  type LineOut = { runs: { text: string; run: Run; w: number }[]; w: number; h: number; align: string; indent: number };
  const lines: LineOut[] = [];
  for (const p of kids(body, 'p')) {
    const pPr = kid(p, 'pPr');
    const align = pPr?.getAttribute('algn') ?? 'l';
    const lvl = num(pPr, 'lvl', 0);
    const endSize = num(kid(p, 'endParaRPr'), 'sz', baseSize * 100) / 100;
    const runs: Run[] = [];
    for (const el of Array.from(p.children)) {
      if (el.localName !== 'r' && el.localName !== 'fld' && el.localName !== 'br') continue;
      if (el.localName === 'br') {
        runs.push({ text: '\n', size: endSize, bold: false, italic: false, color: defColor, font: fontFamily(null, c) });
        continue;
      }
      const rPr = kid(el, 'rPr');
      runs.push({
        text: kid(el, 't')?.textContent ?? '',
        size: (num(rPr, 'sz', baseSize * 100) / 100) * fontScale,
        bold: rPr?.getAttribute('b') === '1' || rPr?.getAttribute('b') === 'true',
        italic: rPr?.getAttribute('i') === '1' || rPr?.getAttribute('i') === 'true',
        color: colorOf(rPr, c) ?? defColor,
        font: fontFamily(kid(rPr, 'latin')?.getAttribute('typeface') ?? (isTitle ? '+mj-lt' : '+mn-lt'), c),
      });
    }
    const hasText = runs.some((x) => x.text.trim());
    const bullet = hasText && !kid(pPr, 'buNone') && !!(kid(pPr, 'buChar') || (ph && (ph.type === 'body' || ph.type === 'obj')));
    const buChar = kid(pPr, 'buChar')?.getAttribute('char') ?? '•';
    const indent = lvl * 0.375 * 914400 * s;
    if (bullet && runs[0]) runs.unshift({ ...runs[0], text: `${buChar} ` });
    // wrap into lines
    let cur: LineOut = { runs: [], w: 0, h: endSize * fontScale, align, indent };
    const push = () => {
      lines.push(cur);
      cur = { runs: [], w: 0, h: endSize * fontScale, align, indent };
    };
    for (const run of runs) {
      g.font = `${run.italic ? 'italic ' : ''}${run.bold ? 'bold ' : ''}${run.size * EMU_PER_PT * s}px ${run.font}`;
      if (run.text === '\n') {
        push();
        continue;
      }
      for (const word of run.text.split(/(\s+)/)) {
        if (!word) continue;
        const w = g.measureText(word).width;
        if (cur.w + w > maxW - indent && cur.runs.length && word.trim()) push();
        if (!cur.runs.length && !word.trim()) continue;
        cur.runs.push({ text: word, run, w });
        cur.w += w;
        cur.h = Math.max(cur.h, run.size);
      }
    }
    push();
  }
  const lineH = (pt: number) => pt * EMU_PER_PT * s * 1.2;
  const total = lines.reduce((sum, ln) => sum + lineH(ln.h), 0);
  const top = box.y * s + t;
  const avail = box.h * s - t - b;
  let y = anchor === 'ctr' ? top + (avail - total) / 2 : anchor === 'b' ? top + avail - total : top;
  g.textBaseline = 'alphabetic';
  for (const ln of lines) {
    const lh = lineH(ln.h);
    const startX = box.x * s + l + ln.indent;
    const room = maxW - ln.indent;
    let x = ln.align === 'ctr' ? startX + (room - ln.w) / 2 : ln.align === 'r' ? startX + room - ln.w : startX;
    const base = y + lh * 0.8;
    for (const part of ln.runs) {
      const run = part.run;
      g.font = `${run.italic ? 'italic ' : ''}${run.bold ? 'bold ' : ''}${run.size * EMU_PER_PT * s}px ${run.font}`;
      g.fillStyle = run.color;
      g.fillText(part.text, x, base);
      x += part.w;
    }
    y += lh;
  }
}

async function drawShapes(g: CanvasRenderingContext2D, tree: Element, c: Ctx, rels: Rels, inheritDocs: (Doc | null)[], map: (b: Box) => Box, isMaster = false) {
  for (const el of Array.from(tree.children)) {
    const name = el.localName;
    if (name === 'grpSp') {
      const x = kid(el, 'grpSpPr', 'xfrm');
      const off = kid(x, 'off');
      const ext = kid(x, 'ext');
      const chOff = kid(x, 'chOff');
      const chExt = kid(x, 'chExt');
      if (off && ext && chOff && chExt) {
        const sx = num(ext, 'cx') / (num(chExt, 'cx') || 1);
        const sy = num(ext, 'cy') / (num(chExt, 'cy') || 1);
        const inner = (b: Box): Box =>
          map({ x: num(off, 'x') + (b.x - num(chOff, 'x')) * sx, y: num(off, 'y') + (b.y - num(chOff, 'y')) * sy, w: b.w * sx, h: b.h * sy, rot: b.rot });
        await drawShapes(g, el, c, rels, inheritDocs, inner, isMaster);
      } else await drawShapes(g, el, c, rels, inheritDocs, map, isMaster);
      continue;
    }
    if (name !== 'sp' && name !== 'pic') continue;
    const ph = phOf(el);
    if (isMaster && ph) continue; // layout/master placeholders are prompts, not content
    const inherited = ph ? findPh(inheritDocs, ph) : null;
    const raw = xfrmBox(el) ?? (inherited ? xfrmBox(inherited) : null);
    if (!raw) continue;
    const box = map(raw);
    const s = c.scale;
    g.save();
    if (box.rot) {
      const cx = (box.x + box.w / 2) * s;
      const cy = (box.y + box.h / 2) * s;
      g.translate(cx, cy);
      g.rotate((box.rot * Math.PI) / 180);
      g.translate(-cx, -cy);
    }
    if (name === 'pic') {
      const blip = kid(el, 'blipFill', 'blip');
      const path = rels.get(rid(blip) ?? '');
      const img = path ? await loadImage(c, path) : null;
      if (img) {
        const src = kid(el, 'blipFill', 'srcRect');
        const iw = (img as { width: number }).width;
        const ih = (img as { height: number }).height;
        const cl = num(src, 'l') / 100000;
        const ct = num(src, 't') / 100000;
        const cr = num(src, 'r') / 100000;
        const cb = num(src, 'b') / 100000;
        g.drawImage(img, iw * cl, ih * ct, iw * (1 - cl - cr), ih * (1 - ct - cb), box.x * s, box.y * s, box.w * s, box.h * s);
      }
    } else {
      const spPr = kid(el, 'spPr');
      const fill = colorOf(spPr, c) ?? (inherited && !kid(spPr, 'noFill') ? colorOf(kid(inherited, 'spPr'), c) : null);
      const geom = kid(spPr, 'prstGeom')?.getAttribute('prst') ?? 'rect';
      const path = () => {
        g.beginPath();
        if (geom === 'ellipse') g.ellipse((box.x + box.w / 2) * s, (box.y + box.h / 2) * s, (box.w / 2) * s, (box.h / 2) * s, 0, 0, Math.PI * 2);
        else if (geom === 'roundRect') g.roundRect(box.x * s, box.y * s, box.w * s, box.h * s, Math.min(box.w, box.h) * s * 0.16);
        else if (geom === 'line') {
          g.moveTo(box.x * s, box.y * s);
          g.lineTo((box.x + box.w) * s, (box.y + box.h) * s);
        } else g.rect(box.x * s, box.y * s, box.w * s, box.h * s);
      };
      if (fill && geom !== 'line') {
        path();
        g.fillStyle = fill;
        g.fill();
      }
      const ln = kid(spPr, 'ln');
      const stroke = ln && !kid(ln, 'noFill') ? colorOf(ln, c) : null;
      if (stroke) {
        path();
        g.strokeStyle = stroke;
        g.lineWidth = Math.max(1, num(ln, 'w', 12700) * s);
        g.stroke();
      }
      drawText(g, el, inherited, box, c, ph);
    }
    g.restore();
  }
}

async function drawBackground(g: CanvasRenderingContext2D, docs: { doc: Doc | null; rels: Rels }[], c: Ctx, W: number, H: number) {
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, H);
  for (const { doc, rels } of docs) {
    const bg = doc?.getElementsByTagNameNS('*', 'bg')[0];
    if (!bg) continue;
    const bgPr = kid(bg, 'bgPr');
    const solid = colorOf(bgPr, c);
    if (solid) {
      g.fillStyle = solid;
      g.fillRect(0, 0, W, H);
      return;
    }
    const grad = kid(bgPr, 'gradFill');
    if (grad) {
      const stops = grad.getElementsByTagNameNS('*', 'gs');
      const lg = g.createLinearGradient(0, 0, 0, H);
      for (const gs of Array.from(stops)) {
        const col = colorOf({ localName: 'solidFill', children: gs.children } as unknown as Element, c);
        if (col) lg.addColorStop(num(gs, 'pos') / 100000, col);
      }
      g.fillStyle = lg;
      g.fillRect(0, 0, W, H);
      return;
    }
    const blip = kid(bgPr, 'blipFill', 'blip');
    const path = blip ? rels.get(rid(blip) ?? '') : undefined;
    if (path) {
      const img = await loadImage(c, path);
      if (img) {
        g.drawImage(img, 0, 0, W, H);
        return;
      }
    }
    const ref = kid(bg, 'bgRef');
    const refCol = ref ? colorOf({ localName: 'solidFill', children: ref.children } as unknown as Element, c) : null;
    if (refCol) {
      g.fillStyle = refCol;
      g.fillRect(0, 0, W, H);
      return;
    }
  }
}

export async function renderPptx(blob: Blob, onSlide: (d: number, t: number) => void) {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const pres = await readXml(zip, 'ppt/presentation.xml');
  if (!pres) throw new Error('This does not look like a PowerPoint (.pptx) file.');
  const sz = pres.getElementsByTagNameNS('*', 'sldSz')[0];
  const cx = num(sz, 'cx', 12192000);
  const cy = num(sz, 'cy', 6858000);
  const presRels = await readRels(zip, 'ppt/presentation.xml');
  const slidePaths = Array.from(pres.getElementsByTagNameNS('*', 'sldId'))
    .map((s) => presRels.get(rid(s) ?? '') ?? '')
    .filter(Boolean);

  const theme: Record<string, string> = {};
  const fonts = { major: 'Calibri Light', minor: 'Calibri' };
  const themePath = Object.keys(zip.files).find((p) => /^ppt\/theme\/theme\d+\.xml$/.test(p));
  if (themePath) {
    const t = await readXml(zip, themePath);
    const scheme = t?.getElementsByTagNameNS('*', 'clrScheme')[0];
    for (const el of Array.from(scheme?.children ?? [])) {
      const v = el.children[0];
      if (v) theme[el.localName] = v.getAttribute('val') && v.localName === 'srgbClr' ? v.getAttribute('val')! : v.getAttribute('lastClr') ?? '000000';
    }
    const maj = t?.getElementsByTagNameNS('*', 'majorFont')[0];
    const min = t?.getElementsByTagNameNS('*', 'minorFont')[0];
    fonts.major = kid(maj, 'latin')?.getAttribute('typeface') || fonts.major;
    fonts.minor = kid(min, 'latin')?.getAttribute('typeface') || fonts.minor;
  }

  const W = OUT_W;
  const H = Math.round((OUT_W * cy) / cx);
  const out: HTMLCanvasElement[] = [];
  const masters = new Map<string, Doc | null>();
  for (const [i, path] of slidePaths.entries()) {
    const slide = await readXml(zip, path);
    if (!slide) continue;
    const rels = await readRels(zip, path);
    const layoutPath = [...rels.values()].find((p) => /slideLayouts\//.test(p));
    const layout = layoutPath ? await readXml(zip, layoutPath) : null;
    const layoutRels = layoutPath ? await readRels(zip, layoutPath) : new Map<string, string>();
    const masterPath = [...layoutRels.values()].find((p) => /slideMasters\//.test(p));
    if (masterPath && !masters.has(masterPath)) masters.set(masterPath, await readXml(zip, masterPath));
    const master = masterPath ? masters.get(masterPath) ?? null : null;
    const masterRels = masterPath ? await readRels(zip, masterPath) : new Map<string, string>();

    const size = (style: string, d: number) => {
      const el = master?.getElementsByTagNameNS('*', style)[0];
      return num(kid(el, 'lvl1pPr', 'defRPr'), 'sz', d * 100) / 100;
    };
    const c: Ctx = {
      zip,
      theme,
      fonts,
      scale: W / cx,
      sizes: { title: size('titleStyle', 44), body: size('bodyStyle', 28), other: size('otherStyle', 18) },
    };
    const [canvas, g] = makeCanvas(W, H);
    await drawBackground(
      g,
      [
        { doc: slide, rels },
        { doc: layout, rels: layoutRels },
        { doc: master, rels: masterRels },
      ],
      c,
      W,
      H,
    );
    const id = (b: Box) => b;
    const showMaster = slide.documentElement.getAttribute('showMasterSp') !== '0';
    if (showMaster && master) {
      const tree = master.getElementsByTagNameNS('*', 'spTree')[0];
      if (tree) await drawShapes(g, tree, c, masterRels, [], id, true);
    }
    if (showMaster && layout) {
      const tree = layout.getElementsByTagNameNS('*', 'spTree')[0];
      if (tree) await drawShapes(g, tree, c, layoutRels, [master], id, true);
    }
    const tree = slide.getElementsByTagNameNS('*', 'spTree')[0];
    if (tree) await drawShapes(g, tree, c, rels, [layout, master], id);
    out.push(canvas);
    onSlide(i + 1, slidePaths.length);
  }
  return { canvases: out, pageSize: [(cx / EMU_PER_PT), (cy / EMU_PER_PT)] as [number, number] };
}

export default function PptToPdf({ tool }: ToolProps) {
  const [file, setFile] = useState<PickedFile | null>(null);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();
  const initial = useInitialFiles();
  useEffect(() => {
    if (initial?.[0]) setFile(initial[0]);
  }, [initial]);

  const run = () =>
    void task.run(async () => {
      if (!file) return;
      if (/\.ppt$/i.test(file.name)) throw new Error('Old .ppt files are not supported. Save it as .pptx first.');
      const { canvases, pageSize } = await renderPptx(file.blob, (d, t) => {
        task.setLabel(`Slide ${d} of ${t}`);
        task.setProgress(d / t);
      });
      if (!canvases.length) throw new Error('No slides were found in this file.');
      task.setLabel('Making the PDF…');
      const blob = await canvasesToSizedPdf(canvases, canvases.map(() => pageSize), 0.9);
      setOut([{ name: `${baseName(file.name)}.pdf`, blob }]);
    }, 'Reading the slides…');

  if (out)
    return (
      <div className="sk-tool">
        <Result files={out} source={tool.label} />
        <StartAgain
          onClick={() => {
            setOut(null);
            setFile(null);
          }}
        />
      </div>
    );

  return (
    <div className="sk-tool">
      {file ? (
        <Panel>
          <FileList files={[file]} onChange={(f) => setFile(f[0] ?? null)} />
        </Panel>
      ) : (
        <FilePicker accept={ACCEPT} onPick={(f) => setFile(f[0])} label="Choose a PowerPoint file" hint=".pptx files" />
      )}
      <Panel>
        <Note>Text, pictures, colours and backgrounds are drawn in your browser. Charts, tables, SmartArt and effects are left out, so check the result.</Note>
        <Button icon="picture_as_pdf" onClick={run} disabled={!file || task.busy}>
          Convert to PDF
        </Button>
      </Panel>
      <Busy task={task} />
    </div>
  );
}
