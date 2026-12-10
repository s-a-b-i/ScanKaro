/**
 * Sound preview for the audio tools (expo-audio): play / pause, a seek bar you can tap or drag,
 * and the time. `useClipAudio` also gives the playhead so tools can set trim points there.
 */
import { AudioPlayer, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, Pressable, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { Icon } from '../../Icon';
import { formatMs } from '../../../utils/videoTools';

export function useClipAudio(uri: string | null) {
  const player = useAudioPlayer(uri ? { uri } : null, { updateInterval: 100 });
  const status = useAudioPlayerStatus(player);
  const seek = (ms: number) => {
    void player.seekTo(Math.max(0, ms) / 1000).catch(() => undefined);
  };
  const pause = () => {
    try {
      player.pause();
    } catch {
      // Released.
    }
  };
  return {
    player,
    timeMs: Math.round((status.currentTime ?? 0) * 1000),
    durationMs: Math.round((status.duration ?? 0) * 1000),
    playing: status.playing,
    loaded: status.isLoaded,
    seek,
    pause,
  };
}

export function AudioStage({
  player,
  timeMs,
  durationMs,
  playing,
  title,
}: {
  player: AudioPlayer;
  timeMs: number;
  durationMs: number;
  playing: boolean;
  title?: string;
}) {
  const [width, setWidth] = useState(0);
  const widthRef = useRef(0);
  const [drag, setDrag] = useState<number | null>(null);
  const durRef = useRef(durationMs);
  durRef.current = durationMs;

  const gesture = useMemo(() => {
    const at = (x: number) => (widthRef.current > 0 ? Math.max(0, Math.min(1, x / widthRef.current)) : 0);
    const go = (f: number) => void player.seekTo((f * durRef.current) / 1000).catch(() => undefined);
    const pan = Gesture.Pan()
      .runOnJS(true)
      .minDistance(2)
      .onUpdate((e) => setDrag(at(e.x)))
      .onEnd((e) => go(at(e.x)))
      .onFinalize(() => setDrag(null));
    const tap = Gesture.Tap()
      .runOnJS(true)
      .onEnd((e) => go(at(e.x)));
    return Gesture.Exclusive(pan, tap);
  }, [player]);

  const fraction = drag ?? (durationMs > 0 ? Math.min(1, timeMs / durationMs) : 0);
  const toggle = () => {
    if (playing) player.pause();
    else {
      if (durationMs > 0 && timeMs >= durationMs - 50) void player.seekTo(0).catch(() => undefined);
      player.play();
    }
  };

  return (
    <View className="mt-2 rounded-2xl bg-surface-container px-4 py-4">
      {title ? (
        <View className="mb-2 flex-row items-center">
          <Icon name="audiotrack" size={18} className="text-on-surface-variant" />
          <Text className="ml-2 flex-1 font-inter-semibold text-[14px] text-on-surface" numberOfLines={1}>
            {title}
          </Text>
        </View>
      ) : null}
      <View className="flex-row items-center">
        <Pressable
          onPress={toggle}
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pause' : 'Play'}
          className="h-12 w-12 items-center justify-center rounded-full bg-primary active:opacity-85"
        >
          <Icon name={playing ? 'pause' : 'play-arrow'} size={26} className="text-on-primary" />
        </Pressable>
        <GestureDetector gesture={gesture}>
          <View
            onLayout={(e: LayoutChangeEvent) => {
              widthRef.current = e.nativeEvent.layout.width;
              setWidth(e.nativeEvent.layout.width);
            }}
            className="ml-4 h-11 flex-1 justify-center"
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel="Position"
            accessibilityValue={{ text: `${formatMs(timeMs)} of ${formatMs(durationMs)}` }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(e) => {
              const d = e.nativeEvent.actionName === 'increment' ? 5000 : -5000;
              void player.seekTo(Math.max(0, Math.min(durationMs, timeMs + d)) / 1000).catch(() => undefined);
            }}
          >
            <View className="h-1 overflow-hidden rounded-full bg-outline-variant">
              <View className="h-full bg-primary" style={{ width: fraction * width }} />
            </View>
            {width > 0 ? <View pointerEvents="none" className="absolute h-3.5 w-3.5 rounded-full bg-primary" style={{ left: fraction * width - 7 }} /> : null}
          </View>
        </GestureDetector>
      </View>
      <View className="mt-1 flex-row justify-between pl-16">
        <Text className="font-inter text-[12.5px] text-on-surface-variant">{formatMs(drag !== null ? drag * durationMs : timeMs)}</Text>
        <Text className="font-inter text-[12.5px] text-on-surface-variant">{formatMs(durationMs)}</Text>
      </View>
    </View>
  );
}
