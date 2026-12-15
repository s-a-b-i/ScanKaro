// Social, SEO and design tools: image sizes, character counters, tag and meta generators, robots.txt, keyword density,
// color converter, palette and contrast checker.
import { useMemo, useState } from 'react';
import { Button, Field, Segmented } from '../../lib/ui';
import { Check, Copyable, Grid, Out, Pick, Table, TextIn, fmt } from './ui';

// ---------------------------------------------------------------- social image sizes
const SIZES: [string, string, number, number][] = [
  ['Instagram', 'Post (square)', 1080, 1080], ['Instagram', 'Post (portrait)', 1080, 1350], ['Instagram', 'Story and Reel', 1080, 1920], ['Instagram', 'Profile photo', 320, 320],
  ['Facebook', 'Post', 1200, 630], ['Facebook', 'Cover photo', 820, 312], ['Facebook', 'Story', 1080, 1920], ['Facebook', 'Profile photo', 170, 170],
  ['X (Twitter)', 'Post image', 1600, 900], ['X (Twitter)', 'Header', 1500, 500], ['X (Twitter)', 'Profile photo', 400, 400],
  ['LinkedIn', 'Post image', 1200, 627], ['LinkedIn', 'Company cover', 1128, 191], ['LinkedIn', 'Personal cover', 1584, 396], ['LinkedIn', 'Profile photo', 400, 400],
  ['YouTube', 'Thumbnail', 1280, 720], ['YouTube', 'Channel banner', 2560, 1440], ['YouTube', 'Profile photo', 800, 800],
  ['TikTok', 'Video and cover', 1080, 1920], ['TikTok', 'Profile photo', 200, 200],
  ['Pinterest', 'Pin', 1000, 1500], ['Pinterest', 'Square pin', 1000, 1000],
  ['WhatsApp', 'Profile photo', 500, 500], ['WhatsApp', 'Status', 1080, 1920],
  ['Website', 'Open Graph (link preview)', 1200, 630], ['Website', 'Favicon', 512, 512], ['Website', 'Blog header', 1600, 900],
];
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
export function SocialSizes() {
  const nets = ['All', ...new Set(SIZES.map((s) => s[0]))];
  const [net, setNet] = useState('All');
  const rows = SIZES.filter((s) => net === 'All' || s[0] === net);
  return (
    <div className="kit">
      <div className="kit-seg-row">{nets.map((n) => <Button key={n} small kind={net === n ? 'primary' : 'ghost'} onClick={() => setNet(n)}>{n}</Button>)}</div>
      <Table head={['Network', 'Use', 'Size (px)', 'Ratio', '']} rows={rows.map(([a, b, w, h]) => [a, b, `${w} × ${h}`, `${w / gcd(w, h)}:${h / gcd(w, h)}`, <Button key={b} small kind="ghost" icon="content_copy" onClick={() => void navigator.clipboard.writeText(`${w}x${h}`)}>Copy</Button>])} />
      <p className="muted">Sizes change now and then. These are the commonly recommended ones. Use Resize or Crop to make an image this size.</p>
    </div>
  );
}

// ---------------------------------------------------------------- character counters
const LIMITS: [string, number][] = [['X (Twitter) post', 280], ['Instagram caption', 2200], ['Instagram bio', 150], ['Facebook post', 63206], ['LinkedIn post', 3000], ['TikTok caption', 2200], ['YouTube title', 100], ['YouTube description', 5000], ['Pinterest pin description', 500], ['SEO title tag', 60], ['SEO meta description', 160], ['SMS (one message)', 160]];
export function SocialCounter() {
  const [t, setT] = useState('');
  const len = [...t].length;
  return (
    <div className="kit">
      <TextIn value={t} onChange={setT} rows={7} label="Your text" placeholder="Write your post, title or description…" />
      <p className="muted">{len} characters · {t.trim() ? t.trim().split(/\s+/).length : 0} words</p>
      <Grid cols={2}>
        {LIMITS.map(([n, max]) => (
          <div key={n} className="kit-box" style={{ display: 'grid', gap: 6 }}>
            <div className="kit-row"><strong>{n}</strong><span className="kit-grow" /><span className={len > max ? 'kit-warn' : 'muted'}>{len} / {max}</span></div>
            <div className={`kit-bar${len > max ? ' over' : ''}`}><i style={{ width: `${Math.min(100, (len / max) * 100)}%` }} /></div>
          </div>
        ))}
      </Grid>
    </div>
  );
}

// ---------------------------------------------------------------- YouTube tags
export function YoutubeTags() {
  const [topic, setTopic] = useState('');
  const [year, setYear] = useState(true);
  const tags = useMemo(() => {
    const base = topic.trim().toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ');
    if (!base) return [];
    const w = base.split(' ').filter((x) => x.length > 1);
    const y = String(new Date().getFullYear());
    const out = new Set<string>([base]);
    for (const p of ['how to', 'best', 'top', 'tutorial', 'guide', 'tips', 'for beginners', 'explained', 'review', 'vs', 'easy', 'step by step', 'learn', 'complete', 'ultimate']) { out.add(`${p} ${base}`); out.add(`${base} ${p}`); }
    for (const s of ['2', 'tutorial', 'tips', 'ideas', 'basics']) out.add(`${base} ${s}`);
    if (year) { out.add(`${base} ${y}`); out.add(`best ${base} ${y}`); }
    w.forEach((x) => { if (x.length > 3) out.add(x); });
    for (let i = 0; i < w.length - 1; i++) out.add(`${w[i]} ${w[i + 1]}`);
    return [...out];
  }, [topic, year]);
  let used = 0;
  const fit = tags.filter((t) => (used + t.length + 1 <= 500 ? ((used += t.length + 1), true) : false));
  return (
    <div className="kit">
      <Field label="Video title or topic"><input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. sourdough bread for beginners" /></Field>
      <Check label="Add the current year" checked={year} onChange={setYear} />
      <Out value={fit.join(', ')} label={`Tags (${used} of 500 characters)`} name="tags.txt" rows={6} mono={false} />
      <p className="muted">YouTube allows about 500 characters of tags in total. Put the most important ones first.</p>
    </div>
  );
}

// ---------------------------------------------------------------- meta tags
export function MetaTagGenerator() {
  const [m, setM] = useState({ title: '', desc: '', url: '', image: '', site: '', twitter: '', lang: 'en', robots: 'index, follow', type: 'website' });
  const set = (k: keyof typeof m) => (e: { target: { value: string } }) => setM((p) => ({ ...p, [k]: e.target.value }));
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const L = [
    '<meta charset="utf-8">', '<meta name="viewport" content="width=device-width, initial-scale=1">',
    m.title && `<title>${esc(m.title)}</title>`, m.desc && `<meta name="description" content="${esc(m.desc)}">`, m.robots && `<meta name="robots" content="${m.robots}">`, m.url && `<link rel="canonical" href="${esc(m.url)}">`,
    '', '<!-- Open Graph -->', `<meta property="og:type" content="${m.type}">`, m.title && `<meta property="og:title" content="${esc(m.title)}">`, m.desc && `<meta property="og:description" content="${esc(m.desc)}">`, m.url && `<meta property="og:url" content="${esc(m.url)}">`, m.image && `<meta property="og:image" content="${esc(m.image)}">`, m.site && `<meta property="og:site_name" content="${esc(m.site)}">`,
    '', '<!-- Twitter -->', `<meta name="twitter:card" content="${m.image ? 'summary_large_image' : 'summary'}">`, m.twitter && `<meta name="twitter:site" content="${m.twitter.startsWith('@') ? m.twitter : '@' + m.twitter}">`, m.title && `<meta name="twitter:title" content="${esc(m.title)}">`, m.desc && `<meta name="twitter:description" content="${esc(m.desc)}">`, m.image && `<meta name="twitter:image" content="${esc(m.image)}">`,
  ].filter((x): x is string => typeof x === 'string');
  const host = (() => { try { return new URL(m.url).host; } catch { return 'example.com'; } })();
  return (
    <div className="kit">
      <Grid cols={2}>
        <Field label={`Page title (${m.title.length}/60)`}><input value={m.title} onChange={set('title')} /></Field>
        <Field label="Page address (URL)"><input value={m.url} onChange={set('url')} placeholder="https://example.com/page" /></Field>
        <Field label="Site name"><input value={m.site} onChange={set('site')} /></Field>
        <Field label="Share image URL"><input value={m.image} onChange={set('image')} placeholder="https://example.com/share.jpg" /></Field>
        <Field label="X (Twitter) handle"><input value={m.twitter} onChange={set('twitter')} placeholder="@yourname" /></Field>
        <Pick label="Search engines" value={m.robots} onChange={(robots) => setM({ ...m, robots })} options={[{ value: 'index, follow', label: 'Index and follow' }, { value: 'noindex, follow', label: 'Do not index' }, { value: 'noindex, nofollow', label: 'Do not index or follow' }]} />
      </Grid>
      <Field label={`Description (${m.desc.length}/160)`}><textarea rows={3} value={m.desc} onChange={set('desc')} /></Field>
      <div className="kit-box" style={{ display: 'grid', gap: 2 }}>
        <small className="muted">{host}</small>
        <strong style={{ color: '#1a0dab', fontSize: '1.1rem' }}>{m.title.slice(0, 60) || 'Your page title shows here'}</strong>
        <span style={{ color: '#4d5156' }}>{m.desc.slice(0, 160) || 'Your description shows here, up to about 160 characters.'}</span>
      </div>
      <Out value={L.join('\n')} label="HTML for the <head>" name="meta-tags.html" rows={14} />
    </div>
  );
}

// ---------------------------------------------------------------- robots.txt
const BOTS = [['GPTBot', 'OpenAI'], ['CCBot', 'Common Crawl'], ['Google-Extended', 'Google AI'], ['ClaudeBot', 'Anthropic'], ['PerplexityBot', 'Perplexity']];
export function RobotsGenerator() {
  const [mode, setMode] = useState('allow');
  const [dis, setDis] = useState('/admin/\n/private/');
  const [site, setSite] = useState('');
  const [delay, setDelay] = useState('');
  const [bots, setBots] = useState<string[]>([]);
  const out = useMemo(() => {
    const L = ['User-agent: *'];
    if (mode === 'block') L.push('Disallow: /');
    else { const d = dis.split('\n').map((x) => x.trim()).filter(Boolean); if (d.length) d.forEach((x) => L.push(`Disallow: ${x}`)); else L.push('Disallow:'); }
    if (delay) L.push(`Crawl-delay: ${delay}`);
    for (const b of bots) L.push('', `User-agent: ${b}`, 'Disallow: /');
    if (site.trim()) L.push('', `Sitemap: ${site.trim()}`);
    return L.join('\n');
  }, [mode, dis, site, delay, bots]);
  return (
    <div className="kit">
      <Segmented value={mode} onChange={setMode} options={[{ value: 'allow', label: 'Allow crawling' }, { value: 'block', label: 'Block everything' }]} />
      {mode === 'allow' ? <TextIn value={dis} onChange={setDis} rows={4} label="Paths to block (one per line)" mono /> : null}
      <Grid cols={2}><Field label="Sitemap address"><input value={site} onChange={(e) => setSite(e.target.value)} placeholder="https://example.com/sitemap.xml" /></Field><Field label="Crawl delay (seconds, optional)"><input value={delay} onChange={(e) => setDelay(e.target.value.replace(/\D/g, ''))} /></Field></Grid>
      <Field label="Also block these AI crawlers"><div className="kit-checks">{BOTS.map(([b, o]) => <Check key={b} label={`${b} (${o})`} checked={bots.includes(b)} onChange={(v) => setBots((p) => (v ? [...p, b] : p.filter((x) => x !== b)))} />)}</div></Field>
      <Out value={out} label="robots.txt" name="robots.txt" rows={10} />
    </div>
  );
}

// ---------------------------------------------------------------- keyword density
const STOP = new Set('the a an and or but of to in on at for with is are was were be been it this that as by from not no so if then than i you he she we they my your our his her its their will can would could should have has had do does did just about into over also more most very'.split(' '));
export function KeywordDensity() {
  const [t, setT] = useState('');
  const [n, setN] = useState('1');
  const [stop, setStop] = useState(true);
  const r = useMemo(() => {
    const w = (t.toLowerCase().match(/[\p{L}\p{N}'’]+/gu) ?? []);
    const size = Number(n);
    const freq = new Map<string, number>();
    for (let i = 0; i + size <= w.length; i++) {
      const g = w.slice(i, i + size);
      if (stop && (STOP.has(g[0]) || STOP.has(g[size - 1]) || g.every((x) => x.length < 3))) continue;
      const k = g.join(' ');
      freq.set(k, (freq.get(k) ?? 0) + 1);
    }
    return { total: w.length, rows: [...freq.entries()].filter(([, c]) => c > 1 || size === 1).sort((a, b) => b[1] - a[1]).slice(0, 25) };
  }, [t, n, stop]);
  return (
    <div className="kit">
      <TextIn value={t} onChange={setT} rows={9} label="Your page text" />
      <div className="kit-row"><Segmented value={n} onChange={setN} options={[{ value: '1', label: 'Single words' }, { value: '2', label: '2-word phrases' }, { value: '3', label: '3-word phrases' }]} /><Check label="Skip common words" checked={stop} onChange={setStop} /></div>
      {r.rows.length ? <Table head={['Keyword', 'Times', 'Density']} rows={r.rows.map(([k, c]) => [k, c, `${fmt((c / Math.max(1, r.total)) * 100, 2)}%`])} /> : <p className="muted">{r.total} words. Paste some text to see the most used keywords.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- color math
export type RGB = { r: number; g: number; b: number };
export const hexToRgb = (h: string): RGB | null => { const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(h.trim()); if (!m) return null; let x = m[1]; if (x.length === 3) x = [...x].map((c) => c + c).join(''); const n = parseInt(x, 16); return { r: n >> 16, g: (n >> 8) & 255, b: n & 255 }; };
export const rgbToHex = ({ r, g, b }: RGB) => '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
export function rgbToHsl({ r, g, b }: RGB) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  let h = 0;
  if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return { h, s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l };
}
export function hslToRgb(h: number, s: number, l: number): RGB {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}
const lum = ({ r, g, b }: RGB) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
export const contrastRatio = (a: RGB, b: RGB) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

export function ColorConverter() {
  const [hex, setHex] = useState('#2459e0');
  const rgb = hexToRgb(hex);
  const hsl = rgb ? rgbToHsl(rgb) : null;
  const cmyk = rgb ? (() => { const r = rgb.r / 255, g = rgb.g / 255, b = rgb.b / 255, k = 1 - Math.max(r, g, b); return k === 1 ? [0, 0, 0, 100] : [(1 - r - k) / (1 - k), (1 - g - k) / (1 - k), (1 - b - k) / (1 - k), k].map((v) => v * 100); })() : null;
  const hsv = rgb ? (() => { const mx = Math.max(rgb.r, rgb.g, rgb.b) / 255, mn = Math.min(rgb.r, rgb.g, rgb.b) / 255; return { h: hsl!.h, s: mx ? (mx - mn) / mx : 0, v: mx }; })() : null;
  const edit = (fn: (v: string) => string | null) => (e: { target: { value: string } }) => { const x = fn(e.target.value); if (x) setHex(x); };
  const num = (s: string) => s.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
  return (
    <div className="kit">
      <div className="kit-row"><input type="color" value={rgb ? rgbToHex(rgb) : '#000000'} onChange={(e) => setHex(e.target.value)} style={{ width: 70, height: 50 }} /><div className="kit-box" style={{ flex: 1, height: 50, background: rgb ? rgbToHex(rgb) : '#fff' }} /></div>
      <Grid cols={2}>
        <Field label="HEX"><input className="kit-mono" value={hex} onChange={(e) => setHex(e.target.value)} /></Field>
        <Field label="RGB"><input className="kit-mono" value={rgb ? `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})` : ''} onChange={edit((v) => { const [r, g, b] = num(v); return [r, g, b].every((x) => x !== undefined) ? rgbToHex({ r, g, b }) : null; })} /></Field>
        <Field label="HSL"><input className="kit-mono" value={hsl ? `hsl(${Math.round(hsl.h)}, ${Math.round(hsl.s * 100)}%, ${Math.round(hsl.l * 100)}%)` : ''} onChange={edit((v) => { const [h, s, l] = num(v); return [h, s, l].every((x) => x !== undefined) ? rgbToHex(hslToRgb(h, s / 100, l / 100)) : null; })} /></Field>
        <Field label="HSV"><input className="kit-mono" readOnly value={hsv ? `hsv(${Math.round(hsv.h)}, ${Math.round(hsv.s * 100)}%, ${Math.round(hsv.v * 100)}%)` : ''} /></Field>
        <Field label="CMYK"><input className="kit-mono" readOnly value={cmyk ? `cmyk(${cmyk.map((v) => Math.round(v)).join('%, ')}%)` : ''} /></Field>
        <Field label="Decimal"><input className="kit-mono" readOnly value={rgb ? String((rgb.r << 16) | (rgb.g << 8) | rgb.b) : ''} /></Field>
      </Grid>
      {rgb ? <div className="kit-grid c2"><Copyable label="HEX" value={rgbToHex(rgb)} /><Copyable label="CSS" value={`color: ${rgbToHex(rgb)};`} /></div> : <p className="kit-warn">That is not a valid color.</p>}
    </div>
  );
}

export function PaletteGenerator() {
  const [hex, setHex] = useState('#2459e0');
  const [scheme, setScheme] = useState('analogous');
  const base = hexToRgb(hex) ?? { r: 36, g: 89, b: 224 };
  const { h, s, l } = rgbToHsl(base);
  const sw = (hh: number, ss = s, ll = l) => rgbToHex(hslToRgb(hh, ss, ll));
  const palette: string[] = scheme === 'complementary' ? [sw(h), sw(h + 180), sw(h, s, Math.min(0.9, l + 0.25)), sw(h + 180, s, Math.min(0.9, l + 0.25)), sw(h, s, Math.max(0.1, l - 0.2))]
    : scheme === 'analogous' ? [-60, -30, 0, 30, 60].map((d) => sw(h + d))
    : scheme === 'triadic' ? [sw(h), sw(h + 120), sw(h + 240), sw(h, s, Math.min(0.9, l + 0.25)), sw(h + 120, s, Math.max(0.1, l - 0.2))]
    : scheme === 'tetradic' ? [0, 90, 180, 270].map((d) => sw(h + d))
    : scheme === 'split' ? [sw(h), sw(h + 150), sw(h + 210), sw(h, s, Math.min(0.9, l + 0.25)), sw(h, s, Math.max(0.1, l - 0.2))]
    : [0.9, 0.75, 0.6, 0.45, 0.3, 0.15].map((x) => sw(h, s, x));
  return (
    <div className="kit">
      <div className="kit-row"><input type="color" value={rgbToHex(base)} onChange={(e) => setHex(e.target.value)} style={{ width: 70, height: 50 }} /><Field label="Base color"><input className="kit-mono" value={hex} onChange={(e) => setHex(e.target.value)} /></Field><Pick label="Scheme" value={scheme} onChange={setScheme} options={[{ value: 'analogous', label: 'Analogous' }, { value: 'complementary', label: 'Complementary' }, { value: 'triadic', label: 'Triadic' }, { value: 'tetradic', label: 'Tetradic' }, { value: 'split', label: 'Split complementary' }, { value: 'mono', label: 'Shades of one color' }]} /></div>
      <div className="kit-swatches">{palette.map((c) => <div key={c} className="kit-sw"><button style={{ background: c }} onClick={() => void navigator.clipboard.writeText(c)} aria-label={`Copy ${c}`} /><span>{c}</span></div>)}</div>
      <Out value={`:root {\n${palette.map((c, i) => `  --color-${i + 1}: ${c};`).join('\n')}\n}`} label="CSS variables" name="palette.css" rows={Math.min(10, palette.length + 3)} />
    </div>
  );
}

export function ContrastChecker() {
  const [fg, setFg] = useState('#111827');
  const [bg, setBg] = useState('#ffffff');
  const a = hexToRgb(fg), b = hexToRgb(bg);
  const ratio = a && b ? contrastRatio(a, b) : 0;
  const ok = (min: number) => <span className={ratio >= min ? 'kit-good' : 'kit-warn'}>{ratio >= min ? 'Pass' : 'Fail'}</span>;
  return (
    <div className="kit">
      <Grid cols={2}>
        <Field label="Text color"><div className="kit-row"><input type="color" value={a ? rgbToHex(a) : '#000000'} onChange={(e) => setFg(e.target.value)} /><input className="kit-mono" value={fg} onChange={(e) => setFg(e.target.value)} /></div></Field>
        <Field label="Background color"><div className="kit-row"><input type="color" value={b ? rgbToHex(b) : '#ffffff'} onChange={(e) => setBg(e.target.value)} /><input className="kit-mono" value={bg} onChange={(e) => setBg(e.target.value)} /></div></Field>
      </Grid>
      <Button small kind="ghost" icon="swap_horiz" onClick={() => { setFg(bg); setBg(fg); }}>Swap colors</Button>
      <div className="kit-box" style={{ background: b ? rgbToHex(b) : '#fff', color: a ? rgbToHex(a) : '#000' }}><div className="kit-big">{fmt(ratio, 2)}:1</div><p style={{ margin: 0 }}>The quick brown fox jumps over the lazy dog.</p><p style={{ margin: 0, fontSize: '1.5rem', fontWeight: 700 }}>Large text sample</p></div>
      <Table head={['Level', 'Normal text', 'Large text']} rows={[['AA (minimum)', <>{ok(4.5)} 4.5:1</>, <>{ok(3)} 3:1</>], ['AAA (enhanced)', <>{ok(7)} 7:1</>, <>{ok(4.5)} 4.5:1</>]]} />
    </div>
  );
}
