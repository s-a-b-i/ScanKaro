// Image extras: converter, Base64, metadata (EXIF) viewer and meme generator.
import { useEffect, useRef, useState } from 'react';
import { Busy, Button, Field, FilePicker, Result, Segmented, useTask, type PickedFile } from '../../lib/ui';
import { blobToCanvas, canvasToBlob, makeCanvas } from '../../lib/image';
import { baseName } from '../../lib/download';
import { Check, Copyable, Grid, Num, Out, Pick, Table, copyText, fmt } from './ui';

const fmtSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(2)} MB` : `${Math.round(n / 1024)} KB`);

// ---------------------------------------------------------------- converter
export function ImageConverter() {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [fmtOut, setFmtOut] = useState('image/jpeg');
  const [q, setQ] = useState(90);
  const [bg, setBg] = useState('#ffffff');
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const task = useTask();
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[fmtOut];
  const run = () =>
    void task.run(async () => {
      const res: PickedFile[] = [];
      for (const [i, f] of files.entries()) {
        task.setProgress(i / files.length);
        const c = await blobToCanvas(f.blob);
        if (fmtOut === 'image/jpeg') { const [o, x] = makeCanvas(c.width, c.height); x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); x.drawImage(c, 0, 0); res.push({ name: `${baseName(f.name)}.jpg`, blob: await canvasToBlob(o, fmtOut, q / 100) }); }
        else res.push({ name: `${baseName(f.name)}.${ext}`, blob: await canvasToBlob(c, fmtOut, q / 100) });
      }
      setOut(res);
    }, 'Converting…');
  if (out) return <div className="kit"><Result files={out} source="Image converter" /><Button kind="ghost" icon="restart_alt" onClick={() => { setOut(null); setFiles([]); }}>Convert more</Button></div>;
  return (
    <div className="kit">
      <FilePicker multiple accept="image/*" label="Choose images" hint="JPG, PNG, WebP, GIF, BMP, AVIF" onPick={(f) => setFiles((p) => [...p, ...f])} />
      {files.length ? <Table head={['Image', 'Size', '']} rows={files.map((f, i) => [f.name, fmtSize(f.blob.size), <Button key={i} small kind="ghost" onClick={() => setFiles((p) => p.filter((_, j) => j !== i))}>Remove</Button>])} /> : null}
      <Grid cols={3}>
        <Pick label="Convert to" value={fmtOut} onChange={setFmtOut} options={[{ value: 'image/jpeg', label: 'JPG' }, { value: 'image/png', label: 'PNG' }, { value: 'image/webp', label: 'WebP' }]} />
        {fmtOut !== 'image/png' ? <Num label="Quality" value={q} onChange={setQ} min={30} max={100} step={1} suffix="%" /> : <span />}
        {fmtOut === 'image/jpeg' ? <Field label="Background for transparent areas"><input type="color" value={bg} onChange={(e) => setBg(e.target.value)} /></Field> : <span />}
      </Grid>
      <Busy task={task} />
      <Button icon="sync" disabled={!files.length || task.busy} onClick={run}>Convert {files.length || ''} {files.length === 1 ? 'image' : 'images'}</Button>
    </div>
  );
}

// ---------------------------------------------------------------- Base64
const toDataUrl = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
export function ImageBase64() {
  const [mode, setMode] = useState('enc');
  const [file, setFile] = useState<PickedFile | null>(null);
  const [url, setUrl] = useState('');
  const [raw, setRaw] = useState('');
  const [css, setCss] = useState(false);
  const task = useTask();
  const text = file && url ? (css ? `url("${url}")` : url) : '';
  const decoded = raw.trim() ? (raw.trim().startsWith('data:') ? raw.trim() : `data:image/png;base64,${raw.trim().replace(/\s/g, '')}`) : '';
  return (
    <div className="kit">
      <Segmented value={mode} onChange={setMode} options={[{ value: 'enc', label: 'Image to Base64' }, { value: 'dec', label: 'Base64 to image' }]} />
      {mode === 'enc' ? <>
        <FilePicker accept="image/*" label="Choose an image" onPick={(f) => void task.run(async () => { setFile(f[0]); setUrl(await toDataUrl(f[0].blob)); }, 'Reading…')} />
        <Busy task={task} />
        {file ? <><p className="muted">{file.name} · {fmtSize(file.blob.size)} → {fmt(url.length / 1024, 0)} KB of text</p><Check label="Wrap as CSS url(...)" checked={css} onChange={setCss} /><Out value={text} label="Base64 data URL" name="image-base64.txt" rows={8} /></> : null}
      </> : <>
        <Field label="Paste Base64 or a data URL"><textarea className="kit-mono" rows={7} value={raw} onChange={(e) => setRaw(e.target.value)} /></Field>
        {decoded ? <div className="kit-preview"><img src={decoded} alt="Decoded" style={{ maxWidth: '100%', maxHeight: 360 }} onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} /></div> : null}
        {decoded ? <Button icon="download" onClick={() => { const a = document.createElement('a'); a.href = decoded; a.download = 'image.png'; a.click(); }}>Download</Button> : null}
      </>}
    </div>
  );
}

// ---------------------------------------------------------------- EXIF (JPEG) and basic info
const TAGS: Record<number, string> = { 0x010f: 'Camera make', 0x0110: 'Camera model', 0x0112: 'Orientation', 0x0131: 'Software', 0x0132: 'Date', 0x829a: 'Exposure time', 0x829d: 'Aperture (f)', 0x8827: 'ISO', 0x9003: 'Date taken', 0x920a: 'Focal length (mm)', 0xa002: 'Width', 0xa003: 'Height', 0xa434: 'Lens', 0x0100: 'Image width', 0x0101: 'Image height', 0x9209: 'Flash', 0xa403: 'White balance', 0x013b: 'Artist', 0x8298: 'Copyright', 0x9204: 'Exposure bias' };
function readExif(buf: ArrayBuffer): Record<string, string> {
  const dv = new DataView(buf);
  const out: Record<string, string> = {};
  if (dv.getUint16(0) !== 0xffd8) return out;
  let o = 2;
  while (o < dv.byteLength - 4) {
    const marker = dv.getUint16(o), len = dv.getUint16(o + 2);
    if (marker === 0xffe1 && dv.getUint32(o + 4) === 0x45786966) {
      const t = o + 10, le = dv.getUint16(t) === 0x4949;
      const g16 = (p: number) => dv.getUint16(p, le), g32 = (p: number) => dv.getUint32(p, le);
      const val = (p: number, type: number, n: number): string | number | number[] => {
        const sz = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8][type] * n;
        const at = sz > 4 ? t + g32(p + 8) : p + 8;
        if (type === 2) { let s = ''; for (let i = 0; i < n - 1; i++) s += String.fromCharCode(dv.getUint8(at + i)); return s.trim(); }
        if (type === 3) return n === 1 ? g16(at) : Array.from({ length: n }, (_, i) => g16(at + i * 2));
        if (type === 4) return g32(at);
        if (type === 5 || type === 10) { const d = g32(at + 4); return d ? (type === 10 ? dv.getInt32(at, le) : g32(at)) / d : 0; }
        return n === 1 ? dv.getUint8(at) : '';
      };
      const ifd = (start: number, gps = false) => {
        const n = g16(t + start);
        for (let i = 0; i < n; i++) {
          const p = t + start + 2 + i * 12, tag = g16(p), type = g16(p + 2), cnt = g32(p + 4);
          if (tag === 0x8769) ifd(g32(p + 8));
          else if (tag === 0x8825) ifd(g32(p + 8), true);
          else if (gps) { if (tag === 2 || tag === 4) { const v = val(p, type, cnt) as number[]; out[tag === 2 ? '_lat' : '_lon'] = String(v); } else if (tag === 1 || tag === 3) out[tag === 1 ? '_latRef' : '_lonRef'] = String(val(p, type, cnt)); }
          else if (TAGS[tag]) { let v = val(p, type, cnt); if (tag === 0x829a && typeof v === 'number') v = v < 1 ? `1/${Math.round(1 / v)} s` : `${v} s`; out[TAGS[tag]] = String(Array.isArray(v) ? v.join(', ') : v); }
        }
      };
      try { ifd(g32(t + 4)); } catch { /* damaged EXIF */ }
      break;
    }
    o += 2 + len;
  }
  if (out._lat && out._lon) {
    const dms = (s: string) => { const [d, m, x] = s.split(',').map(Number); return d + m / 60 + x / 3600; };
    const lat = dms(out._lat) * (out._latRef === 'S' ? -1 : 1), lon = dms(out._lon) * (out._lonRef === 'W' ? -1 : 1);
    out['GPS location'] = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
  }
  for (const k of ['_lat', '_lon', '_latRef', '_lonRef']) delete out[k];
  return out;
}
export function ImageMetadata() {
  const [file, setFile] = useState<PickedFile | null>(null);
  const [info, setInfo] = useState<{ w: number; h: number; exif: Record<string, string>; url: string } | null>(null);
  const task = useTask();
  useEffect(() => () => { if (info) URL.revokeObjectURL(info.url); }, [info]);
  const open = (f: PickedFile) => void task.run(async () => {
    const url = URL.createObjectURL(f.blob);
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That file is not an image this browser can read.')); i.src = url; });
    setFile(f);
    setInfo({ w: img.naturalWidth, h: img.naturalHeight, exif: /jpe?g/i.test(f.blob.type + f.name) ? readExif(await f.blob.arrayBuffer()) : {}, url });
  }, 'Reading…');
  const rows: [string, string][] = file && info ? [['File name', file.name], ['File size', fmtSize(file.blob.size)], ['Type', file.blob.type || 'unknown'], ['Dimensions', `${info.w} × ${info.h} px`], ['Megapixels', fmt((info.w * info.h) / 1e6, 2)], ...Object.entries(info.exif)] : [];
  return (
    <div className="kit">
      <FilePicker accept="image/*" label="Choose a photo" hint="Camera details, date, location and more" onPick={(f) => open(f[0])} />
      <Busy task={task} />
      {info ? <Grid cols={2}><div className="kit-preview"><img src={info.url} alt="" style={{ maxWidth: '100%', maxHeight: 320 }} /></div><div className="kit"><Table head={['Property', 'Value']} rows={rows} />{info.exif['GPS location'] ? <p className="kit-warn">This photo has a GPS location. Remove it before sharing: open it in Compress image, which saves a copy without it.</p> : <p className="muted">{Object.keys(info.exif).length ? 'No GPS location in this photo.' : 'No camera details found (only JPG photos carry them).'}</p>}{rows.length ? <Button small kind="ghost" icon="content_copy" onClick={() => void copyText(rows.map(([k, v]) => `${k}: ${v}`).join('\n'))}>Copy all</Button> : null}</div></Grid> : null}
    </div>
  );
}

// ---------------------------------------------------------------- meme generator
export function MemeGenerator() {
  const [img, setImg] = useState<HTMLCanvasElement | null>(null);
  const [top, setTop] = useState('WHEN THE CODE WORKS');
  const [bottom, setBottom] = useState('AND YOU DON’T KNOW WHY');
  const [size, setSize] = useState(9);
  const [color, setColor] = useState('#ffffff');
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const view = useRef<HTMLCanvasElement>(null);
  const task = useTask();
  const paint = (c: HTMLCanvasElement, src: HTMLCanvasElement) => {
    c.width = src.width; c.height = src.height;
    const x = c.getContext('2d')!;
    x.drawImage(src, 0, 0);
    const fs = Math.round((src.width * size) / 100);
    x.font = `900 ${fs}px Impact, 'Arial Black', sans-serif`;
    x.textAlign = 'center'; x.lineJoin = 'round'; x.fillStyle = color; x.strokeStyle = '#000'; x.lineWidth = fs / 7;
    const wrap = (s: string) => { const words = s.split(' '); const lines: string[] = []; let cur = ''; for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (x.measureText(t).width > src.width * 0.94 && cur) { lines.push(cur); cur = w; } else cur = t; } if (cur) lines.push(cur); return lines; };
    const draw = (lines: string[], y0: number, dir: number) => lines.forEach((l, i) => { const y = y0 + i * fs * 1.1 * dir; x.strokeText(l, src.width / 2, y); x.fillText(l, src.width / 2, y); });
    x.textBaseline = 'top'; draw(wrap(top.toUpperCase()), src.height * 0.03, 1);
    x.textBaseline = 'bottom'; const b = wrap(bottom.toUpperCase()); draw([...b].reverse(), src.height * 0.97, -1);
  };
  useEffect(() => { if (view.current && img) paint(view.current, img); });
  const make = () => void task.run(async () => { const [c] = makeCanvas(img!.width, img!.height); paint(c, img!); setOut([{ name: 'meme.png', blob: await canvasToBlob(c, 'image/png') }]); }, 'Making your meme…');
  if (out) return <div className="kit"><Result files={out} source="Meme generator" /><Button kind="ghost" icon="edit" onClick={() => setOut(null)}>Edit again</Button></div>;
  return (
    <div className="kit">
      {!img ? <FilePicker accept="image/*" label="Choose a picture for your meme" onPick={(f) => void task.run(async () => setImg(await blobToCanvas(f[0].blob, 1400)), 'Opening…')} /> : <>
        <div className="kit-preview"><canvas ref={view} style={{ maxWidth: '100%', maxHeight: 460, width: 'auto', height: 'auto' }} /></div>
        <Grid cols={2}><Field label="Top text"><input value={top} onChange={(e) => setTop(e.target.value)} /></Field><Field label="Bottom text"><input value={bottom} onChange={(e) => setBottom(e.target.value)} /></Field></Grid>
        <div className="kit-row"><Num label="Text size" value={size} onChange={setSize} min={4} max={18} step={0.5} /><Field label="Text color"><input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></Field></div>
        <div className="kit-row"><Button icon="download" onClick={make} disabled={task.busy}>Make meme</Button><Button kind="ghost" icon="image" onClick={() => setImg(null)}>Other picture</Button></div>
      </>}
      <Busy task={task} />
    </div>
  );
}
