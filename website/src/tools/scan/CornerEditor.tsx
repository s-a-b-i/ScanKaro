// Four draggable corners over a photo, with a magnifier while dragging.
import { useEffect, useMemo, useRef, useState } from 'react';
import { copyCanvas, type Pt, type Quad } from './core';

export default function CornerEditor({ src, quad, onChange }: { src: HTMLCanvasElement; quad: Quad; onChange: (q: Quad) => void }) {
  const preview = useMemo(() => copyCanvas(src, 1400), [src]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const magRef = useRef<HTMLCanvasElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const W = src.width;
  const H = src.height;

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    c.width = preview.width;
    c.height = preview.height;
    c.getContext('2d')!.drawImage(preview, 0, 0);
  }, [preview]);

  const drawMag = (p: Pt) => {
    const m = magRef.current;
    const wrap = wrapRef.current;
    if (!m || !wrap) return;
    const rect = wrap.getBoundingClientRect();
    const disp = rect.width / W; // screen px per image px
    const size = 120;
    const zoom = 2.5;
    const region = size / (zoom * disp); // image px shown
    const s = preview.width / W;
    const ctx = m.getContext('2d')!;
    m.width = size;
    m.height = size;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(preview, (p.x - region / 2) * s, (p.y - region / 2) * s, region * s, region * s, 0, 0, size, size);
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();
  };

  const toImage = (e: React.PointerEvent): Pt => {
    const rect = wrapRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(W, ((e.clientX - rect.left) / rect.width) * W)),
      y: Math.max(0, Math.min(H, ((e.clientY - rect.top) / rect.height) * H)),
    };
  };

  const pts = quad.map((p) => `${p.x},${p.y}`).join(' ');
  const dp = drag != null ? quad[drag] : null;

  return (
    <div className="sk-crop">
      <div className="sk-crop-wrap" ref={wrapRef}>
        <canvas ref={canvasRef} className="sk-crop-img" />
        <svg className="sk-crop-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
          <path d={`M0 0H${W}V${H}H0Z M${quad.map((p) => `${p.x} ${p.y}`).join(' L')}Z`} fillRule="evenodd" className="sk-crop-shade" />
          <polygon points={pts} className="sk-crop-line" vectorEffect="non-scaling-stroke" />
        </svg>
        {quad.map((p, i) => (
          <div
            key={i}
            className={`sk-handle${drag === i ? ' on' : ''}`}
            style={{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%` }}
            role="slider"
            aria-label={['Top left corner', 'Top right corner', 'Bottom right corner', 'Bottom left corner'][i]}
            aria-valuenow={Math.round(p.x)}
            tabIndex={0}
            onKeyDown={(e) => {
              const step = Math.max(W, H) / 200;
              const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
              const m = d[e.key];
              if (!m) return;
              e.preventDefault();
              const next = [...quad] as Quad;
              next[i] = { x: Math.max(0, Math.min(W, p.x + m[0])), y: Math.max(0, Math.min(H, p.y + m[1])) };
              onChange(next);
            }}
            onPointerDown={(e) => {
              e.preventDefault();
              (e.target as HTMLElement).setPointerCapture(e.pointerId);
              setDrag(i);
              drawMag(p);
            }}
            onPointerMove={(e) => {
              if (drag !== i) return;
              const np = toImage(e);
              const next = [...quad] as Quad;
              next[i] = np;
              onChange(next);
              drawMag(np);
            }}
            onPointerUp={() => setDrag(null)}
            onPointerCancel={() => setDrag(null)}
          />
        ))}
        <canvas
          ref={magRef}
          className="sk-mag"
          style={
            dp
              ? {
                  display: 'block',
                  left: `${(dp.x / W) * 100}%`,
                  top: `${(dp.y / H) * 100}%`,
                  transform: dp.y / H < 0.3 ? 'translate(-50%, 40px)' : 'translate(-50%, -160px)',
                }
              : { display: 'none' }
          }
        />
      </div>
    </div>
  );
}
