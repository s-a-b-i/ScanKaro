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
  primary: '#135c9b',
  s0: '#ffffff',
  s1: '#f5f9fc',
  s2: '#e9f0f6',
  hair: '#e3eef8',
  bg: ['#eef4f9', '#f7fbfe', '#ffffff'],
  skipBg: '#e3edf6',
  dot: '#c6d6e6',
  orbA: '#a9c4f5',
  orbB: '#4fb3ec',
  orbC: '#c4dbf7',
};

export const WELCOME_DARK: WelcomeColors = {
  ink: '#e6eef5',
  muted: '#9db0c2',
  primary: '#62c0f2',
  s0: '#132029',
  s1: '#172631',
  s2: '#1c2d3a',
  hair: '#2a3d4d',
  bg: ['#112130', '#0d1923', '#0b141d'],
  skipBg: '#1c2d3a',
  dot: '#2a3d4d',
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
