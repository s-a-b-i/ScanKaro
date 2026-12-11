import { useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, Field, FilePicker, Note, Panel, Range, Result, useTask, type PickedFile } from '../../lib/ui';
import { blobToCanvas, canvasToBlob, makeCanvas } from '../../lib/image';
import { PDFDocument, pdfBlob } from '../../lib/pdf';
import { IMAGE_ACCEPT, StartAgain, cutOut, openImage, usePicked } from './common';

const DPI = 300;
type Preset = { key: string; label: string; w: number; h: number; unit: 'mm' | 'in'; head: number };
const PRESETS: Preset[] = [
  { key: 'passport', label: 'Passport 35 × 45 mm', w: 35, h: 45, unit: 'mm', head: 0.72 },
  { key: 'us', label: 'US passport / visa 2 × 2 in', w: 2, h: 2, unit: 'in', head: 0.6 },
  { key: 'schengen', label: 'Schengen visa 35 × 45 mm', w: 35, h: 45, unit: 'mm', head: 0.74 },
  { key: 'india', label: 'India 35 × 45 mm', w: 35, h: 45, unit: 'mm', head: 0.72 },
  { key: 'cnic', label: 'Pakistan CNIC 35 × 45 mm', w: 35, h: 45, unit: 'mm', head: 0.72 },
  { key: 'china', label: 'China 33 × 48 mm', w: 33, h: 48, unit: 'mm', head: 0.64 },
  { key: 'uk', label: 'UK 35 × 45 mm', w: 35, h: 45, unit: 'mm', head: 0.72 },
  { key: 'canada', label: 'Canada 50 × 70 mm', w: 50, h: 70, unit: 'mm', head: 0.48 },
  { key: 'custom', label: 'Custom size', w: 35, h: 45, unit: 'mm', head: 0.7 },
];
const BGS = [
  { value: '#ffffff', label: 'White' },
  { value: '#f5f3ee', label: 'Off-white' },
  { value: '#cfe3f7', label: 'Light blue' },
  { value: '#e3e5e8', label: 'Light grey' },
  { value: '#d0112b', label: 'Red' },
];

const toPx = (v: number, unit: 'mm' | 'in') => Math.round((unit === 'mm' ? v / 25.4 : v) * DPI);
type Frame = { zoom: number; ox: number; oy: number };

/** Draw the cut-out person onto a frame of w × h. */
function render(cut: HTMLCanvasElement, w: number, h: number, f: Frame, bg: string): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  const base = Math.max(w / cut.width, h / cut.height);
  const dw = cut.width * base * f.zoom;
  const dh = cut.height * base * f.zoom;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cut, w / 2 + f.ox * w - dw / 2, h / 2 + f.oy * h - dh / 2, dw, dh);
  return c;
}

/** First guess: top of the head near the top of the frame, shoulders filling the width. */
function autoFrame(cut: HTMLCanvasElement, w: number, h: number, head: number): Frame {
  const s = Math.min(1, 300 / Math.max(cut.width, cut.height));
  const [c, ctx] = makeCanvas(cut.width * s, cut.height * s);
  ctx.drawImage(cut, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let top = -1;
  let minX = c.width;
  let maxX = 0;
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++)
      if (d[(y * c.width + x) * 4 + 3] > 128) {
        if (top < 0) top = y;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
      }
  if (top < 0) return { zoom: 1, ox: 0, oy: 0 };
  // Head width from the band just under the crown.
  let hMin = c.width;
  let hMax = 0;
  const band = Math.round(top + (c.height - top) * 0.12);
  for (let x = 0; x < c.width; x++) if (d[(band * c.width + x) * 4 + 3] > 128) (hMin = Math.min(hMin, x)), (hMax = Math.max(hMax, x));
  const headW = Math.max(1, hMax - hMin) / s;
  const headCx = (hMin + hMax) / 2 / s;
  const base = Math.max(w / cut.width, h / cut.height);
  // A head is about 0.75 as wide as it is tall.
  const wantHeadPx = head * h * 0.75;
  const zoom = Math.max(0.3, Math.min(6, wantHeadPx / (headW * base)));
  const k = base * zoom;
  const topMargin = (1 - head) * 0.4 * h;
  // Solve for offsets so headCx sits in the middle and the crown at topMargin.
  const dw = cut.width * k;
  const dh = cut.height * k;
  const ox = (dw / 2 - headCx * k) / w;
  const topY = h / 2 - dh / 2 + (top / s) * k;
  const oy = (topMargin - topY) / h;
  return { zoom, ox, oy };
}

/** Write 300 dpi into a canvas JPEG's JFIF header so print apps use the right size. */
async function withDpi(blob: Blob, dpi: number): Promise<Blob> {
  const b = new Uint8Array(await blob.arrayBuffer());
  if (b[2] === 0xff && b[3] === 0xe0 && b[6] === 0x4a && b[7] === 0x46 && b[8] === 0x49 && b[9] === 0x46) {
    b[13] = 1;
    b[14] = dpi >> 8;
    b[15] = dpi & 255;
    b[16] = dpi >> 8;
    b[17] = dpi & 255;
  }
  return new Blob([b], { type: 'image/jpeg' });
}

function makeSheet(photo: HTMLCanvasElement): { sheet: HTMLCanvasElement; count: number } {
  const gap = 24;
  const margin = 36;
  const fit = (W: number, H: number) => {
    const cols = Math.floor((W - 2 * margin + gap) / (photo.width + gap));
    const rows = Math.floor((H - 2 * margin + gap) / (photo.height + gap));
    return { W, H, cols, rows, n: Math.max(0, cols) * Math.max(0, rows) };
  };
  const a = fit(1800, 1200);
  const b = fit(1200, 1800);
  const g = a.n >= b.n ? a : b;
  const [c, ctx] = makeCanvas(g.W, g.H);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  const cols = Math.max(1, g.cols);
  const rows = Math.max(1, g.rows);
  const gw = cols * photo.width + (cols - 1) * gap;
  const gh = rows * photo.height + (rows - 1) * gap;
  const x0 = Math.round((g.W - gw) / 2);
  const y0 = Math.round((g.H - gh) / 2);
  ctx.strokeStyle = '#b8bec8';
  ctx.lineWidth = 2;
  for (let r = 0; r < rows; r++)
    for (let col = 0; col < cols; col++) {
      const x = x0 + col * (photo.width + gap);
      const y = y0 + r * (photo.height + gap);
      ctx.drawImage(photo, x, y);
      ctx.strokeRect(x - 1, y - 1, photo.width + 2, photo.height + 2);
    }
  return { sheet: c, count: Math.max(1, g.n) };
}

function Camera({ onShot, onCancel }: { onShot: (f: PickedFile) => void; onCancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (video.current) {
          video.current.srcObject = stream;
          await video.current.play();
        }
      } catch {
        setErr('Could not open the camera. Allow camera access, or choose a photo instead.');
      }
    })();
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, []);
  const shoot = async () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const [c, ctx] = makeCanvas(v.videoWidth, v.videoHeight);
    ctx.drawImage(v, 0, 0);
    onShot({ name: 'Camera photo.jpg', blob: await canvasToBlob(c, 'image/jpeg', 0.95) });
  };
  return (
    <div className="ik-stack">
      {err ? <Note icon="no_photography">{err}</Note> : <video ref={video} className="ik-video" playsInline muted />}
      <Note>Face the camera, plain light, no glasses glare. Keep your shoulders in the shot.</Note>
      <div className="ik-row">
        {!err ? (
          <Button icon="photo_camera" onClick={() => void shoot()}>
            Take photo
          </Button>
        ) : null}
        <Button kind="ghost" onClick={onCancel}>
          Back
        </Button>
      </div>
    </div>
  );
}

function Framer({ file, onDone }: { file: PickedFile; onDone: (out: PickedFile[]) => void }) {
  const task = useTask();
  const [cut, setCut] = useState<HTMLCanvasElement | null>(null);
  const [presetKey, setPresetKey] = useState('passport');
  const [cw, setCw] = useState(35);
  const [ch, setCh] = useState(45);
  const [unit, setUnit] = useState<'mm' | 'in'>('mm');
  const [bg, setBg] = useState('#ffffff');
  const [frame, setFrame] = useState<Frame>({ zoom: 1, ox: 0, oy: 0 });
  const view = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; f: Frame } | null>(null);

  const preset = PRESETS.find((p) => p.key === presetKey)!;
  const pw = presetKey === 'custom' ? toPx(cw || 1, unit) : toPx(preset.w, preset.unit);
  const ph = presetKey === 'custom' ? toPx(ch || 1, unit) : toPx(preset.h, preset.unit);

  useEffect(() => {
    void task.run(async () => {
      const o = await openImage(file, 2400);
      const png = await canvasToBlob(o, 'image/png');
      const res = await cutOut(png, (label, frac) => {
        task.setLabel(label);
        task.setProgress(frac);
      });
      setCut(await blobToCanvas(res));
    }, 'Getting ready…');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  // Re-guess the framing when the photo or the size changes.
  useEffect(() => {
    if (cut) setFrame(autoFrame(cut, pw, ph, preset.head));
  }, [cut, pw, ph, preset.head]);

  useEffect(() => {
    const el = view.current;
    if (!el || !cut) return;
    const w = 480;
    const h = Math.round((w * ph) / pw);
    const c = render(cut, w, h, frame, bg);
    el.width = w;
    el.height = h;
    el.getContext('2d')!.drawImage(c, 0, 0);
  }, [cut, frame, bg, pw, ph]);

  if (!cut)
    return (
      <div className="ik-stack">
        <Busy task={task} />
        {task.busy ? <p className="muted ik-small">The background is removed on your device. The first time, about 40 MB of model files are downloaded.</p> : null}
      </div>
    );

  const head = preset.head;
  const ry = (head / 2) * 100;
  const cy = (1 - head) * 40 + ry;

  const save = () =>
    task.run(async () => {
      const photo = render(cut, pw, ph, frame, bg);
      const photoBlob = await withDpi(await canvasToBlob(photo, 'image/jpeg', 0.95), DPI);
      const { sheet, count } = makeSheet(photo);
      const sheetBlob = await withDpi(await canvasToBlob(sheet, 'image/jpeg', 0.95), DPI);
      const pdf = await PDFDocument.create();
      const img = await pdf.embedJpg(new Uint8Array(await sheetBlob.arrayBuffer()));
      const page = pdf.addPage([(sheet.width * 72) / DPI, (sheet.height * 72) / DPI]);
      page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
      const label = presetKey === 'custom' ? `${cw}x${ch}${unit}` : preset.label.split(' ')[0];
      onDone([
        { name: `ID photo ${label}.jpg`, blob: photoBlob },
        { name: `ID photo sheet 4x6 (${count} copies).jpg`, blob: sheetBlob },
        { name: `ID photo sheet 4x6 (${count} copies).pdf`, blob: pdfBlob(await pdf.save()) },
      ]);
    }, 'Making your photos…');

  return (
    <div className="ik-stack">
      <div className="ik-id-wrap">
        <div
          className="ik-id-frame"
          style={{ aspectRatio: `${pw} / ${ph}` }}
          onPointerDown={(e) => {
            (e.currentTarget as Element).setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, f: frame };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const r = (e.currentTarget as Element).getBoundingClientRect();
            setFrame({ ...d.f, ox: d.f.ox + (e.clientX - d.x) / r.width, oy: d.f.oy + (e.clientY - d.y) / r.height });
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onWheel={(e) => setFrame((f) => ({ ...f, zoom: Math.max(0.3, Math.min(6, f.zoom * (e.deltaY < 0 ? 1.05 : 0.95))) }))}
        >
          <canvas ref={view} />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <ellipse cx="50" cy={cy} rx={((head * 0.75 * ph) / pw / 2) * 100} ry={ry} />
            <line x1="0" x2="100" y1={(1 - head) * 40} y2={(1 - head) * 40} />
            <line x1="0" x2="100" y1={(1 - head) * 40 + head * 100} y2={(1 - head) * 40 + head * 100} />
          </svg>
        </div>
      </div>
      <p className="muted ik-small">Drag to move. Fit the top of the head to the upper line and the chin to the lower line.</p>
      <Panel>
        <Range label="Zoom" value={Math.round(frame.zoom * 100)} min={30} max={600} step={2} onChange={(v) => setFrame((f) => ({ ...f, zoom: v / 100 }))} suffix="%" />
        <Field label="Size">
          <select value={presetKey} onChange={(e) => setPresetKey(e.target.value)}>
            {PRESETS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        {presetKey === 'custom' ? (
          <div className="ik-grid3">
            <Field label="Width">
              <input type="number" min={0.5} step={0.1} value={cw} onChange={(e) => setCw(Number(e.target.value))} />
            </Field>
            <Field label="Height">
              <input type="number" min={0.5} step={0.1} value={ch} onChange={(e) => setCh(Number(e.target.value))} />
            </Field>
            <Field label="Unit">
              <select value={unit} onChange={(e) => setUnit(e.target.value as 'mm' | 'in')}>
                <option value="mm">mm</option>
                <option value="in">in</option>
              </select>
            </Field>
          </div>
        ) : null}
        <Field label="Background">
          <div className="ik-swatches">
            {BGS.map((b) => (
              <button key={b.value} type="button" className={`ik-swatch${bg === b.value ? ' on' : ''}`} style={{ background: b.value }} onClick={() => setBg(b.value)} title={b.label} aria-label={b.label} />
            ))}
          </div>
        </Field>
        <p className="muted ik-small">
          {pw} × {ph} px at {DPI} dpi
        </p>
      </Panel>
      <Note>Check your country's rules: plain face, eyes open, no shadows. Some offices still ask for a printed photo from a studio.</Note>
      <Busy task={task} />
      <div className="ik-row">
        <Button icon="check" disabled={task.busy || pw < 30 || ph < 30 || pw > 6000 || ph > 6000} onClick={() => void save()}>
          Make photos
        </Button>
        <Button kind="ghost" icon="center_focus_strong" onClick={() => setFrame(autoFrame(cut, pw, ph, preset.head))}>
          Auto frame
        </Button>
      </div>
    </div>
  );
}

export default function IdPhoto({ tool }: ToolProps) {
  const [files, setFiles] = usePicked();
  const [camera, setCamera] = useState(false);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const reset = () => {
    setFiles([]);
    setOut(null);
    setCamera(false);
  };
  if (out)
    return (
      <div className="ik-stack">
        <Result files={out} source={tool.label} />
        <StartAgain onClick={reset} />
      </div>
    );
  if (camera && !files.length) return <Camera onShot={(f) => setFiles([f])} onCancel={() => setCamera(false)} />;
  if (!files.length)
    return (
      <div className="ik-stack">
        <FilePicker accept={IMAGE_ACCEPT} onPick={setFiles} label="Choose a photo of yourself" hint="Face the camera with your shoulders in the shot" />
      </div>
    );
  return <Framer file={files[0]} onDone={setOut} />;
}
