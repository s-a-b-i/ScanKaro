/**
 * Two-handle range bar for trimming: drag either handle, tap the bar to move the playhead.
 * Shows the start, end and length under it. `mode="remove"` colours the range as the part that
 * goes (for cutting out a middle section). Screen readers can step each handle by a second.
 */
import { useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { formatMs } from '../../../utils/videoTools';

type Props = {
  durationMs: number;
  startMs: number;
  endMs: number;
  onChange: (startMs: number, endMs: number) => void;
  /** Called when a handle is let go or the bar is tapped (to seek the preview there). */
  onSeek?: (ms: number) => void;
  playheadMs?: number;
  minSpanMs?: number;
  /** Longest allowed range (e.g. a GIF's 10 s); the other handle follows. */
  maxSpanMs?: number;
  mode?: 'keep' | 'remove';
};

const HANDLE = 24;

export function RangeBar({ durationMs, startMs, endMs, onChange, onSeek, playheadMs, minSpanMs = 300, maxSpanMs, mode = 'keep' }: Props) {
  const [width, setWidth] = useState(0);
  const widthRef = useRef(0);
  const latest = useRef({ startMs, endMs, durationMs });
  latest.current = { startMs, endMs, durationMs };
  const origin = useRef({ startMs: 0, endMs: 0 });
  const [active, setActive] = useState<'start' | 'end' | null>(null);

  const onLayout = (e: LayoutChangeEvent) => {
    widthRef.current = e.nativeEvent.layout.width;
    setWidth(e.nativeEvent.layout.width);
  };

  const gestures = useMemo(() => {
    const toMs = (px: number) => (widthRef.current > 0 ? (px / widthRef.current) * latest.current.durationMs : 0);
    const clampRange = (s: number, e: number, moving: 'start' | 'end') => {
      const d = latest.current.durationMs;
      const gap = Math.min(minSpanMs, d);
      s = Math.max(0, Math.min(s, d));
      e = Math.max(0, Math.min(e, d));
      if (moving === 'start') {
        s = Math.min(s, e - gap);
        s = Math.max(0, s);
        if (maxSpanMs && e - s > maxSpanMs) e = s + maxSpanMs;
      } else {
        e = Math.max(e, s + gap);
        e = Math.min(d, e);
        if (maxSpanMs && e - s > maxSpanMs) s = e - maxSpanMs;
      }
      return [Math.round(s), Math.round(e)] as const;
    };
    const handle = (which: 'start' | 'end') =>
      Gesture.Pan()
        .runOnJS(true)
        .minDistance(1)
        .hitSlop({ left: 14, right: 14, top: 12, bottom: 12 })
        .onBegin(() => {
          origin.current = { startMs: latest.current.startMs, endMs: latest.current.endMs };
          setActive(which);
        })
        .onUpdate((e) => {
          const delta = toMs(e.translationX);
          const [s, en] =
            which === 'start'
              ? clampRange(origin.current.startMs + delta, origin.current.endMs, 'start')
              : clampRange(origin.current.startMs, origin.current.endMs + delta, 'end');
          onChange(s, en);
        })
        .onEnd(() => {
          onSeek?.(which === 'start' ? latest.current.startMs : latest.current.endMs);
        })
        .onFinalize(() => setActive(null));
    const tap = Gesture.Tap()
      .runOnJS(true)
      .onEnd((e) => onSeek?.(Math.max(0, Math.min(latest.current.durationMs, toMs(e.x)))));
    return { start: handle('start'), end: handle('end'), tap };
  }, [onChange, onSeek, minSpanMs, maxSpanMs]);

  const x = (ms: number) => (durationMs > 0 ? (ms / durationMs) * width : 0);
  const step = (which: 'start' | 'end', delta: number) => {
    if (which === 'start') onChange(Math.max(0, Math.min(startMs + delta, endMs - minSpanMs)), endMs);
    else onChange(startMs, Math.min(durationMs, Math.max(endMs + delta, startMs + minSpanMs)));
  };
  const range = mode === 'keep' ? 'bg-primary/25' : 'bg-[#D93025]/30';
  const edge = mode === 'keep' ? 'bg-primary' : 'bg-[#D93025]';

  const handleView = (which: 'start' | 'end') => (
    <GestureDetector gesture={which === 'start' ? gestures.start : gestures.end}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={which === 'start' ? 'Start' : 'End'}
        accessibilityValue={{ text: formatMs(which === 'start' ? startMs : endMs, true) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => step(which, e.nativeEvent.actionName === 'increment' ? 1000 : -1000)}
        style={{
          position: 'absolute',
          left: x(which === 'start' ? startMs : endMs) - HANDLE / 2,
          top: 0,
          bottom: 0,
          width: HANDLE,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View className={`h-14 w-[14px] items-center justify-center rounded-md ${edge}`} style={{ transform: [{ scale: active === which ? 1.12 : 1 }] }}>
          <View className="h-5 w-[3px] rounded-full bg-[#ffffff]" />
        </View>
      </View>
    </GestureDetector>
  );

  return (
    <View>
      <View style={{ paddingHorizontal: HANDLE / 2 }}>
        <GestureDetector gesture={gestures.tap}>
          <View onLayout={onLayout} className="h-16 justify-center">
            <View className="h-11 rounded-lg bg-surface-container-high" />
            {width > 0 ? (
              <>
                {mode === 'keep' ? (
                  <>
                    <View className="absolute h-11 rounded-l-lg bg-black/25" style={{ left: 0, width: x(startMs) }} />
                    <View className="absolute h-11 rounded-r-lg bg-black/25" style={{ left: x(endMs), right: 0 }} />
                  </>
                ) : null}
                <View className={`absolute h-11 ${range}`} style={{ left: x(startMs), width: Math.max(0, x(endMs) - x(startMs)) }} />
                {playheadMs !== undefined ? (
                  <View pointerEvents="none" className="absolute h-14 w-[2px] rounded-full bg-on-surface" style={{ left: x(Math.min(durationMs, Math.max(0, playheadMs))) - 1 }} />
                ) : null}
                {handleView('start')}
                {handleView('end')}
              </>
            ) : null}
          </View>
        </GestureDetector>
      </View>
      <View className="mt-1 flex-row justify-between px-1">
        <Text className="font-inter text-[13px] text-on-surface-variant">{formatMs(startMs, true)}</Text>
        <Text className="font-inter-semibold text-[13px] text-on-surface">
          {mode === 'keep' ? 'Keep' : 'Remove'} {formatMs(endMs - startMs, true)}
        </Text>
        <Text className="font-inter text-[13px] text-on-surface-variant">{formatMs(endMs, true)}</Text>
      </View>
    </View>
  );
}
