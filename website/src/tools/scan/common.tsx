// Small pieces shared by the scan and document tools.
import { useEffect, useState } from 'react';
import { Button, Field, Icon, toast } from '../../lib/ui';
import { download } from '../../lib/download';
import { PDFDocument, pdfBlob } from '../../lib/pdf';
import { OCR_LANGS } from './ocr';
import { canvasToJpeg } from './core';
import './scan.css';

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    toast(ok ? 'Copied' : 'Could not copy');
  }
}

export const textBlob = (text: string) => new Blob([text], { type: 'text/plain;charset=utf-8' });

export function downloadText(text: string, name: string) {
  download(textBlob(text), name);
}

/** OCR language picker with an "also English" switch for other scripts. */
export function LangSelect({ value, onChange }: { value: string; onChange: (langs: string) => void }) {
  const [main, extra] = value.split('+');
  const withEng = extra === 'eng';
  const set = (m: string, e: boolean) => onChange(m !== 'eng' && e ? `${m}+eng` : m);
  return (
    <div className="sk-row wrap">
      <Field label="Text language">
        <select value={main} onChange={(e) => set(e.target.value, withEng)}>
          {OCR_LANGS.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
      </Field>
      {main !== 'eng' ? (
        <label className="sk-check">
          <input type="checkbox" checked={withEng} onChange={(e) => set(main, e.target.checked)} /> Also English
        </label>
      ) : null}
    </div>
  );
}

export const langIso = (langs: string) => OCR_LANGS.find((l) => l.code === langs.split('+')[0])?.iso ?? 'en';

export function useObjectUrl(blob: Blob | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return setUrl(null);
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

/** Before/after slider. */
export function Compare({ before, after }: { before: string; after: string }) {
  const [pos, setPos] = useState(50);
  return (
    <div className="sk-compare">
      <div className="sk-compare-box">
        <img src={after} alt="After" />
        <div className="sk-compare-before" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
          <img src={before} alt="Before" />
        </div>
        <div className="sk-compare-line" style={{ left: `${pos}%` }} />
        <span className="sk-tag left">Before</span>
        <span className="sk-tag right">After</span>
      </div>
      <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label="Compare before and after" />
    </div>
  );
}

/** Editable text with copy and download. */
export function TextBox({
  value,
  onChange,
  name,
  dir,
  rows = 12,
}: {
  value: string;
  onChange?: (v: string) => void;
  name: string;
  dir?: 'rtl' | 'ltr' | 'auto';
  rows?: number;
}) {
  return (
    <div className="sk-textbox">
      <textarea value={value} readOnly={!onChange} onChange={(e) => onChange?.(e.target.value)} rows={rows} dir={dir ?? 'auto'} spellCheck={false} />
      <div className="sk-row wrap">
        <Button small kind="ghost" icon="content_copy" onClick={() => void copyText(value)} disabled={!value}>
          Copy
        </Button>
        <Button small kind="ghost" icon="download" onClick={() => downloadText(value, name)} disabled={!value}>
          Download .txt
        </Button>
      </div>
    </div>
  );
}

export function StartAgain({ onClick }: { onClick: () => void }) {
  return (
    <div className="sk-row">
      <Button kind="soft" icon="restart_alt" onClick={onClick}>
        Start again
      </Button>
    </div>
  );
}

/** Builds a PDF where page i shows canvas i at the given page size in points. */
export async function canvasesToSizedPdf(canvases: HTMLCanvasElement[], sizes: [number, number][], quality = 0.88): Promise<Blob> {
  const pdf = await PDFDocument.create();
  for (const [i, c] of canvases.entries()) {
    const jpg = await pdf.embedJpg(new Uint8Array(await (await canvasToJpeg(c, quality)).arrayBuffer()));
    const [w, h] = sizes[i] ?? [c.width * 0.75, c.height * 0.75];
    const page = pdf.addPage([w, h]);
    page.drawImage(jpg, { x: 0, y: 0, width: w, height: h });
  }
  return pdfBlob(await pdf.save());
}

export function Thumb({ canvas, className }: { canvas: HTMLCanvasElement; className?: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    setSrc(canvas.toDataURL('image/jpeg', 0.7));
  }, [canvas]);
  return src ? <img className={className} src={src} alt="" /> : <span className={className} />;
}

export function Steps({ items, at }: { items: string[]; at: number }) {
  return (
    <ol className="sk-steps">
      {items.map((s, i) => (
        <li key={s} className={i === at ? 'on' : i < at ? 'done' : ''}>
          {i < at ? <Icon name="check" /> : <b>{i + 1}</b>} {s}
        </li>
      ))}
    </ol>
  );
}
