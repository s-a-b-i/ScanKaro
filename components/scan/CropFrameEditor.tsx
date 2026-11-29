/**
 * Crop frame over a photo: four corners and four sides to drag onto the page edges.
 *  - Lines and handles move on the UI thread (no re-render per frame).
 *  - Handles stay inside the photo.
 *  - While a corner is dragged, a magnifier shows that spot enlarged (away from the finger).
 *  - Every drag is an undo step (undo / redo through the ref).
 * Corners are kept in view points; getImageCorners() converts them to the photo's real pixels.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Image, LayoutChangeEvent, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  cancelAnimation,
  Easing,
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { DocumentCorners, Point } from '../../utils/documentFrame';
import { mapViewCornersToImage } from '../../utils/documentDetection';
import { getImageSizeFromUri } from '../../utils/documentScan';

const FRAME_COLOR = '#ffffff';
const ACCENT = '#62C0F2';
const HANDLE_TOUCH = 48;
const ARM = 22;
const ARM_THICK = 4;
const EDGE_PILL_LONG = 26;
const EDGE_PILL_SHORT = 7;
const LOUPE = 124;
const ZOOM = 2.4;

type CropFrameEditorProps = {
  imageUri: string;
  /** Detected page edges in image pixels; the frame starts on them instead of the whole page. */
  initialImageCorners?: DocumentCorners | null;
  /** Called when undo / redo become available or not. */
  onHistoryChange?: (h: { canUndo: boolean; canRedo: boolean }) => void;
  /** Straightening in progress: handles hide and a scan line sweeps only the framed area. */
  processing?: boolean;
};

export type CropFrameEditorRef = {
  getImageCorners: () => DocumentCorners | null;
  /** True while the frame still sits on the whole image (nothing to crop). */
  isFullPage: () => boolean;
  /** Moves the frame to the given page edges (image pixels), or to the whole image when null. */
  setFrame: (corners: DocumentCorners | null) => void;
  undo: () => void;
  redo: () => void;
};

/** Where an image sits inside a box with resizeMode "contain". */
function fitRect(imageWidth: number, imageHeight: number, boxWidth: number, boxHeight: number) {
  const scale = Math.min(boxWidth / imageWidth, boxHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return { x: (boxWidth - width) / 2, y: (boxHeight - height) / 2, width, height };
}

/** The photo's on-screen rectangle; handles stay inside it. */
type Bounds = { x0: number; y0: number; x1: number; y1: number };
type Quad = [Point, Point, Point, Point]; // TL, TR, BR, BL

function clampTo(p: Point, b: Bounds): Point {
  'worklet';
  return { x: Math.min(Math.max(p.x, b.x0), b.x1), y: Math.min(Math.max(p.y, b.y0), b.y1) };
}

/** A thin bar from a to b (frame side), on the UI thread. */
function Bar({ a, b, thick = 2, color = FRAME_COLOR }: { a: SharedValue<Point>; b: SharedValue<Point>; thick?: number; color?: string }) {
  const style = useAnimatedStyle(() => {
    const dx = b.value.x - a.value.x;
    const dy = b.value.y - a.value.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    return {
      left: (a.value.x + b.value.x) / 2 - len / 2,
      top: (a.value.y + b.value.y) / 2 - thick / 2,
      width: len,
      transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
    };
  });
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', height: thick, borderRadius: thick / 2, backgroundColor: color }, style]} />;
}

/** One arm of a corner bracket: from the corner a short way toward a neighbour corner. */
function Arm({ from, to, active }: { from: SharedValue<Point>; to: SharedValue<Point>; active: SharedValue<boolean> }) {
  const style = useAnimatedStyle(() => {
    const dx = to.value.x - from.value.x;
    const dy = to.value.y - from.value.y;
    const len = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    const L = Math.min(ARM, len / 2);
    const ux = dx / len;
    const uy = dy / len;
    return {
      left: from.value.x + (ux * L) / 2 - L / 2,
      top: from.value.y + (uy * L) / 2 - ARM_THICK / 2,
      width: L,
      backgroundColor: active.value ? ACCENT : FRAME_COLOR,
      transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
    };
  });
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', height: ARM_THICK, borderRadius: ARM_THICK / 2 }, style]} />;
}

/** Corner: an L bracket along the frame's own edges, with a large invisible touch area. */
function CornerHandle({
  point,
  prev,
  next,
  bounds,
  dragging,
  onStart,
  onEnd,
}: {
  point: SharedValue<Point>;
  prev: SharedValue<Point>;
  next: SharedValue<Point>;
  bounds: Bounds;
  dragging: SharedValue<Point | null>;
  onStart: () => void;
  onEnd: () => void;
}) {
  const start = useSharedValue<Point>({ x: 0, y: 0 });
  const active = useSharedValue(false);
  const pan = Gesture.Pan()
    .minDistance(0)
    .onStart(() => {
      start.value = point.value;
      active.value = true;
      dragging.value = point.value;
      scheduleOnRN(onStart);
    })
    .onUpdate((e) => {
      point.value = clampTo({ x: start.value.x + e.translationX, y: start.value.y + e.translationY }, bounds);
      dragging.value = point.value;
    })
    .onFinalize(() => {
      active.value = false;
      dragging.value = null;
      scheduleOnRN(onEnd);
    });

  const touch = useAnimatedStyle(() => ({
    left: point.value.x - HANDLE_TOUCH / 2,
    top: point.value.y - HANDLE_TOUCH / 2,
  }));

  return (
    <>
      <Arm from={point} to={prev} active={active} />
      <Arm from={point} to={next} active={active} />
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.touch, touch]} />
      </GestureDetector>
    </>
  );
}

/** Side: drags a whole edge (both of its corners) along one axis. */
function EdgeHandle({
  a,
  b,
  axis,
  bounds,
  onStart,
  onEnd,
}: {
  a: SharedValue<Point>;
  b: SharedValue<Point>;
  axis: 'x' | 'y';
  bounds: Bounds;
  onStart: () => void;
  onEnd: () => void;
}) {
  const startA = useSharedValue<Point>({ x: 0, y: 0 });
  const startB = useSharedValue<Point>({ x: 0, y: 0 });
  const pan = Gesture.Pan()
    .onStart(() => {
      startA.value = a.value;
      startB.value = b.value;
      scheduleOnRN(onStart);
    })
    .onUpdate((e) => {
      const dx = axis === 'x' ? e.translationX : 0;
      const dy = axis === 'y' ? e.translationY : 0;
      a.value = clampTo({ x: startA.value.x + dx, y: startA.value.y + dy }, bounds);
      b.value = clampTo({ x: startB.value.x + dx, y: startB.value.y + dy }, bounds);
    })
    .onFinalize(() => {
      scheduleOnRN(onEnd);
    });

  const style = useAnimatedStyle(() => {
    const dx = b.value.x - a.value.x;
    const dy = b.value.y - a.value.y;
    return {
      left: (a.value.x + b.value.x) / 2 - HANDLE_TOUCH / 2,
      top: (a.value.y + b.value.y) / 2 - HANDLE_TOUCH / 2,
      transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
    };
  });

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.touch, style]}>
        <View style={[styles.edgePill, { width: EDGE_PILL_LONG, height: EDGE_PILL_SHORT }]} />
      </Animated.View>
    </GestureDetector>
  );
}

export const CropFrameEditor = forwardRef<CropFrameEditorRef, CropFrameEditorProps>(function CropFrameEditor(
  { imageUri, initialImageCorners, onHistoryChange, processing = false },
  ref,
) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [imageSize, setImageSize] = useState<{ width: number; height: number } | null>(null);
  const [ready, setReady] = useState(false);

  const topLeft = useSharedValue<Point>({ x: 0, y: 0 });
  const topRight = useSharedValue<Point>({ x: 0, y: 0 });
  const bottomLeft = useSharedValue<Point>({ x: 0, y: 0 });
  const bottomRight = useSharedValue<Point>({ x: 0, y: 0 });
  /** The corner being dragged (for the magnifier), or null. */
  const dragging = useSharedValue<Point | null>(null);

  const rect = useMemo(
    () => (imageSize && size.width > 0 ? fitRect(imageSize.width, imageSize.height, size.width, size.height) : null),
    [imageSize, size.width, size.height],
  );
  const bounds = useMemo<Bounds>(
    () => (rect ? { x0: rect.x, y0: rect.y, x1: rect.x + rect.width, y1: rect.y + rect.height } : { x0: 0, y0: 0, x1: size.width, y1: size.height }),
    [rect, size.width, size.height],
  );

  // ---- Undo / redo ---------------------------------------------------------------------
  const quadNow = (): Quad => [topLeft.value, topRight.value, bottomRight.value, bottomLeft.value];
  const setQuad = (q: Quad) => {
    topLeft.value = q[0];
    topRight.value = q[1];
    bottomRight.value = q[2];
    bottomLeft.value = q[3];
  };
  const undoStack = useRef<Quad[]>([]);
  const redoStack = useRef<Quad[]>([]);
  const before = useRef<Quad | null>(null);
  const notify = () => onHistoryChange?.({ canUndo: undoStack.current.length > 0, canRedo: redoStack.current.length > 0 });
  const same = (a: Quad, b: Quad) => a.every((p, i) => Math.abs(p.x - b[i].x) < 0.5 && Math.abs(p.y - b[i].y) < 0.5);

  // ---- Dimmed surround (redrawn after each change) --------------------------------------
  const [maskPath, setMaskPath] = useState('');
  const refreshMask = useCallback(() => {
    const q = [topLeft.value, topRight.value, bottomRight.value, bottomLeft.value];
    setMaskPath(`M0,0 H${size.width} V${size.height} H0 Z M${q.map((p) => `${p.x},${p.y}`).join(' L')} Z`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.width, size.height]);

  const beginEdit = useCallback(() => {
    before.current = quadNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const endEdit = useCallback(() => {
    const b = before.current;
    before.current = null;
    if (b && !same(b, quadNow())) {
      undoStack.current.push(b);
      if (undoStack.current.length > 50) undoStack.current.shift();
      redoStack.current = [];
      notify();
    }
    refreshMask();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshMask]);

  /** Places the frame: on `corners` (image pixels) or on the whole image. */
  const placeFrame = useCallback(
    (corners: DocumentCorners | null | undefined) => {
      if (!imageSize || !rect) return;
      if (corners) {
        const k = rect.width / imageSize.width;
        // Keep detected corners on the photo (a bad detection must not put handles off-screen).
        const toView = (p: Point) => clampTo({ x: rect.x + p.x * k, y: rect.y + p.y * k }, bounds);
        setQuad([toView(corners.topLeft), toView(corners.topRight), toView(corners.bottomRight), toView(corners.bottomLeft)]);
      } else {
        setQuad([
          { x: rect.x, y: rect.y },
          { x: rect.x + rect.width, y: rect.y },
          { x: rect.x + rect.width, y: rect.y + rect.height },
          { x: rect.x, y: rect.y + rect.height },
        ]);
      }
      refreshMask();
    },
    // Shared values are stable refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [imageSize, rect, bounds, refreshMask],
  );

  useImperativeHandle(ref, () => ({
    getImageCorners: () => {
      if (!ready || !imageSize || !size.width || !size.height) return null;
      const current: DocumentCorners = {
        topLeft: topLeft.value,
        topRight: topRight.value,
        bottomLeft: bottomLeft.value,
        bottomRight: bottomRight.value,
      };
      return mapViewCornersToImage(current, imageSize.width, imageSize.height, size.width, size.height);
    },
    isFullPage: () => {
      if (!ready || !rect) return true;
      const near = (p: Point, x: number, y: number) => Math.abs(p.x - x) <= 4 && Math.abs(p.y - y) <= 4;
      return (
        near(topLeft.value, rect.x, rect.y) &&
        near(topRight.value, rect.x + rect.width, rect.y) &&
        near(bottomLeft.value, rect.x, rect.y + rect.height) &&
        near(bottomRight.value, rect.x + rect.width, rect.y + rect.height)
      );
    },
    setFrame: (corners) => {
      // Auto / All is an undo step too.
      const b = quadNow();
      placeFrame(corners);
      if (!same(b, quadNow())) {
        undoStack.current.push(b);
        redoStack.current = [];
        notify();
      }
    },
    undo: () => {
      const q = undoStack.current.pop();
      if (!q) return;
      redoStack.current.push(quadNow());
      setQuad(q);
      refreshMask();
      notify();
    },
    redo: () => {
      const q = redoStack.current.pop();
      if (!q) return;
      undoStack.current.push(quadNow());
      setQuad(q);
      refreshMask();
      notify();
    },
  }));

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize({ width, height });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setImageSize(null);
    undoStack.current = [];
    redoStack.current = [];
    setMaskPath('');
    notify();
    void getImageSizeFromUri(imageUri).then((dims) => {
      if (!cancelled) setImageSize(dims);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUri]);

  useEffect(() => {
    if (!rect) return;
    // Imported photos start on the detected page; already-cropped scans on the whole image.
    placeFrame(initialImageCorners);
    setReady(true);
  }, [rect, initialImageCorners, placeFrame]);

  // ---- Processing sweep (inside the framed area only) --------------------------------------
  const sweep = useSharedValue(0);
  const [area, setArea] = useState({ x: 0, y: 0, w: 0, h: 0 });
  useEffect(() => {
    if (!processing) {
      cancelAnimation(sweep);
      return;
    }
    const q = quadNow();
    const xs = q.map((p) => p.x);
    const ys = q.map((p) => p.y);
    setArea({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
    sweep.set(0);
    sweep.set(withRepeat(withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.quad) }), -1, true));
    return () => cancelAnimation(sweep);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processing]);
  const sweepStyle = useAnimatedStyle(() => ({ transform: [{ translateY: sweep.get() * Math.max(0, area.h - 40) }] }));

  // ---- Magnifier ---------------------------------------------------------------------------
  // Sits in the top corner away from the finger; shows the photo and frame at ZOOM around it.
  const loupeBox = useAnimatedStyle(() => {
    const p = dragging.value;
    const onLeft = p ? p.x < size.width / 2 : true;
    return {
      opacity: withTiming(p ? 1 : 0, { duration: 120 }),
      left: onLeft ? size.width - LOUPE - 8 : 8,
      transform: [{ scale: withTiming(p ? 1 : 0.85, { duration: 140 }) }],
    };
  });
  const loupeContent = useAnimatedStyle(() => {
    const p = dragging.value ?? { x: size.width / 2, y: size.height / 2 };
    const cx = size.width / 2;
    const cy = size.height / 2;
    // CSS order: translate, then scale about the view's centre, puts p at the loupe centre.
    return {
      transform: [
        { translateX: LOUPE / 2 - cx - ZOOM * (p.x - cx) },
        { translateY: LOUPE / 2 - cy - ZOOM * (p.y - cy) },
        { scale: ZOOM },
      ],
    };
  });

  return (
    <View style={styles.container} onLayout={onLayout}>
      <Image source={{ uri: imageUri }} style={StyleSheet.absoluteFill} resizeMode="contain" />

      {ready && size.width > 0 ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {processing && area.w > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: 40, justifyContent: 'center' }, sweepStyle]}
            >
              <LinearGradient colors={['rgba(98,192,242,0)', 'rgba(98,192,242,0.45)', 'rgba(98,192,242,0)']} style={StyleSheet.absoluteFill} />
              <View style={{ height: 2, backgroundColor: '#FFFFFF' }} />
            </Animated.View>
          ) : null}

          {/* The mask sits over the sweep, so the line only shows inside the frame. */}
          {maskPath ? (
            <Svg width={size.width} height={size.height} style={StyleSheet.absoluteFill} pointerEvents="none">
              <Path d={maskPath} fill={processing ? 'rgba(8,9,11,0.82)' : 'rgba(0,0,0,0.5)'} fillRule="evenodd" />
            </Svg>
          ) : null}

          <Bar a={topLeft} b={topRight} />
          <Bar a={topRight} b={bottomRight} />
          <Bar a={bottomRight} b={bottomLeft} />
          <Bar a={bottomLeft} b={topLeft} />

          {processing ? null : (
          <>
          <EdgeHandle a={topLeft} b={topRight} axis="y" bounds={bounds} onStart={beginEdit} onEnd={endEdit} />
          <EdgeHandle a={bottomLeft} b={bottomRight} axis="y" bounds={bounds} onStart={beginEdit} onEnd={endEdit} />
          <EdgeHandle a={topLeft} b={bottomLeft} axis="x" bounds={bounds} onStart={beginEdit} onEnd={endEdit} />
          <EdgeHandle a={topRight} b={bottomRight} axis="x" bounds={bounds} onStart={beginEdit} onEnd={endEdit} />

          <CornerHandle point={topLeft} prev={bottomLeft} next={topRight} bounds={bounds} dragging={dragging} onStart={beginEdit} onEnd={endEdit} />
          <CornerHandle point={topRight} prev={topLeft} next={bottomRight} bounds={bounds} dragging={dragging} onStart={beginEdit} onEnd={endEdit} />
          <CornerHandle point={bottomRight} prev={topRight} next={bottomLeft} bounds={bounds} dragging={dragging} onStart={beginEdit} onEnd={endEdit} />
          <CornerHandle point={bottomLeft} prev={bottomRight} next={topLeft} bounds={bounds} dragging={dragging} onStart={beginEdit} onEnd={endEdit} />
          </>
          )}

          {/* Magnifier */}
          <Animated.View pointerEvents="none" style={[styles.loupe, loupeBox]}>
            <Animated.View style={[{ width: size.width, height: size.height }, loupeContent]}>
              <Image source={{ uri: imageUri }} style={StyleSheet.absoluteFill} resizeMode="contain" />
              <Bar a={topLeft} b={topRight} thick={1} color={ACCENT} />
              <Bar a={topRight} b={bottomRight} thick={1} color={ACCENT} />
              <Bar a={bottomRight} b={bottomLeft} thick={1} color={ACCENT} />
              <Bar a={bottomLeft} b={topLeft} thick={1} color={ACCENT} />
            </Animated.View>
            {/* Crosshair on the exact point */}
            <View style={[styles.cross, { width: 18, height: 1.5, left: LOUPE / 2 - 9, top: LOUPE / 2 - 0.75 }]} />
            <View style={[styles.cross, { width: 1.5, height: 18, left: LOUPE / 2 - 0.75, top: LOUPE / 2 - 9 }]} />
          </Animated.View>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
  },
  touch: {
    position: 'absolute',
    width: HANDLE_TOUCH,
    height: HANDLE_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  edgePill: {
    borderRadius: 4,
    backgroundColor: '#ffffff',
  },
  loupe: {
    position: 'absolute',
    top: 8,
    width: LOUPE,
    height: LOUPE,
    borderRadius: LOUPE / 2,
    overflow: 'hidden',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    backgroundColor: '#0B141D',
  },
  cross: {
    position: 'absolute',
    backgroundColor: ACCENT,
  },
});
