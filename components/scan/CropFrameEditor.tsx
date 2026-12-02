/**
 * Crop frame over a photo: four corners and four sides to drag onto the page edges.
 *  - Opens zoomed onto the frame (the found page), with a little of the photo around it.
 *  - The frame is not stuck inside that view: drag a corner or side outward, past the
 *    found page, and when it ends near the edge of the view the view zooms out to show
 *    the frame with room around it again. So the whole photo is always reachable.
 *  - Lines and handles move on the UI thread (no re-render per frame).
 *  - While a corner is dragged, a magnifier shows that spot enlarged (away from the finger).
 *  - Every drag is an undo step (undo / redo through the ref).
 * Corners are kept in the photo's own pixels; the view is a zoom + offset over the photo.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  SharedValue,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { DocumentCorners, Point } from '../../utils/documentFrame';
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
/** Photo shown around the frame, as a share of the frame's size on each side. */
const MARGIN = 0.1;
/** A handle released this close (pt) to the view's edge, with more photo beyond, zooms out. */
const EDGE_ZONE = 28;
/** Never zoom in further than this many times the whole-photo view. */
const MAX_ZOOM = 4;
const VIEW_EASE = { duration: 280, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System };

const AnimatedPath = Animated.createAnimatedComponent(Path);

type CropFrameEditorProps = {
  imageUri: string;
  /** Page edges in image pixels; the frame starts on them (zoomed in) instead of the whole photo. */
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
  /** Zooms out to the whole photo (the frame stays where it is). */
  showWholePhoto: () => void;
  undo: () => void;
  redo: () => void;
};

type Quad = [Point, Point, Point, Point]; // TL, TR, BR, BL
/** View = image * k + (ox, oy). */
type Xf = { k: SharedValue<number>; ox: SharedValue<number>; oy: SharedValue<number> };

function toView(p: Point, k: number, ox: number, oy: number): Point {
  'worklet';
  return { x: p.x * k + ox, y: p.y * k + oy };
}

/** Moves an image point by a finger translation (view pt), keeping it on the visible photo. */
function dragTo(start: Point, tx: number, ty: number, k: number, ox: number, oy: number, imgW: number, imgH: number, boxW: number, boxH: number): Point {
  'worklet';
  const vx = Math.min(Math.max(start.x * k + ox + tx, Math.max(0, ox)), Math.min(boxW, ox + imgW * k));
  const vy = Math.min(Math.max(start.y * k + oy + ty, Math.max(0, oy)), Math.min(boxH, oy + imgH * k));
  return { x: (vx - ox) / k, y: (vy - oy) / k };
}

/** A thin bar from a to b (frame side), on the UI thread. */
function Bar({ a, b, xf, thick = 2, color = FRAME_COLOR }: { a: SharedValue<Point>; b: SharedValue<Point>; xf: Xf; thick?: number; color?: string }) {
  const style = useAnimatedStyle(() => {
    const pa = toView(a.value, xf.k.value, xf.ox.value, xf.oy.value);
    const pb = toView(b.value, xf.k.value, xf.ox.value, xf.oy.value);
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    return {
      left: (pa.x + pb.x) / 2 - len / 2,
      top: (pa.y + pb.y) / 2 - thick / 2,
      width: len,
      transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
    };
  });
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', height: thick, borderRadius: thick / 2, backgroundColor: color }, style]} />;
}

/** One arm of a corner bracket: from the corner a short way toward a neighbour corner. */
function Arm({ from, to, xf, active }: { from: SharedValue<Point>; to: SharedValue<Point>; xf: Xf; active: SharedValue<boolean> }) {
  const style = useAnimatedStyle(() => {
    const pf = toView(from.value, xf.k.value, xf.ox.value, xf.oy.value);
    const pt = toView(to.value, xf.k.value, xf.ox.value, xf.oy.value);
    const dx = pt.x - pf.x;
    const dy = pt.y - pf.y;
    const len = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    const L = Math.min(ARM, len / 2);
    const ux = dx / len;
    const uy = dy / len;
    return {
      left: pf.x + (ux * L) / 2 - L / 2,
      top: pf.y + (uy * L) / 2 - ARM_THICK / 2,
      width: L,
      backgroundColor: active.value ? ACCENT : FRAME_COLOR,
      transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
    };
  });
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', height: ARM_THICK, borderRadius: ARM_THICK / 2 }, style]} />;
}

type Geometry = { imgW: number; imgH: number; boxW: number; boxH: number };

/** Corner: an L bracket along the frame's own edges, with a large invisible touch area. */
function CornerHandle({
  point,
  prev,
  next,
  xf,
  geo,
  dragging,
  onStart,
  onEnd,
}: {
  point: SharedValue<Point>;
  prev: SharedValue<Point>;
  next: SharedValue<Point>;
  xf: Xf;
  geo: Geometry;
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
      dragging.value = toView(point.value, xf.k.value, xf.ox.value, xf.oy.value);
      scheduleOnRN(onStart);
    })
    .onUpdate((e) => {
      const k = xf.k.value;
      const ox = xf.ox.value;
      const oy = xf.oy.value;
      point.value = dragTo(start.value, e.translationX, e.translationY, k, ox, oy, geo.imgW, geo.imgH, geo.boxW, geo.boxH);
      dragging.value = toView(point.value, k, ox, oy);
    })
    .onFinalize(() => {
      active.value = false;
      dragging.value = null;
      scheduleOnRN(onEnd);
    });

  const touch = useAnimatedStyle(() => {
    const p = toView(point.value, xf.k.value, xf.ox.value, xf.oy.value);
    return { left: p.x - HANDLE_TOUCH / 2, top: p.y - HANDLE_TOUCH / 2 };
  });

  return (
    <>
      <Arm from={point} to={prev} xf={xf} active={active} />
      <Arm from={point} to={next} xf={xf} active={active} />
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
  xf,
  geo,
  onStart,
  onEnd,
}: {
  a: SharedValue<Point>;
  b: SharedValue<Point>;
  axis: 'x' | 'y';
  xf: Xf;
  geo: Geometry;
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
      const k = xf.k.value;
      a.value = dragTo(startA.value, dx, dy, k, xf.ox.value, xf.oy.value, geo.imgW, geo.imgH, geo.boxW, geo.boxH);
      b.value = dragTo(startB.value, dx, dy, k, xf.ox.value, xf.oy.value, geo.imgW, geo.imgH, geo.boxW, geo.boxH);
    })
    .onFinalize(() => {
      scheduleOnRN(onEnd);
    });

  const style = useAnimatedStyle(() => {
    const pa = toView(a.value, xf.k.value, xf.ox.value, xf.oy.value);
    const pb = toView(b.value, xf.k.value, xf.ox.value, xf.oy.value);
    return {
      left: (pa.x + pb.x) / 2 - HANDLE_TOUCH / 2,
      top: (pa.y + pb.y) / 2 - HANDLE_TOUCH / 2,
      transform: [{ rotate: `${Math.atan2(pb.y - pa.y, pb.x - pa.x)}rad` }],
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

/** The photo, placed by the view transform (scaled from its whole-photo "contain" size). */
function PhotoLayer({ uri, xf, k0, baseW, baseH }: { uri: string; xf: Xf; k0: number; baseW: number; baseH: number }) {
  const style = useAnimatedStyle(() => {
    // baseW x baseH is the image at scale k0 (whole photo in view); RN scales about the centre.
    const s = xf.k.value / k0;
    return {
      transform: [
        { translateX: xf.ox.value + ((s - 1) * baseW) / 2 },
        { translateY: xf.oy.value + ((s - 1) * baseH) / 2 },
        { scale: s },
      ],
    };
  });
  return <Animated.Image source={{ uri }} style={[{ position: 'absolute', left: 0, top: 0, width: baseW, height: baseH }, style]} resizeMode="stretch" />;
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
  /** The corner being dragged (view points, for the magnifier), or null. */
  const dragging = useSharedValue<Point | null>(null);

  const k = useSharedValue(1);
  const ox = useSharedValue(0);
  const oy = useSharedValue(0);
  const xf: Xf = { k, ox, oy };

  const imgW = imageSize?.width ?? 1;
  const imgH = imageSize?.height ?? 1;
  const geo: Geometry = { imgW, imgH, boxW: size.width, boxH: size.height };
  /** Scale that shows the whole photo ("contain"). */
  const fullK = imageSize && size.width > 0 ? Math.min(size.width / imgW, size.height / imgH) : 1;

  // ---- View: zoom + offset over the photo -----------------------------------------------
  /** View that shows image region [x0..x1] x [y0..y1] centred, never smaller than the whole photo. */
  const viewFor = useCallback(
    (x0: number, y0: number, x1: number, y1: number) => {
      const W = size.width;
      const H = size.height;
      const rw = Math.max(1, x1 - x0);
      const rh = Math.max(1, y1 - y0);
      const kk = Math.min(Math.max(Math.min(W / rw, H / rh), fullK), fullK * MAX_ZOOM);
      const place = (centre: number, img: number, box: number) => {
        const span = img * kk;
        // Photo narrower than the box: centre it. Otherwise keep it covering the box.
        if (span <= box) return (box - span) / 2;
        return Math.min(0, Math.max(box - span, box / 2 - centre * kk));
      };
      return { k: kk, ox: place((x0 + x1) / 2, imgW, W), oy: place((y0 + y1) / 2, imgH, H) };
    },
    [size.width, size.height, fullK, imgW, imgH],
  );

  /** View fitted to the frame with MARGIN of photo around it. */
  const viewForFrame = useCallback(
    (q: Quad) => {
      const xs = q.map((p) => p.x);
      const ys = q.map((p) => p.y);
      const x0 = Math.min(...xs);
      const x1 = Math.max(...xs);
      const y0 = Math.min(...ys);
      const y1 = Math.max(...ys);
      const m = Math.max(x1 - x0, y1 - y0) * MARGIN;
      return viewFor(Math.max(0, x0 - m), Math.max(0, y0 - m), Math.min(imgW, x1 + m), Math.min(imgH, y1 + m));
    },
    [viewFor, imgW, imgH],
  );

  const applyView = (v: { k: number; ox: number; oy: number }, animate: boolean) => {
    if (animate) {
      k.set(withTiming(v.k, VIEW_EASE));
      ox.set(withTiming(v.ox, VIEW_EASE));
      oy.set(withTiming(v.oy, VIEW_EASE));
    } else {
      k.set(v.k);
      ox.set(v.ox);
      oy.set(v.oy);
    }
  };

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

  /**
   * After a drag: if the frame now reaches the edge of the view where the photo goes on,
   * zoom out so it sits in view with room around it again (the user is widening it).
   */
  const followFrame = () => {
    const W = size.width;
    const H = size.height;
    const kk = k.value;
    const pts = quadNow().map((p) => toView(p, kk, ox.value, oy.value));
    const photoL = ox.value;
    const photoT = oy.value;
    const photoR = ox.value + imgW * kk;
    const photoB = oy.value + imgH * kk;
    const crowded = pts.some(
      (p) =>
        (p.x < EDGE_ZONE && photoL < -1) ||
        (p.y < EDGE_ZONE && photoT < -1) ||
        (p.x > W - EDGE_ZONE && photoR > W + 1) ||
        (p.y > H - EDGE_ZONE && photoB > H + 1),
    );
    if (crowded) applyView(viewForFrame(quadNow()), true);
  };

  const beginEdit = () => {
    before.current = quadNow();
  };
  const endEdit = () => {
    const b = before.current;
    before.current = null;
    if (b && !same(b, quadNow())) {
      undoStack.current.push(b);
      if (undoStack.current.length > 50) undoStack.current.shift();
      redoStack.current = [];
      notify();
    }
    followFrame();
  };

  /** Places the frame on `corners` (image pixels) or on the whole image, and zooms to it. */
  const placeFrame = (corners: DocumentCorners | null | undefined, animate: boolean) => {
    if (!imageSize) return;
    const clamp = (p: Point) => ({ x: Math.min(Math.max(p.x, 0), imgW), y: Math.min(Math.max(p.y, 0), imgH) });
    const q: Quad = corners
      ? [clamp(corners.topLeft), clamp(corners.topRight), clamp(corners.bottomRight), clamp(corners.bottomLeft)]
      : [
          { x: 0, y: 0 },
          { x: imgW, y: 0 },
          { x: imgW, y: imgH },
          { x: 0, y: imgH },
        ];
    setQuad(q);
    applyView(viewForFrame(q), animate);
  };

  useImperativeHandle(ref, () => ({
    getImageCorners: () => {
      if (!ready || !imageSize) return null;
      const r = (p: Point) => ({ x: Math.round(p.x), y: Math.round(p.y) });
      return { topLeft: r(topLeft.value), topRight: r(topRight.value), bottomRight: r(bottomRight.value), bottomLeft: r(bottomLeft.value) };
    },
    isFullPage: () => {
      if (!ready || !imageSize) return true;
      const tol = Math.max(imgW, imgH) * 0.004;
      const near = (p: Point, x: number, y: number) => Math.abs(p.x - x) <= tol && Math.abs(p.y - y) <= tol;
      return near(topLeft.value, 0, 0) && near(topRight.value, imgW, 0) && near(bottomRight.value, imgW, imgH) && near(bottomLeft.value, 0, imgH);
    },
    setFrame: (corners) => {
      const b = quadNow();
      placeFrame(corners, true);
      if (!same(b, quadNow())) {
        undoStack.current.push(b);
        redoStack.current = [];
        notify();
      }
    },
    showWholePhoto: () => applyView(viewFor(0, 0, imgW, imgH), true),
    undo: () => {
      const q = undoStack.current.pop();
      if (!q) return;
      redoStack.current.push(quadNow());
      setQuad(q);
      applyView(viewForFrame(q), true);
      notify();
    },
    redo: () => {
      const q = redoStack.current.pop();
      if (!q) return;
      undoStack.current.push(quadNow());
      setQuad(q);
      applyView(viewForFrame(q), true);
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
    if (!imageSize || size.width <= 0 || size.height <= 0) return;
    placeFrame(initialImageCorners, false);
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageSize, size.width, size.height, initialImageCorners]);

  // ---- Dimmed surround: follows the frame and the view on the UI thread ----------------
  const maskProps = useAnimatedProps(() => {
    const kk = k.value;
    const q = [topLeft.value, topRight.value, bottomRight.value, bottomLeft.value].map((p) => toView(p, kk, ox.value, oy.value));
    return {
      d: `M0,0 H${size.width} V${size.height} H0 Z M${q[0].x},${q[0].y} L${q[1].x},${q[1].y} L${q[2].x},${q[2].y} L${q[3].x},${q[3].y} Z`,
    };
  });

  // ---- Processing sweep (inside the framed area only) --------------------------------------
  const sweep = useSharedValue(0);
  const [area, setArea] = useState({ x: 0, y: 0, w: 0, h: 0 });
  useEffect(() => {
    if (!processing) {
      cancelAnimation(sweep);
      return;
    }
    const q = quadNow().map((p) => toView(p, k.value, ox.value, oy.value));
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

  const baseW = imgW * fullK;
  const baseH = imgH * fullK;
  const shown = ready && size.width > 0 && imageSize;

  return (
    <View style={styles.container} onLayout={onLayout}>
      {shown ? <PhotoLayer uri={imageUri} xf={xf} k0={fullK} baseW={baseW} baseH={baseH} /> : null}

      {shown ? (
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
          <Svg width={size.width} height={size.height} style={StyleSheet.absoluteFill} pointerEvents="none">
            <AnimatedPath animatedProps={maskProps} fill={processing ? 'rgba(8,9,11,0.82)' : 'rgba(0,0,0,0.5)'} fillRule="evenodd" />
          </Svg>

          <Bar a={topLeft} b={topRight} xf={xf} />
          <Bar a={topRight} b={bottomRight} xf={xf} />
          <Bar a={bottomRight} b={bottomLeft} xf={xf} />
          <Bar a={bottomLeft} b={topLeft} xf={xf} />

          {processing ? null : (
            <>
              <EdgeHandle a={topLeft} b={topRight} axis="y" xf={xf} geo={geo} onStart={beginEdit} onEnd={endEdit} />
              <EdgeHandle a={bottomLeft} b={bottomRight} axis="y" xf={xf} geo={geo} onStart={beginEdit} onEnd={endEdit} />
              <EdgeHandle a={topLeft} b={bottomLeft} axis="x" xf={xf} geo={geo} onStart={beginEdit} onEnd={endEdit} />
              <EdgeHandle a={topRight} b={bottomRight} axis="x" xf={xf} geo={geo} onStart={beginEdit} onEnd={endEdit} />

              <CornerHandle point={topLeft} prev={bottomLeft} next={topRight} xf={xf} geo={geo} dragging={dragging} onStart={beginEdit} onEnd={endEdit} />
              <CornerHandle point={topRight} prev={topLeft} next={bottomRight} xf={xf} geo={geo} dragging={dragging} onStart={beginEdit} onEnd={endEdit} />
              <CornerHandle point={bottomRight} prev={topRight} next={bottomLeft} xf={xf} geo={geo} dragging={dragging} onStart={beginEdit} onEnd={endEdit} />
              <CornerHandle point={bottomLeft} prev={bottomRight} next={topLeft} xf={xf} geo={geo} dragging={dragging} onStart={beginEdit} onEnd={endEdit} />
            </>
          )}

          {/* Magnifier */}
          <Animated.View pointerEvents="none" style={[styles.loupe, loupeBox]}>
            <Animated.View style={[{ width: size.width, height: size.height, overflow: 'hidden' }, loupeContent]}>
              <PhotoLayer uri={imageUri} xf={xf} k0={fullK} baseW={baseW} baseH={baseH} />
              <Bar a={topLeft} b={topRight} xf={xf} thick={1} color={ACCENT} />
              <Bar a={topRight} b={bottomRight} xf={xf} thick={1} color={ACCENT} />
              <Bar a={bottomRight} b={bottomLeft} xf={xf} thick={1} color={ACCENT} />
              <Bar a={bottomLeft} b={topLeft} xf={xf} thick={1} color={ACCENT} />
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
    overflow: 'hidden',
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
