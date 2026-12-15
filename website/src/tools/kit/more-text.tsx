// Writing and developer tools, second batch: Markdown, slugs, readability, Morse, ASCII art, anagrams, palindromes,
// character frequency, JWT, HTML preview, cURL, HAR, JSON Schema, minifier, hex viewer, Unicode, ASCII table, CSP, breach check.
import { useMemo, useState } from 'react';
import { Button, Field, FilePicker, Segmented, type PickedFile } from '../../lib/ui';
import { Check, Copyable, Grid, Out, Pick, Stats, Table, TextIn, fmt } from './ui';

// ---------------------------------------------------------------- Markdown
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function inline(s: string) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img src="$2" alt="$1">')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
}
export function markdownToHtml(md: string): string {
  const lines = md.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^```/.test(l)) { const code: string[] = []; i++; while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]); i++; out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`); continue; }
    const h = /^(#{1,6})\s+(.*)$/.exec(l);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (/^\s*([-*_])\1\1+\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^>\s?/.test(l)) { const q: string[] = []; while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, '')); out.push(`<blockquote>${markdownToHtml(q.join('\n'))}</blockquote>`); continue; }
    if (/^\s*([-*+]|\d+\.)\s+/.test(l)) {
      const ordered = /^\s*\d+\./.test(l); const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i])) items.push(`<li>${inline(lines[i++].replace(/^\s*([-*+]|\d+\.)\s+/, ''))}</li>`);
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.join('')}</${ordered ? 'ol' : 'ul'}>`); continue;
    }
    if (/\|/.test(l) && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] ?? '')) {
      const cells = (r: string) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
      const head = cells(l); i += 2; const rows: string[][] = [];
      while (i < lines.length && /\|/.test(lines[i])) rows.push(cells(lines[i++]));
      out.push(`<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`); continue;
    }
    if (!l.trim()) { i++; continue; }
    const p: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|>|\s*([-*+]|\d+\.)\s)/.test(lines[i])) p.push(lines[i++]);
    out.push(`<p>${inline(p.join('\n')).replace(/\n/g, '<br>')}</p>`);
  }
  return out.join('\n');
}
export function MarkdownTool() {
  const [t, setT] = useState('# Hello\n\nWrite **Markdown** on the left.\n\n- a list\n- with `code`\n\n> and a quote\n');
  const [view, setView] = useState('preview');
  const html = useMemo(() => markdownToHtml(t), [t]);
  return (
    <div className="kit">
      <Grid cols={2}>
        <TextIn value={t} onChange={setT} rows={16} label="Markdown" mono />
        <div className="kit">
          <Segmented value={view} onChange={setView} options={[{ value: 'preview', label: 'Preview' }, { value: 'html', label: 'HTML code' }]} />
          {view === 'preview' ? <div className="kit-box kit-md" style={{ minHeight: 300, overflow: 'auto' }} dangerouslySetInnerHTML={{ __html: html.replace(/<img [^>]*>/g, '').replace(/href="(?!https?:|#|mailto:)[^"]*"/g, 'href="#"') }} /> : <Out value={html} label="HTML" name="document.html" rows={14} />}
        </div>
      </Grid>
    </div>
  );
}

// ---------------------------------------------------------------- slug
export function TextToSlug() {
  const [t, setT] = useState('');
  const [sep, setSep] = useState('-');
  const [lower, setLower] = useState(true);
  const out = t.split('\n').map((l) => { let s = l.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, sep).replace(new RegExp(`^\\${sep}+|\\${sep}+$`, 'g'), ''); if (lower) s = s.toLowerCase(); return s; }).join('\n');
  return (
    <div className="kit">
      <TextIn value={t} onChange={setT} rows={5} label="Titles (one per line)" />
      <div className="kit-row"><Pick label="Separator" value={sep} onChange={setSep} options={[{ value: '-', label: 'Hyphen -' }, { value: '_', label: 'Underscore _' }]} /><Check label="Lowercase" checked={lower} onChange={setLower} /></div>
      <Out value={out} label="Slugs" name="slugs.txt" rows={6} />
    </div>
  );
}

// ---------------------------------------------------------------- readability
const syll = (w: string) => { w = w.toLowerCase().replace(/[^a-z]/g, ''); if (w.length <= 3) return w ? 1 : 0; w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, ''); return Math.max(1, (w.match(/[aeiouy]{1,2}/g) ?? []).length); };
export function ReadabilityScore() {
  const [t, setT] = useState('');
  const r = useMemo(() => {
    const words = t.match(/[A-Za-z']+/g) ?? [], sents = Math.max(1, (t.match(/[.!?]+(\s|$)/g) ?? []).length), sy = words.reduce((s, w) => s + syll(w), 0);
    if (words.length < 5) return null;
    const flesch = 206.835 - 1.015 * (words.length / sents) - 84.6 * (sy / words.length);
    const grade = 0.39 * (words.length / sents) + 11.8 * (sy / words.length) - 15.59;
    const chars = words.join('').length;
    const ari = 4.71 * (chars / words.length) + 0.5 * (words.length / sents) - 21.43;
    const complex = words.filter((w) => syll(w) >= 3).length;
    const fog = 0.4 * (words.length / sents + 100 * (complex / words.length));
    const label = flesch >= 90 ? 'Very easy (5th grade)' : flesch >= 80 ? 'Easy (6th grade)' : flesch >= 70 ? 'Fairly easy (7th grade)' : flesch >= 60 ? 'Plain English (8th-9th grade)' : flesch >= 50 ? 'Fairly hard (10th-12th grade)' : flesch >= 30 ? 'Hard (college)' : 'Very hard (graduate)';
    return { flesch, grade, ari, fog, label, words: words.length, sents, per: words.length / sents };
  }, [t]);
  return (
    <div className="kit">
      <TextIn value={t} onChange={setT} rows={9} label="Your text (English)" placeholder="Paste at least a few sentences…" />
      {r ? <Stats items={[{ label: 'Flesch reading ease', value: fmt(r.flesch, 1), hint: r.label }, { label: 'Flesch-Kincaid grade', value: fmt(r.grade, 1) }, { label: 'Gunning fog', value: fmt(r.fog, 1) }, { label: 'Automated readability', value: fmt(r.ari, 1) }, { label: 'Words per sentence', value: fmt(r.per, 1) }, { label: 'Sentences', value: r.sents }]} /> : <p className="muted">Write a few sentences to get a score.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Morse
const MORSE: Record<string, string> = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.', '.': '.-.-.-', ',': '--..--', '?': '..--..', '!': '-.-.--', '/': '-..-.', '@': '.--.-.', '(': '-.--.', ')': '-.--.-', '&': '.-...', ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '"': '.-..-.', "'": '.----.' };
const UNMORSE = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));
let audio: AudioContext | null = null;
function playMorse(code: string, wpm = 15) {
  audio ??= new AudioContext();
  const ctx = audio, unit = 1.2 / wpm; let t = ctx.currentTime + 0.05;
  for (const c of code) {
    if (c === '.' || c === '-') { const d = c === '.' ? unit : unit * 3; const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 650; g.gain.setValueAtTime(0.2, t); g.gain.setValueAtTime(0, t + d); o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + d); t += d + unit; } else if (c === ' ') t += unit * 2; else if (c === '/') t += unit * 4;
  }
}
export function MorseCode() {
  const [t, setT] = useState('');
  const [dir, setDir] = useState('enc');
  const out = dir === 'enc' ? t.toUpperCase().split('').map((c) => (c === ' ' ? '/' : MORSE[c] ?? '')).filter(Boolean).join(' ') : t.trim().split(/\s*\/\s*|\s{3,}/).map((w) => w.split(/\s+/).map((c) => UNMORSE[c] ?? '?').join('')).join(' ');
  return (
    <div className="kit">
      <Segmented value={dir} onChange={setDir} options={[{ value: 'enc', label: 'Text to Morse' }, { value: 'dec', label: 'Morse to text' }]} />
      <TextIn value={t} onChange={setT} rows={5} label={dir === 'enc' ? 'Text' : 'Morse (dots and dashes, / between words)'} mono={dir === 'dec'} />
      <Out value={out} label="Result" name="morse.txt" rows={5} actions={dir === 'enc' ? <Button small kind="ghost" icon="volume_up" onClick={() => playMorse(out)} disabled={!out}>Play</Button> : undefined} />
    </div>
  );
}

// ---------------------------------------------------------------- ASCII art (5-row block letters)
const GLYPHS: Record<string, string[]> = {
  A: ['  #  ', ' # # ', '#####', '#   #', '#   #'], B: ['#### ', '#   #', '#### ', '#   #', '#### '], C: [' ####', '#    ', '#    ', '#    ', ' ####'], D: ['#### ', '#   #', '#   #', '#   #', '#### '], E: ['#####', '#    ', '#### ', '#    ', '#####'], F: ['#####', '#    ', '#### ', '#    ', '#    '], G: [' ####', '#    ', '#  ##', '#   #', ' ####'], H: ['#   #', '#   #', '#####', '#   #', '#   #'], I: ['#####', '  #  ', '  #  ', '  #  ', '#####'], J: ['  ###', '   # ', '   # ', '#  # ', ' ##  '], K: ['#   #', '#  # ', '###  ', '#  # ', '#   #'], L: ['#    ', '#    ', '#    ', '#    ', '#####'], M: ['#   #', '## ##', '# # #', '#   #', '#   #'], N: ['#   #', '##  #', '# # #', '#  ##', '#   #'], O: [' ### ', '#   #', '#   #', '#   #', ' ### '], P: ['#### ', '#   #', '#### ', '#    ', '#    '], Q: [' ### ', '#   #', '# # #', '#  # ', ' ## #'], R: ['#### ', '#   #', '#### ', '#  # ', '#   #'], S: [' ####', '#    ', ' ### ', '    #', '#### '], T: ['#####', '  #  ', '  #  ', '  #  ', '  #  '], U: ['#   #', '#   #', '#   #', '#   #', ' ### '], V: ['#   #', '#   #', '#   #', ' # # ', '  #  '], W: ['#   #', '#   #', '# # #', '## ##', '#   #'], X: ['#   #', ' # # ', '  #  ', ' # # ', '#   #'], Y: ['#   #', ' # # ', '  #  ', '  #  ', '  #  '], Z: ['#####', '   # ', '  #  ', ' #   ', '#####'],
  0: [' ### ', '#  ##', '# # #', '##  #', ' ### '], 1: ['  #  ', ' ##  ', '  #  ', '  #  ', ' ### '], 2: [' ### ', '#   #', '  ## ', ' #   ', '#####'], 3: ['#### ', '    #', ' ### ', '    #', '#### '], 4: ['#  # ', '#  # ', '#####', '   # ', '   # '], 5: ['#####', '#    ', '#### ', '    #', '#### '], 6: [' ### ', '#    ', '#### ', '#   #', ' ### '], 7: ['#####', '    #', '   # ', '  #  ', '  #  '], 8: [' ### ', '#   #', ' ### ', '#   #', ' ### '], 9: [' ### ', '#   #', ' ####', '    #', ' ### '],
  ' ': ['     ', '     ', '     ', '     ', '     '], '!': ['  #  ', '  #  ', '  #  ', '     ', '  #  '], '?': [' ### ', '#   #', '  ## ', '     ', '  #  '], '.': ['     ', '     ', '     ', '     ', '  #  '], '-': ['     ', '     ', '#####', '     ', '     '], ':': ['     ', '  #  ', '     ', '  #  ', '     '],
};
export function AsciiArt() {
  const [t, setT] = useState('HELLO');
  const [ch, setCh] = useState('#');
  const out = useMemo(() => { const lines = t.toUpperCase().split('\n'); return lines.map((l) => Array.from({ length: 5 }, (_, r) => [...l].map((c) => (GLYPHS[c] ?? GLYPHS[' '])[r].replace(/#/g, ch || '#')).join(' ')).join('\n')).join('\n\n'); }, [t, ch]);
  return (
    <div className="kit">
      <Grid cols={2}><Field label="Text (letters, numbers, . ! ? - :)"><input value={t} onChange={(e) => setT(e.target.value)} /></Field><Field label="Draw with"><input value={ch} maxLength={1} onChange={(e) => setCh(e.target.value)} style={{ width: 80 }} /></Field></Grid>
      <Out value={out} label="ASCII art" name="ascii-art.txt" rows={Math.min(16, out.split('\n').length + 1)} />
    </div>
  );
}

// ---------------------------------------------------------------- anagrams and palindromes
const norm = (s: string) => [...s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')].sort().join('');
function permutations(s: string, cap = 5000): string[] { const out = new Set<string>(); const go = (pre: string, rest: string) => { if (out.size >= cap) return; if (!rest) { out.add(pre); return; } const seen = new Set<string>(); for (let i = 0; i < rest.length; i++) { if (seen.has(rest[i])) continue; seen.add(rest[i]); go(pre + rest[i], rest.slice(0, i) + rest.slice(i + 1)); } }; go('', s); return [...out]; }
export function AnagramTool() {
  const [a, setA] = useState(''), [b, setB] = useState(''), [w, setW] = useState('');
  const same = a && b ? norm(a) === norm(b) : null;
  const letters = w.toLowerCase().replace(/[^\p{L}]/gu, '');
  const perms = letters.length >= 2 && letters.length <= 8 ? permutations(letters) : [];
  return (
    <div className="kit">
      <div className="kit-box kit"><strong>Are two words or phrases anagrams?</strong><Grid cols={2}><Field label="First"><input value={a} onChange={(e) => setA(e.target.value)} /></Field><Field label="Second"><input value={b} onChange={(e) => setB(e.target.value)} /></Field></Grid>{same === null ? null : <p className={same ? 'kit-good' : 'kit-warn'}>{same ? 'Yes, they are anagrams.' : 'No, they are not anagrams.'}</p>}</div>
      <div className="kit-box kit"><strong>All arrangements of a short word (2 to 8 letters)</strong><Field label="Letters"><input value={w} onChange={(e) => setW(e.target.value)} /></Field>{letters.length > 8 ? <p className="kit-warn">Use 8 letters or fewer.</p> : null}{perms.length ? <Out value={perms.join('\n')} label={`${perms.length} arrangements${perms.length >= 5000 ? ' (first 5000)' : ''}`} name="anagrams.txt" rows={8} /> : null}</div>
    </div>
  );
}
export function PalindromeChecker() {
  const [t, setT] = useState('');
  const clean = [...t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')];
  const is = clean.length > 0 && clean.join('') === [...clean].reverse().join('');
  return (
    <div className="kit">
      <TextIn value={t} onChange={setT} rows={4} label="A word, number or phrase" />
      {clean.length ? <div className="kit-box"><div className={`kit-big ${is ? 'kit-good' : 'kit-warn'}`}>{is ? 'Yes, it is a palindrome' : 'No, it is not a palindrome'}</div><p className="muted">Compared without spaces, punctuation or capital letters: {clean.join('')}</p></div> : null}
      <Table head={['Examples']} rows={[['racecar'], ['A man, a plan, a canal: Panama'], ['12321'], ['Was it a car or a cat I saw?']]} />
    </div>
  );
}
export function CharFrequency() {
  const [t, setT] = useState('');
  const [ic, setIc] = useState(true);
  const rows = useMemo(() => { const m = new Map<string, number>(); for (const c of t) { if (/\s/.test(c)) continue; const k = ic ? c.toLowerCase() : c; m.set(k, (m.get(k) ?? 0) + 1); } const total = [...m.values()].reduce((a, b) => a + b, 0); return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => [c, `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`, n, `${fmt((n / total) * 100, 2)}%`]); }, [t, ic]);
  return (
    <div className="kit">
      <TextIn value={t} onChange={setT} rows={7} label="Text" /><Check label="Ignore case" checked={ic} onChange={setIc} />
      {rows.length ? <Table head={['Character', 'Code', 'Count', 'Share']} rows={rows.slice(0, 60)} /> : null}
    </div>
  );
}

// ---------------------------------------------------------------- JWT
const b64u = (s: string) => { const p = s.replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(p + '='.repeat((4 - (p.length % 4)) % 4)); return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))); };
export function JwtDecoder() {
  const [t, setT] = useState('');
  const r = useMemo(() => {
    const parts = t.trim().replace(/^Bearer\s+/i, '').split('.');
    if (!t.trim()) return null;
    if (parts.length < 2) return { err: 'A JWT has three parts separated by dots.' };
    try { const h = JSON.parse(b64u(parts[0])), p = JSON.parse(b64u(parts[1])); return { h, p, sig: parts[2] ?? '' }; } catch { return { err: 'Could not decode this token.' }; }
  }, [t]);
  const when = (n: unknown) => (typeof n === 'number' ? new Date(n * 1000).toLocaleString() : '');
  return (
    <div className="kit">
      <TextIn value={t} onChange={setT} rows={5} label="Paste a JWT" mono />
      {r && 'err' in r ? <p className="kit-warn">{r.err}</p> : null}
      {r && 'h' in r ? <>
        <Stats items={[{ label: 'Algorithm', value: String(r.h.alg ?? '?') }, { label: 'Issued at', value: when(r.p.iat) || '–' }, { label: 'Expires', value: when(r.p.exp) || 'never', hint: typeof r.p.exp === 'number' ? (r.p.exp * 1000 < Date.now() ? 'Expired' : 'Still valid') : '' }]} />
        <Out value={JSON.stringify(r.h, null, 2)} label="Header" rows={5} /><Out value={JSON.stringify(r.p, null, 2)} label="Payload" rows={10} />
        <p className="muted">This tool only decodes. It cannot check the signature, and your token never leaves this device.</p>
      </> : null}
    </div>
  );
}

// ---------------------------------------------------------------- HTML preview
export function HtmlPreview() {
  const [t, setT] = useState('<h1>Hello</h1>\n<p>Edit the HTML and see it update.</p>\n<style>h1{color:#2459e0}</style>');
  return (
    <div className="kit">
      <Grid cols={2}><TextIn value={t} onChange={setT} rows={18} label="HTML, CSS and JavaScript" mono /><div className="kit"><strong>Preview</strong><iframe title="Preview" sandbox="allow-scripts" srcDoc={t} style={{ width: '100%', height: 400, border: '1px solid var(--border)', borderRadius: 10, background: '#fff' }} /></div></Grid>
      <p className="muted">The preview runs in a sandbox, so it cannot touch this page.</p>
    </div>
  );
}

// ---------------------------------------------------------------- cURL converter
function parseCurl(src: string) {
  const s = src.replace(/\\\r?\n/g, ' ').trim();
  const tok: string[] = []; let cur = '', q = '', has = false;
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === q) q = ''; else if (c === '\\' && q === '"' && i + 1 < s.length) cur += s[++i]; else cur += c; } else if (c === '"' || c === "'") { q = c; has = true; } else if (/\s/.test(c)) { if (cur || has) { tok.push(cur); cur = ''; has = false; } } else cur += c; }
  if (cur || has) tok.push(cur);
  if (tok[0] !== 'curl') throw new Error('Start with the word curl.');
  let url = '', method = '', body = ''; const headers: [string, string][] = [];
  for (let i = 1; i < tok.length; i++) {
    const a = tok[i];
    if (a === '-X' || a === '--request') method = tok[++i];
    else if (a === '-H' || a === '--header') { const h = tok[++i]; const k = h.indexOf(':'); headers.push([h.slice(0, k).trim(), h.slice(k + 1).trim()]); }
    else if (['-d', '--data', '--data-raw', '--data-binary', '--data-urlencode'].includes(a)) body = tok[++i];
    else if (a === '-u' || a === '--user') headers.push(['Authorization', 'Basic ' + btoa(tok[++i])]);
    else if (a === '--url') url = tok[++i];
    else if (!a.startsWith('-') && !url) url = a;
  }
  if (!url) throw new Error('No URL found.');
  return { url, method: method || (body ? 'POST' : 'GET'), headers, body };
}
export function CurlConverter() {
  const [t, setT] = useState("curl -X POST https://api.example.com/items \\\n  -H 'Content-Type: application/json' \\\n  -d '{\"name\":\"book\"}'");
  const [to, setTo] = useState('fetch');
  const r = useMemo(() => {
    try {
      const c = parseCurl(t); const hs = Object.fromEntries(c.headers);
      const j = (o: unknown) => JSON.stringify(o, null, 2);
      let code = '';
      if (to === 'fetch') code = `const res = await fetch(${JSON.stringify(c.url)}, {\n  method: ${JSON.stringify(c.method)},${c.headers.length ? `\n  headers: ${j(hs).replace(/\n/g, '\n  ')},` : ''}${c.body ? `\n  body: ${JSON.stringify(c.body)},` : ''}\n});\nconst data = await res.json();`;
      else if (to === 'axios') code = `const res = await axios({\n  method: ${JSON.stringify(c.method.toLowerCase())},\n  url: ${JSON.stringify(c.url)},${c.headers.length ? `\n  headers: ${j(hs).replace(/\n/g, '\n  ')},` : ''}${c.body ? `\n  data: ${JSON.stringify(c.body)},` : ''}\n});`;
      else if (to === 'python') code = `import requests\n\nres = requests.request(\n    ${JSON.stringify(c.method)},\n    ${JSON.stringify(c.url)},${c.headers.length ? `\n    headers=${j(hs).replace(/\n/g, '\n    ')},` : ''}${c.body ? `\n    data=${JSON.stringify(c.body)},` : ''}\n)\nprint(res.json())`;
      else code = `$ch = curl_init(${JSON.stringify(c.url)});\ncurl_setopt($ch, CURLOPT_CUSTOMREQUEST, ${JSON.stringify(c.method)});\ncurl_setopt($ch, CURLOPT_RETURNTRANSFER, true);${c.headers.length ? `\ncurl_setopt($ch, CURLOPT_HTTPHEADER, [${c.headers.map(([k, v]) => JSON.stringify(`${k}: ${v}`)).join(', ')}]);` : ''}${c.body ? `\ncurl_setopt($ch, CURLOPT_POSTFIELDS, ${JSON.stringify(c.body)});` : ''}\n$response = curl_exec($ch);\ncurl_close($ch);`;
      return { code, err: '' };
    } catch (e) { return { code: '', err: (e as Error).message }; }
  }, [t, to]);
  return (
    <div className="kit">
      <TextIn value={t} onChange={setT} rows={6} label="cURL command" mono />
      <Segmented value={to} onChange={setTo} options={[{ value: 'fetch', label: 'JavaScript fetch' }, { value: 'axios', label: 'Axios' }, { value: 'python', label: 'Python requests' }, { value: 'php', label: 'PHP' }]} />
      {r.err ? <p className="kit-warn">{r.err}</p> : null}
      <Out value={r.code} label="Code" name="request.txt" rows={12} />
    </div>
  );
}

// ---------------------------------------------------------------- HAR viewer
type HarEntry = { startedDateTime: string; time: number; request: { method: string; url: string }; response: { status: number; content?: { size?: number; mimeType?: string } } };
export function HarViewer() {
  const [entries, setEntries] = useState<HarEntry[] | null>(null);
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const open = async (f: PickedFile[]) => { try { const j = JSON.parse(await f[0].blob.text()); setEntries(j.log.entries); setErr(''); } catch { setErr('That is not a valid HAR file.'); } };
  const list = (entries ?? []).filter((e) => !q || e.request.url.toLowerCase().includes(q.toLowerCase()));
  const total = list.reduce((s, e) => s + (e.response.content?.size ?? 0), 0);
  return (
    <div className="kit">
      <FilePicker accept=".har,application/json" label="Choose a .har file" hint="Export one from the browser's Network panel" onPick={(f) => void open(f)} />
      {err ? <p className="kit-warn">{err}</p> : null}
      {entries ? <>
        <Stats items={[{ label: 'Requests', value: list.length }, { label: 'Transferred', value: `${fmt(total / 1024, 0)} KB` }, { label: 'Slowest', value: `${fmt(Math.max(0, ...list.map((e) => e.time)), 0)} ms` }, { label: 'Errors', value: list.filter((e) => e.response.status >= 400).length }]} />
        <Field label="Filter by address"><input value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <Table head={['Status', 'Method', 'Address', 'Type', 'Size', 'Time']} rows={list.slice(0, 300).map((e) => [<span key={e.request.url + e.startedDateTime} className={e.response.status >= 400 ? 'kit-warn' : ''}>{e.response.status}</span>, e.request.method, e.request.url.length > 70 ? e.request.url.slice(0, 70) + '…' : e.request.url, (e.response.content?.mimeType ?? '').split(';')[0], `${fmt((e.response.content?.size ?? 0) / 1024, 1)} KB`, `${fmt(e.time, 0)} ms`])} />
      </> : null}
    </div>
  );
}

// ---------------------------------------------------------------- JSON Schema validator (common keywords)
function validate(v: unknown, s: Record<string, unknown>, path: string, errs: string[]) {
  const type = (x: unknown) => (x === null ? 'null' : Array.isArray(x) ? 'array' : Number.isInteger(x) ? 'integer' : typeof x);
  if (s.type) { const ts = ([] as string[]).concat(s.type as string | string[]); const t = type(v); if (!ts.includes(t) && !(t === 'integer' && ts.includes('number'))) { errs.push(`${path || '(root)'}: expected ${ts.join(' or ')}, got ${t}`); return; } }
  if (Array.isArray(s.enum) && !s.enum.some((e) => JSON.stringify(e) === JSON.stringify(v))) errs.push(`${path || '(root)'}: must be one of ${JSON.stringify(s.enum)}`);
  if (s.const !== undefined && JSON.stringify(s.const) !== JSON.stringify(v)) errs.push(`${path || '(root)'}: must equal ${JSON.stringify(s.const)}`);
  if (typeof v === 'number') { if (typeof s.minimum === 'number' && v < s.minimum) errs.push(`${path}: below minimum ${s.minimum}`); if (typeof s.maximum === 'number' && v > s.maximum) errs.push(`${path}: above maximum ${s.maximum}`); }
  if (typeof v === 'string') { if (typeof s.minLength === 'number' && v.length < s.minLength) errs.push(`${path}: shorter than ${s.minLength}`); if (typeof s.maxLength === 'number' && v.length > s.maxLength) errs.push(`${path}: longer than ${s.maxLength}`); if (typeof s.pattern === 'string' && !new RegExp(s.pattern).test(v)) errs.push(`${path}: does not match ${s.pattern}`); if (s.format === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) errs.push(`${path}: not an email address`); }
  if (Array.isArray(v)) { if (typeof s.minItems === 'number' && v.length < s.minItems) errs.push(`${path}: fewer than ${s.minItems} items`); if (typeof s.maxItems === 'number' && v.length > s.maxItems) errs.push(`${path}: more than ${s.maxItems} items`); if (s.items && typeof s.items === 'object') v.forEach((x, i) => validate(x, s.items as Record<string, unknown>, `${path}[${i}]`, errs)); }
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    for (const k of (s.required as string[]) ?? []) if (!(k in o)) errs.push(`${path ? path + '.' : ''}${k}: is required`);
    const props = (s.properties ?? {}) as Record<string, Record<string, unknown>>;
    for (const [k, sub] of Object.entries(props)) if (k in o) validate(o[k], sub, `${path ? path + '.' : ''}${k}`, errs);
    if (s.additionalProperties === false) for (const k of Object.keys(o)) if (!(k in props)) errs.push(`${path ? path + '.' : ''}${k}: is not allowed`);
  }
}
export function JsonSchemaValidator() {
  const [schema, setSchema] = useState('{\n  "type": "object",\n  "required": ["name", "age"],\n  "properties": {\n    "name": { "type": "string", "minLength": 2 },\n    "age": { "type": "integer", "minimum": 0 }\n  }\n}');
  const [data, setData] = useState('{ "name": "A", "age": -3 }');
  const r = useMemo(() => { try { const s = JSON.parse(schema); const d = JSON.parse(data); const errs: string[] = []; validate(d, s, '', errs); return { errs, err: '' }; } catch (e) { return { errs: [], err: (e as Error).message }; } }, [schema, data]);
  return (
    <div className="kit">
      <Grid cols={2}><TextIn value={schema} onChange={setSchema} rows={14} label="JSON Schema" mono /><TextIn value={data} onChange={setData} rows={14} label="JSON data" mono /></Grid>
      {r.err ? <p className="kit-warn">{r.err}</p> : r.errs.length ? <div className="kit-box"><strong className="kit-warn">{r.errs.length} problem{r.errs.length === 1 ? '' : 's'}</strong>{r.errs.map((e, i) => <div key={i} className="kit-mono">{e}</div>)}</div> : <p className="kit-good">The data matches the schema.</p>}
      <p className="muted">Supports type, required, properties, items, enum, const, min and max, length, pattern, email format and additionalProperties.</p>
    </div>
  );
}

// ---------------------------------------------------------------- minifier
export function CodeMinifier() {
  const [t, setT] = useState('');
  const [k, setK] = useState('css');
  const out = useMemo(() => {
    if (k === 'css') return t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{}:;,>])\s*/g, '$1').replace(/;}/g, '}').trim();
    if (k === 'html') return t.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
    if (k === 'json') { try { return JSON.stringify(JSON.parse(t)); } catch { return 'Not valid JSON.'; } }
    return t.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/^\s+|\s+$/g, '')).filter((l) => l && !l.startsWith('//')).join('\n');
  }, [t, k]);
  return (
    <div className="kit">
      <Segmented value={k} onChange={setK} options={[{ value: 'css', label: 'CSS' }, { value: 'html', label: 'HTML' }, { value: 'json', label: 'JSON' }, { value: 'js', label: 'JavaScript (light)' }]} />
      <TextIn value={t} onChange={setT} rows={9} label="Code" mono />
      <Out value={out} label="Minified" name={`min.${k}`} rows={9} actions={<span className="muted">{t ? `${fmt((1 - out.length / Math.max(1, t.length)) * 100, 0)}% smaller` : ''}</span>} />
      {k === 'js' ? <p className="muted">The JavaScript option only removes comments and blank space, so it is always safe. It does not rename variables.</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------- hex viewer
export function HexViewer() {
  const [f, setF] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [off, setOff] = useState(0);
  const PAGE = 512;
  const open = async (p: PickedFile[]) => { setF({ name: p[0].name, bytes: new Uint8Array(await p[0].blob.arrayBuffer()) }); setOff(0); };
  const rows = f ? Array.from({ length: Math.ceil(Math.min(PAGE, f.bytes.length - off) / 16) }, (_, i) => { const o = off + i * 16; const b = f.bytes.slice(o, o + 16); return [o.toString(16).padStart(8, '0'), [...b].map((x) => x.toString(16).padStart(2, '0')).join(' '), [...b].map((x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.')).join('')]; }) : [];
  return (
    <div className="kit">
      <FilePicker label="Choose any file" onPick={(p) => void open(p)} />
      {f ? <>
        <p className="muted">{f.name} · {f.bytes.length.toLocaleString()} bytes</p>
        <div className="kit-row"><Button small kind="ghost" onClick={() => setOff(Math.max(0, off - PAGE))} disabled={off === 0}>Previous</Button><Button small kind="ghost" onClick={() => setOff(Math.min(Math.max(0, f.bytes.length - 1), off + PAGE))} disabled={off + PAGE >= f.bytes.length}>Next</Button><span className="muted">Offset {off.toString(16)} (hex)</span></div>
        <div className="kit-table-wrap"><table className="kit-table kit-mono"><thead><tr><th>Offset</th><th>Hex</th><th>Text</th></tr></thead><tbody>{rows.map((r) => <tr key={r[0]}><td>{r[0]}</td><td>{r[1]}</td><td>{r[2]}</td></tr>)}</tbody></table></div>
      </> : null}
    </div>
  );
}

// ---------------------------------------------------------------- Unicode
export function UnicodeConverter() {
  const [t, setT] = useState('');
  const rows = useMemo(() => [...t].slice(0, 200).map((c) => { const cp = c.codePointAt(0)!; return [c, `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`, String(cp), [...new TextEncoder().encode(c)].map((b) => b.toString(16).padStart(2, '0')).join(' '), cp > 0xffff ? `\\u{${cp.toString(16)}}` : `\\u${cp.toString(16).padStart(4, '0')}`, `&#${cp};`]; }), [t]);
  return (
    <div className="kit">
      <TextIn value={t} onChange={setT} rows={4} label="Text, emoji or symbols" />
      {rows.length ? <Table head={['Character', 'Code point', 'Decimal', 'UTF-8 bytes', 'JS escape', 'HTML']} rows={rows} /> : null}
      <Field label="From code points (like U+1F600 or 128512)"><input className="kit-mono" onChange={(e) => setT([...e.target.value.matchAll(/(?:U\+|0x)?([0-9a-f]{2,6})|(\d+)/gi)].map((m) => { try { return String.fromCodePoint(m[1] && /[a-f]/i.test(m[1]) || /U\+|0x/i.test(m[0]) ? parseInt(m[1], 16) : Number(m[2] ?? m[1])); } catch { return ''; } }).join(''))} placeholder="U+1F600 U+00E9" /></Field>
    </div>
  );
}

// ---------------------------------------------------------------- ASCII table
const NAMES: Record<number, string> = { 0: 'NUL', 1: 'SOH', 2: 'STX', 3: 'ETX', 4: 'EOT', 5: 'ENQ', 6: 'ACK', 7: 'BEL', 8: 'BS', 9: 'TAB', 10: 'LF', 11: 'VT', 12: 'FF', 13: 'CR', 14: 'SO', 15: 'SI', 16: 'DLE', 17: 'DC1', 18: 'DC2', 19: 'DC3', 20: 'DC4', 21: 'NAK', 22: 'SYN', 23: 'ETB', 24: 'CAN', 25: 'EM', 26: 'SUB', 27: 'ESC', 28: 'FS', 29: 'GS', 30: 'RS', 31: 'US', 32: 'Space', 127: 'DEL' };
export function AsciiTable() {
  const [q, setQ] = useState('');
  const rows = Array.from({ length: 128 }, (_, i) => [i, i.toString(16).toUpperCase().padStart(2, '0'), i.toString(8), i.toString(2).padStart(8, '0'), NAMES[i] ?? String.fromCharCode(i)]).filter((r) => !q || r.join(' ').toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="kit"><Field label="Search"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="A, 65, 0x41, space…" /></Field><Table head={['Dec', 'Hex', 'Oct', 'Binary', 'Character']} rows={rows} /></div>
  );
}

// ---------------------------------------------------------------- CSP generator
const CSP_DIRS: [string, string][] = [['default-src', "'self'"], ['script-src', "'self'"], ['style-src', "'self' 'unsafe-inline'"], ['img-src', "'self' data: https:"], ['font-src', "'self' https:"], ['connect-src', "'self'"], ['media-src', "'self'"], ['frame-src', "'none'"], ['object-src', "'none'"], ['base-uri', "'self'"], ['form-action', "'self'"], ['frame-ancestors', "'self'"]];
export function CspGenerator() {
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(CSP_DIRS));
  const [upgrade, setUpgrade] = useState(true);
  const header = [...CSP_DIRS.map(([k]) => (v[k]?.trim() ? `${k} ${v[k].trim()}` : '')).filter(Boolean), upgrade ? 'upgrade-insecure-requests' : ''].filter(Boolean).join('; ');
  return (
    <div className="kit">
      <Grid cols={2}>{CSP_DIRS.map(([k]) => <Field key={k} label={k}><input className="kit-mono" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>)}</Grid>
      <Check label="Upgrade insecure requests (http to https)" checked={upgrade} onChange={setUpgrade} />
      <Copyable label="Header" value={`Content-Security-Policy: ${header}`} />
      <Out value={`<meta http-equiv="Content-Security-Policy" content="${header}">`} label="As a meta tag" rows={3} />
      <p className="muted">Test in report-only mode first (Content-Security-Policy-Report-Only) before you enforce it.</p>
    </div>
  );
}

// ---------------------------------------------------------------- password breach check (k-anonymity: only 5 characters of a hash are sent)
export function PasswordBreach() {
  const [pw, setPw] = useState('');
  const [state, setState] = useState<{ n: number } | { err: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true); setState(null);
    try {
      const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(pw));
      const hex = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
      const res = await fetch(`https://api.pwnedpasswords.com/range/${hex.slice(0, 5)}`);
      if (!res.ok) throw new Error('The service did not answer.');
      const line = (await res.text()).split('\n').find((l) => l.startsWith(hex.slice(5)));
      setState({ n: line ? Number(line.split(':')[1]) : 0 });
    } catch (e) { setState({ err: (e as Error).message || 'Could not check. Are you online?' }); }
    setBusy(false);
  };
  return (
    <div className="kit">
      <Field label="Password to check"><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" /></Field>
      <Button icon="shield" onClick={() => void check()} disabled={!pw || busy}>{busy ? 'Checking…' : 'Check this password'}</Button>
      {state && 'n' in state ? <div className="kit-box"><div className={`kit-big ${state.n ? 'kit-warn' : 'kit-good'}`}>{state.n ? `Found ${state.n.toLocaleString()} times in known breaches` : 'Not found in known breaches'}</div>{state.n ? <p>Do not use this password anywhere.</p> : <p className="muted">That does not make it strong, only that it has not leaked.</p>}</div> : null}
      {state && 'err' in state ? <p className="kit-warn">{state.err}</p> : null}
      <p className="muted">Your password is never sent. Only the first 5 characters of its SHA-1 fingerprint go to the Have I Been Pwned range service, which returns a list to compare against here.</p>
    </div>
  );
}
