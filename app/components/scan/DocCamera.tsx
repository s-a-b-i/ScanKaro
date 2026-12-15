/**
 * Camera for page scanning (VisionCamera 5). Shows the live preview and, while
 * `detect` is on, finds the page in every camera frame on the camera's own thread
 * (utils/pageDetector.ts) and reports its corners (normalized to the upright frame).
 * `capture()` takes a full-resolution photo with the chosen flash setting.
 *
 * Live detection needs Frame Processors, which need react-native-worklets 0.6 or newer
 * (`scheduleOnRuntime`, and passing camera objects to the frame thread). Expo SDK 54 ships
 * 0.5.x: there the frame output's add-on calls a function that does not exist and the screen
 * crashed. So the camera checks once and, without support, finds the page from small
 * snapshots of the preview a few times a second instead (SnapshotDocCamera): same outline,
 * same Auto capture, no Frame Processor needed.
 *
 * QR scanning keeps using expo-camera (its barcode reader); this camera is for pages,
 * cards, books, boards and ID photos.
 */
import { forwardRef, Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import {
  Camera,
  CommonResolutions,
  type CameraRef,
  type Frame,
  useFrameOutput,
  usePhotoOutput,
} from 'react-native-vision-camera';
import * as Worklets from 'react-native-worklets';
import { scheduleOnRN } from 'react-native-worklets';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import * as nativePageDetector from '../../modules/page-detector';
import { NitroModules } from 'react-native-nitro-modules';
import { loadPageModels, pageDetector } from '../../utils/pageModels';
import { detectPageQuad, lumaToGray, type DetectProfile } from '../../utils/pageDetector';

/**
 * Native (C++) page finder: two on-device corner models on their own threads, fused with an
 * edge search on every frame (~20 ms on a Nokia C31), so the outline follows the phone live
 * and sits on the page's real edge. Boxed so the camera thread can use it. Null = not
 * available: the JavaScript edge detector is used instead.
 */
const boxedDetector = pageDetector ? NitroModules.box(pageDetector) : null;

/** Profile codes understood by the native detector. */
const PROFILE_CODE: Record<DetectProfile, number> = { page: 0, card: 1, receipt: 2, board: 3, book: 4 };

export type FlashSetting = 'off' | 'auto' | 'on' | 'torch';

/**
 * A page found in a frame: corners (TL, TR, BR, BL) normalized 0..1 in the upright frame.
 */
export type LiveQuad = {
  points: { x: number; y: number }[];
  score: number;
  frameW: number;
  frameH: number;
};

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
  /** What to look for (page, card, receipt, board, book): set by the scan mode. */
  profile?: DetectProfile;
  onQuad?: (quad: LiveQuad | null) => void;
  onReady?: () => void;
};

/**
 * Whether this build can run Frame Processors (live page detection). Checked once: the
 * worklets version never changes while the app runs, so choosing the camera variant from it
 * keeps the hook order stable.
 */
export const LIVE_DETECTION_SUPPORTED = typeof (Worklets as Record<string, unknown>).scheduleOnRuntime === 'function';

/** Long side of the image the JavaScript detector works on: small enough for ~10 detections a second. */
const DETECT_SIDE = 200;

/** Minimum time between live detections (ms): short, so the outline follows the phone at once. */
const DETECT_GAP_MS = 50;

/** An empty buffer for frames without chroma planes. */
const NO_PLANE = new ArrayBuffer(0);

/** Photo output shared by both variants, plus the `capture()` handle. */
function usePhotoCapture(ref: Ref<DocCameraHandle>, flash: FlashSetting) {
  const photoOutput = usePhotoOutput({ targetResolution: CommonResolutions.UHD_4_3, quality: 0.92, qualityPrioritization: 'balanced' });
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
        const image = await ImageManipulator.manipulate(path).renderAsync();
        const saved = await image.saveAsync({ compress: 0.95, format: SaveFormat.JPEG });
        image.release?.();
        return { uri: saved.uri, width: saved.width, height: saved.height };
      },
    }),
    [flash, photoOutput],
  );
  return photoOutput;
}

/** Photos plus live page detection on every frame. */
const LiveDocCamera = forwardRef<DocCameraHandle, Props>(function LiveDocCamera(
  { active, facing, flash, detect, profile = 'page', onQuad, onReady },
  ref,
) {
  const photoOutput = usePhotoCapture(ref, flash);
  const camRef = useRef<CameraRef>(null);

  const onQuadRef = useRef(onQuad);
  onQuadRef.current = onQuad;
  // The corner models load once (a couple of seconds on a slow phone); until then, and if
  // they can't load, the finder works from the edges alone.
  useEffect(() => {
    void loadPageModels();
  }, []);

  const report = useCallback((quad: LiveQuad | null) => {
    onQuadRef.current?.(quad);
  }, []);

  const profileCode = PROFILE_CODE[profile];

  const onFrame = useCallback(
    (frame: Frame) => {
      'worklet';
      try {
        if (!detect) return;
        // About 8 detections a second is plenty for a steady outline and keeps the camera
        // thread (and battery) light on slow phones; the frames in between are skipped.
        const clock = globalThis as unknown as { __lastDetect?: number };
        const now = Date.now();
        if (now - (clock.__lastDetect ?? 0) < DETECT_GAP_MS) return;
        clock.__lastDetect = now;
        const planes = frame.getPlanes();
        if (planes.length === 0) return;
        const yPlane = planes[0];
        // The picture's real size. Not the plane's width/height: VisionCamera gives a plane's
        // row length in memory (padding included) as its width, so on phones whose rows are
        // padded (480 px rows stored as 512 or 768 bytes, common outside the Nokia C31) the
        // finder saw a wider picture than the preview and every corner came out squeezed to
        // the left. Rows are still read with the plane's bytesPerRow.
        const fw = frame.width;
        const fh = frame.height;
        let found: { points: { x: number; y: number }[]; score: number } | null = null;
        let w: number;
        let h: number;
        if (boxedDetector) {
          // Native: reads the camera's planes in place (the corner models get a colour copy on
          // their own threads; corners are pinned on the full luma plane), returns
          // [w, h, 8 corner coords, score, source]. Last frame's page is passed in so the same
          // page stays locked while the phone moves or tilts.
          const uPlane = planes.length >= 2 ? planes[1] : null;
          const uBuf = uPlane ? uPlane.getPixelBuffer() : NO_PLANE;
          // 3 planes: separate U and V. 2 planes: interleaved UV (V one byte after U).
          const vBuf = planes.length >= 3 ? planes[2].getPixelBuffer() : uPlane ? uBuf.slice(1) : NO_PLANE;
          const memo = globalThis as unknown as { __prevQuad?: number[]; __prevMiss?: number; __trackRun?: number };
          let r = boxedDetector
            .unbox()
            .detectFrame(yPlane.getPixelBuffer(), uBuf, vBuf, fw, fh, yPlane.bytesPerRow, uPlane?.bytesPerRow ?? 0, uPlane ? Math.ceil(fw / 2) : 0, uPlane ? Math.ceil(fh / 2) : 0, profileCode, memo.__prevQuad ?? []);
          // Tracking only bridges short gaps (blur): a page kept alive only by following last
          // frame's for more than ~4 frames without being found from scratch is dropped, so a
          // stale outline can't stick to the background when the phone moves away.
          memo.__trackRun = r.length >= 12 && r[11] === 1 ? (memo.__trackRun ?? 0) + 1 : 0;
          if (memo.__trackRun > 4) {
            r = r.slice(0, 2);
            memo.__trackRun = 0;
            memo.__prevQuad = undefined;
          }
          if (r.length >= 11) {
            memo.__prevQuad = r.slice(2, 10);
            memo.__prevMiss = 0;
          } else if ((memo.__prevMiss = (memo.__prevMiss ?? 0) + 1) > 6) {
            memo.__prevQuad = undefined;
          }
          w = r[0];
          h = r[1];
          if (r.length >= 11) {
            found = {
              points: [
                { x: r[2], y: r[3] },
                { x: r[4], y: r[5] },
                { x: r[6], y: r[7] },
                { x: r[8], y: r[9] },
              ],
              score: r[10],
            };
          }
        } else {
          const small = lumaToGray(new Uint8Array(yPlane.getPixelBuffer()), fw, fh, yPlane.bytesPerRow, DETECT_SIDE, 0);
          w = small.w;
          h = small.h;
          found = detectPageQuad(small.gray, w, h, profile);
        }
        scheduleOnRN(report, found ? { points: found.points, score: found.score, frameW: w, frameH: h } : null);
      } catch {
        // A frame that can't be read is skipped; the next one is tried.
      } finally {
        frame.dispose();
      }
    },
    [detect, profile, profileCode, report],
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

  return (
    <Camera
      ref={camRef}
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

/** Turns RGBA / BGRA / ARGB… pixels into one grey byte per pixel for the detector. */
function toGray(buf: ArrayBuffer, w: number, h: number, format: string) {
  const px = new Uint8Array(buf);
  const step = format === 'RGB' || format === 'BGR' ? 3 : 4;
  // Byte offsets of R, G, B within one pixel.
  const [r, g, b] =
    format === 'BGRA' || format === 'BGRX' || format === 'BGR'
      ? [2, 1, 0]
      : format === 'ARGB' || format === 'XRGB'
        ? [1, 2, 3]
        : format === 'ABGR' || format === 'XBGR'
          ? [3, 2, 1]
          : [0, 1, 2];
  const gray = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < gray.length; i++, j += step) {
    gray[i] = (px[j + r] * 77 + px[j + g] * 150 + px[j + b] * 29) >> 8;
  }
  return gray;
}

/** Pause between live detections (ms): about 4 a second, light on the battery. */
const SNAPSHOT_GAP = 150;
/** With the native finder: a sharper image (closer corners) and a quicker, steadier outline. */
const NATIVE_DETECT_SIDE = 320;
const NATIVE_SNAPSHOT_GAP = 70;

/**
 * No Frame Processor support in this build (worklets too old): the page is still found live,
 * from small snapshots of the preview a few times a second (the preview is exactly what is on
 * screen, so the outline lands where the page is). Same detector as the crop screen.
 */
const SnapshotDocCamera = forwardRef<DocCameraHandle, Props>(function SnapshotDocCamera(
  { active, facing, flash, detect, profile = 'page', onQuad, onReady },
  ref,
) {
  const photoOutput = usePhotoCapture(ref, flash);
  const camRef = useRef<CameraRef>(null);
  const onQuadRef = useRef(onQuad);
  onQuadRef.current = onQuad;
  const [started, setStarted] = useState(false);

  useEffect(() => {
    if (!active || !detect || !started) return;
    let stopped = false;
    const run = async () => {
      while (!stopped) {
        try {
          const cam = camRef.current;
          if (!cam) throw new Error('not ready');
          const shot = await cam.takeSnapshot();
          const side = nativePageDetector.isAvailable ? NATIVE_DETECT_SIDE : DETECT_SIDE;
          const scale = side / Math.max(shot.width, shot.height);
          const w = Math.max(32, Math.round(shot.width * scale));
          const h = Math.max(32, Math.round(shot.height * scale));
          const small = await shot.resizeAsync(w, h);
          const raw = await small.toRawPixelDataAsync();
          if (stopped) break;
          // Native (Kotlin) finder when the build has it: same result, far less JS time.
          const found = nativePageDetector.isAvailable
            ? await nativePageDetector.detectInPixels(new Uint8Array(raw.buffer), raw.width, raw.height, raw.pixelFormat, side)
            : detectPageQuad(toGray(raw.buffer, raw.width, raw.height, raw.pixelFormat), raw.width, raw.height, profile);
          onQuadRef.current?.(found ? { points: found.points, score: found.score, frameW: raw.width, frameH: raw.height } : null);
          await new Promise((r) => setTimeout(r, nativePageDetector.isAvailable ? NATIVE_SNAPSHOT_GAP : SNAPSHOT_GAP));
        } catch {
          // Preview not ready yet (or busy taking a photo): try again shortly.
          await new Promise((r) => setTimeout(r, 400));
        }
      }
    };
    void run();
    return () => {
      stopped = true;
    };
  }, [active, detect, profile, started]);

  return (
    <Camera
      ref={camRef}
      style={StyleSheet.absoluteFill}
      isActive={active}
      device={facing}
      outputs={[photoOutput]}
      torchMode={flash === 'torch' && facing === 'back' ? 'on' : 'off'}
      enableNativeTapToFocusGesture
      enableNativeZoomGesture
      resizeMode="cover"
      onPreviewStarted={() => {
        setStarted(true);
        onReady?.();
      }}
    />
  );
});

export const DocCamera = LIVE_DETECTION_SUPPORTED ? LiveDocCamera : SnapshotDocCamera;
