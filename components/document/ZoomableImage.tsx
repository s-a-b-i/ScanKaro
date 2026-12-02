/**
 * A page that can be zoomed: pinch (up to 5x) or double-tap (2.5x, again to reset), and
 * drag while zoomed. Never drags past the page edges. `onZoomChange` reports whether it is
 * zoomed, so a pager around it can stop swiping pages while the user looks at a detail.
 */
import { useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

type Props = {
  uri: string;
  width: number;
  height: number;
  onZoomChange?: (zoomed: boolean) => void;
};

const MAX = 5;
const DOUBLE = 2.5;
const EASE = { duration: 220 };

export function ZoomableImage({ uri, width, height, onZoomChange }: Props) {
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);

  // Drag only while zoomed: otherwise a horizontal swipe belongs to the page pager.
  const [zoomed, setZoomed] = useState(false);
  const report = (z: boolean) => {
    setZoomed(z);
    onZoomChange?.(z);
  };

  /** Keeps the zoomed page covering the view: no empty band at an edge. */
  const clamp = (v: number, s: number, size: number) => {
    'worklet';
    const max = (size * (s - 1)) / 2;
    return Math.min(max, Math.max(-max, v));
  };

  const pinch = Gesture.Pinch()
    .onUpdate((e) => {
      scale.set(Math.min(MAX, Math.max(1, savedScale.get() * e.scale)));
      tx.set(clamp(tx.get(), scale.get(), width));
      ty.set(clamp(ty.get(), scale.get(), height));
    })
    .onEnd(() => {
      savedScale.set(scale.get());
      savedX.set(tx.get());
      savedY.set(ty.get());
      scheduleOnRN(report, scale.get() > 1.01);
    });

  const pan = Gesture.Pan()
    .enabled(zoomed)
    .minPointers(1)
    .averageTouches(true)
    .onUpdate((e) => {
      if (scale.get() <= 1.01) return;
      tx.set(clamp(savedX.get() + e.translationX, scale.get(), width));
      ty.set(clamp(savedY.get() + e.translationY, scale.get(), height));
    })
    .onEnd(() => {
      savedX.set(tx.get());
      savedY.set(ty.get());
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((e) => {
      const zoomIn = scale.get() <= 1.01;
      const next = zoomIn ? DOUBLE : 1;
      // Zoom towards the tapped spot.
      const x = zoomIn ? clamp((width / 2 - e.x) * (DOUBLE - 1), DOUBLE, width) : 0;
      const y = zoomIn ? clamp((height / 2 - e.y) * (DOUBLE - 1), DOUBLE, height) : 0;
      scale.set(withTiming(next, EASE));
      tx.set(withTiming(x, EASE));
      ty.set(withTiming(y, EASE));
      savedScale.set(next);
      savedX.set(x);
      savedY.set(y);
      scheduleOnRN(report, zoomIn);
    });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.get() }, { translateY: ty.get() }, { scale: scale.get() }],
  }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
      <Animated.View style={[{ width, height, overflow: 'hidden' }]} collapsable={false}>
        <Animated.View style={[StyleSheet.absoluteFill, style]}>
          <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="contain" />
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}
