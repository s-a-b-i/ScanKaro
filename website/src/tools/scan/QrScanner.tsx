import { useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, FilePicker, Icon, Note, Panel, Segmented, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { download } from '../../lib/download';
import { blobToCanvas } from '../../lib/image';
import { CameraView, useCamera } from './camera';
import { addHistory, parseQr, vcardFile } from './qr';
import { copyText } from './common';
import './scan.css';

type Detected = { rawValue: string; format: string };
type Detector = { detect(src: CanvasImageSource | ImageBitmap): Promise<Detected[]> };
type DetectorStatic = { new (o?: { formats?: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };

async function makeDetector(): Promise<Detector | null> {
  const BD = (window as unknown as { BarcodeDetector?: DetectorStatic }).BarcodeDetector;
  if (!BD) return null;
  try {
    const formats = (await BD.getSupportedFormats?.()) ?? ['qr_code'];
    if (!formats.length) return null;
    return new BD({ formats });
  } catch {
    return null;
  }
}

type JsQr = typeof import('jsqr').default;
let jsQrMod: Promise<JsQr> | null = null;
const loadJsQr = () => (jsQrMod ??= import('jsqr').then((m) => (m.default ?? (m as unknown as JsQr))));

function jsqrOn(jsQR: JsQr, src: CanvasImageSource, w: number, h: number, maxSide: number, both: boolean) {
  const s = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h * s));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const r = jsQR(img.data, c.width, c.height, { inversionAttempts: both ? 'attemptBoth' : 'dontInvert' });
  return r?.data ? { rawValue: r.data, format: 'qr_code' } : null;
}

export function formatName(f: string) {
  const map: Record<string, string> = { qr_code: 'QR code', ean_13: 'EAN-13', ean_8: 'EAN-8', upc_a: 'UPC-A', upc_e: 'UPC-E', code_128: 'Code 128', code_39: 'Code 39', code_93: 'Code 93', data_matrix: 'Data Matrix', pdf417: 'PDF417', aztec: 'Aztec', itf: 'ITF', codabar: 'Codabar' };
  return map[f] ?? f.replace(/_/g, ' ');
}

export function QrResult({ text, format, onAgain }: { text: string; format: string; onAgain?: () => void }) {
  const info = parseQr(text);
  const vcf = vcardFile(info, text);
  return (
    <Panel>
      <div className="sk-qr-card">
        <div className="sk-qr-head">
          <Icon name={info.icon} />
          <div>
            <strong>{info.title}</strong>
            <div className="muted sk-small">{formatName(format)}</div>
          </div>
        </div>
        <div className="sk-kv">
          {info.fields.map((f) => (
            <FieldRow key={f.label} label={f.label} value={f.value} />
          ))}
        </div>
        <div className="sk-row wrap">
          {info.action ? (
            <Button icon={info.kind === 'url' ? 'open_in_new' : 'launch'} onClick={() => window.open(info.action!.href, '_blank', 'noopener')}>
              {info.action.label}
            </Button>
          ) : null}
          {info.kind === 'wifi' && info.fields.find((f) => f.label === 'Password') ? (
            <Button kind="soft" icon="key" onClick={() => void copyText(info.fields.find((f) => f.label === 'Password')!.value)}>
              Copy password
            </Button>
          ) : null}
          {vcf ? (
            <Button kind="soft" icon="person_add" onClick={() => download(vcf, `${info.fields[0]?.value || 'contact'}.vcf`)}>
              Save contact
            </Button>
          ) : null}
          <Button kind="ghost" icon="content_copy" onClick={() => void copyText(text)}>
            Copy all
          </Button>
          {onAgain ? (
            <Button kind="ghost" icon="qr_code_scanner" onClick={onAgain}>
              Scan again
            </Button>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

function FieldRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <span>{label}</span>
      <b>{value}</b>
      <button className="icon-btn" aria-label={`Copy ${label.toLowerCase()}`} title="Copy" onClick={() => void copyText(value)}>
        <Icon name="content_copy" />
      </button>
    </>
  );
}

export default function QrScanner(_props: ToolProps) {
  const [input, setInput] = useState<'camera' | 'image'>('image');
  const [found, setFound] = useState<Detected | null>(null);
  const cam = useCamera(input === 'camera' && !found);
  const task = useTask();
  const initial = useInitialFiles();
  const busyRef = useRef(false);

  const take = (d: Detected) => {
    addHistory({ text: d.rawValue, format: d.format, time: Date.now() });
    navigator.vibrate?.(60);
    setFound(d);
  };

  // live scanning loop
  useEffect(() => {
    if (input !== 'camera' || found || !cam.ready) return;
    let alive = true;
    let timer = 0;
    let detector: Detector | null = null;
    let jsQR: JsQr | null = null;
    void (async () => {
      detector = await makeDetector();
      if (!detector) jsQR = await loadJsQr();
      const tick = async () => {
        if (!alive) return;
        const v = cam.videoRef.current;
        if (v && v.videoWidth && !busyRef.current) {
          busyRef.current = true;
          try {
            let hit: Detected | null = null;
            if (detector) {
              const r = await detector.detect(v);
              if (r[0]?.rawValue) hit = { rawValue: r[0].rawValue, format: r[0].format };
            } else if (jsQR) hit = jsqrOn(jsQR, v, v.videoWidth, v.videoHeight, 720, false);
            if (hit && alive) {
              take(hit);
              return;
            }
          } catch (e) {
            console.warn(e);
          } finally {
            busyRef.current = false;
          }
        }
        timer = window.setTimeout(() => void tick(), 180);
      };
      void tick();
    })();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, found, cam.ready]);

  const scanImage = (files: PickedFile[]) =>
    void task.run(async () => {
      const f = files[0];
      if (!f) return;
      const canvas = await blobToCanvas(f.blob, 2400);
      const detector = await makeDetector();
      if (detector) {
        const r = await detector.detect(canvas).catch(() => [] as Detected[]);
        if (r[0]?.rawValue) return take({ rawValue: r[0].rawValue, format: r[0].format });
      }
      const jsQR = await loadJsQr();
      for (const side of [1600, 900, 2400]) {
        const hit = jsqrOn(jsQR, canvas, canvas.width, canvas.height, side, true);
        if (hit) return take(hit);
      }
      throw new Error('No QR code found in this image. Try a sharper, closer photo.');
    }, 'Looking for a code…');

  useEffect(() => {
    if (initial?.length) {
      setInput('image');
      scanImage(initial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  return (
    <div className="sk-tool">
      
      {found ? (
        <QrResult text={found.rawValue} format={found.format} onAgain={() => setFound(null)} />
      ) : input === 'camera' ? (
        cam.error ? (
          <>
            <Note icon="no_photography">{cam.error}</Note>
            <FilePicker accept="image/*" onPick={scanImage} label="Scan a code from an image" />
          </>
        ) : (
          <>
            <CameraView cam={cam}>
              <div className="sk-scanline" />
            </CameraView>
            <p className="muted sk-small">Point the camera at a QR code or barcode. It scans by itself.</p>
          </>
        )
      ) : (
        <FilePicker accept="image/*" onPick={scanImage} label="Choose an image with a code" hint="A photo or screenshot of a QR code" />
      )}
      <Busy task={task} />
    </div>
  );
}
