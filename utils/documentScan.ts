import { ImageManipulator } from 'expo-image-manipulator';
import { Image } from 'react-native';

import * as nativePageDetector from '../modules/page-detector';
import { DocumentCorners } from './documentFrame';
import { detectPageCornersFromImage } from './opencvDocumentScan';
import { detectPageQuad, type DetectProfile } from './pageDetector';
import { loadPageModels, pageDetector as photoDetector } from './pageModels';
import { detectPaper } from './paperDetection';
import { readSmallPixels, warpToFile } from './skiaImage';

/** Long side of the copy used for page detection. Page outlines are big shapes. */
const DETECT_MAX_SIDE = 320;

/**
 * The live camera's C++ finder (modules/live-page-detector) is also used on photos, with its
 * two corner models and the thorough edge search: the page is found on a small copy, then its
 * corners are pinned on a large one, so the crop follows the paper's edge to a pixel.
 * Long side of that large copy:
 */
const PHOTO_FINE_SIDE = 1280;
const PROFILE_CODE: Record<DetectProfile, number> = { page: 0, card: 1, receipt: 2, board: 3, book: 4 };

export type PhotoDetectOptions = {
  /** What is being scanned (card, receipt…): sets the shapes and sizes accepted. */
  profile?: DetectProfile;
  /**
   * Page seen live at the shutter: TL, TR, BR, BL, normalized 0..1 over the photo. Used as
   * the starting point, so the photo gives the same page the outline showed.
   */
  live?: { x: number; y: number }[] | null;
};

/** Page in a photo with the C++ finder: corners normalized 0..1, or null (none / unavailable). */
async function detectWithLiveDetector(uri: string, opts: PhotoDetectOptions): Promise<DocumentCorners | null> {
  if (!photoDetector) return null;
  // The corner models, if not loaded yet (the camera normally has them ready).
  await loadPageModels();
  const image = await readSmallPixels(uri, PHOTO_FINE_SIDE);
  const { width, height, data } = image;
  const prev = opts.live && opts.live.length === 4 ? opts.live.flatMap((p) => [p.x, p.y]) : [];
  // The finder copies the pixels natively, so a view onto a larger buffer is passed as a copy.
  const rgba = data.byteOffset === 0 && data.byteLength === data.buffer.byteLength ? data.buffer : data.slice().buffer;
  const r = await photoDetector.detectPhoto(rgba as ArrayBuffer, width, height, width * 4, PROFILE_CODE[opts.profile ?? 'page'], prev);
  if (r.length < 10) return null;
  return {
    topLeft: { x: r[2], y: r[3] },
    topRight: { x: r[4], y: r[5] },
    bottomRight: { x: r[6], y: r[7] },
    bottomLeft: { x: r[8], y: r[9] },
  };
}

/**
 * Live outline (normalized over the camera frame) -> normalized over the photo. Both fill the
 * same screen ("cover"), so map through it: the frame and the photo can differ in shape.
 */
export function liveToPhoto(
  points: { x: number; y: number }[],
  frame: { w: number; h: number },
  photo: { width: number; height: number },
  screen: { W: number; H: number },
): { x: number; y: number }[] {
  const { W, H } = screen;
  const fs = Math.max(W / frame.w, H / frame.h);
  const ps = Math.max(W / photo.width, H / photo.height);
  return points.map((p) => {
    const sx = p.x * frame.w * fs + (W - frame.w * fs) / 2;
    const sy = p.y * frame.h * fs + (H - frame.h * fs) / 2;
    return {
      x: Math.min(1, Math.max(0, (sx - (W - photo.width * ps) / 2) / ps / photo.width)),
      y: Math.min(1, Math.max(0, (sy - (H - photo.height * ps) / 2) / ps / photo.height)),
    };
  });
}

export type DocumentDetectionResult = {
  corners: DocumentCorners;
  imageWidth: number;
  imageHeight: number;
};

/** Image dimensions, read natively (no JS decode of the whole file). */
const sizeCache = new Map<string, { width: number; height: number }>();

/**
 * The image's real pixel size. Not Image.getSize: on Android it reports the size of the
 * downsampled preview for large photos (e.g. 1125 x 1500 for a 2250 x 3000 file), which put
 * crop corners in the wrong place and cropped the wrong area. Cached per file.
 */
export async function getImageSizeFromUri(uri: string): Promise<{ width: number; height: number }> {
  const hit = sizeCache.get(uri);
  if (hit) return hit;
  let size: { width: number; height: number };
  try {
    const ref = await ImageManipulator.manipulate(uri).renderAsync();
    size = { width: ref.width, height: ref.height };
    ref.release?.();
  } catch {
    size = await new Promise((resolve, reject) => {
      Image.getSize(uri, (width, height) => resolve({ width, height }), reject);
    });
  }
  if (sizeCache.size > 200) sizeCache.clear();
  sizeCache.set(uri, size);
  return size;
}

/**
 * Finds the page in a photo. Corners are in the pixels of the small detection copy,
 * whose size is returned as imageWidth / imageHeight (scale them to your image).
 */
export async function detectDocumentFromUri(uri: string, opts: PhotoDetectOptions = {}): Promise<DocumentDetectionResult | null> {
  try {
    // Best: the live camera's detector, seeded with the outline seen at the shutter.
    try {
      const corners = await detectWithLiveDetector(uri, opts);
      if (corners) return { corners, imageWidth: 1, imageHeight: 1 };
    } catch {
      // Could not read the photo this way: the detectors below try it.
    }
    if (opts.live && opts.live.length === 4 && photoDetector) {
      // The detector found nothing on the photo but the page was outlined live: use that.
      const [tl, tr, br, bl] = opts.live;
      return { corners: { topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl }, imageWidth: 1, imageHeight: 1 };
    }
    // Same detector as the live camera outline, so the crop frame starts where the outline
    // was. Native (Kotlin) when the build has it: corners come back normalized (0..1).
    let nativeLooked = false;
    if (nativePageDetector.isAvailable) {
      try {
        const quad = await nativePageDetector.detectInFile(uri, DETECT_MAX_SIDE);
        nativeLooked = true;
        if (quad) {
          const [tl, tr, br, bl] = quad.points;
          return { corners: { topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl }, imageWidth: 1, imageHeight: 1 };
        }
      } catch {
        // The file could not be read natively: the JS detector below tries it.
      }
    }
    const image = await readSmallPixels(uri, DETECT_MAX_SIDE);
    // JS copy of the same detector; the older colour / edge detectors are the fallback.
    const gray = new Uint8Array(image.width * image.height);
    for (let i = 0; i < gray.length; i++) {
      gray[i] = (0.299 * image.data[i * 4] + 0.587 * image.data[i * 4 + 1] + 0.114 * image.data[i * 4 + 2]) | 0;
    }
    // The native detector already looked (same algorithm): don't run it a second time.
    const found = nativeLooked ? null : detectPageQuad(gray, image.width, image.height, opts.profile);
    const px = (p: { x: number; y: number }) => ({ x: p.x * image.width, y: p.y * image.height });
    const corners: DocumentCorners | null = found
      ? { topLeft: px(found.points[0]), topRight: px(found.points[1]), bottomRight: px(found.points[2]), bottomLeft: px(found.points[3]) }
      : (detectPaper(image) ?? detectPageCornersFromImage(image));
    if (!corners) return null;

    return {
      corners,
      imageWidth: image.width,
      imageHeight: image.height,
    };
  } catch {
    return null;
  }
}

/** Crops and straightens the page inside `corners` (pixels of `uri`). Runs natively. */
export async function cropDocumentFromUri(uri: string, corners: DocumentCorners): Promise<string> {
  const saved = await warpToFile(uri, corners);
  return saved.uri;
}
