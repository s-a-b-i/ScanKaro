/**
 * Image tools: convert, compress, optimise, resize, rotate, crop, enhance, background removal,
 * watermark, text and colour picking.
 *
 * Plain re-encodes, resizes, rotations and crops run natively (expo-image-manipulator) at the
 * image's full size. Anything that draws (white background behind transparency, cut-outs,
 * watermarks, text) runs in Skia on the original pixels, capped at WORK_SIDE on the long side
 * so a phone with little memory does not run out.
 */
import { AlphaType, BlendMode, ColorType, FilterMode, ImageFormat, matchFont, MipmapMode, Skia, SkCanvas, SkImage } from '@shopify/react-native-skia';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import type { ResultFile } from '../components/tools/ToolKit';
import * as People from '../modules/person-segmentation';
import type { EnhanceFilter } from './enhance';
import { scaled } from './scanFilter';
import { applyFilterToFile, loadImage, makeSurface, restorePhotoToFile, saveJpeg } from './skiaImage';
import { cacheFile, extOf, mimeOf, sizeOf } from './toolFiles';

/** Longest side Skia works at (a 4096 px RGBA image is 64 MB). */
export const WORK_SIDE = 4096;

export type InImage = { uri: string; name: string; mimeType: string; size: number; width?: number; height?: number };
export type OutFormat = 'jpeg' | 'png' | 'webp';
/** A tool's output, plus a short note when something about it is worth saying. */
export type ImageResult = ResultFile & { size: number; note?: string };

export const FORMAT_EXT: Record<OutFormat, string> = { jpeg: 'jpg', png: 'png', webp: 'webp' };
export const FORMAT_LABEL: Record<OutFormat, string> = { jpeg: 'JPG', png: 'PNG', webp: 'WebP' };
const FORMAT_MIME: Record<OutFormat, string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const SAVE_FORMAT: Record<OutFormat, SaveFormat> = { jpeg: SaveFormat.JPEG, png: SaveFormat.PNG, webp: SaveFormat.WEBP };
const SKIA_FORMAT: Record<OutFormat, ImageFormat> = { jpeg: ImageFormat.JPEG, png: ImageFormat.PNG, webp: ImageFormat.WEBP };

// ---------------------------------------------------------------------------
// Picking
// ---------------------------------------------------------------------------

function mimeFor(name: string, given?: string | null): string {
  if (given && given.startsWith('image/')) return given === 'image/jpg' ? 'image/jpeg' : given;
  const m = mimeOf(name);
  return m.startsWith('image/') ? m : 'image/jpeg';
}

function nameFromUri(uri: string, mime: string): string {
  const last = decodeURIComponent(uri.split('?')[0].split('/').pop() ?? '') || 'image';
  if (extOf(last)) return last;
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  return `${last}.${ext}`;
}

/** Photos from the gallery (Android's photo picker; no permission needed). */
export async function pickGalleryImages(multiple: boolean): Promise<InImage[]> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: multiple,
    selectionLimit: multiple ? 50 : 1,
    orderedSelection: true,
    quality: 1,
    exif: false,
  });
  if (res.canceled) return [];
  return res.assets.map((a) => {
    const mimeType = mimeFor(a.fileName ?? a.uri, a.mimeType);
    const name = a.fileName || nameFromUri(a.uri, mimeType);
    return { uri: a.uri, name, mimeType, size: a.fileSize ?? sizeOf(a.uri), width: a.width, height: a.height };
  });
}

/** Image files from the phone's storage (shows formats the gallery hides, e.g. WebP or PNG downloads). */
export async function pickImageFiles(multiple: boolean, types: string[] = ['image/*']): Promise<InImage[]> {
  const res = await DocumentPicker.getDocumentAsync({ type: types, multiple, copyToCacheDirectory: true });
  if (res.canceled) return [];
  return res.assets.map((a) => {
    const mimeType = mimeFor(a.name, a.mimeType);
    return { uri: a.uri, name: a.name || nameFromUri(a.uri, mimeType), mimeType, size: a.size ?? sizeOf(a.uri) };
  });
}

export const isPng = (img: InImage) => img.mimeType === 'image/png';
export const isJpeg = (img: InImage) => img.mimeType === 'image/jpeg';
export const isWebp = (img: InImage) => img.mimeType === 'image/webp';

/** The format to write when a tool keeps the input's format (HEIC, BMP, GIF and the rest become JPG). */
export function sameFormat(img: InImage): OutFormat {
  return isPng(img) ? 'png' : isWebp(img) ? 'webp' : 'jpeg';
}

// ---------------------------------------------------------------------------
// Names and files
// ---------------------------------------------------------------------------

export function stem(name: string): string {
  const ext = extOf(name);
  return ext ? name.slice(0, -(ext.length + 1)) : name;
}

/** "<original> (label).ext" */
export function outputName(name: string, label: string, fmt: OutFormat): string {
  return `${stem(name)} (${label}).${FORMAT_EXT[fmt]}`;
}

/** Moves a file some library wrote into a named cache file of ours. */
function adopt(tmpUri: string, name: string, fmt: OutFormat, note?: string): ImageResult {
  const target = cacheFile(stem(name), FORMAT_EXT[fmt]);
  new File(tmpUri).move(target);
  return { uri: target.uri, name, mimeType: FORMAT_MIME[fmt], size: sizeOf(target.uri), note };
}

function writeBytes(bytes: Uint8Array, name: string, fmt: OutFormat, note?: string): ImageResult {
  const target = cacheFile(stem(name), FORMAT_EXT[fmt]);
  target.create();
  target.write(bytes);
  return { uri: target.uri, name, mimeType: FORMAT_MIME[fmt], size: sizeOf(target.uri), note };
}

/** Skia's encoder takes 0..100; WebP at 100 is lossless and huge, so cap it just below. */
function encode(image: SkImage, fmt: OutFormat, quality: number): Uint8Array {
  const q = Math.round(Math.max(0.05, Math.min(1, quality)) * 100);
  const bytes = image.encodeToBytes(SKIA_FORMAT[fmt], fmt === 'webp' ? Math.min(q, 99) : q);
  if (!bytes || !bytes.length) throw new Error(`Could not write a ${FORMAT_LABEL[fmt]} file.`);
  return bytes;
}

// ---------------------------------------------------------------------------
// Decoding
// ---------------------------------------------------------------------------

/** Width and height as the phone shows the image (EXIF rotation applied). */
export async function imageSize(uri: string): Promise<{ width: number; height: number }> {
  const ref = await ImageManipulator.manipulate(uri).renderAsync();
  return { width: ref.width, height: ref.height };
}

/**
 * The image in Skia, no larger than `maxSide`. Formats Skia cannot read (HEIC on most phones)
 * are decoded natively first.
 */
export async function loadSkia(uri: string, maxSide = WORK_SIDE): Promise<{ image: SkImage; scaledDown: boolean; width: number; height: number }> {
  let image: SkImage | null = null;
  try {
    image = await loadImage(uri);
  } catch {
    image = null;
  }
  if (!image) {
    const ref = await ImageManipulator.manipulate(uri).renderAsync();
    const s = Math.min(1, maxSide / Math.max(ref.width, ref.height));
    const ctx = ImageManipulator.manipulate(uri);
    if (s < 1) ctx.resize({ width: Math.round(ref.width * s), height: Math.round(ref.height * s) });
    const png = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.PNG });
    image = await loadImage(png.uri);
    return { image, scaledDown: s < 1, width: ref.width, height: ref.height };
  }
  const width = image.width();
  const height = image.height();
  return { image: scaled(image, maxSide), scaledDown: Math.max(width, height) > maxSide, width, height };
}

/** A file Skia can read: the original, or a native re-encode for HEIC and friends. */
async function skiaReadable(uri: string): Promise<string> {
  try {
    const data = await Skia.Data.fromURI(uri);
    if (Skia.Image.MakeImageFromEncoded(data)) return uri;
  } catch {
    // Decode natively below.
  }
  const ref = await ImageManipulator.manipulate(uri).renderAsync();
  return (await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.97 })).uri;
}

function rgbaOf(image: SkImage): Uint8Array {
  const px = image.readPixels(0, 0, {
    width: image.width(),
    height: image.height(),
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  if (!px) throw new Error('Could not read image pixels.');
  return px instanceof Uint8Array ? px : new Uint8Array(px.buffer);
}

/** True when any part of the image is see-through. */
export function hasTransparency(image: SkImage): boolean {
  if (image.getImageInfo().alphaType === AlphaType.Opaque) return false;
  const data = rgbaOf(scaled(image, 512));
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
  return false;
}

const CAP_NOTE = `Large image: made at ${WORK_SIDE} px on the long side`;

/** Draws `image` on white (or `bg`) and encodes it: JPG of a transparent PNG must not turn black. */
function flatten(image: SkImage, bg = '#FFFFFF'): SkImage {
  const w = image.width();
  const h = image.height();
  const surface = makeSurface(w, h);
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color(bg));
  canvas.drawImage(image, 0, 0);
  surface.flush();
  return surface.makeImageSnapshot();
}

// ---------------------------------------------------------------------------
// Convert, compress, optimise, resize
// ---------------------------------------------------------------------------

/**
 * Re-encodes one image as `fmt`. `maxSide` caps the long side (never upscales). A JPG made
 * from an image that may hold transparency is drawn on white first.
 */
export async function encodeImage(img: InImage, fmt: OutFormat, quality: number, label: string, maxSide?: number | null): Promise<ImageResult> {
  const name = outputName(img.name, label, fmt);
  if (fmt === 'jpeg' && !isJpeg(img)) {
    const { image, scaledDown } = await loadSkia(img.uri, Math.min(maxSide ?? WORK_SIDE, WORK_SIDE));
    const capped = scaledDown && (!maxSide || maxSide > WORK_SIDE);
    return writeBytes(encode(flatten(image), 'jpeg', quality), name, 'jpeg', capped ? CAP_NOTE : undefined);
  }
  const ctx = ImageManipulator.manipulate(img.uri);
  if (maxSide) {
    const ref = await ImageManipulator.manipulate(img.uri).renderAsync();
    const s = maxSide / Math.max(ref.width, ref.height);
    if (s < 1) ctx.resize({ width: Math.max(1, Math.round(ref.width * s)), height: Math.max(1, Math.round(ref.height * s)) });
  }
  const saved = await (await ctx.renderAsync()).saveAsync({ format: SAVE_FORMAT[fmt], compress: quality });
  return adopt(saved.uri, name, fmt);
}

/**
 * Format a compressor writes: JPG stays JPG, WebP stays WebP; PNG (lossless, so "quality"
 * does nothing) becomes JPG, or WebP when it has transparency.
 */
export async function compressFormat(img: InImage): Promise<OutFormat> {
  if (isWebp(img)) return 'webp';
  if (isJpeg(img)) return 'jpeg';
  if (isPng(img) || img.mimeType === 'image/gif') {
    const { image } = await loadSkia(img.uri, 1024);
    return hasTransparency(image) ? 'webp' : 'jpeg';
  }
  return 'jpeg';
}

export async function compressImage(img: InImage, quality: number, maxSide: number | null): Promise<ImageResult> {
  const fmt = await compressFormat(img);
  return encodeImage(img, fmt, quality, 'compressed', maxSide);
}

export const OPTIMIZE = { maxSide: 2560, quality: 0.82 };

/**
 * One-tap optimiser: long side at most 2560 px, JPG at 82% (WebP at 82% when the image has
 * transparency). If that would not make the file smaller, the original is kept as it is.
 */
export async function optimizeImage(img: InImage): Promise<ImageResult> {
  const fmt = await compressFormat(img);
  const out = await encodeImage(img, fmt, OPTIMIZE.quality, 'optimized', OPTIMIZE.maxSide);
  if (img.size > 0 && out.size >= img.size) {
    try {
      new File(out.uri).delete();
    } catch {
      // A cache file; cleared on the next launch anyway.
    }
    const keepFmt = sameFormat(img);
    const ext = extOf(img.name) || FORMAT_EXT[keepFmt];
    const target = cacheFile(stem(img.name), ext);
    new File(img.uri).copy(target);
    return { uri: target.uri, name: img.name, mimeType: img.mimeType, size: sizeOf(target.uri), note: 'Already well optimised: kept as it was' };
  }
  return out;
}

/** Resizes to exactly `width` x `height` pixels, keeping the format. */
export async function resizeImage(img: InImage, width: number, height: number): Promise<ImageResult> {
  const fmt = sameFormat(img);
  if (fmt === 'jpeg' && !isJpeg(img)) {
    // Not a JPG and not PNG/WebP (e.g. HEIC/GIF): write JPG on white.
    const { image } = await loadSkia(img.uri);
    const surface = makeSurface(width, height);
    const canvas = surface.getCanvas();
    canvas.clear(Skia.Color('#FFFFFF'));
    canvas.drawImageRectOptions(image, Skia.XYWHRect(0, 0, image.width(), image.height()), Skia.XYWHRect(0, 0, width, height), FilterMode.Linear, MipmapMode.Linear, null);
    surface.flush();
    return writeBytes(encode(surface.makeImageSnapshot(), 'jpeg', 0.92), outputName(img.name, `${width}x${height}`, 'jpeg'), 'jpeg');
  }
  const ref = await ImageManipulator.manipulate(img.uri).resize({ width, height }).renderAsync();
  const saved = await ref.saveAsync({ format: SAVE_FORMAT[fmt], compress: 0.92 });
  return adopt(saved.uri, outputName(img.name, `${width}x${height}`, fmt), fmt);
}

/** Target size for a resize. `pct` wins when given; otherwise width/height (one may be 0 = keep aspect). */
export function resizeTarget(src: { width: number; height: number }, opts: { pct?: number | null; width?: number; height?: number }) {
  if (opts.pct) {
    const s = opts.pct / 100;
    return { width: Math.max(1, Math.round(src.width * s)), height: Math.max(1, Math.round(src.height * s)) };
  }
  let w = opts.width ?? 0;
  let h = opts.height ?? 0;
  if (w > 0 && h <= 0) h = Math.round((src.height * w) / src.width);
  if (h > 0 && w <= 0) w = Math.round((src.width * h) / src.height);
  if (w <= 0 || h <= 0) throw new Error('Enter a width or a height.');
  return { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) };
}

// ---------------------------------------------------------------------------
// Rotate / flip, crop
// ---------------------------------------------------------------------------

export type Turn = { rotation: 0 | 90 | 180 | 270; flipH: boolean; flipV: boolean };

/** Rotates (clockwise), then flips in the rotated frame. */
export async function transformImage(img: InImage, t: Turn): Promise<ImageResult> {
  const fmt = sameFormat(img);
  const ctx = ImageManipulator.manipulate(img.uri);
  if (t.rotation) ctx.rotate(t.rotation);
  if (t.flipH) ctx.flip('horizontal');
  if (t.flipV) ctx.flip('vertical');
  const saved = await (await ctx.renderAsync()).saveAsync({ format: SAVE_FORMAT[fmt], compress: 0.95 });
  const label = t.rotation ? `rotated ${t.rotation}°` : 'flipped';
  return adopt(saved.uri, outputName(img.name, label, fmt), fmt);
}

export type PixelRect = { x: number; y: number; width: number; height: number };

export async function cropImage(img: InImage, r: PixelRect): Promise<ImageResult> {
  const fmt = sameFormat(img);
  const ref = await ImageManipulator.manipulate(img.uri)
    .crop({ originX: Math.round(r.x), originY: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) })
    .renderAsync();
  const saved = await ref.saveAsync({ format: SAVE_FORMAT[fmt], compress: 0.95 });
  return adopt(saved.uri, outputName(img.name, 'cropped', fmt), fmt);
}

// ---------------------------------------------------------------------------
// Enhance (reuses the photo restore and scan filters)
// ---------------------------------------------------------------------------

export type EnhanceMode = 'photo' | Exclude<EnhanceFilter, 'original'>;

export const ENHANCE_MODES: { value: EnhanceMode; label: string }[] = [
  { value: 'photo', label: 'Auto photo' },
  { value: 'enhance', label: 'Document' },
  { value: 'magicColor', label: 'Magic colour' },
  { value: 'lighten', label: 'Lighten' },
  { value: 'noShadow', label: 'No shadow' },
  { value: 'gray', label: 'Gray' },
  { value: 'bw', label: 'B&W' },
];

export async function enhanceImage(img: InImage, mode: EnhanceMode): Promise<ImageResult & { width: number; height: number }> {
  const src = await skiaReadable(img.uri);
  const out = mode === 'photo' ? await restorePhotoToFile(src, WORK_SIDE) : await applyFilterToFile(src, mode, WORK_SIDE, 92);
  const res = adopt(out.uri, outputName(img.name, 'enhanced', 'jpeg'), 'jpeg');
  return { ...res, width: out.width, height: out.height };
}

// ---------------------------------------------------------------------------
// Background removal
// ---------------------------------------------------------------------------

export const bgRemovalAvailable = People.isAvailable;

export type CutOut = { image: SkImage; mask: SkImage; scaledDown: boolean };

/** Finds the subject (ML Kit) and returns the image with its mask (white, alpha = subject). */
export async function cutOutSubject(uri: string): Promise<CutOut> {
  const { image, scaledDown } = await loadSkia(uri);
  // The detector reads a plain JPEG without EXIF, so its mask lines up with our pixels.
  const work = saveJpeg(scaled(image, 2048), 95, 'cutout');
  const m = await People.segmentPerson(work.uri);
  const mask = await loadImage(m.uri);
  return { image, mask, scaledDown };
}

/** Draws the cut-out onto `canvas` at `w` x `h`: transparent (bg null) or on a colour. */
export function drawCutOut(canvas: SkCanvas, c: { image: SkImage; mask: SkImage }, w: number, h: number, bg: string | null) {
  const dst = Skia.XYWHRect(0, 0, w, h);
  if (bg) {
    const fill = Skia.Paint();
    fill.setColor(Skia.Color(bg));
    canvas.drawRect(dst, fill);
  }
  canvas.saveLayer(undefined, dst);
  canvas.drawImageRectOptions(c.image, Skia.XYWHRect(0, 0, c.image.width(), c.image.height()), dst, FilterMode.Linear, MipmapMode.Linear, null);
  const keep = Skia.Paint();
  keep.setBlendMode(BlendMode.DstIn);
  canvas.drawImageRectOptions(c.mask, Skia.XYWHRect(0, 0, c.mask.width(), c.mask.height()), dst, FilterMode.Linear, MipmapMode.Linear, keep);
  canvas.restore();
}

/** Small CPU copies of a cut-out, for drawing the live preview on screen. */
export function previewCutOut(c: CutOut, maxSide = 1080): { image: SkImage; mask: SkImage } {
  return { image: scaled(c.image, maxSide).makeNonTextureImage(), mask: scaled(c.mask, maxSide).makeNonTextureImage() };
}

/** Grey checkerboard (the usual sign for "transparent") over w x h. */
export function drawChecker(canvas: SkCanvas, w: number, h: number, cell: number) {
  const light = Skia.Paint();
  light.setColor(Skia.Color('#F4F4F4'));
  canvas.drawRect(Skia.XYWHRect(0, 0, w, h), light);
  const dark = Skia.Paint();
  dark.setColor(Skia.Color('#D6D6D6'));
  for (let y = 0, r = 0; y < h; y += cell, r++) for (let x = (r % 2) * cell; x < w; x += cell * 2) canvas.drawRect(Skia.XYWHRect(x, y, cell, cell), dark);
}

export function renderCutOut(c: CutOut, name: string, bg: string | null): ImageResult {
  const w = c.image.width();
  const h = c.image.height();
  const surface = makeSurface(w, h);
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('rgba(0,0,0,0)'));
  drawCutOut(canvas, c, w, h, bg);
  surface.flush();
  const snap = surface.makeImageSnapshot();
  const fmt: OutFormat = bg ? 'jpeg' : 'png';
  return writeBytes(encode(snap, fmt, 0.93), outputName(name, 'no background', fmt), fmt, c.scaledDown ? CAP_NOTE : undefined);
}

// ---------------------------------------------------------------------------
// Watermark and text (one drawing routine for the live preview and the saved image)
// ---------------------------------------------------------------------------

export type GridPos = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br';

export type WatermarkOpts = {
  text: string;
  /** Font size as a % of the image's short side. */
  sizePct: number;
  opacity: number;
  color: string;
  position: GridPos | 'tile';
};

function fontFor(size: number, bold: boolean) {
  return matchFont({ fontFamily: 'sans-serif', fontSize: size, fontWeight: bold ? '700' : '400' });
}

/** Draws the watermark on an image of `w` x `h` (in that image's coordinates). */
export function drawWatermark(canvas: SkCanvas, w: number, h: number, o: WatermarkOpts) {
  const text = o.text.trim();
  if (!text) return;
  const size = Math.max(6, (Math.min(w, h) * o.sizePct) / 100);
  const font = fontFor(size, true);
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setColor(Skia.Color(o.color));
  paint.setAlphaf(o.opacity);
  const tw = font.getTextWidth(text);
  const m = font.getMetrics();
  const ascent = -m.ascent;
  const textH = ascent + m.descent;

  if (o.position === 'tile') {
    const stepX = tw + size * 2.5;
    const stepY = size * 4;
    const reach = Math.hypot(w, h);
    canvas.save();
    canvas.rotate(-30, w / 2, h / 2);
    let row = 0;
    for (let y = h / 2 - reach / 2; y < h / 2 + reach / 2 + stepY; y += stepY, row++) {
      const shift = row % 2 ? stepX / 2 : 0;
      for (let x = w / 2 - reach / 2 - stepX + shift; x < w / 2 + reach / 2 + stepX; x += stepX) canvas.drawText(text, x, y, paint, font);
    }
    canvas.restore();
    return;
  }
  const margin = size * 0.9;
  const col = o.position[1];
  const row = o.position[0];
  const x = col === 'l' ? margin : col === 'r' ? w - margin - tw : (w - tw) / 2;
  const top = row === 't' ? margin : row === 'b' ? h - margin - textH : (h - textH) / 2;
  canvas.drawText(text, x, top + ascent, paint, font);
}

export type TextOpts = {
  text: string;
  /** Font size as a % of the image's short side. */
  sizePct: number;
  color: string;
  bold: boolean;
  /** Rounded background behind the text. */
  pill: boolean;
  /** Centre of the text block, as fractions of the image's width and height. */
  x: number;
  y: number;
};

/** Light text gets a dark pill, dark text a light one. */
function pillColor(color: string): string {
  const c = parseHex(color);
  const lum = c ? (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255 : 0;
  return lum > 0.55 ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.88)';
}

/** Box of the text block (image coordinates), for hit-testing and the drag frame. */
export function textBox(w: number, h: number, o: TextOpts) {
  const size = Math.max(6, (Math.min(w, h) * o.sizePct) / 100);
  const font = fontFor(size, o.bold);
  const lines = o.text.split('\n');
  const m = font.getMetrics();
  const lineH = (-m.ascent + m.descent) * 1.15;
  const tw = Math.max(1, ...lines.map((l) => font.getTextWidth(l)));
  const th = lineH * lines.length;
  const pad = o.pill ? size * 0.5 : 0;
  return { font, lines, size, lineH, ascent: -m.ascent, descent: m.descent, tw, th, pad, x: o.x * w - tw / 2, y: o.y * h - th / 2 };
}

export function drawTextBlock(canvas: SkCanvas, w: number, h: number, o: TextOpts) {
  if (!o.text.trim()) return;
  const b = textBox(w, h, o);
  if (o.pill) {
    const bg = Skia.Paint();
    bg.setAntiAlias(true);
    bg.setColor(Skia.Color(pillColor(o.color)));
    const rw = b.tw + b.pad * 2;
    const rh = b.th + b.pad * 1.2;
    const r = Math.min(rh / 2, b.size);
    canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(b.x - b.pad, b.y - b.pad * 0.6, rw, rh), r, r), bg);
  }
  const ink = Skia.Paint();
  ink.setAntiAlias(true);
  ink.setColor(Skia.Color(o.color));
  b.lines.forEach((line, i) => {
    const lw = b.font.getTextWidth(line);
    canvas.drawText(line, b.x + (b.tw - lw) / 2, b.y + i * b.lineH + (b.lineH - b.ascent - b.descent) / 2 + b.ascent, ink, b.font);
  });
}

/** Loads, draws on top at full size (capped at WORK_SIDE) and saves in the image's format. */
export async function renderOverlay(img: InImage, label: string, draw: (canvas: SkCanvas, w: number, h: number) => void, quality = 0.93): Promise<ImageResult> {
  const { image, scaledDown } = await loadSkia(img.uri);
  const w = image.width();
  const h = image.height();
  const surface = makeSurface(w, h);
  const canvas = surface.getCanvas();
  const fmt = sameFormat(img);
  canvas.clear(Skia.Color(fmt === 'jpeg' ? '#FFFFFF' : 'transparent'));
  canvas.drawImage(image, 0, 0);
  draw(canvas, w, h);
  surface.flush();
  return writeBytes(encode(surface.makeImageSnapshot(), fmt, quality), outputName(img.name, label, fmt), fmt, scaledDown ? CAP_NOTE : undefined);
}

/**
 * A small copy for live previews (a CPU image, so the on-screen canvas can draw it), and the
 * size the saved image will have (preview drawing uses those coordinates).
 */
export async function previewImage(uri: string, maxSide = 1080): Promise<{ image: SkImage; width: number; height: number; scaledDown: boolean }> {
  const { image, scaledDown } = await loadSkia(uri, WORK_SIDE);
  return { image: scaled(image, maxSide).makeNonTextureImage(), width: image.width(), height: image.height(), scaledDown };
}

/** A decoded, in-memory copy (fast single-pixel reads), no larger than `maxSide`. */
export async function rasterImage(uri: string, maxSide = 3000): Promise<{ image: SkImage; scaledDown: boolean }> {
  const { image, scaledDown } = await loadSkia(uri, maxSide);
  const surface = Skia.Surface.Make(image.width(), image.height());
  if (!surface) return { image: image.makeNonTextureImage(), scaledDown };
  surface.getCanvas().drawImage(image, 0, 0);
  surface.flush();
  return { image: surface.makeImageSnapshot(), scaledDown };
}

// ---------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------

export type Rgb = { r: number; g: number; b: number };

export function parseHex(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function toHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

export function toHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
  const R = r / 255;
  const G = g / 255;
  const B = b / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d > 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === R) h = ((G - B) / d) % 6;
    else if (max === G) h = (B - R) / d + 2;
    else h = (R - G) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h: Math.round(h) % 360, s: Math.round(s * 100), l: Math.round(l * 100) };
}

export const rgbText = (c: Rgb) => `rgb(${c.r}, ${c.g}, ${c.b})`;
export const hslText = (c: Rgb) => {
  const { h, s, l } = toHsl(c);
  return `hsl(${h}, ${s}%, ${l}%)`;
};

/** Colour of one pixel of `image` (unpremultiplied). */
export function pixelAt(image: SkImage, x: number, y: number): Rgb & { a: number } {
  const px = image.readPixels(Math.max(0, Math.min(image.width() - 1, Math.floor(x))), Math.max(0, Math.min(image.height() - 1, Math.floor(y))), {
    width: 1,
    height: 1,
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  if (!px) throw new Error('Could not read this pixel.');
  const d = px instanceof Uint8Array ? px : new Uint8Array(px.buffer);
  return { r: d[0], g: d[1], b: d[2], a: d[3] };
}
