/**
 * Native page finder (Android): the same algorithm as utils/pageDetector.ts, run in Kotlin.
 * Missing on iOS, on web and in builds made before this module was added: `isAvailable` is
 * false there and callers use the JS detector.
 */
import { requireOptionalNativeModule } from 'expo';

import type { PageQuad } from '../../utils/pageDetector';

type NativeResult = { points: number[]; score: number } | null;

type NativeModule = {
  detectPixels(pixels: Uint8Array, width: number, height: number, format: string, target: number): NativeResult;
  detectFile(uri: string, target: number): Promise<NativeResult>;
};

const native = requireOptionalNativeModule<NativeModule>('PageDetector');

export const isAvailable = native != null;

function toQuad(r: NativeResult): PageQuad | null {
  if (!r || r.points.length !== 8) return null;
  const points = [0, 1, 2, 3].map((i) => ({ x: r.points[i * 2], y: r.points[i * 2 + 1] }));
  return { points, score: r.score };
}

/** Page in packed 8-bit pixels (RGBA, BGRA, ARGB, RGB…), shrunk to about `target` px first. */
export function detectInPixels(pixels: Uint8Array, width: number, height: number, format: string, target: number): PageQuad | null {
  if (!native) return null;
  return toQuad(native.detectPixels(pixels, width, height, format, target));
}

/** Page in a photo file; corners normalized (0..1) to the photo. */
export async function detectInFile(uri: string, target: number): Promise<PageQuad | null> {
  if (!native) return null;
  return toQuad(await native.detectFile(uri, target));
}
