// Small building blocks shared by the text, developer, web and calculator tools.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Field, Icon, toast } from '../../lib/ui';
import './kit.css';

export async function copyText(text: string, note = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
    toast(note);
  } catch {
    toast('Could not copy');
  }
}

export function saveText(text: string, name: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** State that is remembered in this browser under a key. */
export function useSaved<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const k = `doitall.kit.${key}`;
  const [v, set] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(k);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* ignore */
    }
  }, [k, v]);
  return [v, set];
}

/** A read-only result box with Copy and Save. */
export function Out({ value, label = 'Result', name = 'result.txt', rows = 10, mono = true, actions }: { value: string; label?: string; name?: string; rows?: number; mono?: boolean; actions?: ReactNode }) {
  return (
    <div className="kit-out">
      <div className="kit-out-head">
        <strong>{label}</strong>
        <span className="kit-grow" />
        {actions}
        <Button small kind="ghost" icon="content_copy" onClick={() => void copyText(value)} disabled={!value}>
          Copy
        </Button>
        <Button small kind="ghost" icon="download" onClick={() => saveText(value, name)} disabled={!value}>
          Save
        </Button>
      </div>
      <textarea className={mono ? 'kit-mono' : ''} readOnly rows={rows} value={value} aria-label={label} />
    </div>
  );
}

export function TextIn({ value, onChange, label = 'Text', rows = 8, placeholder, mono }: { value: string; onChange: (v: string) => void; label?: string; rows?: number; placeholder?: string; mono?: boolean }) {
  return (
    <Field label={label}>
      <textarea className={mono ? 'kit-mono' : ''} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} spellCheck={false} />
    </Field>
  );
}

export function Num({ label, value, onChange, min, max, step, suffix, hint }: { label: string; value: number | string; onChange: (n: number) => void; min?: number; max?: number; step?: number | string; suffix?: string; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <span className="kit-suffix">
        <input type="number" inputMode="decimal" value={value} min={min} max={max} step={step ?? 'any'} onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))} />
        {suffix ? <i>{suffix}</i> : null}
      </span>
    </Field>
  );
}

export function Pick<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <Field label={label}>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="kit-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** Big headline numbers. */
export function Stats({ items }: { items: { label: string; value: string | number; hint?: string }[] }) {
  return (
    <div className="kit-stats">
      {items.map((s) => (
        <div key={s.label} className="kit-stat">
          <strong>{s.value}</strong>
          <span>{s.label}</span>
          {s.hint ? <small>{s.hint}</small> : null}
        </div>
      ))}
    </div>
  );
}

export function Grid({ children, cols = 2 }: { children: ReactNode; cols?: 1 | 2 | 3 | 4 }) {
  return <div className={`kit-grid c${cols}`}>{children}</div>;
}

export function Table({ head, rows }: { head: string[]; rows: (string | number | ReactNode)[][] }) {
  return (
    <div className="kit-table-wrap">
      <table className="kit-table">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A value you can click to copy. */
export function Copyable({ value, label }: { value: string; label?: string }) {
  return (
    <button type="button" className="kit-copy" onClick={() => void copyText(value)} title="Click to copy">
      {label ? <small>{label}</small> : null}
      <code>{value}</code>
      <Icon name="content_copy" />
    </button>
  );
}

export const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: d }) : '–');
export const money = (n: number, cur = '') => (Number.isFinite(n) ? `${cur}${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '–');

export function useTick(ms: number, on = true) {
  const [, set] = useState(0);
  const ref = useRef<number | null>(null);
  useEffect(() => {
    if (!on) return;
    ref.current = window.setInterval(() => set((n) => n + 1), ms);
    return () => {
      if (ref.current) clearInterval(ref.current);
    };
  }, [ms, on]);
}
