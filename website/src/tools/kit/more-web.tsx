// Website, image and document tools, second batch.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Busy, Button, Field, FilePicker, Result, Segmented, useTask, type PickedFile } from '../../lib/ui';
import { blobToCanvas, canvasToBlob, makeCanvas } from '../../lib/image';
import { baseName } from '../../lib/download';
import { PDFDocument, pageCount, pdfBlob } from '../../lib/pdf';
import { Check, Copyable, Grid, Num, Out, Pick, Stats, Table, TextIn, fmt, saveText } from './ui';

// ---------------------------------------------------------------- SERP preview
export function SerpPreview() {
  const [title, setTitle] = useState('Free PDF, photo and text tools | DoItAll');
  const [url, setUrl] = useState('https://example.com/tools/pdf');
  const [desc, setDesc] = useState('Edit, merge and compress PDFs, resize photos and count words. Everything runs in your browser, with no sign-up.');
  const [mode, setMode] = useState('desktop');
  const max = mode === 'desktop' ? { t: 60, d: 160 } : { t: 55, d: 120 };
  const crumb = (() => { try { const u = new URL(url); return `${u.host}${u.pathname.replace(/\/$/, '').split('/').filter(Boolean).map((p) => ' › ' + p).join('')}`; } catch { return url; } })();
  return (
    <div className="kit">
      <Field label={`Title (${title.length}/${max.t})`}><input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Page address"><input value={url} onChange={(e) => setUrl(e.target.value)} /></Field>
      <Field label={`Description (${desc.length}/${max.d})`}><textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
      <Segmented value={mode} onChange={setMode} options={[{ value: 'desktop', label: 'Desktop result' }, { value: 'mobile', label: 'Mobile result' }]} />
      <div className="kit-box" style={{ maxWidth: mode === 'desktop' ? 640 : 360, background: '#fff', color: '#202124', fontFamily: 'Arial, sans-serif' }}>
        <div style={{ fontSize: 12, color: '#4d5156' }}>{crumb}</div>
        <div style={{ fontSize: mode === 'desktop' ? 20 : 18, color: '#1a0dab', margin: '2px 0 3px', lineHeight: 1.3 }}>{title.length > max.t ? title.slice(0, max.t - 1) + '…' : title || 'Page title'}</div>
        <div style={{ fontSize: 14, color: '#4d5156', lineHeight: 1.5 }}>{desc.length > max.d ? desc.slice(0, max.d - 1) + '…' : desc || 'Description'}</div>
      </div>
      <p className={title.length > max.t || desc.length > max.d ? 'kit-warn' : 'kit-good'}>{title.length > max.t || desc.length > max.d ? 'Google may cut your title or description short.' : 'Your title and description fit.'}</p>
    </div>
  );
}

// ---------------------------------------------------------------- sitemap
export function SitemapGenerator() {
  const [urls, setUrls] = useState('');
  const [freq, setFreq] = useState('weekly');
  const [prio, setPrio] = useState('0.8');
  const [date, setDate] = useState(true);
  const list = urls.split('\n').map((u) => u.trim()).filter(Boolean);
  const bad = list.filter((u) => { try { return !/^https?:$/.test(new URL(u).protocol); } catch { return true; } });
  const today = new Date().toISOString().slice(0, 10);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${list.filter((u) => !bad.includes(u)).map((u) => `  <url>\n    <loc>${u.replace(/&/g, '&amp;')}</loc>${date ? `\n    <lastmod>${today}</lastmod>` : ''}\n    <changefreq>${freq}</changefreq>\n    <priority>${prio}</priority>\n  </url>`).join('\n')}\n</urlset>`;
  return (
    <div className="kit">
      <TextIn value={urls} onChange={setUrls} rows={8} label="Page addresses (one per line)" mono placeholder="https://example.com/&#10;https://example.com/about" />
      <Grid cols={3}><Pick label="Change frequency" value={freq} onChange={setFreq} options={['always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never'].map((v) => ({ value: v, label: v }))} /><Pick label="Priority" value={prio} onChange={setPrio} options={['1.0', '0.8', '0.5', '0.3'].map((v) => ({ value: v, label: v }))} /><Field label="Last modified"><Check label="Add today's date" checked={date} onChange={setDate} /></Field></Grid>
      {bad.length ? <p className="kit-warn">Not valid web addresses: {bad.slice(0, 3).join(', ')}{bad.length > 3 ? '…' : ''}</p> : null}
      <Out value={list.length ? xml : ''} label={`sitemap.xml (${list.length - bad.length} pages)`} name="sitemap.xml" rows={12} />
    </div>
  );
}

// ---------------------------------------------------------------- schema markup (JSON-LD)
const SCHEMAS: Record<string, { label: string; fields: [string, string][] }> = {
  Article: { label: 'Article', fields: [['headline', 'Headline'], ['author', 'Author name'], ['datePublished', 'Date published (YYYY-MM-DD)'], ['image', 'Image address'], ['description', 'Short description']] },
  Product: { label: 'Product', fields: [['name', 'Product name'], ['image', 'Image address'], ['description', 'Description'], ['brand', 'Brand'], ['price', 'Price'], ['priceCurrency', 'Currency (USD)'], ['sku', 'SKU']] },
  LocalBusiness: { label: 'Local business', fields: [['name', 'Business name'], ['telephone', 'Phone'], ['url', 'Website'], ['streetAddress', 'Street'], ['addressLocality', 'City'], ['postalCode', 'Postal code'], ['addressCountry', 'Country code'], ['openingHours', 'Opening hours (Mo-Fr 09:00-17:00)']] },
  Organization: { label: 'Organization', fields: [['name', 'Name'], ['url', 'Website'], ['logo', 'Logo address'], ['sameAs', 'Social profile links (comma separated)']] },
  Person: { label: 'Person', fields: [['name', 'Name'], ['jobTitle', 'Job title'], ['url', 'Website'], ['sameAs', 'Social profile links (comma separated)']] },
  Event: { label: 'Event', fields: [['name', 'Event name'], ['startDate', 'Start (YYYY-MM-DDTHH:MM)'], ['endDate', 'End'], ['location', 'Place name'], ['description', 'Description']] },
  FAQPage: { label: 'FAQ', fields: [] },
};
export function SchemaGenerator() {
  const [kind, setKind] = useState('Article');
  const [v, setV] = useState<Record<string, string>>({});
  const [faq, setFaq] = useState([{ q: 'What is DoItAll?', a: 'A set of free tools that run in your browser.' }]);
  const json = useMemo(() => {
    const g = (k: string) => v[k]?.trim();
    let o: Record<string, unknown> = { '@context': 'https://schema.org', '@type': kind };
    if (kind === 'FAQPage') o.mainEntity = faq.filter((x) => x.q && x.a).map((x) => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } }));
    else {
      for (const [k] of SCHEMAS[kind].fields) { if (!g(k)) continue; if (k === 'author') o.author = { '@type': 'Person', name: g(k) }; else if (k === 'brand') o.brand = { '@type': 'Brand', name: g(k) }; else if (k === 'sameAs') o.sameAs = g(k).split(',').map((x) => x.trim()); else if (['price', 'priceCurrency'].includes(k)) { o.offers = { ...(o.offers as object), '@type': 'Offer', [k]: g(k) }; } else if (['streetAddress', 'addressLocality', 'postalCode', 'addressCountry'].includes(k)) { o.address = { ...(o.address as object), '@type': 'PostalAddress', [k]: g(k) }; } else if (k === 'location') o.location = { '@type': 'Place', name: g(k) }; else o[k] = g(k); }
      o = Object.fromEntries(Object.entries(o));
    }
    return JSON.stringify(o, null, 2);
  }, [kind, v, faq]);
  return (
    <div className="kit">
      <Pick label="Type of page" value={kind} onChange={(k) => { setKind(k); setV({}); }} options={Object.entries(SCHEMAS).map(([k, s]) => ({ value: k, label: s.label }))} />
      {kind === 'FAQPage' ? <>{faq.map((x, i) => <Grid key={i} cols={2}><Field label={i ? '' : 'Question'}><input value={x.q} onChange={(e) => setFaq((f) => f.map((y, j) => (j === i ? { ...y, q: e.target.value } : y)))} /></Field><Field label={i ? '' : 'Answer'}><input value={x.a} onChange={(e) => setFaq((f) => f.map((y, j) => (j === i ? { ...y, a: e.target.value } : y)))} /></Field></Grid>)}<Button kind="ghost" icon="add" onClick={() => setFaq((f) => [...f, { q: '', a: '' }])}>Add a question</Button></> : <Grid cols={2}>{SCHEMAS[kind].fields.map(([k, l]) => <Field key={k} label={l}><input value={v[k] ?? ''} onChange={(e) => setV((p) => ({ ...p, [k]: e.target.value }))} /></Field>)}</Grid>}
      <Out value={`<script type="application/ld+json">\n${json}\n</script>`} label="Add this to your page" name="schema.html" rows={14} />
      <p className="muted">Check the result with Google's Rich Results Test before you publish.</p>
    </div>
  );
}

// ---------------------------------------------------------------- CIDR
const ip2n = (s: string) => { const p = s.trim().split('.').map(Number); return p.length === 4 && p.every((x) => Number.isInteger(x) && x >= 0 && x <= 255) ? ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3] : null; };
const n2ip = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
export function CidrCalculator() {
  const [t, setT] = useState('192.168.1.10/24');
  const r = useMemo(() => {
    const m = /^\s*([\d.]+)\s*(?:\/\s*(\d{1,2})|\s+([\d.]+))?\s*$/.exec(t);
    if (!m) return null;
    const ip = ip2n(m[1]); if (ip === null) return null;
    let bits = m[2] !== undefined ? Number(m[2]) : 32;
    if (m[3]) { const mk = ip2n(m[3]); if (mk === null) return null; const b = mk.toString(2).padStart(32, '0'); if (!/^1*0*$/.test(b)) return null; bits = b.indexOf('0') === -1 ? 32 : b.indexOf('0'); }
    if (bits > 32) return null;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    const net = (ip & mask) >>> 0, bc = (net | (~mask >>> 0)) >>> 0, total = 2 ** (32 - bits);
    return { bits, mask: n2ip(mask), wild: n2ip(~mask >>> 0), net: n2ip(net), bc: n2ip(bc), first: bits >= 31 ? n2ip(net) : n2ip(net + 1), last: bits >= 31 ? n2ip(bc) : n2ip(bc - 1), hosts: bits >= 31 ? total : total - 2, total, cls: ip >>> 31 === 0 ? 'A' : ip >>> 30 === 2 ? 'B' : ip >>> 29 === 6 ? 'C' : ip >>> 28 === 14 ? 'D' : 'E', priv: /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(m[1]) };
  }, [t]);
  return (
    <div className="kit">
      <Field label="IP address with a prefix (192.168.1.10/24) or a netmask (10.0.0.1 255.255.0.0)"><input className="kit-mono" value={t} onChange={(e) => setT(e.target.value)} /></Field>
      {r ? <><Stats items={[{ label: 'Network address', value: r.net }, { label: 'Broadcast', value: r.bc }, { label: 'Usable hosts', value: r.hosts.toLocaleString() }, { label: 'Subnet mask', value: r.mask, hint: `/${r.bits}` }]} /><Table head={['Property', 'Value']} rows={[['First usable host', r.first], ['Last usable host', r.last], ['Wildcard mask', r.wild], ['Total addresses', r.total.toLocaleString()], ['Class', r.cls], ['Private range', r.priv ? 'Yes' : 'No']]} /></> : <p className="kit-warn">Enter a valid IPv4 address.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- extract domains
export function ExtractDomains() {
  const [t, setT] = useState('');
  const [mode, setMode] = useState('domains');
  const [uniq, setUniq] = useState(true);
  const [sort, setSort] = useState(true);
  const out = useMemo(() => {
    let list: string[];
    if (mode === 'urls') list = t.match(/https?:\/\/[^\s"'<>)\]]+/gi) ?? [];
    else if (mode === 'emails') list = t.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
    else { const seen: string[] = []; for (const m of t.matchAll(/(?:https?:\/\/)?(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?::\d+)?(?:[/?#][^\s"'<>]*)?/g)) { try { seen.push(new URL(/^https?:/i.test(m[0]) ? m[0] : 'http://' + m[0]).hostname.replace(/^www\./, '').toLowerCase()); } catch { /* skip */ } } list = seen.filter((d) => !/@/.test(d)); }
    if (mode === 'emails' && false) list = [];
    if (uniq) list = [...new Set(list)];
    if (sort) list = [...list].sort();
    return list;
  }, [t, mode, uniq, sort]);
  return (
    <div className="kit">
      <TextIn value={t} onChange={setT} rows={9} label="Paste text, HTML or a list of links" />
      <div className="kit-row"><Segmented value={mode} onChange={setMode} options={[{ value: 'domains', label: 'Domains' }, { value: 'urls', label: 'Full links' }, { value: 'emails', label: 'Email addresses' }]} /><Check label="Remove duplicates" checked={uniq} onChange={setUniq} /><Check label="Sort A to Z" checked={sort} onChange={setSort} /></div>
      <Out value={out.join('\n')} label={`${out.length} found`} name="extracted.txt" rows={8} />
    </div>
  );
}

// ---------------------------------------------------------------- barcodes
const C128: string[] = '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ');
function code128(text: string): number[] | null {
  const codes = [104]; // start B
  for (const c of text) { const v = c.charCodeAt(0) - 32; if (v < 0 || v > 94) return null; codes.push(v); }
  let sum = 104; codes.slice(1).forEach((c, i) => (sum += c * (i + 1)));
  codes.push(sum % 103, 106);
  return codes.flatMap((c) => [...C128[c]].map(Number));
}
const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const EAN_P = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
function ean13(d: string): string | null {
  if (!/^\d{12,13}$/.test(d)) return null;
  const body = d.slice(0, 12); const chk = (10 - ([...body].reduce((s, c, i) => s + Number(c) * (i % 2 ? 3 : 1), 0) % 10)) % 10;
  const full = body + chk; const p = EAN_P[Number(full[0])];
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (p[i - 1] === 'L' ? EAN_L : EAN_G)[Number(full[i])];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += EAN_R[Number(full[i])];
  return bits + '101';
}
export function BarcodeGenerator() {
  const [text, setText] = useState('DOITALL-2026');
  const [kind, setKind] = useState('code128');
  const [h, setH] = useState(120), [scale, setScale] = useState(3), [label, setLabel] = useState(true);
  const view = useRef<HTMLCanvasElement>(null);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();
  const draw = (c: HTMLCanvasElement) => {
    const quiet = 10 * scale;
    let bars: { x: number; w: number }[] = []; let width = 0; let err = '';
    if (kind === 'code128') { const m = code128(text); if (!m) err = 'Code 128 takes standard keyboard characters only.'; else { let x = quiet; m.forEach((w, i) => { if (i % 2 === 0) bars.push({ x, w: w * scale }); x += w * scale; }); width = x + quiet; } }
    else { const b = ean13(text.trim()); if (!b) err = 'EAN-13 needs 12 or 13 digits.'; else { bars = [...b].map((v, i) => ({ v, i })).filter((o) => o.v === '1').map((o) => ({ x: quiet + o.i * scale, w: scale })); width = quiet * 2 + 95 * scale; } }
    c.width = Math.max(10, width); c.height = h + (label ? 30 : 12);
    const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#000';
    bars.forEach((b) => x.fillRect(b.x, 6, b.w, h));
    if (label && !err) { x.font = '600 16px monospace'; x.textAlign = 'center'; x.fillText(kind === 'ean13' ? (text.trim() + '').slice(0, 13) : text, c.width / 2, h + 24); }
    return err;
  };
  const [err, setErr] = useState('');
  useEffect(() => { if (view.current) setErr(draw(view.current)); });
  const make = () => void task.run(async () => { const [c] = makeCanvas(10, 10); const e = draw(c); if (e) throw new Error(e); setOut([{ name: `barcode ${baseName(text)}.png`, blob: await canvasToBlob(c, 'image/png') }]); }, 'Making the barcode…');
  if (out) return <div className="kit"><Result files={out} source="Barcode generator" /><Button kind="ghost" icon="edit" onClick={() => setOut(null)}>Edit again</Button></div>;
  return (
    <div className="kit">
      <Segmented value={kind} onChange={setKind} options={[{ value: 'code128', label: 'Code 128 (text and numbers)' }, { value: 'ean13', label: 'EAN-13 (products)' }]} />
      <Field label={kind === 'ean13' ? 'Digits (12, the last is added for you)' : 'Text'}><input className="kit-mono" value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <Grid cols={3}><Num label="Height" value={h} onChange={setH} min={40} max={300} step={5} /><Num label="Bar width" value={scale} onChange={setScale} min={1} max={6} step={1} /><Field label="Text under it"><Check label="Show" checked={label} onChange={setLabel} /></Field></Grid>
      {err ? <p className="kit-warn">{err}</p> : null}
      <div className="kit-preview"><canvas ref={view} style={{ maxWidth: '100%', imageRendering: 'pixelated' }} /></div>
      <Busy task={task} /><Button icon="download" onClick={make} disabled={!!err || task.busy}>Make PNG</Button>
    </div>
  );
}

// ---------------------------------------------------------------- text to handwriting
const HANDS = [{ v: "'Segoe Script', 'Bradley Hand', 'Brush Script MT', cursive", l: 'Script' }, { v: "'Comic Sans MS', 'Chalkboard SE', cursive", l: 'Casual' }, { v: "'Lucida Handwriting', 'Apple Chancery', cursive", l: 'Formal' }];
export function TextToHandwriting() {
  const [t, setT] = useState('Dear friend,\n\nThis page was written by hand. Well, almost.\n\nYours,\nMe');
  const [font, setFont] = useState(HANDS[0].v), [ink, setInk] = useState('#1f3a93'), [size, setSize] = useState(34), [paper, setPaper] = useState('lined');
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();
  const W = 1240, H = 1754;
  const render = (c: HTMLCanvasElement, from: number, lines: string[]) => {
    c.width = W; c.height = H; const x = c.getContext('2d')!;
    x.fillStyle = paper === 'dark' ? '#1d1d1f' : '#fffdf6'; x.fillRect(0, 0, W, H);
    const lh = size * 1.6;
    if (paper === 'lined') { x.strokeStyle = '#b8c7e6'; x.lineWidth = 2; for (let y = 160 + lh; y < H - 80; y += lh) { x.beginPath(); x.moveTo(60, y); x.lineTo(W - 60, y); x.stroke(); } x.strokeStyle = '#e8a0a0'; x.beginPath(); x.moveTo(150, 0); x.lineTo(150, H); x.stroke(); }
    x.fillStyle = paper === 'dark' ? '#f5f5f5' : ink; x.font = `${size}px ${font}`; x.textBaseline = 'alphabetic';
    let y = 160 + lh - 8; const per = Math.floor((H - 240) / lh); const slice = lines.slice(from, from + per);
    slice.forEach((l, i) => { const jx = Math.sin((from + i) * 7.3) * 3, jy = Math.cos((from + i) * 3.1) * 2; x.save(); x.translate(paper === 'lined' ? 170 + jx : 100 + jx, y + i * lh + jy); x.rotate(Math.sin((from + i) * 2.1) * 0.004); x.fillText(l, 0, 0); x.restore(); });
    return per;
  };
  const wrap = () => { const [c, x] = makeCanvas(10, 10); x.font = `${size}px ${font}`; const max = (paper === 'lined' ? W - 240 : W - 200); const lines: string[] = []; for (const p of t.split('\n')) { let cur = ''; for (const w of p.split(' ')) { const test = cur ? `${cur} ${w}` : w; if (x.measureText(test).width > max && cur) { lines.push(cur); cur = w; } else cur = test; } lines.push(cur); } void c; return lines; };
  const view = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (view.current) render(view.current, 0, wrap()); });
  const make = () => void task.run(async () => { const lines = wrap(); const files: PickedFile[] = []; let from = 0, n = 1; do { const [c] = makeCanvas(10, 10); const per = render(c, from, lines); files.push({ name: `handwriting page ${n++}.png`, blob: await canvasToBlob(c, 'image/png') }); from += per; } while (from < lines.length && n < 30); setOut(files); }, 'Writing…');
  if (out) return <div className="kit"><Result files={out} source="Text to handwriting" /><Button kind="ghost" icon="edit" onClick={() => setOut(null)}>Edit again</Button></div>;
  return (
    <div className="kit">
      <Grid cols={2}>
        <div className="kit"><TextIn value={t} onChange={setT} rows={10} label="Your text" /><Grid cols={2}><Pick label="Handwriting" value={font} onChange={setFont} options={HANDS.map((h) => ({ value: h.v, label: h.l }))} /><Pick label="Paper" value={paper} onChange={setPaper} options={[{ value: 'lined', label: 'Lined' }, { value: 'plain', label: 'Plain' }, { value: 'dark', label: 'Dark' }]} /><Num label="Size" value={size} onChange={setSize} min={20} max={60} step={1} /><Field label="Ink color"><input type="color" value={ink} onChange={(e) => setInk(e.target.value)} /></Field></Grid></div>
        <div className="kit-preview"><canvas ref={view} style={{ width: '100%', maxHeight: 520, objectFit: 'contain' }} /></div>
      </Grid>
      <Busy task={task} /><Button icon="download" onClick={make} disabled={task.busy}>Make pages</Button>
      <p className="muted">Uses handwriting-style fonts already on your device, so the look depends on your system.</p>
    </div>
  );
}

// ---------------------------------------------------------------- favicon generator
const FAV = [16, 32, 48, 64, 128, 180, 192, 256, 512];
function icoFrom(png: Uint8Array, size: number) { const b = new Uint8Array(22 + png.length); const dv = new DataView(b.buffer); dv.setUint16(2, 1, true); dv.setUint16(4, 1, true); b[6] = size >= 256 ? 0 : size; b[7] = size >= 256 ? 0 : size; dv.setUint16(10, 1, true); dv.setUint16(12, 32, true); dv.setUint32(14, png.length, true); dv.setUint32(18, 22, true); b.set(png, 22); return b; }
export function FaviconGenerator() {
  const [file, setFile] = useState<PickedFile | null>(null);
  const [round, setRound] = useState(false);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();
  const make = () => void task.run(async () => {
    const src = await blobToCanvas(file!.blob);
    const res: PickedFile[] = []; const JSZip = (await import('jszip')).default; const zip = new JSZip();
    for (const s of FAV) { const [c, x] = makeCanvas(s, s); if (round) { x.beginPath(); x.roundRect(0, 0, s, s, s * 0.22); x.clip(); } const k = Math.min(src.width, src.height); x.drawImage(src, (src.width - k) / 2, (src.height - k) / 2, k, k, 0, 0, s, s); const blob = await canvasToBlob(c, 'image/png'); const name = s === 180 ? 'apple-touch-icon.png' : `favicon-${s}x${s}.png`; res.push({ name, blob }); zip.file(name, blob); if (s === 32) { const ico = icoFrom(new Uint8Array(await blob.arrayBuffer()), 32); res.unshift({ name: 'favicon.ico', blob: new Blob([ico.buffer as ArrayBuffer], { type: 'image/x-icon' }) }); zip.file('favicon.ico', ico); } }
    const html = `<link rel="icon" href="/favicon.ico" sizes="any">\n<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">\n<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n<link rel="manifest" href="/site.webmanifest">`;
    zip.file('add-to-head.html', html); zip.file('site.webmanifest', JSON.stringify({ name: '', icons: [{ src: '/favicon-192x192.png', sizes: '192x192', type: 'image/png' }, { src: '/favicon-512x512.png', sizes: '512x512', type: 'image/png' }] }, null, 2));
    res.unshift({ name: 'favicons.zip', blob: await zip.generateAsync({ type: 'blob' }) });
    saveText(html, 'add-to-head.html', 'text/html'); setOut(res);
  }, 'Making icons…');
  if (out) return <div className="kit"><Result files={out} source="Favicon generator" title="Favicons ready" /><Copyable label="HTML" value={'<link rel="icon" href="/favicon.ico" sizes="any">'} /><Button kind="ghost" icon="restart_alt" onClick={() => { setOut(null); setFile(null); }}>Make more</Button></div>;
  return (
    <div className="kit">
      <FilePicker accept="image/*" label="Choose a square logo or picture" hint="PNG with a transparent background works best" onPick={(f) => setFile(f[0])} />
      {file ? <><p className="muted">{file.name}</p><Check label="Round the corners" checked={round} onChange={setRound} /></> : null}
      <Busy task={task} /><Button icon="download" disabled={!file || task.busy} onClick={make}>Make favicons</Button>
      <p className="muted">You get favicon.ico, PNG icons from 16 to 512 px, an Apple touch icon, a web manifest and the HTML to paste into your page, all in one ZIP.</p>
    </div>
  );
}

// ---------------------------------------------------------------- remove PDF pages
export function RemovePdfPages() {
  const [file, setFile] = useState<PickedFile | null>(null);
  const [n, setN] = useState(0);
  const [pages, setPages] = useState('');
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();
  const parse = () => { const s = new Set<number>(); for (const part of pages.split(/[,;\s]+/).filter(Boolean)) { const m = /^(\d+)(?:-(\d+))?$/.exec(part); if (!m) throw new Error(`“${part}” is not a page or a range like 2-4.`); const a = Number(m[1]), b = Number(m[2] ?? m[1]); for (let i = Math.min(a, b); i <= Math.max(a, b); i++) { if (i < 1 || i > n) throw new Error(`This PDF has ${n} pages, so page ${i} does not exist.`); s.add(i); } } return s; };
  const run = () => void task.run(async () => { const rm = parse(); if (!rm.size) throw new Error('Type the pages to remove, like 1, 3-5.'); if (rm.size >= n) throw new Error('That would remove every page.'); const doc = await PDFDocument.load(new Uint8Array(await file!.blob.arrayBuffer()), { ignoreEncryption: true }); [...rm].sort((a, b) => b - a).forEach((p) => doc.removePage(p - 1)); setOut([{ name: `${baseName(file!.name)} (pages removed).pdf`, blob: pdfBlob(await doc.save()) }]); }, 'Removing pages…');
  if (out) return <div className="kit"><Result files={out} source="Remove PDF pages" /><Button kind="ghost" icon="restart_alt" onClick={() => { setOut(null); setFile(null); }}>Another PDF</Button></div>;
  return (
    <div className="kit">
      {!file ? <FilePicker accept="application/pdf,.pdf" label="Choose a PDF" onPick={(f) => void task.run(async () => { setN(await pageCount(f[0].blob)); setFile(f[0]); }, 'Opening…')} /> : <>
        <p><strong>{file.name}</strong> · {n} pages</p>
        <Field label="Pages to remove" hint="Like 1, 3-5, 9"><input value={pages} onChange={(e) => setPages(e.target.value)} placeholder="2, 4-6" /></Field>
        <div className="kit-row"><Button icon="delete" onClick={run} disabled={task.busy}>Remove these pages</Button><Button kind="ghost" onClick={() => setFile(null)}>Other PDF</Button></div>
      </>}
      <Busy task={task} />
    </div>
  );
}

// ---------------------------------------------------------------- Excel viewer
type Grid2 = { name: string; rows: string[][] };
export function ExcelViewer() {
  const [sheets, setSheets] = useState<Grid2[] | null>(null);
  const [i, setI] = useState(0);
  const [name, setName] = useState('');
  const [q, setQ] = useState('');
  const task = useTask();
  const open = (f: PickedFile) => void task.run(async () => {
    setName(f.name); let out: Grid2[];
    if (/\.csv$/i.test(f.name) || /csv|text/.test(f.blob.type)) { const rows: string[][] = []; let row: string[] = [], cell = '', qt = false; const s = await f.blob.text(); for (let k = 0; k < s.length; k++) { const c = s[k]; if (qt) { if (c === '"') { if (s[k + 1] === '"') { cell += '"'; k++; } else qt = false; } else cell += c; } else if (c === '"') qt = true; else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && s[k + 1] === '\n') k++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c; } if (cell || row.length) { row.push(cell); rows.push(row); } out = [{ name: 'CSV', rows }]; }
    else {
      const mod = (await import('exceljs')) as unknown as { Workbook?: typeof import('exceljs').Workbook; default?: { Workbook: typeof import('exceljs').Workbook } };
      const WB = mod.Workbook ?? mod.default!.Workbook; const wb = new WB(); await wb.xlsx.load(await f.blob.arrayBuffer());
      out = wb.worksheets.map((ws) => { const rows: string[][] = []; ws.eachRow({ includeEmpty: true }, (r) => { const cells: string[] = []; for (let c = 1; c <= ws.columnCount; c++) { const v = r.getCell(c).value as unknown; cells.push(v == null ? '' : typeof v === 'object' ? ((v as { result?: unknown; text?: string; richText?: { text: string }[] }).result != null ? String((v as { result: unknown }).result) : (v as { text?: string }).text ?? (v as { richText?: { text: string }[] }).richText?.map((t) => t.text).join('') ?? (v instanceof Date ? v.toLocaleDateString() : '')) : String(v)); } rows.push(cells); }); return { name: ws.name, rows }; });
    }
    setSheets(out); setI(0);
  }, 'Opening…');
  const sh = sheets?.[i];
  const rows = sh ? sh.rows.filter((r) => !q || r.some((c) => c.toLowerCase().includes(q.toLowerCase()))) : [];
  const csv = () => sh && saveText(sh.rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n'), `${baseName(name)}${sheets!.length > 1 ? ' - ' + sh.name : ''}.csv`, 'text/csv');
  return (
    <div className="kit">
      <FilePicker accept=".xlsx,.xlsm,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" label="Choose an Excel or CSV file" hint=".xlsx and .csv" onPick={(f) => open(f[0])} />
      <Busy task={task} />
      {sheets && sh ? <>
        {sheets.length > 1 ? <div className="kit-seg-row">{sheets.map((s, k) => <Button key={k} small kind={k === i ? 'primary' : 'ghost'} onClick={() => setI(k)}>{s.name}</Button>)}</div> : null}
        <div className="kit-row"><Field label="Search this sheet"><input value={q} onChange={(e) => setQ(e.target.value)} /></Field><span className="kit-grow" /><span className="muted">{sh.rows.length} rows</span><Button small icon="download" onClick={csv}>Save as CSV</Button></div>
        <div className="kit-table-wrap" style={{ maxHeight: 460, overflow: 'auto' }}><table className="kit-table"><tbody>{rows.slice(0, 500).map((r, k) => <tr key={k}>{r.map((c, j) => (k === 0 && !q ? <th key={j}>{c}</th> : <td key={j}>{c}</td>))}</tr>)}</tbody></table></div>
        {rows.length > 500 ? <p className="muted">Showing the first 500 rows. Save as CSV to get them all.</p> : null}
      </> : null}
    </div>
  );
}

// ---------------------------------------------------------------- screen recorder
export function ScreenRecorder() {
  const [state, setState] = useState<'idle' | 'rec'>('idle');
  const [audio, setAudio] = useState(true);
  const [url, setUrl] = useState('');
  const [secs, setSecs] = useState(0);
  const [err, setErr] = useState('');
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const tick = useRef(0);
  const start = async () => {
    setErr(''); setUrl('');
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio });
      const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = []; r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = () => { stream.getTracks().forEach((t) => t.stop()); clearInterval(tick.current); setUrl(URL.createObjectURL(new Blob(chunks.current, { type: 'video/webm' }))); setState('idle'); };
      stream.getVideoTracks()[0].addEventListener('ended', () => r.state !== 'inactive' && r.stop());
      r.start(1000); rec.current = r; setSecs(0); tick.current = window.setInterval(() => setSecs((s) => s + 1), 1000); setState('rec');
    } catch (e) { setErr((e as Error).name === 'NotAllowedError' ? 'Recording was cancelled or not allowed.' : 'This browser cannot record the screen here.'); }
  };
  useEffect(() => () => { clearInterval(tick.current); if (rec.current?.state === 'recording') rec.current.stop(); }, []);
  return (
    <div className="kit">
      <p>Record your screen, a window or a browser tab. The video is saved on your device and never uploaded.</p>
      <Check label="Record sound too (tab or system audio, if you share it)" checked={audio} onChange={setAudio} />
      {state === 'idle' ? <Button icon="fiber_manual_record" onClick={() => void start()}>Start recording</Button> : <div className="kit-row"><Button icon="stop" onClick={() => rec.current?.stop()}>Stop</Button><strong className="kit-warn">● {String(Math.floor(secs / 60)).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')}</strong></div>}
      {err ? <p className="kit-warn">{err}</p> : null}
      {url ? <><video src={url} controls style={{ width: '100%', maxHeight: 420, borderRadius: 10, background: '#000' }} /><a className="btn btn-primary" href={url} download={`screen-recording-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`}>Download the video (WebM)</a></> : null}
    </div>
  );
}

// ---------------------------------------------------------------- browser and IP info (the IP lookup only runs when you press the button)
export function MyIpInfo() {
  const [ip, setIp] = useState('');
  const [err, setErr] = useState('');
  const nav = navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number; rtt?: number }; deviceMemory?: number };
  const rows: [string, string][] = [['Browser', navigator.userAgent], ['Language', navigator.languages?.join(', ') ?? navigator.language], ['Platform', navigator.platform], ['Screen', `${screen.width} × ${screen.height} (${window.devicePixelRatio}x)`], ['Window', `${innerWidth} × ${innerHeight}`], ['Time zone', Intl.DateTimeFormat().resolvedOptions().timeZone], ['CPU threads', String(navigator.hardwareConcurrency ?? '?')], ['Memory', nav.deviceMemory ? `${nav.deviceMemory} GB` : 'not shared'], ['Connection', nav.connection ? `${nav.connection.effectiveType}, about ${nav.connection.downlink} Mbps` : 'not shared'], ['Online', navigator.onLine ? 'Yes' : 'No'], ['Cookies', navigator.cookieEnabled ? 'Enabled' : 'Disabled'], ['Dark mode', matchMedia('(prefers-color-scheme: dark)').matches ? 'Yes' : 'No']];
  const lookup = async () => { setErr(''); try { const r = await fetch('https://api.ipify.org?format=json'); setIp((await r.json()).ip); } catch { setErr('Could not look up your address. Are you online?'); } };
  return (
    <div className="kit">
      <div className="kit-box kit"><strong>Your public IP address</strong>{ip ? <Copyable value={ip} /> : <Button icon="travel_explore" onClick={() => void lookup()}>Show my IP address</Button>}{err ? <p className="kit-warn">{err}</p> : null}<p className="muted">Pressing the button asks api.ipify.org for your address. Nothing else is sent.</p></div>
      <Table head={['Your browser and device', '']} rows={rows} />
      <Stats items={[{ label: 'Speed hint', value: nav.connection?.downlink ? `${nav.connection.downlink} Mbps` : '–' }]} />
    </div>
  );
}

void fmt;
