// Developer tools: JSON, JSON types, hashes, regex, UUID, timestamps, cron, CSS formatter and generators, passwords.
import { useEffect, useMemo, useState } from 'react';
import { Button, Field, Segmented } from '../../lib/ui';
import { Check, Copyable, Grid, Num, Out, Pick, Stats, TextIn, fmt } from './ui';

// ---------------------------------------------------------------- JSON
const sortKeys = (v: unknown): unknown => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as object).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sortKeys(x)])) : v);
const yamlStr = (s: string) => (/^[\w./-]+$/.test(s) && !/^(true|false|null|yes|no|\d.*)$/i.test(s) ? s : JSON.stringify(s));
function toYaml(v: unknown, ind = 0): string {
  const pad = '  '.repeat(ind);
  if (Array.isArray(v)) return v.length ? v.map((x) => (x && typeof x === 'object' ? `${pad}-\n${toYaml(x, ind + 1)}` : `${pad}- ${typeof x === 'string' ? yamlStr(x) : String(x)}`)).join('\n') : `${pad}[]`;
  if (v && typeof v === 'object') {
    const e = Object.entries(v as object);
    return e.length ? e.map(([k, x]) => (x && typeof x === 'object' ? `${pad}${k}:\n${toYaml(x, ind + 1)}` : `${pad}${k}: ${typeof x === 'string' ? yamlStr(x) : String(x)}`)).join('\n') : `${pad}{}`;
  }
  return pad + (typeof v === 'string' ? yamlStr(v) : String(v));
}
const csvCell = (x: unknown) => { const s = x == null ? '' : typeof x === 'object' ? JSON.stringify(x) : String(x); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function toCsv(v: unknown): string {
  const rows = Array.isArray(v) ? v : [v];
  const cols = [...new Set(rows.flatMap((r) => (r && typeof r === 'object' ? Object.keys(r as object) : [])))];
  if (!cols.length) throw new Error('CSV needs a list of objects.');
  return [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell((r as Record<string, unknown>)[c])).join(','))].join('\n');
}
function fromCsv(s: string): unknown[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...rest] = rows.filter((r) => r.some((x) => x.trim()));
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
export function JsonTool() {
  const [t, setT] = useState('');
  const [m, setM] = useState('format');
  const [ind, setInd] = useState('2');
  const [sort, setSort] = useState(false);
  const r = useMemo(() => {
    if (!t.trim()) return { out: '', msg: '', ok: true };
    try {
      if (m === 'fromcsv') { const j = JSON.stringify(fromCsv(t), null, 2); return { out: j, msg: 'Converted to JSON.', ok: true }; }
      let v = JSON.parse(t);
      if (sort) v = sortKeys(v);
      const space = ind === 'tab' ? '\t' : Number(ind);
      const out = m === 'min' ? JSON.stringify(v) : m === 'csv' ? toCsv(v) : m === 'yaml' ? toYaml(v) : m === 'validate' ? JSON.stringify(v, null, space) : JSON.stringify(v, null, space);
      return { out, msg: 'Valid JSON.', ok: true };
    } catch (e) {
      const msg = (e as Error).message;
      const pos = /position (\d+)/.exec(msg);
      let where = '';
      if (pos) { const upto = t.slice(0, Number(pos[1])); where = ` (line ${upto.split('\n').length}, column ${upto.length - upto.lastIndexOf('\n')})`; }
      return { out: '', msg: msg + where, ok: false };
    }
  }, [t, m, ind, sort]);
  return (
    <div className="kit">
      <TextIn value={t} onChange={setT} rows={10} label={m === 'fromcsv' ? 'CSV (first row = column names)' : 'JSON'} mono />
      <div className="kit-row">
        <Segmented value={m} onChange={setM} options={[{ value: 'format', label: 'Format' }, { value: 'validate', label: 'Validate' }, { value: 'min', label: 'Minify' }, { value: 'csv', label: 'To CSV' }, { value: 'yaml', label: 'To YAML' }, { value: 'fromcsv', label: 'CSV to JSON' }]} />
        {m === 'format' || m === 'validate' ? <Pick label="Indent" value={ind} onChange={setInd} options={[{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tab' }]} /> : null}
        {m !== 'fromcsv' ? <Check label="Sort keys" checked={sort} onChange={setSort} /> : null}
      </div>
      {t.trim() ? <p className={r.ok ? 'kit-good' : 'kit-warn'}>{r.msg}</p> : null}
      <Out value={r.out} label="Result" name={m === 'csv' ? 'data.csv' : m === 'yaml' ? 'data.yaml' : 'data.json'} rows={12} />
    </div>
  );
}

// ---------------------------------------------------------------- JSON to TypeScript types
function tsType(v: unknown, name: string, out: string[], ind = ''): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) { if (!v.length) return 'unknown[]'; const kinds = [...new Set(v.map((x) => tsType(x, name, out, ind)))]; return `${kinds.length > 1 ? `(${kinds.join(' | ')})` : kinds[0]}[]`; }
  if (typeof v === 'object') {
    const cap = name.replace(/(^|[^a-z0-9])([a-z0-9])/gi, (_, __, c) => c.toUpperCase()) || 'Root';
    const lines = Object.entries(v as object).map(([k, x]) => `  ${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${tsType(x, k.endsWith('s') && Array.isArray(x) ? k.slice(0, -1) : k, out)};`);
    out.push(`interface ${cap} {\n${lines.join('\n')}\n}`);
    return cap;
  }
  return typeof v;
}
export function JsonTypes() {
  const [t, setT] = useState('');
  const [root, setRoot] = useState('Root');
  const r = useMemo(() => {
    if (!t.trim()) return { out: '', err: '' };
    try { const o: string[] = []; const top = tsType(JSON.parse(t), root || 'Root', o); return { out: (o.length ? o.reverse() : [`type ${root || 'Root'} = ${top};`]).join('\n\n'), err: '' }; } catch (e) { return { out: '', err: (e as Error).message }; }
  }, [t, root]);
  return (
    <div className="kit">
      <TextIn value={t} onChange={setT} rows={10} label="JSON" mono />
      <Field label="Name of the main type"><input value={root} onChange={(e) => setRoot(e.target.value)} /></Field>
      {r.err ? <p className="kit-warn">{r.err}</p> : null}
      <Out value={r.out} label="TypeScript" name="types.ts" rows={12} />
    </div>
  );
}

// ---------------------------------------------------------------- hashes (MD5 is written out, SHA uses the browser)
function md5(bytes: Uint8Array): string {
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const len = bytes.length;
  const padded = new Uint8Array((((len + 8) >> 6) + 1) << 6);
  padded.set(bytes); padded[len] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, (len << 3) >>> 0, true); dv.setUint32(padded.length - 4, Math.floor(len / 2 ** 29), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let o = 0; o < padded.length; o += 64) {
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number, g: number;
      if (i < 16) { F = (B & C) | (~B & D); g = i; } else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; } else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; } else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + dv.getUint32(o + g * 4, true)) >>> 0;
      A = D; D = C; C = B;
      const s = S[(i >> 4) * 4 + (i % 4)];
      B = (B + ((F << s) | (F >>> (32 - s)))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const hex = (n: number) => [0, 8, 16, 24].map((s) => ((n >>> s) & 255).toString(16).padStart(2, '0')).join('');
  return hex(a0) + hex(b0) + hex(c0) + hex(d0);
}
const hexOf = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export function HashGenerator() {
  const [t, setT] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [upper, setUpper] = useState(false);
  const [h, setH] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    void (async () => {
      const bytes = file ? new Uint8Array(await file.arrayBuffer()) : new TextEncoder().encode(t);
      const o: Record<string, string> = { MD5: md5(bytes) };
      for (const a of ['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512']) o[a] = hexOf(await crypto.subtle.digest(a, bytes));
      if (live) setH(o);
    })();
    return () => { live = false; };
  }, [t, file]);
  return (
    <div className="kit">
      <TextIn value={t} onChange={(v) => { setT(v); setFile(null); }} rows={5} label="Text to hash" mono />
      <div className="kit-row">
        <span className="muted">or a file:</span>
        <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        {file ? <Button small kind="ghost" onClick={() => setFile(null)}>Use text instead</Button> : null}
        <Check label="Capital letters" checked={upper} onChange={setUpper} />
      </div>
      {Object.entries(h).map(([k, v]) => <Copyable key={k} label={k} value={upper ? v.toUpperCase() : v} />)}
      <p className="muted">Hashes are made on this device. Nothing is uploaded.</p>
    </div>
  );
}

// ---------------------------------------------------------------- regex tester
export function RegexTester() {
  const [pat, setPat] = useState('(\\w+)@(\\w+\\.\\w+)');
  const [flags, setFlags] = useState({ g: true, i: true, m: false, s: false, u: false });
  const [t, setT] = useState('Write to anna@example.com or ben@test.org today.');
  const [rep, setRep] = useState('');
  const fl = Object.entries(flags).filter(([, v]) => v).map(([k]) => k).join('');
  const r = useMemo(() => {
    if (!pat) return { parts: [] as { s: string; m: boolean }[], matches: [] as RegExpExecArray[], err: '', replaced: '' };
    try {
      const rx = new RegExp(pat, fl.includes('g') ? fl : fl + 'g');
      const matches = [...t.matchAll(rx)];
      const parts: { s: string; m: boolean }[] = [];
      let last = 0;
      for (const m of matches) { if (m[0] === '') continue; parts.push({ s: t.slice(last, m.index), m: false }, { s: m[0], m: true }); last = (m.index ?? 0) + m[0].length; }
      parts.push({ s: t.slice(last), m: false });
      return { parts, matches, err: '', replaced: rep ? t.replace(new RegExp(pat, fl), rep) : '' };
    } catch (e) { return { parts: [], matches: [], err: (e as Error).message, replaced: '' }; }
  }, [pat, fl, t, rep]);
  return (
    <div className="kit">
      <Grid cols={2}>
        <Field label="Pattern"><input className="kit-mono" value={pat} onChange={(e) => setPat(e.target.value)} spellCheck={false} /></Field>
        <Field label="Replace with (optional)"><input className="kit-mono" value={rep} onChange={(e) => setRep(e.target.value)} placeholder="$1 at $2" /></Field>
      </Grid>
      <div className="kit-checks">
        {(['g', 'i', 'm', 's', 'u'] as const).map((f) => <Check key={f} label={{ g: 'g all matches', i: 'i ignore case', m: 'm multiline', s: 's dot matches newline', u: 'u unicode' }[f]} checked={flags[f]} onChange={(v) => setFlags((p) => ({ ...p, [f]: v }))} />)}
      </div>
      <TextIn value={t} onChange={setT} rows={6} label="Test text" mono />
      {r.err ? <p className="kit-warn">{r.err}</p> : <p className="muted">{r.matches.length} match{r.matches.length === 1 ? '' : 'es'}</p>}
      <div className="kit-box kit-match kit-mono" style={{ whiteSpace: 'pre-wrap' }}>{r.parts.map((p, i) => (p.m ? <mark key={i}>{p.s}</mark> : <span key={i}>{p.s}</span>))}</div>
      {r.matches.length ? (
        <div className="kit-box">
          {r.matches.slice(0, 50).map((m, i) => <div key={i} className="kit-mono"><b>#{i + 1}</b> “{m[0]}” at {m.index}{m.length > 1 ? ' · groups: ' + m.slice(1).map((g) => (g === undefined ? '–' : `“${g}”`)).join(', ') : ''}</div>)}
        </div>
      ) : null}
      {rep ? <Out value={r.replaced} label="After replacing" rows={5} /> : null}
    </div>
  );
}

// ---------------------------------------------------------------- UUID
function uuid7() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  const ms = BigInt(Date.now());
  for (let i = 0; i < 6; i++) b[i] = Number((ms >> BigInt(8 * (5 - i))) & 255n);
  b[6] = (b[6] & 0x0f) | 0x70; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
export function UuidGenerator() {
  const [n, setN] = useState(5);
  const [ver, setVer] = useState('4');
  const [upper, setUpper] = useState(false);
  const [dash, setDash] = useState(true);
  const [seed, setSeed] = useState(0);
  const list = useMemo(() => { void seed; return Array.from({ length: Math.max(1, Math.min(500, n || 1)) }, () => { let u = ver === '7' ? uuid7() : crypto.randomUUID(); if (!dash) u = u.replace(/-/g, ''); return upper ? u.toUpperCase() : u; }); }, [n, ver, upper, dash, seed]);
  return (
    <div className="kit">
      <Grid cols={3}>
        <Num label="How many" value={n} onChange={setN} min={1} max={500} step={1} />
        <Pick label="Version" value={ver} onChange={setVer} options={[{ value: '4', label: 'v4 (random)' }, { value: '7', label: 'v7 (sortable by time)' }]} />
        <span />
      </Grid>
      <div className="kit-checks"><Check label="Capital letters" checked={upper} onChange={setUpper} /><Check label="Hyphens" checked={dash} onChange={setDash} /></div>
      <Out value={list.join('\n')} label="UUIDs" name="uuids.txt" rows={Math.min(14, list.length + 1)} actions={<Button small kind="ghost" icon="refresh" onClick={() => setSeed((s) => s + 1)}>Again</Button>} />
    </div>
  );
}

// ---------------------------------------------------------------- timestamps
export function TimestampConverter() {
  const [v, setV] = useState(String(Math.floor(Date.now() / 1000)));
  const [dt, setDt] = useState('');
  const d = useMemo(() => {
    const n = Number(v.trim());
    if (!v.trim() || !Number.isFinite(n)) return null;
    const ms = Math.abs(n) > 1e11 ? n : n * 1000;
    const x = new Date(ms);
    return Number.isNaN(x.getTime()) ? null : x;
  }, [v]);
  const rel = (x: Date) => { const s = Math.round((x.getTime() - Date.now()) / 1000); const a = Math.abs(s); const u: [number, string][] = [[31536000, 'year'], [2592000, 'month'], [86400, 'day'], [3600, 'hour'], [60, 'minute'], [1, 'second']]; const [sz, nm] = u.find(([z]) => a >= z) ?? [1, 'second']; const c = Math.floor(a / sz); return s >= 0 ? `in ${c} ${nm}${c === 1 ? '' : 's'}` : `${c} ${nm}${c === 1 ? '' : 's'} ago`; };
  const fromLocal = dt ? new Date(dt) : null;
  return (
    <div className="kit">
      <Grid cols={2}>
        <div className="kit-box kit">
          <Field label="Unix timestamp (seconds or milliseconds)"><input className="kit-mono" value={v} onChange={(e) => setV(e.target.value)} /></Field>
          <Button small kind="ghost" icon="schedule" onClick={() => setV(String(Math.floor(Date.now() / 1000)))}>Now</Button>
          {d ? <>
            <Copyable label="ISO" value={d.toISOString()} />
            <Copyable label="UTC" value={d.toUTCString()} />
            <Copyable label="Local" value={d.toLocaleString()} />
            <p className="muted">{rel(d)}</p>
          </> : <p className="kit-warn">Not a valid timestamp.</p>}
        </div>
        <div className="kit-box kit">
          <Field label="Date and time (your time zone)"><input type="datetime-local" step={1} value={dt} onChange={(e) => setDt(e.target.value)} /></Field>
          {fromLocal && !Number.isNaN(fromLocal.getTime()) ? <>
            <Copyable label="Seconds" value={String(Math.floor(fromLocal.getTime() / 1000))} />
            <Copyable label="Millis" value={String(fromLocal.getTime())} />
            <Copyable label="ISO" value={fromLocal.toISOString()} />
          </> : <p className="muted">Pick a date to get its timestamp.</p>}
        </div>
      </Grid>
    </div>
  );
}

// ---------------------------------------------------------------- cron
const CRON_FIELDS = [
  { id: 'minute', label: 'Minute', min: 0, max: 59 }, { id: 'hour', label: 'Hour', min: 0, max: 23 }, { id: 'dom', label: 'Day of month', min: 1, max: 31 },
  { id: 'month', label: 'Month', min: 1, max: 12 }, { id: 'dow', label: 'Day of week', min: 0, max: 6 },
] as const;
function cronSet(expr: string, min: number, max: number): Set<number> | null {
  const out = new Set<number>();
  for (const part of expr.split(',')) {
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part.trim());
    if (!m) return null;
    const step = m[2] ? Number(m[2]) : 1;
    if (!step) return null;
    let a = min, b = max;
    if (m[1] !== '*') { const [x, y] = m[1].split('-').map(Number); a = x; b = y ?? (m[2] ? max : x); }
    if (a < min || b > max || a > b) return null;
    for (let i = a; i <= b; i += step) out.add(i);
  }
  return out;
}
const PRESETS: [string, string][] = [['Every minute', '* * * * *'], ['Every 5 minutes', '*/5 * * * *'], ['Every hour', '0 * * * *'], ['Every day at 9:00', '0 9 * * *'], ['Weekdays at 8:30', '30 8 * * 1-5'], ['Every Sunday at midnight', '0 0 * * 0'], ['First of the month', '0 0 1 * *']];
export function CronGenerator() {
  const [f, setF] = useState(['*/15', '*', '*', '*', '*']);
  const expr = f.join(' ');
  const sets = useMemo(() => f.map((x, i) => cronSet(x, CRON_FIELDS[i].min, CRON_FIELDS[i].max)), [f]);
  const bad = sets.some((s) => !s);
  const next = useMemo(() => {
    if (bad) return [];
    const [mi, ho, dom, mo, dow] = sets as Set<number>[];
    const out: Date[] = [];
    const d = new Date(); d.setSeconds(0, 0); d.setMinutes(d.getMinutes() + 1);
    const domAny = f[2] === '*', dowAny = f[4] === '*';
    for (let i = 0; i < 600000 && out.length < 6; i++, d.setMinutes(d.getMinutes() + 1)) {
      if (!mi.has(d.getMinutes()) || !ho.has(d.getHours()) || !mo.has(d.getMonth() + 1)) continue;
      const dm = dom.has(d.getDate()), dw = dow.has(d.getDay());
      if (domAny || dowAny ? !(dm && dw) : !(dm || dw)) continue;
      out.push(new Date(d));
    }
    return out;
  }, [sets, bad, f]);
  const words = (() => {
    if (bad) return 'This expression is not valid.';
    const [mi, ho, dom, mo, dow] = f;
    const t = mi === '*' && ho === '*' ? 'Every minute' : mi.startsWith('*/') && ho === '*' ? `Every ${mi.slice(2)} minutes` : ho === '*' ? `At minute ${mi} of every hour` : mi.includes('*') || ho.includes('*') || /[,/-]/.test(mi + ho) ? `At minute ${mi}, hour ${ho}` : `At ${ho.padStart(2, '0')}:${mi.padStart(2, '0')}`;
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return [t, dom !== '*' ? `on day ${dom} of the month` : '', dow !== '*' ? `on ${dow === '1-5' ? 'weekdays' : dow.split(',').map((x) => days[Number(x)] ?? x).join(', ')}` : '', mo !== '*' ? `in month ${mo}` : ''].filter(Boolean).join(' ') + '.';
  })();
  return (
    <div className="kit">
      <div className="kit-seg-row">{PRESETS.map(([l, e]) => <Button key={e} small kind={expr === e ? 'primary' : 'ghost'} onClick={() => setF(e.split(' '))}>{l}</Button>)}</div>
      <Grid cols={4}>
        {CRON_FIELDS.map((c, i) => <Field key={c.id} label={c.label} hint={`${c.min}–${c.max}`}><input className="kit-mono" value={f[i]} onChange={(e) => setF((p) => p.map((x, j) => (j === i ? e.target.value.trim() : x)))} /></Field>)}
      </Grid>
      <Copyable label="Cron" value={expr} />
      <p className={bad ? 'kit-warn' : ''}><strong>{words}</strong></p>
      {next.length ? <Out value={next.map((d) => d.toLocaleString([], { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })).join('\n')} label="Next runs" rows={6} mono={false} /> : null}
    </div>
  );
}

// ---------------------------------------------------------------- CSS formatter
export function CssFormatter() {
  const [t, setT] = useState('');
  const [m, setM] = useState('beautify');
  const out = useMemo(() => {
    const src = t.replace(/\/\*[\s\S]*?\*\//g, (c) => (m === 'min' ? '' : c));
    if (m === 'min') return src.replace(/\s+/g, ' ').replace(/\s*([{}:;,>])\s*/g, '$1').replace(/;}/g, '}').trim();
    let depth = 0, o = '', cur = '';
    const flush = () => { if (cur.trim()) o += '  '.repeat(depth) + cur.trim() + '\n'; cur = ''; };
    for (const ch of src.replace(/\s+/g, ' ')) {
      if (ch === '{') { o += '  '.repeat(depth) + cur.trim() + ' {\n'; cur = ''; depth++; }
      else if (ch === '}') { flush(); depth = Math.max(0, depth - 1); o += '  '.repeat(depth) + '}\n' + (depth === 0 ? '\n' : ''); }
      else if (ch === ';') { cur += ';'; flush(); }
      else cur += ch;
    }
    flush();
    return o.replace(/:\s*/g, (s, i, all) => (all[i - 1] === ' ' ? s : ': ')).replace(/ {2,}/g, (s) => s).trim();
  }, [t, m]);
  return (
    <div className="kit">
      <TextIn value={t} onChange={setT} rows={10} label="CSS" mono />
      <Segmented value={m} onChange={setM} options={[{ value: 'beautify', label: 'Beautify' }, { value: 'min', label: 'Minify' }]} />
      <Out value={out} label="Result" name="styles.css" rows={12} />
    </div>
  );
}

// ---------------------------------------------------------------- CSS generator: shadow, radius, gradient
export function CssGenerator() {
  const [k, setK] = useState('shadow');
  const [sh, setSh] = useState({ x: 6, y: 8, blur: 20, spread: 0, color: '#111827', alpha: 0.25, inset: false });
  const [rd, setRd] = useState({ tl: 24, tr: 24, br: 24, bl: 24 });
  const [gr, setGr] = useState({ a: '#2459e0', b: '#7c3aed', angle: 135, type: 'linear' });
  const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`; };
  const css = k === 'shadow' ? `box-shadow: ${sh.inset ? 'inset ' : ''}${sh.x}px ${sh.y}px ${sh.blur}px ${sh.spread}px ${rgba(sh.color, sh.alpha)};` : k === 'radius' ? `border-radius: ${rd.tl}px ${rd.tr}px ${rd.br}px ${rd.bl}px;` : `background: ${gr.type === 'linear' ? `linear-gradient(${gr.angle}deg, ${gr.a}, ${gr.b})` : `radial-gradient(circle, ${gr.a}, ${gr.b})`};`;
  const style = Object.fromEntries(css.replace(/;$/, '').split(/:(.+)/).slice(0, 2).length ? [[css.split(':')[0].replace(/-([a-z])/g, (_, c) => c.toUpperCase()), css.slice(css.indexOf(':') + 1).replace(/;$/, '').trim()]] : []);
  const sl = (label: string, v: number, set: (n: number) => void, min: number, max: number) => <Field label={`${label}: ${v}`}><input type="range" min={min} max={max} value={v} onChange={(e) => set(Number(e.target.value))} /></Field>;
  return (
    <div className="kit">
      <Segmented value={k} onChange={setK} options={[{ value: 'shadow', label: 'Box shadow' }, { value: 'radius', label: 'Rounded corners' }, { value: 'gradient', label: 'Gradient' }]} />
      <Grid cols={2}>
        <div className="kit">
          {k === 'shadow' ? <>
            {sl('Horizontal', sh.x, (x) => setSh({ ...sh, x }), -60, 60)}{sl('Vertical', sh.y, (y) => setSh({ ...sh, y }), -60, 60)}{sl('Blur', sh.blur, (blur) => setSh({ ...sh, blur }), 0, 100)}{sl('Spread', sh.spread, (spread) => setSh({ ...sh, spread }), -40, 60)}
            <Field label={`Opacity: ${sh.alpha}`}><input type="range" min={0} max={1} step={0.05} value={sh.alpha} onChange={(e) => setSh({ ...sh, alpha: Number(e.target.value) })} /></Field>
            <div className="kit-row"><input type="color" value={sh.color} onChange={(e) => setSh({ ...sh, color: e.target.value })} /><Check label="Inset" checked={sh.inset} onChange={(inset) => setSh({ ...sh, inset })} /></div>
          </> : null}
          {k === 'radius' ? <>{sl('Top left', rd.tl, (tl) => setRd({ ...rd, tl }), 0, 150)}{sl('Top right', rd.tr, (tr) => setRd({ ...rd, tr }), 0, 150)}{sl('Bottom right', rd.br, (br) => setRd({ ...rd, br }), 0, 150)}{sl('Bottom left', rd.bl, (bl) => setRd({ ...rd, bl }), 0, 150)}</> : null}
          {k === 'gradient' ? <>
            <div className="kit-row"><input type="color" value={gr.a} onChange={(e) => setGr({ ...gr, a: e.target.value })} /><input type="color" value={gr.b} onChange={(e) => setGr({ ...gr, b: e.target.value })} /></div>
            <Segmented value={gr.type} onChange={(type) => setGr({ ...gr, type })} options={[{ value: 'linear', label: 'Linear' }, { value: 'radial', label: 'Radial' }]} />
            {gr.type === 'linear' ? sl('Angle', gr.angle, (angle) => setGr({ ...gr, angle }), 0, 360) : null}
          </> : null}
        </div>
        <div className="kit-preview"><div style={{ width: 170, height: 120, background: '#fff', borderRadius: 8, ...style }} /></div>
      </Grid>
      <Copyable value={css} />
    </div>
  );
}

// ---------------------------------------------------------------- flexbox and grid generators
export function FlexboxGenerator() {
  const [o, setO] = useState({ dir: 'row', wrap: 'nowrap', jc: 'flex-start', ai: 'stretch', gap: 12, n: 4 });
  const css = `display: flex;\nflex-direction: ${o.dir};\nflex-wrap: ${o.wrap};\njustify-content: ${o.jc};\nalign-items: ${o.ai};\ngap: ${o.gap}px;`;
  return (
    <div className="kit">
      <Grid cols={3}>
        <Pick label="Direction" value={o.dir} onChange={(dir) => setO({ ...o, dir })} options={['row', 'row-reverse', 'column', 'column-reverse'].map((v) => ({ value: v, label: v }))} />
        <Pick label="Wrap" value={o.wrap} onChange={(wrap) => setO({ ...o, wrap })} options={['nowrap', 'wrap', 'wrap-reverse'].map((v) => ({ value: v, label: v }))} />
        <Pick label="Justify content" value={o.jc} onChange={(jc) => setO({ ...o, jc })} options={['flex-start', 'center', 'flex-end', 'space-between', 'space-around', 'space-evenly'].map((v) => ({ value: v, label: v }))} />
        <Pick label="Align items" value={o.ai} onChange={(ai) => setO({ ...o, ai })} options={['stretch', 'flex-start', 'center', 'flex-end', 'baseline'].map((v) => ({ value: v, label: v }))} />
        <Num label="Gap (px)" value={o.gap} onChange={(gap) => setO({ ...o, gap })} min={0} max={80} step={1} />
        <Num label="Items" value={o.n} onChange={(n) => setO({ ...o, n })} min={1} max={12} step={1} />
      </Grid>
      <div className="kit-box" style={{ display: 'flex', flexDirection: o.dir as 'row', flexWrap: o.wrap as 'wrap', justifyContent: o.jc, alignItems: o.ai, gap: o.gap, minHeight: 220 }}>
        {Array.from({ length: Math.max(1, Math.min(12, o.n || 1)) }, (_, i) => <div key={i} style={{ background: '#2459e0', color: '#fff', borderRadius: 8, padding: `${10 + (i % 3) * 10}px 18px`, fontWeight: 700 }}>{i + 1}</div>)}
      </div>
      <Out value={css} label="CSS for the container" name="flexbox.css" rows={6} />
    </div>
  );
}
export function GridGenerator() {
  const [o, setO] = useState({ cols: 3, rows: 2, gap: 12, colSize: '1fr', rowSize: 'auto' });
  const css = `display: grid;\ngrid-template-columns: repeat(${o.cols}, ${o.colSize});\ngrid-template-rows: repeat(${o.rows}, ${o.rowSize});\ngap: ${o.gap}px;`;
  return (
    <div className="kit">
      <Grid cols={3}>
        <Num label="Columns" value={o.cols} onChange={(cols) => setO({ ...o, cols })} min={1} max={12} step={1} />
        <Num label="Rows" value={o.rows} onChange={(rows) => setO({ ...o, rows })} min={1} max={12} step={1} />
        <Num label="Gap (px)" value={o.gap} onChange={(gap) => setO({ ...o, gap })} min={0} max={80} step={1} />
        <Field label="Column size"><input className="kit-mono" value={o.colSize} onChange={(e) => setO({ ...o, colSize: e.target.value })} /></Field>
        <Field label="Row size"><input className="kit-mono" value={o.rowSize} onChange={(e) => setO({ ...o, rowSize: e.target.value })} /></Field>
      </Grid>
      <div className="kit-box" style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, o.cols || 1)}, ${o.colSize})`, gridTemplateRows: `repeat(${Math.max(1, o.rows || 1)}, ${o.rowSize === 'auto' ? '56px' : o.rowSize})`, gap: o.gap }}>
        {Array.from({ length: Math.min(144, Math.max(1, o.cols || 1) * Math.max(1, o.rows || 1)) }, (_, i) => <div key={i} style={{ background: '#2459e0', color: '#fff', borderRadius: 8, display: 'grid', placeItems: 'center', fontWeight: 700 }}>{i + 1}</div>)}
      </div>
      <Out value={css} label="CSS for the container" name="grid.css" rows={6} />
    </div>
  );
}

// ---------------------------------------------------------------- password generator
const SETS = { lower: 'abcdefghijklmnopqrstuvwxyz', upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', num: '0123456789', sym: '!@#$%^&*()-_=+[]{};:,.?/~' };
const WORDS = 'able acid aged also area army away baby back ball band bank base bath bear beat been bell belt best bird blue boat body bomb bond bone book born boss both bowl bulk burn bush busy call calm came camp card care case cash cast cell chat chip city club coal coat code cold come cook cool cope copy core cost crew crop dare dark data date dawn days dead deal dear debt deep deny desk dial diet disc disk does done door dose down draw drew drop drug dual duke dust duty each earn ease east easy edge else even ever evil exit face fact fail fair fall farm fast fate fear feed feel feet fell felt file fill film find fine fire firm fish five flat flow food foot ford form fort four free from fuel full fund gain game gate gave gear gene gift girl give glad goal goes gold golf gone good gray grew grey grow gulf hair half hall hand hang hard harm hate have head hear heat held hell help here hero high hill hire hold hole holy home hope host hour huge hung hunt hurt idea inch into iron item jack jane jean john join jump jury just keen keep kent kept kick kill kind king knee knew know lack lady laid lake land lane last late lead left less life lift like line link list live load loan lock logo long look lord lose loss lost love luck made mail main make male many mark mass matt meal mean meat meet menu mere mike mile milk mill mind mine miss mode mood moon more most move much must name navy near neck need news next nice nick nine none nose note okay once only onto open oral over pace pack page paid pain pair palm park part pass past path peak pick pink pipe plan play plot plug plus poll pool poor port post pull pure push race rail rain rank rare rate read real rear rely rent rest rice rich ride ring rise risk road rock role roll roof room root rose rule rush ruth safe said sake sale salt same sand save seat seed seek seem seen self sell send sent sept ship shop shot show shut sick side sign site size skin slip slow snow soft soil sold sole some song soon sort soul spot star stay step stop such suit sure take tale talk tall tank tape task team tech tell tend term test text than that them then they thin this thus till time tiny told toll tone tony took tool tour town tree trip true tune turn twin type unit upon used user vary vast very vice view vote wage wait wake walk wall want ward warm wash wave ways weak wear week well went were west what when whom wide wife wild will wind wine wing wire wise wish with wood word wore work yard yeah year your zero zone'.split(' ');
export function PasswordGenerator() {
  const [mode, setMode] = useState('chars');
  const [len, setLen] = useState(20);
  const [set, setSet] = useState({ lower: true, upper: true, num: true, sym: true, noAmb: true });
  const [wn, setWn] = useState(5);
  const [n, setN] = useState(5);
  const [seed, setSeed] = useState(0);
  const rand = (m: number) => { const a = new Uint32Array(1); const lim = Math.floor(2 ** 32 / m) * m; do crypto.getRandomValues(a); while (a[0] >= lim); return a[0] % m; };
  const list = useMemo(() => {
    void seed;
    return Array.from({ length: Math.max(1, Math.min(20, n || 1)) }, () => {
      if (mode === 'words') return Array.from({ length: Math.max(3, Math.min(12, wn || 3)) }, () => WORDS[rand(WORDS.length)]).join('-');
      let pool = Object.entries(SETS).filter(([k]) => set[k as keyof typeof SETS]).map(([, v]) => v);
      if (set.noAmb) pool = pool.map((p) => p.replace(/[O0Il1|]/g, ''));
      if (!pool.length) return '';
      const L = Math.max(pool.length, Math.min(128, len || 8));
      const chars = pool.map((p) => p[rand(p.length)]);
      const all = pool.join('');
      while (chars.length < L) chars.push(all[rand(all.length)]);
      for (let i = chars.length - 1; i > 0; i--) { const j = rand(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
      return chars.join('');
    });
  }, [mode, len, set, wn, n, seed]);
  const bits = mode === 'words' ? Math.log2(WORDS.length) * Math.max(3, wn || 3) : Math.log2(Object.entries(SETS).filter(([k]) => set[k as keyof typeof SETS]).reduce((s, [, v]) => s + v.length, 0) || 1) * len;
  const label = bits < 50 ? 'Weak' : bits < 70 ? 'Fair' : bits < 100 ? 'Strong' : 'Very strong';
  return (
    <div className="kit">
      <Segmented value={mode} onChange={setMode} options={[{ value: 'chars', label: 'Random characters' }, { value: 'words', label: 'Passphrase (words)' }]} />
      {mode === 'chars' ? <>
        <Field label={`Length: ${len}`}><input type="range" min={6} max={64} value={len} onChange={(e) => setLen(Number(e.target.value))} /></Field>
        <div className="kit-checks">
          <Check label="a-z" checked={set.lower} onChange={(v) => setSet({ ...set, lower: v })} /><Check label="A-Z" checked={set.upper} onChange={(v) => setSet({ ...set, upper: v })} /><Check label="0-9" checked={set.num} onChange={(v) => setSet({ ...set, num: v })} /><Check label="Symbols" checked={set.sym} onChange={(v) => setSet({ ...set, sym: v })} /><Check label="Avoid look-alikes (O 0 I l 1)" checked={set.noAmb} onChange={(v) => setSet({ ...set, noAmb: v })} />
        </div>
      </> : <Num label="Words" value={wn} onChange={setWn} min={3} max={12} step={1} />}
      <Grid cols={3}><Num label="How many" value={n} onChange={setN} min={1} max={20} step={1} /><Stats items={[{ label: 'Strength', value: label, hint: `about ${fmt(bits, 0)} bits` }]} /><span /></Grid>
      {list.map((p, i) => <Copyable key={i} value={p} />)}
      <Button kind="ghost" icon="refresh" onClick={() => setSeed((s) => s + 1)}>Generate again</Button>
      <p className="muted">Made with your browser's secure random generator. Nothing is sent anywhere.</p>
    </div>
  );
}
