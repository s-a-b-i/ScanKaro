/**
 * Shared bits for the welcome screens: the light/dark colours of the little app UIs drawn
 * inside the 3D phone, the fonts, and a looping clock for their animations.
 */
import { useEffect } from 'react';
import { cancelAnimation, Easing, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

export type WelcomeColors = {
  ink: string;
  muted: string;
  primary: string;
  /** Surfaces, lightest to strongest. */
  s0: string;
  s1: string;
  s2: string;
  hair: string;
  /** Screen background gradient, top to bottom. */
  bg: readonly [string, string, string];
  skipBg: string;
  dot: string;
  orbA: string;
  orbB: string;
  orbC: string;
};

export const WELCOME_LIGHT: WelcomeColors = {
  ink: '#16212c',
  muted: '#5a6b7d',
  primary: '#2563eb',
  s0: '#ffffff',
  s1: '#f7f8fa',
  s2: '#f1f3f6',
  hair: '#e5e7eb',
  bg: ['#ffffff', '#ffffff', '#ffffff'],
  skipBg: '#f1f3f6',
  dot: '#cbd5e1',
  orbA: '#a9c4f5',
  orbB: '#4fb3ec',
  orbC: '#c4dbf7',
};

export const WELCOME_DARK: WelcomeColors = {
  ink: '#e6eef5',
  muted: '#9db0c2',
  primary: '#60a5fa',
  s0: '#0f0f0f',
  s1: '#141414',
  s2: '#1c1c1c',
  hair: '#2a2a2a',
  bg: ['#000000', '#000000', '#000000'],
  skipBg: '#1c1c1c',
  dot: '#3a3a3a',
  orbA: '#2c4a72',
  orbB: '#2a8fd6',
  orbC: '#1a3552',
};

export const F = {
  regular: 'InterTight_400Regular',
  medium: 'InterTight_500Medium',
  semibold: 'InterTight_600SemiBold',
  bold: 'InterTight_700Bold',
  heavy: 'InterTight_800ExtraBold',
};

/**
 * A 0..1 clock that repeats every `duration` ms while `active` (the page on screen), and rests
 * at 0 otherwise, so each page's story starts from the beginning when it comes into view.
 * With Reduce Motion on it holds `still` (a good resting frame).
 */
export function useLoop(duration: number, active: boolean, still = 0) {
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? still : 0);
  useEffect(() => {
    if (reduced) {
      t.set(still);
      return;
    }
    cancelAnimation(t);
    t.set(0);
    if (active) t.set(withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(t);
  }, [active, duration, reduced, still, t]);
  return t;
}

/** Plays 0 -> 1 once each time `active` turns on (entrances). */
export function useEnter(active: boolean, duration = 900) {
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    cancelAnimation(t);
    t.set(0);
    if (active) t.set(withTiming(1, { duration, easing: Easing.linear }));
  }, [active, duration, reduced, t]);
  return t;
}

/** Springy "pop" curve for a 0..1 progress: overshoots a little, then settles. Worklet. */
export function pop(p: number) {
  'worklet';
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const c = 1.9;
  const x = p - 1;
  return 1 + (c + 1) * x * x * x + c * x * x;
}
