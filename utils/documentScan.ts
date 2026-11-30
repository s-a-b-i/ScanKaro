import { ImageManipulator } from 'expo-image-manipulator';
import { Image } from 'react-native';

import { DocumentCorners } from './documentFrame';
import { detectPageCornersFromImage } from './opencvDocumentScan';
import { detectPageQuad } from './pageDetector';
import { detectPaper } from './paperDetection';
import { readSmallPixels, warpToFile } from './skiaImage';

/** Long side of the copy used for page detection. Page outlines are big shapes. */
const DETECT_MAX_SIDE = 320;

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
export async function detectDocumentFromUri(uri: string): Promise<DocumentDetectionResult | null> {
  try {
    const image = await readSmallPixels(uri, DETECT_MAX_SIDE);
    // Same detector as the live camera outline (utils/pageDetector.ts), so the crop frame
    // starts where the outline was. The older colour / edge detectors are the fallback.
    const gray = new Uint8Array(image.width * image.height);
    for (let i = 0; i < gray.length; i++) {
      gray[i] = (0.299 * image.data[i * 4] + 0.587 * image.data[i * 4 + 1] + 0.114 * image.data[i * 4 + 2]) | 0;
    }
    const found = detectPageQuad(gray, image.width, image.height);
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
