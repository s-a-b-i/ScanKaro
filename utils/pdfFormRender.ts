/**
 * Draws a form field's text as a PNG with Skia's paragraph engine, which shapes and orders Urdu, Arabic,
 * Hindi and other scripts correctly (pdf-lib cannot). Used as the field's appearance in the saved PDF.
 */
import { ImageFormat, Skia, TextAlign, TextDirection } from '@shopify/react-native-skia';

import type { FieldRenderer } from './pdfForm';
import { isRtlText } from './pdfForm';
import { makeSurface } from './scanFilter';

/** Pixels per PDF point: sharp enough to print. */
const SCALE = 4;
// Android's own Arabic-script fonts first, then the system fallback chain.
const FAMILIES = ['Noto Naskh Arabic', 'Noto Sans Arabic', 'sans-serif'];

function layout(text: string, fontSizePt: number, widthPx: number, align: 0 | 1 | 2, rtl: boolean, multiline: boolean) {
  const textAlign = align === 1 ? TextAlign.Center : align === 2 ? TextAlign.Right : rtl ? TextAlign.Right : TextAlign.Left;
  const builder = Skia.ParagraphBuilder.Make({
    textAlign,
    textDirection: rtl ? TextDirection.RTL : TextDirection.LTR,
    maxLines: multiline ? undefined : 1,
  });
  builder.pushStyle({ color: Skia.Color('#000000'), fontSize: fontSizePt * SCALE, fontFamilies: FAMILIES });
  builder.addText(text);
  const p = builder.build();
  p.layout(widthPx);
  return p;
}

export const renderFieldPng: FieldRenderer = (text, widthPt, heightPt, { align, multiline, fontSize }) => {
  const W = Math.max(4, Math.ceil(widthPt * SCALE));
  const H = Math.max(4, Math.ceil(heightPt * SCALE));
  const pad = 2 * SCALE;
  const innerW = Math.max(1, W - 2 * pad);
  const innerH = Math.max(1, H - 2 * pad);
  const rtl = isRtlText(text);

  // Like Acrobat's "auto" size: start from what fits the height and shrink until the text fits.
  let size = fontSize > 0 ? fontSize : Math.min(12, heightPt * (multiline ? 0.62 : 0.66));
  let p = layout(text, size, innerW, align, rtl, multiline);
  for (let i = 0; i < 40 && size > 4; i++) {
    const tooWide = !multiline && p.getMaxIntrinsicWidth() > innerW;
    const tooTall = p.getHeight() > innerH + SCALE;
    if (!tooWide && !tooTall) break;
    size -= 0.5;
    p = layout(text, size, innerW, align, rtl, multiline);
  }

  const surface = makeSurface(W, H);
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('transparent'));
  p.paint(canvas, pad, Math.max(0, (H - p.getHeight()) / 2));
  surface.flush();
  return surface.makeImageSnapshot().encodeToBytes(ImageFormat.PNG, 100);
};
