/**
 * Shared motion for the app, on Reanimated (UI thread). Keep motion small and purposeful:
 *  - press feedback: things you tap give a little (scale 0.97, ~120 ms)
 *  - entrances: a tab's sections fade up in a short stagger when it first opens
 *  - list changes: removed rows fade out and the rest close the gap
 * Everything is skipped or settles instantly when the phone's Reduce Motion is on.
 */
import { ReactNode, useEffect } from 'react';
import { Platform, Pressable, PressableProps, StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

/** Strong ease-out for UI (enter and settle). */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

const PRESS_IN = { duration: 110, easing: EASE_OUT };
const PRESS_OUT = { duration: 160, easing: EASE_OUT };

/** Press feedback for any wrapper: spread `handlers` on the Pressable, `style` on an Animated.View. */
export function usePressScale(scale = 0.97) {
  const reduced = useReducedMotion();
  const s = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
  const handlers = {
    onPressIn: () => {
      if (!reduced) s.set(withTiming(scale, PRESS_IN));
    },
    onPressOut: () => s.set(withTiming(1, PRESS_OUT)),
  };
  return { style, handlers };
}

type PressScaleProps = PressableProps & {
  children: ReactNode;
  /** Layout for the moving wrapper (flex, margins, width), since it sits outside the Pressable. */
  wrapperStyle?: StyleProp<ViewStyle>;
  scale?: number;
  className?: string;
};

/** A Pressable that gives a little when touched (feedback on press-in, action on release). */
export function PressScale({ children, wrapperStyle, scale, onPressIn, onPressOut, ...props }: PressScaleProps) {
  const { style, handlers } = usePressScale(scale);
  return (
    <Animated.View style={[wrapperStyle, style]}>
      <Pressable
        {...props}
        onPressIn={(e) => {
          handlers.onPressIn();
          onPressIn?.(e);
        }}
        onPressOut={(e) => {
          handlers.onPressOut();
          onPressOut?.(e);
        }}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

/*
 * Entrances are driven by a shared value (opacity + transform only), NOT Reanimated's
 * `entering` layout animations: on web those can leave a view absolutely positioned
 * (sections stacking on top of each other) and throw during Fast Refresh.
 */
type AppearProps = {
  children?: ReactNode;
  /** 'up': fade and rise 12px. 'fade': opacity only. 'zoom': fade and grow from 90%. */
  from?: 'up' | 'fade' | 'zoom';
  delay?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
  pointerEvents?: 'auto' | 'none' | 'box-none' | 'box-only';
};

/** Plays a short entrance once, when it mounts. Remount (change `key`) to replay. */
export function Appear({ children, from = 'up', delay = 0, duration = 380, style, pointerEvents }: AppearProps) {
  const reduced = useReducedMotion();
  const p = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    p.set(withDelay(delay, withTiming(1, { duration, easing: EASE_OUT })));
  }, [delay, duration, p, reduced]);
  const anim = useAnimatedStyle(() => {
    const v = p.get();
    if (from === 'fade') return { opacity: v };
    if (from === 'zoom') return { opacity: v, transform: [{ scale: 0.9 + 0.1 * v }] };
    return { opacity: v, transform: [{ translateY: (1 - v) * 12 }] };
  });
  return (
    <Animated.View pointerEvents={pointerEvents} style={[style, anim]}>
      {children}
    </Animated.View>
  );
}

/** Section entrance in a short stagger by `index` (keep indexes small: 0-8). */
export function Enter({ index = 0, children, style }: { index?: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <Appear delay={Math.min(index, 8) * 55} style={style}>
      {children}
    </Appear>
  );
}

const native = Platform.OS !== 'web';

/** Removed rows fade out (phone only; web layout animations are unreliable). */
export const fadeOut = native ? FadeOut.duration(160) : undefined;

/** Rows closing the gap when one is removed (phone only). */
export const listLayout = native ? LinearTransition.duration(240).easing(EASE_OUT) : undefined;
