/**
 * Native (Skia) image processing for scans: decode, perspective warp, scan filters and
 * JPEG encode all run in C++/GPU. Doing this in JavaScript took over a minute per page
 * on low-end phones; here it takes a fraction of a second.
 */
import {
  AlphaType,
  ColorType,
  FilterMode,
  ImageFormat,
  MipmapMode,
  Skia,
  SkImage,
  TileMode,
} from '@shopify/react-native-skia';
import { Buffer } from 'buffer';
import { File, Paths } from 'expo-file-system';

import { DocumentCorners, Point } from './documentFrame';
import { straightenedSize } from './pageAspect';
import type { EnhanceFilter } from './enhance';
import type { RgbaImage } from './opencvDocumentScan';
import {
  isNeutral,
  LightAdjust,
  makeSurface,
  NO_ADJUST,
  PageStats,
  preparePage,
  renderFilter,
  scaled,
} from './scanFilter';

export { makeSurface };

export type SavedImage = { uri: string; width: number; height: number };

export async function loadImage(uri: string): Promise<SkImage> {
  const data = await Skia.Data.fromURI(uri);
  const image = Skia.Image.MakeImageFromEncoded(data);
  if (!image) throw new Error('Could not read this image.');
  return image;
}

/** Encodes an image as JPEG into a new cache file. */
export function saveJpeg(image: SkImage, quality = 90, prefix = 'scan'): SavedImage {
  const base64 = image.encodeToBase64(ImageFormat.JPEG, quality);
  const file = new File(Paths.cache, `${prefix}-${Date.now()}-${Math.round(Math.random() * 1e6)}.jpg`);
  file.create();
  file.write(new Uint8Array(Buffer.from(base64, 'base64')));
  return { uri: file.uri, width: image.width(), height: image.height() };
}

/** Small RGBA copy of an image, for page detection in JS. */
export async function readSmallPixels(uri: string, maxSide: number): Promise<RgbaImage> {
  const small = scaled(await loadImage(uri), maxSide);
  const width = small.width();
  const height = small.height();
  const pixels = small.readPixels(0, 0, {
    width,
    height,
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  if (!pixels) throw new Error('Could not read image pixels.');
  return { width, height, data: pixels instanceof Uint8Array ? pixels : new Uint8Array(pixels.buffer) };
}

/** Homography (row-major 3x3) mapping each `from` point onto the matching `to` point. */
function homography(from: Point[], to: Point[]): number[] {
  // Solve the 8x8 system for h0..h7 (h8 = 1) by Gaussian elimination.
  const a: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const { x: u, y: v } = to[i];
    a.push([x, y, 1, 0, 0, 0, -x * u, -y * u, u]);
    a.push([0, 0, 0, x, y, 1, -x * v, -y * v, v]);
  }
  for (let col = 0; col < 8; col++) {
    let pivot = col;
    for (let r = col + 1; r < 8; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    const p = a[col][col] || 1e-12;
    for (let c = col; c < 9; c++) a[col][c] /= p;
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const f = a[r][col];
      if (!f) continue;
      for (let c = col; c < 9; c++) a[r][c] -= f * a[col][c];
    }
  }
  return [a[0][8], a[1][8], a[2][8], a[3][8], a[4][8], a[5][8], a[6][8], a[7][8], 1];
}

/**
 * Crops and straightens the page inside `corners` (image pixels) into a flat rectangle,
 * sized to the page's true shape however slanted the photo (capped at `maxSide`).
 */
export async function warpToFile(uri: string, corners: DocumentCorners, maxSide = 2000): Promise<SavedImage> {
  const image = await loadImage(uri);
  const { topLeft, topRight, bottomRight, bottomLeft } = corners;

  // The page's true shape, not its slanted look in the photo (see utils/pageAspect.ts).
  const { width: outW, height: outH } = straightenedSize(topLeft, topRight, bottomRight, bottomLeft, image.width(), image.height(), maxSide);

  const matrix = homography(
    [topLeft, topRight, bottomRight, bottomLeft],
    [
      { x: 0, y: 0 },
      { x: outW, y: 0 },
      { x: outW, y: outH },
      { x: 0, y: outH },
    ],
  );

  const surface = makeSurface(outW, outH);
  const canvas = surface.getCanvas();
  canvas.concat(Skia.Matrix(matrix));
  const paint = Skia.Paint();
  paint.setShader(image.makeShaderOptions(TileMode.Clamp, TileMode.Clamp, FilterMode.Linear, MipmapMode.Linear));
  canvas.drawRect(Skia.XYWHRect(0, 0, image.width(), image.height()), paint);
  surface.flush();
  return saveJpeg(surface.makeImageSnapshot(), 95, 'page');
}

// ---------------------------------------------------------------------------
// Scan filters: see utils/scanFilter.ts.
// ---------------------------------------------------------------------------

export type { LightAdjust };
export { NO_ADJUST };

const adjustKey = (a: LightAdjust) => `${a.brightness.toFixed(2)}:${a.contrast.toFixed(2)}`;

/**
 * Prepares one page for previewing filters: decodes it once at `maxSide` and returns a
 * renderer that writes each filter (with optional lighting) to a JPEG, cached per setting.
 * Pass `stats` from a larger preview of the same page so thumbnails match it.
 */
export async function createFilterPreview(uri: string, maxSide: number, quality = 85, stats?: PageStats) {
  const page = preparePage(scaled(await loadImage(uri), maxSide), stats);
  const cache = new Map<string, string>();
  return {
    width: page.base.width(),
    height: page.base.height(),
    stats: page.stats,
    render(filter: EnhanceFilter, adjust: LightAdjust = NO_ADJUST): string {
      const key = `${filter}|${adjustKey(adjust)}`;
      let out = cache.get(key);
      if (!out) {
        out = saveJpeg(renderFilter(page, filter, adjust), quality, 'preview').uri;
        cache.set(key, out);
      }
      return out;
    },
  };
}

/** Applies a scan filter (and manual lighting) to a page at full output size and saves it. */
export async function applyFilterToFile(
  uri: string,
  filter: EnhanceFilter,
  maxSide: number,
  quality = 90,
  adjust: LightAdjust = NO_ADJUST,
  /** Measurements already taken for this page (e.g. by its preview): skips the slow analysis. */
  stats?: PageStats,
): Promise<SavedImage> {
  const base = scaled(await loadImage(uri), maxSide);
  if (filter === 'original' && isNeutral(adjust)) return saveJpeg(base, quality, 'page');
  return saveJpeg(renderFilter(preparePage(base, stats), filter, adjust), quality, 'page');
}

// ---------------------------------------------------------------------------
// Photo restore: old, faded or yellowed photos.
// ---------------------------------------------------------------------------

const RESTORE_SKSL = `
uniform shader image;
uniform float3 lo;
uniform float3 hi;

half3 levels(half3 c) { return clamp((c - half3(lo)) / max(half3(hi) - half3(lo), half3(0.05)), 0.0, 1.0); }

half4 main(float2 p) {
  half3 c = levels(image.eval(p).rgb);
  // Unsharp mask from the four neighbours.
  half3 blur = (levels(image.eval(p + float2(1.5, 0)).rgb) + levels(image.eval(p - float2(1.5, 0)).rgb) +
                levels(image.eval(p + float2(0, 1.5)).rgb) + levels(image.eval(p - float2(0, 1.5)).rgb)) * 0.25;
  c = clamp(c + (c - blur) * 0.6, 0.0, 1.0);
  half l = dot(c, half3(0.299, 0.587, 0.114));
  c = clamp(half3(l) + (c - half3(l)) * 1.18, 0.0, 1.0);
  return half4(pow(c, half3(0.95)), 1.0);
}
`;

/** Value at fraction q (0..1) of a 256-bin histogram. */
function percentile(hist: Uint32Array, total: number, q: number) {
  let sum = 0;
  for (let i = 0; i < 256; i++) {
    sum += hist[i];
    if (sum >= total * q) return i / 255;
  }
  return 1;
}

/**
 * Restores an old or faded photo: stretches each colour channel to full range (removes
 * yellowing and fading), boosts colour a little and sharpens. Runs on the device.
 */
export async function restorePhotoToFile(uri: string, maxSide = 2400): Promise<SavedImage> {
  const base = scaled(await loadImage(uri), maxSide);
  const small = scaled(base, 256);
  const px = small.readPixels(0, 0, {
    width: small.width(),
    height: small.height(),
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  if (!px) throw new Error('Could not read this photo.');
  const data = px instanceof Uint8Array ? px : new Uint8Array(px.buffer);
  const hists = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  for (let i = 0; i < data.length; i += 4) {
    hists[0][data[i]]++;
    hists[1][data[i + 1]]++;
    hists[2][data[i + 2]]++;
  }
  const total = data.length / 4;
  const lo = hists.map((h) => percentile(h, total, 0.01));
  const hi = hists.map((h) => percentile(h, total, 0.99));

  const effect = Skia.RuntimeEffect.Make(RESTORE_SKSL);
  if (!effect) throw new Error('Could not compile the restore filter.');
  const w = base.width();
  const h = base.height();
  const paint = Skia.Paint();
  paint.setShader(
    effect.makeShaderWithChildren(
      [...lo, ...hi],
      [base.makeShaderOptions(TileMode.Clamp, TileMode.Clamp, FilterMode.Linear, MipmapMode.None)],
    ),
  );
  const surface = makeSurface(w, h);
  surface.getCanvas().drawRect(Skia.XYWHRect(0, 0, w, h), paint);
  surface.flush();
  return saveJpeg(surface.makeImageSnapshot(), 92, 'restored');
}
