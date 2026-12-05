/**
 * A saved signature made from a photo of one signed on paper: the ink is lifted off the paper
 * (utils/signatureInk.ts) and stored as a transparent PNG, like a drawn signature.
 */
import { AlphaType, ColorType, ImageFormat, Skia } from '@shopify/react-native-skia';
import { Buffer } from 'buffer';

import { saveSignature, SavedSignature } from '../services/signatures';
import { extractSignature } from './signatureInk';
import { readSmallPixels } from './skiaImage';

/** The signature in this photo, saved; null when no clear ink was found. */
export async function signatureFromPhoto(uri: string): Promise<SavedSignature | null> {
  const photo = await readSmallPixels(uri, 1400);
  const ink = extractSignature(photo);
  if (!ink) return null;
  const image = Skia.Image.MakeImage(
    { width: ink.width, height: ink.height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul },
    Skia.Data.fromBytes(ink.data),
    ink.width * 4,
  );
  if (!image) return null;
  const png = new Uint8Array(Buffer.from(image.encodeToBase64(ImageFormat.PNG, 100), 'base64'));
  return saveSignature(png);
}
