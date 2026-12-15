/**
 * DoItAll's loaders, in place of Android's grey spinner:
 *  - BrandLoader: the logo's four tiles light up one after another (full-screen waits).
 *  - Spinner: a small brand-coloured arc that turns (buttons, list rows). Takes the same props
 *    as ActivityIndicator, so it can stand in for it.
 *  - Skeleton / SkeletonRows: soft shimmering blocks where content is about to appear.
 */
import { useEffect } from 'react';
import { DimensionValue, StyleProp, View, ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { useTheme } from '../constants/theme';

const BLUE = '#2563eb';

function useClock(duration: number) {
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    t.set(withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(t);
  }, [duration, reduced, t]);
  return t;
}

/** One of the logo's four tiles; it grows and brightens on its turn. */
function Tile({ t, i, size, circle }: { t: SharedValue<number>; i: number; size: number; circle: boolean }) {
  const order = [0, 1, 3, 2][i]; // clockwise: top-left, top-right, bottom-right, bottom-left
  const s = useAnimatedStyle(() => {
    const phase = (t.get() * 4 - order + 4) % 4; // 0..4, this tile's turn at 0..1
    const v = phase < 1 ? Math.sin(phase * Math.PI) : 0;
    return { opacity: 0.35 + 0.65 * v, transform: [{ scale: 0.82 + 0.22 * v }] };
  });
  const colors = [BLUE, '#60a5fa', BLUE, '#60a5fa'];
  return (
    <Animated.View
      style={[{ width: size, height: size, borderRadius: circle ? size / 2 : size * 0.28, backgroundColor: colors[i] }, s]}
    />
  );
}

export function BrandLoader({ size = 44 }: { size?: number }) {
  const t = useClock(1300);
  const gap = size * 0.12;
  const cell = (size - gap) / 2;
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ width: size, height: size, gap, flexDirection: 'row', flexWrap: 'wrap' }}>
      {[0, 1, 2, 3].map((i) => (
        <Tile key={i} t={t} i={i} size={cell} circle={i === 1} />
      ))}
    </View>
  );
}

/** A turning brand-coloured arc. `size` as ActivityIndicator ("small" | "large" | number). */
export function Spinner({ size = 'small', color, style }: { size?: 'small' | 'large' | number; color?: string; style?: StyleProp<ViewStyle> }) {
  const px = typeof size === 'number' ? size : size === 'large' ? 36 : 20;
  const t = useClock(900);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${t.get() * 360}deg` }] }));
  const stroke = Math.max(2, px / 9);
  const r = (px - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <Animated.View accessibilityRole="progressbar" accessibilityLabel="Loading" style={[{ width: px, height: px }, spin, style]}>
      <Svg width={px} height={px}>
        <Circle cx={px / 2} cy={px / 2} r={r} stroke={color ?? BLUE} strokeOpacity={0.15} strokeWidth={stroke} fill="none" />
        <Circle
          cx={px / 2}
          cy={px / 2}
          r={r}
          stroke={color ?? BLUE}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${c * 0.3} ${c}`}
        />
      </Svg>
    </Animated.View>
  );
}

/** A shimmering placeholder block. */
export function Skeleton({ width = '100%', height = 14, radius = 8, style }: { width?: DimensionValue; height?: DimensionValue; radius?: number; style?: StyleProp<ViewStyle> }) {
  const { isDark } = useTheme();
  const t = useClock(1100);
  const pulse = useAnimatedStyle(() => ({ opacity: interpolate(Math.sin(t.get() * Math.PI * 2), [-1, 1], [0.45, 1]) }));
  return (
    <Animated.View style={[{ width, height, borderRadius: radius, backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#eceff3' }, pulse, style]} />
  );
}

/** Placeholder list rows: a square picture and two lines of text, `count` times. */
export function SkeletonRows({ count = 5, thumb = 56, round = false }: { count?: number; thumb?: number; round?: boolean }) {
  return (
    <View accessibilityLabel="Loading" style={{ gap: 14, paddingVertical: 6 }}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Skeleton width={thumb} height={thumb} radius={round ? thumb / 2 : 12} />
          <View style={{ flex: 1, marginLeft: 12, gap: 8 }}>
            <Skeleton width={`${70 - (i % 3) * 12}%`} height={13} />
            <Skeleton width={`${45 - (i % 2) * 10}%`} height={11} />
          </View>
        </View>
      ))}
    </View>
  );
}
