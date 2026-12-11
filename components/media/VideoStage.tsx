/**
 * The video half of the media player: expo-video with our own controls drawn over the picture.
 * Tap the video to show or hide them; they fade out on their own while playing.
 *
 * Controls: play/pause, back/forward 10 s, previous/next (with a queue), seek bar with times,
 * speed (0.5×–2×), mute and volume, fullscreen (expo-video's native fullscreen, which turns to
 * landscape for wide videos and has its own controls) and an info sheet. Where playback stopped is
 * remembered and offered again next time.
 */
import { useEventListener } from 'expo';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView } from 'expo-video';

import { Spinner } from '../Loaders';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../Icon';
import { IconName } from '../tools/ToolKit';
import { Scrubber } from './Scrubber';
import { DetailsSheet } from './Sheets';
import { itemSize } from '../../utils/mediaLibrary';
import { clearResume, getResume, MediaRef, rememberDuration, saveResume } from '../../utils/playbackStore';
import { formatDuration, formatSize } from '../../utils/toolFiles';

export const SPEEDS = [0.5, 1, 1.5, 2];
const HIDE_AFTER = 3500;
const SAVE_EVERY = 5000;

type Props = {
  item: MediaRef;
  position: string;
  loop: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onEnded: () => void;
  onBack: () => void;
};

function RoundButton({ icon, label, onPress, size = 48, iconSize = 26, disabled }: { icon: IconName; label: string; onPress: () => void; size?: number; iconSize?: number; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={4}
      className={`items-center justify-center rounded-full active:bg-white/20 ${disabled ? 'opacity-30' : ''}`}
      style={{ width: size, height: size }}
    >
      <Icon name={icon} size={iconSize} color="#ffffff" dim={false} />
    </Pressable>
  );
}

export function VideoStage({ item, position, loop, hasPrev, hasNext, onPrev, onNext, onEnded, onBack }: Props) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const view = useRef<VideoView>(null);

  const player = useVideoPlayer({ uri: item.uri, metadata: { title: item.title } }, (p) => {
    p.timeUpdateEventInterval = 0.25;
    p.keepScreenOnWhilePlaying = true;
  });

  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [duration, setDuration] = useState(0);
  const [status, setStatus] = useState<'idle' | 'loading' | 'readyToPlay' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [resumedFrom, setResumedFrom] = useState<number | null>(null);
  const [info, setInfo] = useState(false);
  const [shown, setShown] = useState(true);

  const pos = useRef(0);
  const dur = useRef(0);

  useEventListener(player, 'playingChange', ({ isPlaying }) => setPlaying(isPlaying));
  useEventListener(player, 'timeUpdate', ({ currentTime, bufferedPosition }) => {
    pos.current = currentTime;
    setTime(currentTime);
    setBuffered(bufferedPosition);
  });
  useEventListener(player, 'statusChange', ({ status: s, error: e }) => {
    setStatus(s);
    if (e) setError(e.message);
    if (s === 'readyToPlay' && player.duration > 0) {
      dur.current = player.duration;
      setDuration(player.duration);
    }
  });
  useEventListener(player, 'sourceLoad', ({ duration: d, availableVideoTracks }) => {
    if (d > 0) {
      dur.current = d;
      setDuration(d);
      void rememberDuration(item.uri, d);
    }
    const t = availableVideoTracks.find((v) => v.size?.width) ?? null;
    if (t) setSize(t.size);
  });
  useEventListener(player, 'videoTrackChange', ({ videoTrack }) => {
    if (videoTrack?.size?.width) setSize(videoTrack.size);
  });
  useEventListener(player, 'playbackRateChange', ({ playbackRate }) => setRate(playbackRate));
  useEventListener(player, 'volumeChange', ({ volume: v }) => setVolume(v));
  useEventListener(player, 'mutedChange', ({ muted: m }) => setMuted(m));
  useEventListener(player, 'playToEnd', () => {
    if (loop) return;
    setShown(true);
    void clearResume(item.uri);
    onEnded();
  });

  useEffect(() => {
    player.loop = loop;
  }, [player, loop]);

  // Start: from where it was left, if anywhere.
  useEffect(() => {
    let alive = true;
    void getResume(item.uri).then((r) => {
      if (!alive) return;
      if (r) {
        player.currentTime = r.position;
        pos.current = r.position;
        setResumedFrom(r.position);
      }
      player.play();
    });
    return () => {
      alive = false;
    };
  }, [player, item.uri]);

  // Remember the position now and then, on pause and on the way out.
  useEffect(() => {
    if (!playing) {
      if (pos.current > 0) void saveResume(item.uri, pos.current, dur.current);
      return;
    }
    const t = setInterval(() => void saveResume(item.uri, pos.current, dur.current), SAVE_EVERY);
    return () => clearInterval(t);
  }, [playing, item.uri]);
  useEffect(() => {
    const uri = item.uri;
    return () => {
      if (pos.current > 0) void saveResume(uri, pos.current, dur.current);
    };
  }, [item.uri]);

  useEffect(() => {
    if (resumedFrom === null) return;
    const t = setTimeout(() => setResumedFrom(null), 8000);
    return () => clearTimeout(t);
  }, [resumedFrom]);

  // Controls: shown, then faded out while playing.
  const [poke, setPoke] = useState(0);
  const opacity = useSharedValue(1);
  const fadeStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  useEffect(() => {
    opacity.value = reduced ? (shown ? 1 : 0) : withTiming(shown ? 1 : 0, { duration: 180 });
  }, [shown, reduced, opacity]);
  useEffect(() => {
    if (!shown || !playing || preview !== null || info) return;
    const t = setTimeout(() => setShown(false), HIDE_AFTER);
    return () => clearTimeout(t);
  }, [shown, playing, preview, info, poke]);
  const touch = useCallback(() => setPoke((n) => n + 1), []);

  const toggle = () => {
    touch();
    if (playing) player.pause();
    else {
      if (duration > 0 && pos.current >= duration - 0.3) player.replay();
      else player.play();
    }
  };
  const seekBy = (s: number) => {
    touch();
    player.seekBy(s);
  };
  const seekTo = useCallback(
    (f: number) => {
      touch();
      if (dur.current > 0) {
        player.currentTime = f * dur.current;
        pos.current = f * dur.current;
        setTime(f * dur.current);
      }
    },
    [player, touch],
  );
  const cycleRate = () => {
    touch();
    const next = SPEEDS[(SPEEDS.indexOf(rate) + 1) % SPEEDS.length] ?? 1;
    player.playbackRate = next;
    setRate(next);
  };
  const setVol = useCallback(
    (v: number) => {
      touch();
      player.volume = v;
      setVolume(v);
      if (v > 0 && player.muted) player.muted = false;
    },
    [player, touch],
  );
  const toggleMute = () => {
    touch();
    player.muted = !muted;
    setMuted(!muted);
  };
  const startOver = () => {
    touch();
    player.currentTime = 0;
    pos.current = 0;
    setResumedFrom(null);
    void clearResume(item.uri);
    player.play();
  };

  const wide = size ? size.width >= size.height : true;
  const shownTime = preview !== null ? preview * duration : time;
  const fileSize = itemSize({ uri: item.uri });

  return (
    <View className="flex-1 bg-black">
      <StatusBar style="light" hidden={!shown} />
      <VideoView
        ref={view}
        player={player}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
        contentFit="contain"
        nativeControls={false}
        fullscreenOptions={{ enable: true, orientation: wide ? 'landscape' : 'default' }}
      />

      {/* Tap anywhere to show or hide the controls. */}
      <Pressable
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
        onPress={() => setShown((s) => !s)}
        accessibilityLabel={shown ? 'Hide controls' : 'Show controls'}
        accessibilityRole="button"
      />

      {status === 'loading' ? (
        <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
          <Spinner size={44} color="#ffffff" />
        </View>
      ) : null}

      {status === 'error' ? (
        <View pointerEvents="none" className="absolute inset-x-8 top-1/3 items-center">
          <Icon name="error-outline" size={36} color="#ffffff" />
          <Text className="mt-3 text-center font-inter-semibold text-[16px] text-white">This video can't be played</Text>
          {error ? <Text className="mt-1 text-center font-inter text-[13px] text-white/70">{error}</Text> : null}
        </View>
      ) : null}

      <Animated.View
        pointerEvents={shown ? 'box-none' : 'none'}
        style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }, fadeStyle]}
        accessibilityElementsHidden={!shown}
        importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
      >
        {/* Top: back, title, info */}
        <View className="flex-row items-center bg-black/45 px-2 pb-2" style={{ paddingTop: insets.top + 4 }}>
          <RoundButton icon="arrow-back" label="Back" onPress={onBack} iconSize={24} />
          <View className="flex-1 px-1">
            <Text className="font-inter-semibold text-[16px] text-white" numberOfLines={1}>
              {item.title}
            </Text>
            {position ? <Text className="font-inter text-[12px] text-white/70">{position}</Text> : null}
          </View>
          <RoundButton icon="info-outline" label="Video info" onPress={() => setInfo(true)} iconSize={24} />
        </View>

        {/* Middle: previous, back 10, play/pause, forward 10, next */}
        <View className="flex-1 flex-row items-center justify-center gap-3" pointerEvents="box-none">
          {hasPrev || hasNext ? <RoundButton icon="skip-previous" label="Previous" onPress={onPrev} disabled={!hasPrev} /> : null}
          <RoundButton icon="replay-10" label="Back 10 seconds" onPress={() => seekBy(-10)} size={56} iconSize={30} />
          <Pressable
            onPress={toggle}
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Pause' : 'Play'}
            className="h-[72px] w-[72px] items-center justify-center rounded-full bg-black/45 active:bg-black/60"
          >
            <Icon name={playing ? 'pause' : 'play-arrow'} size={40} color="#ffffff" dim={false} />
          </Pressable>
          <RoundButton icon="forward-10" label="Forward 10 seconds" onPress={() => seekBy(10)} size={56} iconSize={30} />
          {hasPrev || hasNext ? <RoundButton icon="skip-next" label="Next" onPress={onNext} disabled={!hasNext} /> : null}
        </View>

        {/* Bottom: resume note, seek bar, speed / volume / fullscreen */}
        <View className="bg-black/45 px-4 pt-2" style={{ paddingBottom: insets.bottom + 8 }}>
          {resumedFrom !== null ? (
            <View className="mb-2 flex-row items-center self-start rounded-full bg-white/15 pl-4">
              <Text className="font-inter text-[13px] text-white">Resumed from {formatDuration(resumedFrom)}</Text>
              <Pressable onPress={startOver} accessibilityRole="button" className="ml-1 h-11 justify-center px-4">
                <Text className="font-inter-semibold text-[13px] text-white underline">Start over</Text>
              </Pressable>
            </View>
          ) : null}
          <View className="flex-row items-center">
            <Text className="w-14 font-inter text-[12.5px] text-white" style={{ fontVariant: ['tabular-nums'] }}>
              {formatDuration(shownTime)}
            </Text>
            <View className="flex-1">
              <Scrubber
                value={duration > 0 ? time / duration : 0}
                buffered={duration > 0 ? buffered / duration : undefined}
                onPreview={setPreview}
                onChange={seekTo}
                label="Seek"
                valueText={`${formatDuration(time)} of ${formatDuration(duration)}`}
                step={duration > 0 ? Math.min(1, 10 / duration) : 0.05}
                onDark
                disabled={duration <= 0}
              />
            </View>
            <Text className="w-14 text-right font-inter text-[12.5px] text-white" style={{ fontVariant: ['tabular-nums'] }}>
              {formatDuration(duration)}
            </Text>
          </View>
          <View className="flex-row items-center">
            <Pressable
              onPress={cycleRate}
              accessibilityRole="button"
              accessibilityLabel={`Speed ${rate} times. Tap to change.`}
              className="h-11 min-w-[56px] items-center justify-center rounded-full px-3 active:bg-white/20"
            >
              <Text className="font-inter-semibold text-[14px] text-white">{rate}×</Text>
            </Pressable>
            <RoundButton
              icon={muted || volume === 0 ? 'volume-off' : volume < 0.5 ? 'volume-down' : 'volume-up'}
              label={muted ? 'Unmute' : 'Mute'}
              onPress={toggleMute}
              iconSize={22}
            />
            <View className="flex-1 pr-2">
              <Scrubber
                value={muted ? 0 : volume}
                onChange={setVol}
                label="Volume"
                valueText={`${Math.round((muted ? 0 : volume) * 100)} percent`}
                step={0.1}
                onDark
              />
            </View>
            <RoundButton
              icon="fullscreen"
              label="Full screen"
              onPress={() => {
                touch();
                void view.current?.enterFullscreen();
              }}
              iconSize={26}
            />
          </View>
        </View>
      </Animated.View>

      <DetailsSheet
        visible={info}
        title={item.title}
        onClose={() => {
          setInfo(false);
          touch();
        }}
        rows={[
          { label: 'Size', value: fileSize ? formatSize(fileSize) : 'Unknown' },
          { label: 'Resolution', value: size ? `${size.width} × ${size.height}` : 'Unknown' },
          { label: 'Duration', value: duration > 0 ? formatDuration(duration) : 'Unknown' },
          { label: 'Speed', value: `${rate}×` },
          { label: 'Path', value: safeDecode(item.uri.replace(/^file:\/\//, '')) },
        ]}
      />
    </View>
  );
}

function safeDecode(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
