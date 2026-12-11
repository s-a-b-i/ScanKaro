// Shared bits for the photo tools.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Icon, useInitialFiles, type PickedFile } from '../../lib/ui';
import { blobToCanvas, makeCanvas } from '../../lib/image';
import './image.css';

export const IMAGE_ACCEPT = 'image/*,.heic,.heif,.avif';

const isHeic = (f: PickedFile) => /\.(heic|heif)$/i.test(f.name) || /heic|heif/i.test(f.blob.type);

/** Decode a picked image to a canvas, with a clear message when the browser can't open it. */
export async function openImage(f: PickedFile, maxSide?: number): Promise<HTMLCanvasElement> {
  try {
    return await blobToCanvas(f.blob, maxSide);
  } catch {
    if (isHeic(f))
      throw new Error(
        `${f.name} is a HEIC photo, which most browsers can't open. On iPhone, set Camera > Formats to Most compatible, or share the photo as JPG first.`,
      );
    throw new Error(`Could not open ${f.name}. It may not be an image, or this browser can't read its format.`);
  }
}

/** Files picked or handed in through the route. */
export function usePicked(): [PickedFile[], (f: PickedFile[]) => void] {
  const init = useInitialFiles();
  const [files, setFiles] = useState<PickedFile[]>([]);
  useEffect(() => {
    if (init?.length) setFiles(init);
  }, [init]);
  return [files, setFiles];
}

/** Copy a canvas onto a white background (for JPG). */
export function flatten(src: HTMLCanvasElement, color = '#ffffff'): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(src.width, src.height);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0);
  return c;
}

export function scaleCanvas(src: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // Step down by halves for big reductions so the result stays sharp.
  let cur: CanvasImageSource = src;
  let cw = src.width;
  let ch = src.height;
  while (cw / 2 > w && ch / 2 > h) {
    const [t, tctx] = makeCanvas(cw / 2, ch / 2);
    tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(cur, 0, 0, t.width, t.height);
    cur = t;
    cw = t.width;
    ch = t.height;
  }
  ctx.drawImage(cur, 0, 0, c.width, c.height);
  return c;
}

export function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(src.width, src.height);
  ctx.drawImage(src, 0, 0);
  return c;
}

export function StartAgain({ onClick }: { onClick: () => void }) {
  return (
    <div className="ik-row">
      <Button kind="ghost" icon="restart_alt" onClick={onClick}>
        Start again
      </Button>
    </div>
  );
}

/** Shows a canvas scaled to fit its box. Re-draws when `version` changes. */
export function CanvasView({ canvas, version = 0, className = '' }: { canvas: HTMLCanvasElement | null; version?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !canvas) return;
    el.width = canvas.width;
    el.height = canvas.height;
    el.getContext('2d')!.drawImage(canvas, 0, 0);
  }, [canvas, version]);
  return <canvas ref={ref} className={`ik-canvas ${className}`} />;
}

/** Before/after slider. `before` is an image URL; `children` is the after view. */
export function Compare({ before, width, height, children }: { before: string; width: number; height: number; children: ReactNode }) {
  const [pos, setPos] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const move = (x: number) => {
    const r = box.current!.getBoundingClientRect();
    setPos(Math.max(0, Math.min(100, ((x - r.left) / r.width) * 100)));
  };
  return (
    <div
      ref={box}
      className="ik-compare"
      style={{ aspectRatio: `${width} / ${height}`, ['--ar' as string]: width / height }}
      onPointerDown={(e) => {
        drag.current = true;
        (e.target as Element).setPointerCapture?.(e.pointerId);
        move(e.clientX);
      }}
      onPointerMove={(e) => drag.current && move(e.clientX)}
      onPointerUp={() => (drag.current = false)}
      onPointerCancel={() => (drag.current = false)}
    >
      <div className="ik-compare-after">{children}</div>
      <img className="ik-compare-before" src={before} alt="Before" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} draggable={false} />
      <div className="ik-compare-line" style={{ left: `${pos}%` }}>
        <span>
          <Icon name="code" />
        </span>
      </div>
      <small className="ik-tag left">Before</small>
      <small className="ik-tag right">After</small>
    </div>
  );
}

/** Background removal with @imgly/background-removal (model files load from its CDN the first time). */
export async function cutOut(blob: Blob, onProgress: (label: string, frac: number | null) => void): Promise<Blob> {
  const { removeBackground } = await import('@imgly/background-removal');
  onProgress('Getting the model ready…', null);
  return removeBackground(blob, {
    output: { format: 'image/png' },
    progress: (key: string, current: number, total: number) => {
      if (key.startsWith('fetch')) onProgress('Downloading the model (first time only)…', total ? current / total : null);
      else onProgress('Removing the background…', total ? current / total : null);
    },
  });
}
