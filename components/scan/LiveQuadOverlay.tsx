/**
 * The page outline over the live camera: a soft blue fill and a crisp edge that glide to
 * each new detection (so it doesn't jitter) and fade out when the page is lost.
 * `progress` (0..1) draws the auto-capture ring along the outline while it holds steady.
 */
import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { Easing, interpolateColor, type SharedValue, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';

type Pt = { x: number; y: number };

type Props = {
  /** Corners in screen points (TL, TR, BR, BL), or null when no page is seen. */
  points: Pt[] | null;
  /** Auto-capture hold progress, 0..1. */
  progress?: SharedValue<number>;
  width: number;
  height: number;
};

/** Searching / found (blue) and steady, about to capture (green). */
const BLUE = '#62C0F2';
const GREEN = '#34D399';

const GLIDE = { duration: 70, easing: Easing.out(Easing.quad) };

export function LiveQuadOverlay({ points, progress, width, height }: Props) {
  const xs = [useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0)];
  const ys = [useSharedValue(0), useSharedValue(0), useSharedValue(0), useSharedValue(0)];
  const visible = useSharedValue(0);
  const fallback = useSharedValue(0);
  const prog = progress ?? fallback;

  useEffect(() => {
    if (!points) {
      visible.set(withTiming(0, { duration: 220 }));
      return;
    }
    const first = visible.get() < 0.05;
    points.forEach((p, i) => {
      // Appearing: jump into place; following: glide.
      xs[i].set(first ? p.x : withTiming(p.x, GLIDE));
      ys[i].set(first ? p.y : withTiming(p.y, GLIDE));
    });
    visible.set(withTiming(1, { duration: 160 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points]);

  const path = useDerivedValue(() => {
    const p = Skia.Path.Make();
    p.moveTo(xs[0].get(), ys[0].get());
    p.lineTo(xs[1].get(), ys[1].get());
    p.lineTo(xs[2].get(), ys[2].get());
    p.lineTo(xs[3].get(), ys[3].get());
    p.close();
    return p;
  });
  const opacity = useDerivedValue(() => visible.get());
  const fillOpacity = useDerivedValue(() => visible.get() * (0.16 + 0.12 * prog.get()));
  const ringEnd = useDerivedValue(() => prog.get());
  const tint = useDerivedValue(() => interpolateColor(prog.get(), [0, 0.6, 1], [BLUE, BLUE, GREEN]));
  const ringOpacity = useDerivedValue(() => (prog.get() > 0.01 ? visible.get() : 0));

  return (
    <Canvas style={[StyleSheet.absoluteFill, { width, height }]} pointerEvents="none">
      <Path path={path} color={tint} opacity={fillOpacity} />
      <Path path={path} color={tint} style="stroke" strokeWidth={3} strokeJoin="round" opacity={opacity} />
      {/* Auto-capture: a white line runs around the outline while the page holds still. */}
      <Path path={path} color="#FFFFFF" style="stroke" strokeWidth={5} strokeJoin="round" strokeCap="round" start={0} end={ringEnd} opacity={ringOpacity} />
    </Canvas>
  );
}
