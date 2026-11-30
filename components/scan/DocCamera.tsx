/**
 * Camera for page scanning (VisionCamera 5). Shows the live preview and, while
 * `detect` is on, finds the page in every camera frame on the camera's own thread
 * (utils/pageDetector.ts) and reports its corners (normalized to the upright frame).
 * `capture()` takes a full-resolution photo with the chosen flash setting.
 *
 * QR scanning keeps using expo-camera (its barcode reader); this camera is for pages,
 * cards, books, boards and ID photos.
 */
import { forwardRef, useCallback, useImperativeHandle, useRef } from 'react';
import { StyleSheet } from 'react-native';
import {
  Camera,
  CommonResolutions,
  type Frame,
  useFrameOutput,
  usePhotoOutput,
} from 'react-native-vision-camera';
import { scheduleOnRN } from 'react-native-worklets';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { detectPageQuad, lumaToGray } from '../../utils/pageDetector';

export type FlashSetting = 'off' | 'auto' | 'on' | 'torch';

/** A page found in a frame: corners (TL, TR, BR, BL) normalized 0..1 in the upright frame. */
export type LiveQuad = { points: { x: number; y: number }[]; score: number; frameW: number; frameH: number };

export type DocCameraHandle = {
  /** Takes a photo; resolves to a file URI and its pixel size. */
  capture: () => Promise<{ uri: string; width: number; height: number }>;
};

type Props = {
  active: boolean;
  facing: 'front' | 'back';
  flash: FlashSetting;
  /** Run live page detection (off for ID photos, intros, frozen shots). */
  detect: boolean;
  onQuad?: (quad: LiveQuad | null) => void;
  onReady?: () => void;
};

/** Long side of the image the detector works on: small enough for ~10 detections a second. */
const DETECT_SIDE = 200;

export const DocCamera = forwardRef<DocCameraHandle, Props>(function DocCamera(
  { active, facing, flash, detect, onQuad, onReady },
  ref,
) {
  const photoOutput = usePhotoOutput({ targetResolution: CommonResolutions.UHD_4_3, quality: 0.92, qualityPrioritization: 'balanced' });

  const onQuadRef = useRef(onQuad);
  onQuadRef.current = onQuad;
  const report = useCallback((quad: LiveQuad | null) => onQuadRef.current?.(quad), []);

  const onFrame = useCallback(
    (frame: Frame) => {
      'worklet';
      try {
        if (!detect) return;
        const planes = frame.getPlanes();
        if (planes.length === 0) return;
        const yPlane = planes[0];
        const y = new Uint8Array(yPlane.getPixelBuffer());
        const { gray, w, h } = lumaToGray(y, yPlane.width, yPlane.height, yPlane.bytesPerRow, DETECT_SIDE, 0);
        const found = detectPageQuad(gray, w, h);
        scheduleOnRN(report, found ? { points: found.points, score: found.score, frameW: w, frameH: h } : null);
      } catch {
        // A frame that can't be read is skipped; the next one is tried.
      } finally {
        frame.dispose();
      }
    },
    [detect, report],
  );

  const frameOutput = useFrameOutput({
    // 4:3 like the photo, so the outline and the photo cover the same view.
    targetResolution: { width: 480, height: 640 },
    pixelFormat: 'yuv',
    // Frames arrive upright (portrait), so corners map straight onto the preview.
    enablePhysicalBufferRotation: true,
    dropFramesWhileBusy: true,
    onFrame,
    onFrameDropped: () => {},
  });

  useImperativeHandle(
    ref,
    () => ({
      async capture() {
        const file = await photoOutput.capturePhotoToFile(
          { flashMode: flash === 'torch' ? 'off' : flash, enableShutterSound: true },
          {},
        );
        const path = file.filePath.startsWith('file://') ? file.filePath : `file://${file.filePath}`;
        // Write the photo upright (the camera may only tag its rotation), so every later
        // step (page finding, crop, ID photo) sees the same pixels and size.
        const ref = await ImageManipulator.manipulate(path).renderAsync();
        const saved = await ref.saveAsync({ compress: 0.95, format: SaveFormat.JPEG });
        ref.release?.();
        return { uri: saved.uri, width: saved.width, height: saved.height };
      },
    }),
    [flash, photoOutput],
  );

  return (
    <Camera
      style={StyleSheet.absoluteFill}
      isActive={active}
      device={facing}
      outputs={[photoOutput, frameOutput]}
      torchMode={flash === 'torch' && facing === 'back' ? 'on' : 'off'}
      enableNativeTapToFocusGesture
      enableNativeZoomGesture
      resizeMode="cover"
      onPreviewStarted={onReady}
    />
  );
});
