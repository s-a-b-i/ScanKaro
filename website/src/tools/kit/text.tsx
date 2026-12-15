// Text tools: counter, case converter, diff, find and replace, sorter, duplicate remover, whitespace and cleaner,
// reverser, lorem ipsum, number to words, encoding. All run in the browser.
import { useMemo, useState } from 'react';
import type { ToolProps } from '../types';
import { Button, Field, Segmented } from '../../lib/ui';
import { Check, Grid, Num, Out, Pick, Stats, TextIn, fmt } from './ui';

const words = (s: string) => s.trim().match(/[\p{L}\p{N}'’-]+/gu) ?? [];

// ---------------------------------------------------------------- counter and reading time
const STOP = new Set('the a an and or but of to in on at for with is are was were be been it this that as by from not no so if then than i you he she we they my your our his her its their'.split(' '));

export function TextCounter({ tool }: ToolProps) {
  const [t, setT] = useState('');
  const s = useMemo(() => {
    const w = words(t);
    const sentences = (t.match(/[^.!?…]+[.!?…]+(\s|$)/g) ?? []).length || (t.trim() ? 1 : 0);
    const paragraphs = t.split(/\n\s*\n/).filter((p) => p.trim()).length;
    const freq = new Map<string, number>();
    for (const x of w.map((y) => y.toLowerCase())) if (x.length > 2 && !STOP.has(x)) freq.set(x, (freq.get(x) ?? 0) + 1);
    return {
      words: w.length,
      chars: t.length,
      noSpaces: t.replace(/\s/g, '').length,
      sentences,
      paragraphs,
      lines: t ? t.split('\n').length : 0,
      read: w.length / 220,
      speak: w.length / 140,
      top: [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
    };
  }, [t]);
  const mins = (m: number) => (m < 1 ? `${Math.max(1, Math.round(m * 60))} sec` : `${fmt(m, 1)} min`);
  return (
    <div className="kit">
      <TextIn value={t} onChange={setT} rows={10} label="Type or paste your text" placeholder="Start typing…" />
      <Stats
        items={
          tool.key === 'readingTime'
            ? [
                { label: 'Reading time', value: mins(s.read), hint: 'at 220 words a minute' },
                { label: 'Speaking time', value: mins(s.speak), hint: 'at 140 words a minute' },
                { label: 'Words', value: fmt(s.words, 0) },
                { label: 'Characters', value: fmt(s.chars, 0) },
              ]
            : [
                { label: 'Words', value: fmt(s.words, 0) },
                { label: 'Characters', value: fmt(s.chars, 0) },
                { label: 'Without spaces', value: fmt(s.noSpaces, 0) },
                { label: 'Sentences', value: s.sentences },
                { label: 'Paragraphs', value: s.paragraphs },
                { label: 'Lines', value: s.lines },
                { label: 'Reading time', value: mins(s.read) },
                { label: 'Speaking time', value: mins(s.speak) },
              ]
        }
      />
      {s.top.length ? (
        <p className="muted">
          Most used: {s.top.map(([w, n]) => `${w} (${n})`).join(', ')}
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- a shared shell for one-box transforms
function Shell({ input, setInput, children, out, name, rows = 9, label = 'Text', outLabel = 'Result' }: { input: string; setInput: (v: string) => void; children?: React.ReactNode; out: string; name: string; rows?: number; label?: string; outLabel?: string }) {
  return (
    <div className="kit">
      <TextIn value={input} onChange={setInput} rows={rows} label={label} />
      {children}
      <Out value={out} label={outLabel} name={name} rows={rows} mono={false} actions={<Button small kind="ghost" icon="swap_vert" onClick={() => setInput(out)} disabled={!out}>Use as input</Button>} />
    </div>
  );
}

// ---------------------------------------------------------------- case converter
const split = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const CASES: Record<string, { label: string; run: (s: string) => string }> = {
  upper: { label: 'UPPER CASE', run: (s) => s.toUpperCase() },
  lower: { label: 'lower case', run: (s) => s.toLowerCase() },
  title: { label: 'Title Case', run: (s) => s.toLowerCase().replace(/(^|[\s\-–—(["'])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) },
  sentence: { label: 'Sentence case', run: (s) => s.toLowerCase().replace(/(^\s*|[.!?]\s+|\n\s*)(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) },
  camel: { label: 'camelCase', run: (s) => split(s).map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('') },
  pascal: { label: 'PascalCase', run: (s) => split(s).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('') },
  snake: { label: 'snake_case', run: (s) => split(s).map((w) => w.toLowerCase()).join('_') },
  kebab: { label: 'kebab-case', run: (s) => split(s).map((w) => w.toLowerCase()).join('-') },
  constant: { label: 'CONSTANT_CASE', run: (s) => split(s).map((w) => w.toUpperCase()).join('_') },
  alt: { label: 'aLtErNaTiNg', run: (s) => [...s].map((c, i) => (i % 2 ? c.toUpperCase() : c.toLowerCase())).join('') },
  invert: { label: 'iNVERT cASE', run: (s) => [...s].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join('') },
};
export function CaseConverter() {
  const [t, setT] = useState('');
  const [c, setC] = useState('title');
  return (
    <Shell input={t} setInput={setT} out={t ? CASES[c].run(t) : ''} name="case.txt">
      <div className="kit-seg-row">
        {Object.entries(CASES).map(([k, v]) => (
          <Button key={k} small kind={c === k ? 'primary' : 'ghost'} onClick={() => setC(k)}>
            {v.label}
          </Button>
        ))}
      </div>
    </Shell>
  );
}

// ---------------------------------------------------------------- diff
function lcsDiff(a: string[], b: string[]) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: { t: 'same' | 'add' | 'del'; s: string }[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ t: 'same', s: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: 'del', s: a[i++] });
    else out.push({ t: 'add', s: b[j++] });
  }
  while (i < n) out.push({ t: 'del', s: a[i++] });
  while (j < m) out.push({ t: 'add', s: b[j++] });
  return out;
}
export function TextDiff() {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [mode, setMode] = useState<'lines' | 'words'>('lines');
  const [ic, setIc] = useState(false);
  const d = useMemo(() => {
    const norm = (s: string) => (ic ? s.toLowerCase() : s);
    const A = mode === 'lines' ? a.split('\n') : a.split(/(\s+)/);
    const B = mode === 'lines' ? b.split('\n') : b.split(/(\s+)/);
    if (A.length * B.length > 4e6) return null;
    const r = lcsDiff(A.map(norm), B.map(norm));
    return r;
  }, [a, b, mode, ic]);
  const added = d?.filter((x) => x.t === 'add').length ?? 0;
  const removed = d?.filter((x) => x.t === 'del').length ?? 0;
  return (
    <div className="kit">
      <Grid cols={2}>
        <TextIn value={a} onChange={setA} label="Original" rows={9} mono />
        <TextIn value={b} onChange={setB} label="Changed" rows={9} mono />
      </Grid>
      <div className="kit-row">
        <Segmented value={mode} onChange={setMode} options={[{ value: 'lines', label: 'By line' }, { value: 'words', label: 'By word' }]} />
        <Check label="Ignore case" checked={ic} onChange={setIc} />
        <span className="muted">{d ? `${added} added, ${removed} removed` : 'Too long to compare'}</span>
      </div>
      {d && (a || b) ? (
        <div className="kit-diff" aria-label="Differences">
          {mode === 'lines'
            ? d.map((x, i) => (
                <div key={i} className={x.t === 'same' ? '' : x.t}>
                  {x.t === 'add' ? '+ ' : x.t === 'del' ? '- ' : '  '}
                  {x.s}
                </div>
              ))
            : (
                <div>
                  {d.map((x, i) => (
                    <span key={i} className={x.t === 'same' ? '' : x.t}>
                      {x.s}
                    </span>
                  ))}
                </div>
              )}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- find and replace
export function FindReplace() {
  const [t, setT] = useState('');
  const [find, setFind] = useState('');
  const [rep, setRep] = useState('');
  const [re, setRe] = useState(false);
  const [cs, setCs] = useState(false);
  const [ww, setWw] = useState(false);
  const r = useMemo(() => {
    if (!find) return { out: t, n: 0, err: '' };
    try {
      const src = re ? find : find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(ww ? `\\b(?:${src})\\b` : src, cs ? 'gu' : 'giu');
      let n = 0;
      const out = t.replace(rx, (...m) => { n++; return rep.replace(/\$(\d+|&)/g, (_, k) => (k === '&' ? m[0] : (m[Number(k)] ?? ''))); });
      return { out, n, err: '' };
    } catch (e) {
      return { out: t, n: 0, err: (e as Error).message };
    }
  }, [t, find, rep, re, cs, ww]);
  return (
    <Shell input={t} setInput={setT} out={r.out} name="replaced.txt">
      <Grid cols={2}>
        <Field label="Find"><input value={find} onChange={(e) => setFind(e.target.value)} /></Field>
        <Field label="Replace with"><input value={rep} onChange={(e) => setRep(e.target.value)} /></Field>
      </Grid>
      <div className="kit-checks">
        <Check label="Regular expression" checked={re} onChange={setRe} />
        <Check label="Match case" checked={cs} onChange={setCs} />
        <Check label="Whole words" checked={ww} onChange={setWw} />
      </div>
      <p className={r.err ? 'kit-warn' : 'muted'}>{r.err || (find ? `${r.n} replacement${r.n === 1 ? '' : 's'}` : 'Type what to find.')}</p>
    </Shell>
  );
}

// ---------------------------------------------------------------- sorter
export function TextSorter() {
  const [t, setT] = useState('');
  const [how, setHow] = useState('az');
  const [ic, setIc] = useState(true);
  const [uniq, setUniq] = useState(false);
  const [empty, setEmpty] = useState(true);
  const out = useMemo(() => {
    let l = t.split('\n');
    if (empty) l = l.filter((x) => x.trim());
    if (uniq) { const seen = new Set<string>(); l = l.filter((x) => { const k = ic ? x.toLowerCase() : x; if (seen.has(k)) return false; seen.add(k); return true; }); }
    const cmp = (a: string, b: string) => (ic ? a.toLowerCase().localeCompare(b.toLowerCase(), undefined, { numeric: true }) : a.localeCompare(b, undefined, { numeric: true }));
    if (how === 'az') l.sort(cmp);
    else if (how === 'za') l.sort((a, b) => cmp(b, a));
    else if (how === 'num') l.sort((a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0));
    else if (how === 'len') l.sort((a, b) => a.length - b.length);
    else if (how === 'rev') l.reverse();
    else if (how === 'shuffle') for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
    return l.join('\n');
  }, [t, how, ic, uniq, empty]);
  return (
    <Shell input={t} setInput={setT} out={out} name="sorted.txt" label="Lines to sort">
      <Pick label="Sort" value={how} onChange={setHow} options={[{ value: 'az', label: 'A to Z' }, { value: 'za', label: 'Z to A' }, { value: 'num', label: 'By number' }, { value: 'len', label: 'By length' }, { value: 'rev', label: 'Reverse the order' }, { value: 'shuffle', label: 'Shuffle' }]} />
      <div className="kit-checks">
        <Check label="Ignore case" checked={ic} onChange={setIc} />
        <Check label="Remove duplicates" checked={uniq} onChange={setUniq} />
        <Check label="Remove empty lines" checked={empty} onChange={setEmpty} />
      </div>
    </Shell>
  );
}

// ---------------------------------------------------------------- duplicate lines
export function DuplicateLines() {
  const [t, setT] = useState('');
  const [ic, setIc] = useState(false);
  const [trim, setTrim] = useState(true);
  const [empty, setEmpty] = useState(true);
  const [only, setOnly] = useState(false);
  const r = useMemo(() => {
    const lines = t.split('\n');
    const key = (x: string) => { let k = trim ? x.trim() : x; if (ic) k = k.toLowerCase(); return k; };
    const count = new Map<string, number>();
    for (const l of lines) count.set(key(l), (count.get(key(l)) ?? 0) + 1);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const l of lines) {
      const k = key(l);
      if (empty && !k) continue;
      if (only) { if ((count.get(k) ?? 0) === 1) out.push(l); continue; }
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(l);
    }
    return { out: out.join('\n'), removed: lines.length - out.length };
  }, [t, ic, trim, empty, only]);
  return (
    <Shell input={t} setInput={setT} out={r.out} name="unique-lines.txt" label="Lines">
      <div className="kit-checks">
        <Check label="Ignore case" checked={ic} onChange={setIc} />
        <Check label="Trim spaces when comparing" checked={trim} onChange={setTrim} />
        <Check label="Remove empty lines" checked={empty} onChange={setEmpty} />
        <Check label="Keep only lines that appear once" checked={only} onChange={setOnly} />
      </div>
      <p className="muted">{t ? `${r.removed} line${r.removed === 1 ? '' : 's'} removed` : ' '}</p>
    </Shell>
  );
}

// ---------------------------------------------------------------- whitespace
export function WhitespaceRemover() {
  const [t, setT] = useState('');
  const [o, setO] = useState({ trim: true, collapse: true, blank: true, tabs: false, all: false, ends: true });
  const set = (k: keyof typeof o) => (v: boolean) => setO((p) => ({ ...p, [k]: v }));
  const out = useMemo(() => {
    let s = t;
    if (o.tabs) s = s.replace(/\t/g, '  ');
    if (o.all) return s.replace(/\s+/g, '');
    if (o.trim) s = s.split('\n').map((l) => l.trim()).join('\n');
    if (o.collapse) s = s.replace(/[ \t ]{2,}/g, ' ');
    if (o.blank) s = s.replace(/\n{2,}/g, '\n').replace(/^\n+|\n+$/g, '');
    if (o.ends) s = s.trim();
    return s;
  }, [t, o]);
  return (
    <Shell input={t} setInput={setT} out={out} name="clean.txt">
      <div className="kit-checks">
        <Check label="Trim every line" checked={o.trim} onChange={set('trim')} />
        <Check label="Collapse repeated spaces" checked={o.collapse} onChange={set('collapse')} />
        <Check label="Remove empty lines" checked={o.blank} onChange={set('blank')} />
        <Check label="Tabs to spaces" checked={o.tabs} onChange={set('tabs')} />
        <Check label="Trim the whole text" checked={o.ends} onChange={set('ends')} />
        <Check label="Remove ALL whitespace" checked={o.all} onChange={set('all')} />
      </div>
    </Shell>
  );
}

// ---------------------------------------------------------------- text cleaner
export function TextCleaner() {
  const [t, setT] = useState('');
  const [o, setO] = useState({ html: true, urls: false, emoji: false, nonAscii: false, punct: false, digits: false, quotes: true, accents: false, spaces: true });
  const set = (k: keyof typeof o) => (v: boolean) => setO((p) => ({ ...p, [k]: v }));
  const out = useMemo(() => {
    let s = t;
    if (o.html) s = s.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
    if (o.urls) s = s.replace(/\bhttps?:\/\/\S+|\bwww\.\S+/gi, '');
    if (o.quotes) s = s.replace(/[‘’‚‛]/g, "'").replace(/[“”„‟]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...');
    if (o.accents) s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (o.emoji) s = s.replace(/\p{Extended_Pictographic}|‍|️/gu, '');
    if (o.nonAscii) s = s.replace(/[^\x00-\x7f]/g, '');
    if (o.punct) s = s.replace(/[^\p{L}\p{N}\s]/gu, '');
    if (o.digits) s = s.replace(/\d/g, '');
    if (o.spaces) s = s.replace(/[ \t ]+/g, ' ').replace(/^ +| +$/gm, '');
    return s;
  }, [t, o]);
  return (
    <Shell input={t} setInput={setT} out={out} name="cleaned.txt">
      <div className="kit-checks">
        <Check label="Remove HTML tags" checked={o.html} onChange={set('html')} />
        <Check label="Remove web links" checked={o.urls} onChange={set('urls')} />
        <Check label="Straighten curly quotes and dashes" checked={o.quotes} onChange={set('quotes')} />
        <Check label="Remove emoji" checked={o.emoji} onChange={set('emoji')} />
        <Check label="Remove accents" checked={o.accents} onChange={set('accents')} />
        <Check label="Remove non-English characters" checked={o.nonAscii} onChange={set('nonAscii')} />
        <Check label="Remove punctuation" checked={o.punct} onChange={set('punct')} />
        <Check label="Remove numbers" checked={o.digits} onChange={set('digits')} />
        <Check label="Tidy spaces" checked={o.spaces} onChange={set('spaces')} />
      </div>
    </Shell>
  );
}

// ---------------------------------------------------------------- reverser
export function TextReverser() {
  const [t, setT] = useState('');
  const [m, setM] = useState('text');
  const out = useMemo(() => {
    if (m === 'text') return [...t].reverse().join('');
    if (m === 'words') return t.split('\n').map((l) => l.split(/(\s+)/).reverse().join('')).join('\n');
    if (m === 'each') return t.replace(/\S+/g, (w) => [...w].reverse().join(''));
    return t.split('\n').reverse().join('\n');
  }, [t, m]);
  return (
    <Shell input={t} setInput={setT} out={out} name="reversed.txt">
      <Segmented value={m} onChange={setM} options={[{ value: 'text', label: 'Reverse text' }, { value: 'words', label: 'Reverse word order' }, { value: 'each', label: 'Reverse each word' }, { value: 'lines', label: 'Reverse lines' }]} />
    </Shell>
  );
}

// ---------------------------------------------------------------- lorem ipsum
const LOREM = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt in culpa qui officia deserunt mollit anim id est laborum'.split(' ');
export function LoremIpsum() {
  const [kind, setKind] = useState('paragraphs');
  const [n, setN] = useState(3);
  const [start, setStart] = useState(true);
  const [seed, setSeed] = useState(0);
  const out = useMemo(() => {
    void seed;
    const rnd = () => LOREM[Math.floor(Math.random() * LOREM.length)];
    const sentence = (first: boolean) => {
      const len = 6 + Math.floor(Math.random() * 10);
      const w = first && start ? LOREM.slice(0, len) : Array.from({ length: len }, rnd);
      const s = w.join(' ');
      return s[0].toUpperCase() + s.slice(1) + '.';
    };
    const count = Math.max(1, Math.min(500, Math.round(n) || 1));
    if (kind === 'words') { const w = start ? LOREM.slice(0, count) : []; while (w.length < count) w.push(rnd()); return w.slice(0, count).join(' '); }
    if (kind === 'sentences') return Array.from({ length: count }, (_, i) => sentence(i === 0)).join(' ');
    return Array.from({ length: count }, (_, p) => Array.from({ length: 3 + Math.floor(Math.random() * 4) }, (_, i) => sentence(p === 0 && i === 0)).join(' ')).join('\n\n');
  }, [kind, n, start, seed]);
  return (
    <div className="kit">
      <Grid cols={3}>
        <Pick label="Make" value={kind} onChange={setKind} options={[{ value: 'paragraphs', label: 'Paragraphs' }, { value: 'sentences', label: 'Sentences' }, { value: 'words', label: 'Words' }]} />
        <Num label="How many" value={n} onChange={setN} min={1} max={500} step={1} />
        <Field label="Start with “Lorem ipsum”"><Check label={start ? 'Yes' : 'No'} checked={start} onChange={setStart} /></Field>
      </Grid>
      <Out value={out} label="Placeholder text" name="lorem.txt" rows={12} mono={false} actions={<Button small kind="ghost" icon="refresh" onClick={() => setSeed((s) => s + 1)}>Again</Button>} />
    </div>
  );
}

// ---------------------------------------------------------------- number to words
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALE = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion'];
function below1000(n: number): string {
  const p: string[] = [];
  if (n >= 100) { p.push(ONES[Math.floor(n / 100)], 'hundred'); n %= 100; if (n) p.push('and'); }
  if (n >= 20) { const t = TENS[Math.floor(n / 10)]; p.push(n % 10 ? `${t}-${ONES[n % 10]}` : t); }
  else if (n > 0 || !p.length) p.push(ONES[n]);
  return p.join(' ');
}
export function intToWords(n: number): string {
  if (n === 0) return 'zero';
  const parts: string[] = [];
  let i = 0;
  let x = Math.abs(Math.trunc(n));
  while (x > 0 && i < SCALE.length) { const chunk = x % 1000; if (chunk) parts.unshift(`${below1000(chunk)}${SCALE[i] ? ' ' + SCALE[i] : ''}`); x = Math.floor(x / 1000); i++; }
  return (n < 0 ? 'minus ' : '') + parts.join(', ');
}
const ORD: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
const ordinal = (w: string) => { const m = /(\w+)$/.exec(w)!; const last = m[1]; return w.slice(0, -last.length) + (ORD[last] ?? (last.endsWith('y') ? last.slice(0, -1) + 'ieth' : last + 'th')); };
export function NumberToWords() {
  const [v, setV] = useState('1234.5');
  const [m, setM] = useState('words');
  const [cur, setCur] = useState('dollars');
  const out = useMemo(() => {
    const clean = v.replace(/[, ]/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(clean)) return '';
    const neg = clean.startsWith('-');
    const [ip, fp = ''] = clean.replace('-', '').split('.');
    const n = Number(ip);
    if (!Number.isSafeInteger(n)) return 'That number is too large.';
    let s: string;
    if (m === 'ordinal') s = ordinal(intToWords(n));
    else if (m === 'cheque') {
      const c = (fp + '00').slice(0, 2);
      s = `${intToWords(n)} ${cur}${Number(c) ? ` and ${c}/100` : ' only'}`;
    } else s = intToWords(n) + (fp ? ` point ${[...fp].map((d) => ONES[Number(d)]).join(' ')}` : '');
    s = (neg ? 'minus ' : '') + s;
    return s[0].toUpperCase() + s.slice(1);
  }, [v, m, cur]);
  return (
    <div className="kit">
      <Grid cols={3}>
        <Field label="Number"><input value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" /></Field>
        <Pick label="Style" value={m} onChange={setM} options={[{ value: 'words', label: 'Plain words' }, { value: 'cheque', label: 'Cheque / invoice' }, { value: 'ordinal', label: 'Ordinal (first, second…)' }]} />
        {m === 'cheque' ? <Pick label="Currency word" value={cur} onChange={setCur} options={[{ value: 'dollars', label: 'dollars' }, { value: 'pounds', label: 'pounds' }, { value: 'euros', label: 'euros' }, { value: 'rupees', label: 'rupees' }, { value: 'dirhams', label: 'dirhams' }]} /> : <span />}
      </Grid>
      <Out value={out} label="In words" name="number-in-words.txt" rows={4} mono={false} />
    </div>
  );
}

// ---------------------------------------------------------------- encoding
const b64enc = (s: string) => { const b = new TextEncoder().encode(s); let bin = ''; b.forEach((x) => (bin += String.fromCharCode(x))); return btoa(bin); };
const b64dec = (s: string) => { const bin = atob(s.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/')); return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))); };
const ENT: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function EncodingTool({ initial = 'base64' }: { initial?: string }) {
  const [t, setT] = useState('');
  const [k, setK] = useState(initial);
  const [dir, setDir] = useState<'enc' | 'dec'>('enc');
  const r = useMemo(() => {
    try {
      if (k === 'base64') return { out: dir === 'enc' ? b64enc(t) : b64dec(t), err: '' };
      if (k === 'url') return { out: dir === 'enc' ? encodeURIComponent(t) : decodeURIComponent(t.replace(/\+/g, ' ')), err: '' };
      if (k === 'html') return { out: dir === 'enc' ? t.replace(/[&<>"']/g, (c) => ENT[c]) : new DOMParser().parseFromString(t, 'text/html').documentElement.textContent ?? '', err: '' };
      if (k === 'hex') return { out: dir === 'enc' ? [...new TextEncoder().encode(t)].map((b) => b.toString(16).padStart(2, '0')).join(' ') : new TextDecoder().decode(Uint8Array.from((t.match(/[0-9a-f]{2}/gi) ?? []).map((h) => parseInt(h, 16)))), err: '' };
      if (k === 'binary') return { out: dir === 'enc' ? [...new TextEncoder().encode(t)].map((b) => b.toString(2).padStart(8, '0')).join(' ') : new TextDecoder().decode(Uint8Array.from((t.match(/[01]{8}/g) ?? []).map((b) => parseInt(b, 2)))), err: '' };
      return { out: dir === 'enc' ? [...t].map((c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')).join('') : t.replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), err: '' };
    } catch (e) {
      return { out: '', err: 'That could not be decoded: ' + (e as Error).message };
    }
  }, [t, k, dir]);
  return (
    <Shell input={t} setInput={setT} out={r.out} name="encoded.txt" label="Input" outLabel="Output">
      <div className="kit-row">
        <Pick label="Format" value={k} onChange={setK} options={[{ value: 'base64', label: 'Base64' }, { value: 'url', label: 'URL' }, { value: 'html', label: 'HTML entities' }, { value: 'hex', label: 'Hex' }, { value: 'binary', label: 'Binary' }, { value: 'unicode', label: 'Unicode escapes' }]} />
        <Segmented value={dir} onChange={setDir} options={[{ value: 'enc', label: 'Encode' }, { value: 'dec', label: 'Decode' }]} />
      </div>
      {r.err ? <p className="kit-warn">{r.err}</p> : null}
    </Shell>
  );
}

export const TextToBinary = () => <EncodingTool initial="binary" />;
