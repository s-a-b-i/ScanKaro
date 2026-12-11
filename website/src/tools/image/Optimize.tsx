import type { ToolProps } from '../types';
import { Note } from '../../lib/ui';
import { canvasToBlob, EXT } from '../../lib/image';
import { withExt } from '../../lib/download';
import { BatchTool } from './Batch';
import { SizeSummary, fitInside } from './Compress';
import { flatten, scaleCanvas } from './common';
import { getData, tick } from './pixels';

const MAX_SIDE = 2048;
const Q_MIN = 0.72;
const Q_MAX = 0.95;
const TARGET_PSNR = 40; // dB on a 1024 px copy; above this the change is not visible

function hasAlpha(c: HTMLCanvasElement) {
  const d = getData(c).data;
  for (let i = 3; i < d.length; i += 16) if (d[i] < 250) return true;
  return false;
}

async function psnr(ref: ImageData, blob: Blob): Promise<number> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = ref.width;
  c.height = ref.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const a = ref.data;
  const b = ctx.getImageData(0, 0, c.width, c.height).data;
  let se = 0;
  for (let i = 0; i < a.length; i += 4) se += (a[i] - b[i]) ** 2 + (a[i + 1] - b[i + 1]) ** 2 + (a[i + 2] - b[i + 2]) ** 2;
  const mse = se / ((a.length / 4) * 3);
  return mse === 0 ? 99 : 10 * Math.log10((255 * 255) / mse);
}

/** Lowest quality that still looks the same, by binary search. */
async function smallest(c: HTMLCanvasElement, ref: ImageData, type: string): Promise<Blob | null> {
  let lo = Q_MIN;
  let hi = Q_MAX;
  let best = await canvasToBlob(c, type, hi);
  if (best.type !== type) return null; // browser can't encode this type
  const low = await canvasToBlob(c, type, lo);
  if ((await psnr(ref, low)) >= TARGET_PSNR) return low;
  for (let i = 0; i < 5; i++) {
    const q = (lo + hi) / 2;
    const b = await canvasToBlob(c, type, q);
    await tick();
    if ((await psnr(ref, b)) >= TARGET_PSNR) {
      best = b;
      hi = q;
    } else lo = q;
  }
  return best;
}

export default function Optimize({ tool }: ToolProps) {
  return (
    <BatchTool
      tool={tool}
      runLabel="Optimize"
      runIcon="auto_awesome"
      summary={(out) => <SizeSummary out={out} />}
      process={async (canvas, f) => {
        const [w, h] = fitInside(canvas.width, canvas.height, MAX_SIDE, MAX_SIDE);
        const resized = w !== canvas.width || h !== canvas.height;
        let c = resized ? scaleCanvas(canvas, w, h) : canvas;
        const alpha = hasAlpha(c);
        const [rw, rh] = fitInside(c.width, c.height, 1024, 1024);
        const refCanvas = scaleCanvas(alpha ? c : flatten(c), rw, rh);
        const ref = getData(refCanvas);
        const tries: Blob[] = [];
        const webp = await smallest(c, ref, 'image/webp');
        if (webp) tries.push(webp);
        if (!alpha) {
          c = flatten(c);
          const jpg = await smallest(c, ref, 'image/jpeg');
          if (jpg) tries.push(jpg);
        }
        if (!tries.length) tries.push(await canvasToBlob(canvas, 'image/png'));
        tries.sort((a, b) => a.size - b.size);
        const best = tries[0];
        if (best.size >= f.blob.size) return { name: f.name, blob: f.blob };
        return { name: withExt(f.name, EXT[best.type] ?? 'jpg'), blob: best };
      }}
    >
      <Note icon="auto_awesome">
        One tap: photos are capped at 2048 px, then saved as WebP or JPG, whichever is smallest with no visible loss. A file that
        is already small is kept as it is.
      </Note>
    </BatchTool>
  );
}
