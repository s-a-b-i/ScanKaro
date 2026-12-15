/**
 * Live preview for tools that draw on an image (watermark, text): a small copy of the image
 * drawn in Skia, with the same drawing routine the saved file uses, in the saved file's
 * coordinates. So what you see is what you get, just smaller.
 */
import { Canvas, FilterMode, MipmapMode, Picture, Skia, SkCanvas, SkImage, createPicture } from '@shopify/react-native-skia';
import { ReactNode, useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import { Spinner as ActivityIndicator } from '../../Loaders';

import { fitIn, useBoxSize } from './common';
import { previewImage } from '../../../utils/imageTools';

export type Preview = { image: SkImage; width: number; height: number; scaledDown: boolean };

export function usePreview(uri: string | undefined) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setPreview(null);
    setError(null);
    if (!uri) return;
    previewImage(uri)
      .then((p) => alive && setPreview(p))
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Could not read this image.'));
    return () => {
      alive = false;
    };
  }, [uri]);
  return { preview, error };
}

/**
 * Draws `preview` fitted to the box, then `draw` in full-image coordinates. `children` render
 * over the canvas (e.g. a gesture layer), and get the shown size.
 */
export function OverlayPreview({
  preview,
  error,
  draw,
  className = 'h-80',
  children,
}: {
  preview: Preview | null;
  error?: string | null;
  draw: (canvas: SkCanvas, w: number, h: number) => void;
  className?: string;
  children?: (shown: { width: number; height: number }) => ReactNode;
}) {
  const { size: box, onLayout } = useBoxSize();
  const shown = box && preview ? fitIn(box, preview.width / preview.height) : null;
  const picture = useMemo(() => {
    if (!shown || !preview) return null;
    return createPicture(
      (canvas) => {
        const s = shown.width / preview.width;
        canvas.scale(s, s);
        canvas.drawImageRectOptions(
          preview.image,
          Skia.XYWHRect(0, 0, preview.image.width(), preview.image.height()),
          Skia.XYWHRect(0, 0, preview.width, preview.height),
          FilterMode.Linear,
          MipmapMode.Linear,
          null,
        );
        draw(canvas, preview.width, preview.height);
      },
      { width: shown.width, height: shown.height },
    );
  }, [shown?.width, shown?.height, preview, draw]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View onLayout={onLayout} className={`items-center justify-center overflow-hidden rounded-2xl bg-surface-container ${className}`}>
      {error ? (
        <Text className="px-6 text-center font-inter text-[14px] text-on-surface-variant">{error}</Text>
      ) : shown && picture ? (
        <View style={{ width: shown.width, height: shown.height }}>
          <Canvas style={{ width: shown.width, height: shown.height }}>
            <Picture picture={picture} />
          </Canvas>
          {children ? <View style={{ position: 'absolute', left: 0, top: 0, width: shown.width, height: shown.height }}>{children(shown)}</View> : null}
        </View>
      ) : (
        <ActivityIndicator color="#8e8e93" />
      )}
    </View>
  );
}
