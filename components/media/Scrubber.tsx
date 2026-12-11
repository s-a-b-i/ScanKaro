/**
 * A horizontal slider for the seek bar and the volume: tap or drag anywhere on it. The track is
 * thin but the touch area is 44 pt tall. Screen readers get it as an adjustable control (swipe
 * up / down steps it).
 */
import { useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

type Props = {
  /** 0..1 */
  value: number;
  /** While dragging (to show the time under the finger). */
  onPreview?: (fraction: number | null) => void;
  /** Where the user let go or tapped. */
  onChange: (fraction: number) => void;
  label: string;
  /** Read out by screen readers, e.g. "1:20 of 3:45". */
  valueText: string;
  /** Step for the screen reader's increment / decrement. */
  step?: number;
  /** Buffered part (0..1), drawn lighter behind the played part. */
  buffered?: number;
  /** For drawing over video: light colours instead of the theme's. */
  onDark?: boolean;
  disabled?: boolean;
};

const clamp = (v: number) => Math.max(0, Math.min(1, v));

export function Scrubber({ value, onPreview, onChange, label, valueText, step = 0.05, buffered, onDark, disabled }: Props) {
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const widthRef = useRef(0);

  const onLayout = (e: LayoutChangeEvent) => {
    widthRef.current = e.nativeEvent.layout.width;
    setWidth(e.nativeEvent.layout.width);
  };

  const gesture = useMemo(() => {
    const at = (x: number) => (widthRef.current > 0 ? clamp(x / widthRef.current) : 0);
    const pan = Gesture.Pan()
      .runOnJS(true)
      .enabled(!disabled)
      .minDistance(2)
      .onStart((e) => {
        const f = at(e.x);
        setDrag(f);
        onPreview?.(f);
      })
      .onUpdate((e) => {
        const f = at(e.x);
        setDrag(f);
        onPreview?.(f);
      })
      .onEnd((e) => {
        onChange(at(e.x));
      })
      .onFinalize(() => {
        setDrag(null);
        onPreview?.(null);
      });
    const tap = Gesture.Tap()
      .runOnJS(true)
      .enabled(!disabled)
      .onEnd((e) => onChange(at(e.x)));
    return Gesture.Exclusive(pan, tap);
  }, [disabled, onChange, onPreview]);

  const shown = clamp(drag ?? value);
  const track = onDark ? 'rgba(255,255,255,0.28)' : undefined;
  const fill = onDark ? '#ffffff' : undefined;

  return (
    <GestureDetector gesture={gesture}>
      <View
        onLayout={onLayout}
        className={`h-11 justify-center ${disabled ? 'opacity-40' : ''}`}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: valueText }}
        accessibilityState={{ disabled: !!disabled }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'increment') onChange(clamp(value + step));
          if (e.nativeEvent.actionName === 'decrement') onChange(clamp(value - step));
        }}
      >
        <View className={`h-1 overflow-hidden rounded-full ${onDark ? '' : 'bg-outline-variant'}`} style={track ? { backgroundColor: track } : undefined}>
          {buffered !== undefined && width > 0 ? (
            <View
              className={onDark ? '' : 'bg-on-surface-variant/30'}
              style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: clamp(buffered) * width, ...(onDark ? { backgroundColor: 'rgba(255,255,255,0.45)' } : null) }}
            />
          ) : null}
          <View
            className={onDark ? '' : 'bg-primary'}
            style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: shown * width, ...(fill ? { backgroundColor: fill } : null) }}
          />
        </View>
        {width > 0 ? (
          <View
            pointerEvents="none"
            className={onDark ? '' : 'bg-primary'}
            style={{
              position: 'absolute',
              left: shown * width - (drag !== null ? 9 : 7),
              width: drag !== null ? 18 : 14,
              height: drag !== null ? 18 : 14,
              borderRadius: 9,
              ...(fill ? { backgroundColor: fill } : null),
            }}
          />
        ) : null}
      </View>
    </GestureDetector>
  );
}
