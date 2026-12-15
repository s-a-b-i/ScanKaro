import { useCallback, useState } from 'react';
import { type LayoutChangeEvent, useWindowDimensions } from 'react-native';

/**
 * The real size of a full-screen view, measured by layout.
 *
 * Not useWindowDimensions alone: on many Android phones it leaves out the status bar and/or
 * the navigation bar (it varies by phone, Android version and gesture/button navigation),
 * while the camera preview fills the whole screen. Mapping the live page outline with the
 * smaller window size shrank it toward the top-left of the page (measured on a Nokia C31:
 * 1522 px reported for a 1600 px screen, outline up to 56 px off at the bottom).
 * Attach `onLayout` to the view the camera fills; until it reports, the window size is used.
 */
export function useViewSize() {
  const win = useWindowDimensions();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setSize((s) => (s && Math.abs(s.width - width) < 0.5 && Math.abs(s.height - height) < 0.5 ? s : { width, height }));
    }
  }, []);
  return { width: size?.width ?? win.width, height: size?.height ?? win.height, onLayout };
}
