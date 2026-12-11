// Make a signature: draw it, type it, or upload a picture of it. Gives a trimmed PNG data URL.
import { useEffect, useRef, useState } from 'react';
import { Button, Icon, Modal, Segmented } from '../../lib/ui';
import './editor.css';

export type Signature = { src: string; w: number; h: number };

const KEY = 'doitall.signatures';
export function savedSignatures(): Signature[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
}
export function rememberSignature(sig: Signature) {
  const list = [sig, ...savedSignatures().filter((s) => s.src !== sig.src)].slice(0, 4);
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // storage full: fine, it just is not remembered
  }
}
export function forgetSignature(src: string) {
  localStorage.setItem(KEY, JSON.stringify(savedSignatures().filter((s) => s.src !== src)));
}

const INKS = ['#111111', '#1d4ed8', '#b91c1c'];
const FONTS: { label: string; css: string; italic?: boolean }[] = [
  { label: 'Script', css: "'Segoe Script', 'Snell Roundhand', 'Brush Script MT', cursive" },
  { label: 'Brush', css: "'Brush Script MT', 'Segoe Script', cursive", italic: true },
  { label: 'Hand', css: "'Lucida Handwriting', 'Bradley Hand', 'Segoe Print', cursive" },
  { label: 'Italic', css: "Georgia, 'Times New Roman', serif", italic: true },
];

/** Crop a canvas to its non-transparent pixels (with a little padding). */
function trim(c: HTMLCanvasElement): Signature | null {
  const ctx = c.getContext('2d')!;
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  const pad = 6;
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(width - 1, x1 + pad);
  y1 = Math.min(height - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d')!.drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return { src: out.toDataURL('image/png'), w: out.width, h: out.height };
}

function DrawPad({ color, onChange }: { color: string; onChange: (c: HTMLCanvasElement | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef<[number, number] | null>(null);
  const dirty = useRef(false);
  useEffect(() => {
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    const k = Math.min(3, window.devicePixelRatio || 1) * 1.5;
    c.width = Math.round(r.width * k);
    c.height = Math.round(r.height * k);
    const ctx = c.getContext('2d')!;
    ctx.scale(k, k);
  }, []);
  const pos = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const line = (a: [number, number], b: [number, number], w: number) => {
    const ctx = ref.current!.getContext('2d')!;
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  };
  return (
    <div className="sig-pad-wrap">
      <canvas
        ref={ref}
        className="sig-pad"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = pos(e);
          line(last.current, [last.current[0] + 0.01, last.current[1]], 2.6);
        }}
        onPointerMove={(e) => {
          if (!last.current) return;
          const p = pos(e);
          const d = Math.hypot(p[0] - last.current[0], p[1] - last.current[1]);
          line(last.current, p, Math.max(1.6, 3.2 - d / 12)); // a touch thinner when moving fast
          last.current = p;
        }}
        onPointerUp={() => {
          last.current = null;
          dirty.current = true;
          onChange(ref.current);
        }}
        onPointerCancel={() => (last.current = null)}
      />
      <span className="sig-line" />
      <button
        type="button"
        className="icon-btn sig-clear"
        aria-label="Clear"
        title="Clear"
        onClick={() => {
          const c = ref.current!;
          c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
          onChange(null);
        }}
      >
        <Icon name="ink_eraser" />
      </button>
    </div>
  );
}

function typed(text: string, font: (typeof FONTS)[number], color: string): HTMLCanvasElement {
  const size = 110;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const spec = `${font.italic ? 'italic ' : ''}${size}px ${font.css}`;
  ctx.font = spec;
  c.width = Math.ceil(ctx.measureText(text).width + size);
  c.height = Math.ceil(size * 1.8);
  ctx.font = spec;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, size / 2, c.height / 2);
  return c;
}

async function uploaded(file: Blob, clearWhite: boolean): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * s));
  c.height = Math.max(1, Math.round(bmp.height * s));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  if (clearWhite) {
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      // light paper -> clear, dark ink -> solid, soft edge in between
      const a = lum > 205 ? 0 : lum < 140 ? 255 : Math.round(((205 - lum) / 65) * 255);
      d[i + 3] = Math.min(d[i + 3], a);
    }
    ctx.putImageData(img, 0, 0);
  }
  return c;
}

export function SignatureModal({ onDone, onClose }: { onDone: (s: Signature) => void; onClose: () => void }) {
  const [mode, setMode] = useState<'draw' | 'type' | 'upload'>('draw');
  const [color, setColor] = useState(INKS[0]);
  const [drawn, setDrawn] = useState<HTMLCanvasElement | null>(null);
  const [text, setText] = useState('');
  const [font, setFont] = useState(0);
  const [file, setFile] = useState<Blob | null>(null);
  const [clearWhite, setClearWhite] = useState(true);
  const [preview, setPreview] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mode !== 'upload' || !file) return setPreview(null);
    let alive = true;
    void uploaded(file, clearWhite).then((c) => alive && setPreview(c.toDataURL('image/png')));
    return () => {
      alive = false;
    };
  }, [mode, file, clearWhite]);

  const finish = async () => {
    let c: HTMLCanvasElement | null = null;
    if (mode === 'draw') c = drawn;
    else if (mode === 'type' && text.trim()) c = typed(text.trim(), FONTS[font], color);
    else if (mode === 'upload' && file) c = await uploaded(file, clearWhite);
    const sig = c ? trim(c) : null;
    if (!sig) return;
    rememberSignature(sig);
    onDone(sig);
  };
  const ready = mode === 'draw' ? !!drawn : mode === 'type' ? !!text.trim() : !!file;

  return (
    <Modal title="New signature" onClose={onClose}>
      <div className="pdf-stack">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'draw', label: 'Draw', icon: 'draw' },
            { value: 'type', label: 'Type', icon: 'keyboard' },
            { value: 'upload', label: 'Upload', icon: 'image' },
          ]}
        />
        {mode !== 'upload' ? (
          <div className="pdf-row">
            <span className="muted">Ink</span>
            {INKS.map((c) => (
              <button
                key={c}
                type="button"
                className={`ed-swatch${c === color ? ' on' : ''}`}
                style={{ background: c }}
                onClick={() => setColor(c)}
                aria-label={`Ink ${c}`}
              />
            ))}
          </div>
        ) : null}
        {mode === 'draw' ? (
          <>
            <DrawPad key={color} color={color} onChange={setDrawn} />
            <p className="pdf-hint">Sign with your finger, a pen or the mouse.</p>
          </>
        ) : null}
        {mode === 'type' ? (
          <>
            <label className="field">
              <span className="field-label">Your name</span>
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your name" autoFocus />
            </label>
            <div className="sig-fonts">
              {FONTS.map((f, i) => (
                <button
                  key={f.label}
                  type="button"
                  className={`sig-font${i === font ? ' on' : ''}`}
                  style={{ fontFamily: f.css, fontStyle: f.italic ? 'italic' : 'normal', color }}
                  onClick={() => setFont(i)}
                >
                  {text.trim() || 'Your name'}
                </button>
              ))}
            </div>
          </>
        ) : null}
        {mode === 'upload' ? (
          <>
            <Button kind="ghost" icon="upload" onClick={() => input.current?.click()}>
              {file ? 'Choose another picture' : 'Choose a picture'}
            </Button>
            <input
              ref={input}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setFile(f);
                e.target.value = '';
              }}
            />
            <label className="ed-check">
              <input type="checkbox" checked={clearWhite} onChange={(e) => setClearWhite(e.target.checked)} />
              Make the white background clear
            </label>
            {preview ? <img className="sig-preview" src={preview} alt="Signature preview" /> : null}
          </>
        ) : null}
        <div className="pdf-row">
          <Button icon="check" disabled={!ready} onClick={() => void finish()}>
            Use signature
          </Button>
          <Button kind="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** Saved signatures to tap, plus "New signature". */
export function SignatureShelf({ onPick, onNew, refresh }: { onPick: (s: Signature) => void; onNew: () => void; refresh?: number }) {
  const [list, setList] = useState(savedSignatures);
  useEffect(() => setList(savedSignatures()), [refresh]);
  useEffect(() => {
    const on = () => setList(savedSignatures());
    window.addEventListener('focus', on);
    return () => window.removeEventListener('focus', on);
  }, []);
  return (
    <div className="sig-shelf">
      {list.map((s) => (
        <div key={s.src} className="sig-item">
          <button type="button" className="sig-pick" onClick={() => onPick(s)} title="Place this signature">
            <img src={s.src} alt="Saved signature" />
          </button>
          <button
            type="button"
            className="sig-forget"
            aria-label="Forget this signature"
            onClick={() => {
              forgetSignature(s.src);
              setList(savedSignatures());
            }}
          >
            <Icon name="close" />
          </button>
        </div>
      ))}
      <button type="button" className="sig-new" onClick={onNew}>
        <Icon name="add" /> New signature
      </button>
    </div>
  );
}
