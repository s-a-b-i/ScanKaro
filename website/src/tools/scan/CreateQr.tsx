import { useEffect, useRef, useState } from 'react';
import { EXT_BUILD } from '../../lib/build';
import QRCode from 'qrcode';
import type { ToolProps } from '../types';
import { Busy, Button, Field, Note, Panel, Range, Result, Segmented, useTask, type PickedFile } from '../../lib/ui';
import { download } from '../../lib/download';
import { canvasToBlob } from '../../lib/image';
import { StartAgain } from './common';
import './scan.css';

type Kind = 'link' | 'text' | 'wifi' | 'phone' | 'email' | 'sms' | 'contact';

const KINDS: { key: Kind; label: string; icon: string }[] = [
  { key: 'link', label: 'Link', icon: 'link' },
  { key: 'text', label: 'Text', icon: 'notes' },
  { key: 'wifi', label: 'Wi-Fi', icon: 'wifi' },
  { key: 'phone', label: 'Phone', icon: 'call' },
  { key: 'email', label: 'Email', icon: 'mail' },
  { key: 'sms', label: 'SMS', icon: 'sms' },
  { key: 'contact', label: 'Contact', icon: 'contact_page' },
];

type Values = Record<string, string>;

const wifiEsc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');
const vEsc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

function payload(kind: Kind, v: Values): string {
  const g = (k: string) => (v[k] ?? '').trim();
  switch (kind) {
    case 'link': {
      const u = g('url');
      if (!u) return '';
      return /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : `https://${u}`;
    }
    case 'text':
      return v.text ?? '';
    case 'wifi': {
      if (!g('ssid')) return '';
      const sec = v.security || 'WPA';
      return `WIFI:T:${sec};S:${wifiEsc(g('ssid'))};${sec !== 'nopass' ? `P:${wifiEsc(v.password ?? '')};` : ''}${v.hidden === '1' ? 'H:true;' : ''};`;
    }
    case 'phone':
      return g('phone') ? `tel:${g('phone').replace(/[^\d+*#]/g, '')}` : '';
    case 'email': {
      if (!g('to')) return '';
      const q = new URLSearchParams();
      if (g('subject')) q.set('subject', g('subject'));
      if (g('body')) q.set('body', v.body ?? '');
      const qs = q.toString().replace(/\+/g, '%20');
      return `mailto:${g('to')}${qs ? `?${qs}` : ''}`;
    }
    case 'sms':
      return g('phone') ? `SMSTO:${g('phone').replace(/[^\d+]/g, '')}:${v.message ?? ''}` : '';
    case 'contact': {
      if (!g('first') && !g('last') && !g('company')) return '';
      const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${vEsc(g('last'))};${vEsc(g('first'))};;;`, `FN:${vEsc([g('first'), g('last')].filter(Boolean).join(' ') || g('company'))}`];
      if (g('company')) lines.push(`ORG:${vEsc(g('company'))}`);
      if (g('title')) lines.push(`TITLE:${vEsc(g('title'))}`);
      if (g('phone')) lines.push(`TEL;TYPE=CELL:${g('phone')}`);
      if (g('email')) lines.push(`EMAIL:${g('email')}`);
      if (g('website')) lines.push(`URL:${g('website')}`);
      if (g('address')) lines.push(`ADR;TYPE=WORK:;;${vEsc(g('address'))};;;;`);
      lines.push('END:VCARD');
      return lines.join('\n');
    }
  }
}

const FIELDS: Record<Kind, { key: string; label: string; type?: string; area?: boolean; placeholder?: string }[]> = {
  link: [{ key: 'url', label: 'Link', type: 'url', placeholder: 'example.com' }],
  text: [{ key: 'text', label: 'Text', area: true }],
  wifi: [
    { key: 'ssid', label: 'Network name' },
    { key: 'password', label: 'Password' },
  ],
  phone: [{ key: 'phone', label: 'Phone number', type: 'tel' }],
  email: [
    { key: 'to', label: 'Email address', type: 'email' },
    { key: 'subject', label: 'Subject' },
    { key: 'body', label: 'Message', area: true },
  ],
  sms: [
    { key: 'phone', label: 'Phone number', type: 'tel' },
    { key: 'message', label: 'Message', area: true },
  ],
  contact: [
    { key: 'first', label: 'First name' },
    { key: 'last', label: 'Last name' },
    { key: 'phone', label: 'Phone', type: 'tel' },
    { key: 'email', label: 'Email', type: 'email' },
    { key: 'company', label: 'Company' },
    { key: 'title', label: 'Job title' },
    { key: 'website', label: 'Website', type: 'url' },
    { key: 'address', label: 'Address' },
  ],
};

function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}

export default function CreateQr({ tool }: ToolProps) {
  const [kind, setKind] = useState<Kind>('link');
  const [values, setValues] = useState<Record<Kind, Values>>({ link: {}, text: {}, wifi: { security: 'WPA' }, phone: {}, email: {}, sms: {}, contact: {} });
  const [dark, setDark] = useState('#000000');
  const [light, setLight] = useState('#ffffff');
  const [size, setSize] = useState(512);
  const [margin, setMargin] = useState(4);
  const [ecl, setEcl] = useState<'L' | 'M' | 'Q' | 'H'>('M');
  const [err, setErr] = useState<string | null>(null);
  const [files, setFiles] = useState<PickedFile[] | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const task = useTask();
  const v = values[kind];
  const text = payload(kind, v);
  const opts = { width: size, margin, errorCorrectionLevel: ecl, color: { dark, light } };
  const set = (k: string, val: string) => setValues((all) => ({ ...all, [kind]: { ...all[kind], [k]: val } }));

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !text) return;
    QRCode.toCanvas(c, text, opts)
      .then(() => setErr(null))
      .catch((e: Error) => setErr(/too big|amount of data/i.test(e.message) ? 'Too much text for one QR code. Shorten it or lower the error correction.' : e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, size, margin, ecl, dark, light]);

  const fileBase = `QR ${KINDS.find((k) => k.key === kind)!.label}`;
  const png = () => canvasToBlob(canvasRef.current!, 'image/png');
  const svg = async () => new Blob([await QRCode.toString(text, { ...opts, type: 'svg' })], { type: 'image/svg+xml' });

  if (files)
    return (
      <div className="sk-tool">
        <Result files={files} source={tool.label} />
        <StartAgain onClick={() => setFiles(null)} />
      </div>
    );

  const lowContrast = luminance(dark) > luminance(light) - 90;

  return (
    <div className="sk-tool">
      <div className="sk-chips" role="radiogroup" aria-label="QR type">
        {KINDS.map((k) => (
          <button key={k.key} role="radio" aria-checked={kind === k.key} className={kind === k.key ? 'on' : ''} onClick={() => setKind(k.key)}>
            <span className="ms" aria-hidden="true">
              {k.icon}
            </span>
            {k.label}
          </button>
        ))}
      </div>
      <div className="sk-pages-layout">
        <div className="sk-side">
          <Panel title="Content">
            <div className={kind === 'contact' ? 'sk-grid2' : ''}>
              {FIELDS[kind].map((f) => (
                <Field key={f.key} label={f.label}>
                  {f.area ? (
                    <textarea rows={4} value={v[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />
                  ) : (
                    <input type={f.type ?? 'text'} value={v[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />
                  )}
                </Field>
              ))}
            </div>
            {kind === 'wifi' ? (
              <>
                <Field label="Security">
                  <Segmented
                    value={v.security || 'WPA'}
                    onChange={(s) => set('security', s)}
                    options={[
                      { value: 'WPA', label: 'WPA/WPA2' },
                      { value: 'WEP', label: 'WEP' },
                      { value: 'nopass', label: 'None' },
                    ]}
                  />
                </Field>
                <label className="sk-check">
                  <input type="checkbox" checked={v.hidden === '1'} onChange={(e) => set('hidden', e.target.checked ? '1' : '')} /> Hidden network
                </label>
              </>
            ) : null}
          </Panel>
          <Panel title="Style">
            <div className="sk-row wrap" style={{ gap: 18 }}>
              <label className="sk-check">
                <input type="color" value={dark} onChange={(e) => setDark(e.target.value)} /> Code colour
              </label>
              <label className="sk-check">
                <input type="color" value={light} onChange={(e) => setLight(e.target.value)} /> Background
              </label>
            </div>
            {lowContrast ? <Note icon="warning">Use a dark code on a light background, or some phones may not read it.</Note> : null}
            <Range label="Size" value={size} min={128} max={1024} step={32} suffix=" px" onChange={setSize} />
            <Range label="Margin" value={margin} min={0} max={10} onChange={setMargin} />
            <Field label="Error correction" hint="Higher survives damage or a logo, but holds less text">
              <Segmented
                value={ecl}
                onChange={setEcl}
                options={[
                  { value: 'L', label: 'Low' },
                  { value: 'M', label: 'Medium' },
                  { value: 'Q', label: 'High' },
                  { value: 'H', label: 'Highest' },
                ]}
              />
            </Field>
          </Panel>
        </div>
        <Panel title="Preview">
          <div className="sk-qr-preview">
            {text ? <canvas ref={canvasRef} style={{ width: Math.min(size, 320) }} /> : <p className="muted">Fill in the content to see your code.</p>}
          </div>
          {err ? <Note icon="error">{err}</Note> : null}
          <div className="sk-row wrap" style={{ marginTop: 12 }}>
            <Button icon="download" disabled={!text || !!err} onClick={() => void png().then((b) => download(b, `${fileBase}.png`))}>
              PNG
            </Button>
            <Button kind="soft" icon="download" disabled={!text || !!err} onClick={() => void svg().then((b) => download(b, `${fileBase}.svg`))}>
              SVG
            </Button>
            <Button
              kind="ghost"
              icon="save"
              disabled={!text || !!err || task.busy}
              onClick={() =>
                void task.run(async () => {
                  setFiles([
                    { name: `${fileBase}.png`, blob: await png() },
                    { name: `${fileBase}.svg`, blob: await svg() },
                  ]);
                }, 'Saving…')
              }
            >
              {EXT_BUILD ? 'Save' : 'Save to Files'}
            </Button>
          </div>
          <Busy task={task} />
        </Panel>
      </div>
    </div>
  );
}
