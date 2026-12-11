import { useEffect, useRef, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, FilePicker, Icon, Panel, toast, useTask, type PickedFile } from '../../lib/ui';
import { IMAGE_ACCEPT, StartAgain, openImage, scaleCanvas, usePicked } from './common';
import { dominantColors, getData, rgbToHsl, toHex } from './pixels';

type RGB = [number, number, number];
const RECENT_KEY = 'doitall-recent-colors';
const LOUPE = 11; // pixels across

function formats([r, g, b]: RGB) {
  const [h, s, l] = rgbToHsl(r, g, b);
  return [
    { label: 'HEX', value: toHex(r, g, b) },
    { label: 'RGB', value: `rgb(${r}, ${g}, ${b})` },
    { label: 'HSL', value: `hsl(${h}, ${s}%, ${l}%)` },
  ];
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`Copied ${text}`);
  } catch {
    toast('Could not copy');
  }
}

function Swatch({ rgb, onClick, title }: { rgb: RGB; onClick: () => void; title?: string }) {
  return <button type="button" className="ik-swatch" style={{ background: toHex(...rgb) }} onClick={onClick} title={title ?? toHex(...rgb)} aria-label={toHex(...rgb)} />;
}

function Picker({ file }: { file: PickedFile }) {
  const task = useTask();
  const [img, setImg] = useState<HTMLCanvasElement | null>(null);
  const [data, setData] = useState<ImageData | null>(null);
  const [picked, setPicked] = useState<RGB | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number; px: number; py: number; rgb: RGB } | null>(null);
  const [dominant, setDominant] = useState<{ rgb: RGB; share: number }[]>([]);
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]') as string[];
    } catch {
      return [];
    }
  });
  const view = useRef<HTMLCanvasElement>(null);
  const loupe = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    void task.run(async () => {
      const c = await openImage(file, 2000);
      setImg(c);
      setData(getData(c));
      const small = scaleCanvas(c, Math.max(1, Math.round((c.width * 220) / Math.max(c.width, c.height))), Math.max(1, Math.round((c.height * 220) / Math.max(c.width, c.height))));
      setDominant(dominantColors(getData(small), 6));
    }, 'Opening…');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  useEffect(() => {
    if (!img || !view.current) return;
    view.current.width = img.width;
    view.current.height = img.height;
    view.current.getContext('2d')!.drawImage(img, 0, 0);
  }, [img]);

  // Zoomed loupe.
  useEffect(() => {
    const l = loupe.current;
    if (!l || !hover || !img) return;
    const ctx = l.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, l.width, l.height);
    const half = Math.floor(LOUPE / 2);
    ctx.drawImage(img, hover.px - half, hover.py - half, LOUPE, LOUPE, 0, 0, l.width, l.height);
    const cell = l.width / LOUPE;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.strokeRect(half * cell, half * cell, cell, cell);
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.strokeRect(half * cell - 1.5, half * cell - 1.5, cell + 3, cell + 3);
  }, [hover, img]);

  const at = (e: React.PointerEvent) => {
    if (!img || !data) return null;
    const r = view.current!.getBoundingClientRect();
    const px = Math.max(0, Math.min(img.width - 1, Math.floor(((e.clientX - r.left) / r.width) * img.width)));
    const py = Math.max(0, Math.min(img.height - 1, Math.floor(((e.clientY - r.top) / r.height) * img.height)));
    const i = (py * img.width + px) * 4;
    return { x: e.clientX - r.left, y: e.clientY - r.top, px, py, rgb: [data.data[i], data.data[i + 1], data.data[i + 2]] as RGB };
  };

  const pick = (rgb: RGB) => {
    setPicked(rgb);
    const hex = toHex(...rgb);
    const next = [hex, ...recent.filter((h) => h !== hex)].slice(0, 12);
    setRecent(next);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  };

  const fromHex = (hex: string): RGB => {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  };

  if (!img) return <Busy task={task} />;
  const shown = hover?.rgb ?? picked;

  return (
    <div className="ik-stack">
      <div className="ik-picker">
        <canvas
          ref={view}
          className="ik-canvas"
          onPointerDown={(e) => {
            (e.currentTarget as Element).setPointerCapture(e.pointerId);
            setHover(at(e));
          }}
          onPointerMove={(e) => {
            if (e.pointerType === 'mouse' || e.buttons) setHover(at(e));
          }}
          onPointerUp={(e) => {
            const h = at(e);
            if (h) pick(h.rgb);
            if (e.pointerType !== 'mouse') setHover(null);
          }}
          onPointerLeave={() => setHover(null)}
        />
        {hover ? (
          <div className="ik-loupe" style={{ left: hover.x, top: hover.y }}>
            <canvas ref={loupe} width={110} height={110} />
            <small>{toHex(...hover.rgb)}</small>
          </div>
        ) : null}
      </div>
      <p className="muted ik-small">
        <Icon name="touch_app" /> Tap or hover over the image to pick a colour.
      </p>
      {shown ? (
        <Panel>
          <div className="ik-color-head">
            <span className="ik-color-big" style={{ background: toHex(...shown) }} />
            <strong>{hover ? 'Under the pointer' : 'Picked colour'}</strong>
          </div>
          {formats(shown).map((f) => (
            <div key={f.label} className="ik-color-row">
              <small className="muted">{f.label}</small>
              <code>{f.value}</code>
              <button className="icon-btn" onClick={() => void copy(f.value)} aria-label={`Copy ${f.label}`}>
                <Icon name="content_copy" />
              </button>
            </div>
          ))}
        </Panel>
      ) : null}
      {dominant.length ? (
        <Panel title="Main colours">
          <div className="ik-dominant">
            {dominant.map((d, i) => (
              <button key={i} type="button" onClick={() => pick(d.rgb)} style={{ background: toHex(...d.rgb), flexGrow: Math.max(0.4, d.share * 10) }} title={toHex(...d.rgb)}>
                <span>{toHex(...d.rgb)}</span>
              </button>
            ))}
          </div>
        </Panel>
      ) : null}
      {recent.length ? (
        <Panel title="Recent">
          <div className="ik-swatches">
            {recent.map((h) => (
              <Swatch key={h} rgb={fromHex(h)} onClick={() => setPicked(fromHex(h))} />
            ))}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

export default function ColorPicker(_props: ToolProps) {
  const [files, setFiles] = usePicked();
  if (!files.length) return <FilePicker accept={IMAGE_ACCEPT} onPick={setFiles} label="Choose an image" />;
  return (
    <div className="ik-stack">
      <Picker key={files[0].name + files[0].blob.size} file={files[0]} />
      <StartAgain onClick={() => setFiles([])} />
    </div>
  );
}
