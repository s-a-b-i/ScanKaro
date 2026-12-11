/**
 * The audio half of the media player: one expo-audio player for the whole queue (the source is
 * swapped per track, so lock-screen controls and background playback carry on between tracks).
 *
 * Controls: play/pause, previous/next, seek bar, back/forward 10 s, speed, repeat (off / all /
 * one), shuffle and the queue. Playback continues with the screen off or the app in the
 * background while this screen is open; the notification / lock screen shows the title with
 * play/pause and ±10 s.
 */
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';

import { Spinner } from '../Loaders';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackground } from '../Glass';
import { Icon } from '../Icon';
import { IconName } from '../tools/ToolKit';
import { Scrubber } from './Scrubber';
import { SPEEDS } from './VideoStage';
import { clearResume, getResume, MediaRef, rememberDuration, saveResume } from '../../utils/playbackStore';
import { formatDuration } from '../../utils/toolFiles';

export type Repeat = 'off' | 'all' | 'one';

type Props = {
  item: MediaRef;
  position: string;
  repeat: Repeat;
  shuffle: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  queueSize: number;
  onRepeat: () => void;
  onShuffle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onEnded: () => void;
  onQueue: () => void;
  onBack: () => void;
  onInfo: () => void;
};

const SAVE_EVERY = 5000;

function IconButton({
  icon,
  label,
  onPress,
  active,
  disabled,
  size = 48,
  iconSize = 24,
  state,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
  size?: number;
  iconSize?: number;
  state?: { selected?: boolean };
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, ...state }}
      className={`items-center justify-center rounded-full active:bg-surface-container ${active ? 'bg-primary-container' : ''} ${disabled ? 'opacity-35' : ''}`}
      style={{ width: size, height: size }}
    >
      <Icon name={icon} size={iconSize} className={active ? 'text-on-primary-container' : 'text-on-surface'} />
    </Pressable>
  );
}

export function AudioStage(props: Props) {
  const { item, position, repeat, shuffle, hasPrev, hasNext, queueSize, onRepeat, onShuffle, onPrev, onNext, onEnded, onQueue, onBack, onInfo } = props;
  const insets = useSafeAreaInsets();
  // Created once with the first track; later tracks replace its source.
  const [first] = useState(() => ({ uri: item.uri }));
  const player = useAudioPlayer(first, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const [preview, setPreview] = useState<number | null>(null);
  const [rate, setRate] = useState(1);
  const [resumedFrom, setResumedFrom] = useState<number | null>(null);

  const pos = useRef(0);
  const dur = useRef(0);
  const loaded = useRef<string | null>(null);
  const endedFor = useRef<string | null>(null);
  pos.current = status.currentTime;
  if (status.duration > 0) dur.current = status.duration;

  // Background playback and the audio focus.
  useEffect(() => {
    void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' }).catch(() => undefined);
  }, []);

  // Load the current track (saving where the previous one stopped), resume if it was left midway.
  useEffect(() => {
    let alive = true;
    const prev = loaded.current;
    if (prev && prev !== item.uri) {
      void saveResume(prev, pos.current, dur.current);
      player.replace({ uri: item.uri });
      pos.current = 0;
      dur.current = 0;
    }
    loaded.current = item.uri;
    endedFor.current = null;
    setResumedFrom(null);
    void getResume(item.uri).then(async (r) => {
      if (!alive) return;
      if (r) {
        try {
          await player.seekTo(r.position);
          setResumedFrom(r.position);
        } catch {
          // Start from the beginning then.
        }
      }
      if (!alive) return;
      player.setPlaybackRate(rate);
      player.play();
    });
    try {
      if (prev) player.updateLockScreenMetadata({ title: item.title, albumTitle: 'OmniKit' });
      else player.setActiveForLockScreen(true, { title: item.title, albumTitle: 'OmniKit' }, { showSeekBackward: true, showSeekForward: true });
    } catch {
      // Lock-screen controls are a nicety.
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.uri]);

  useEffect(() => {
    player.loop = repeat === 'one';
  }, [player, repeat]);

  useEffect(() => {
    if (status.duration > 0) void rememberDuration(item.uri, status.duration);
  }, [status.duration, item.uri]);

  // Track finished: on to the next one. Only on the change to "finished": right after a switch
  // the status still says the previous track finished.
  const wasFinished = useRef(false);
  useEffect(() => {
    const finished = status.didJustFinish;
    const edge = finished && !wasFinished.current;
    wasFinished.current = finished;
    if (!edge || repeat === 'one' || endedFor.current === item.uri) return;
    endedFor.current = item.uri;
    void clearResume(item.uri);
    onEnded();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.didJustFinish]);

  // Remember the position now and then and when paused.
  useEffect(() => {
    if (!status.playing) {
      if (pos.current > 0) void saveResume(item.uri, pos.current, dur.current);
      return;
    }
    const t = setInterval(() => void saveResume(item.uri, pos.current, dur.current), SAVE_EVERY);
    return () => clearInterval(t);
  }, [status.playing, item.uri]);

  // Leaving the player: keep the position and take the controls off the lock screen.
  useEffect(
    () => () => {
      if (loaded.current && pos.current > 0) void saveResume(loaded.current, pos.current, dur.current);
      try {
        player.clearLockScreenControls();
      } catch {
        // The player may already be released.
      }
    },
    [player],
  );

  useEffect(() => {
    if (resumedFrom === null) return;
    const t = setTimeout(() => setResumedFrom(null), 8000);
    return () => clearTimeout(t);
  }, [resumedFrom]);

  const toggle = () => {
    if (status.playing) player.pause();
    else {
      if (status.duration > 0 && status.currentTime >= status.duration - 0.3) void player.seekTo(0);
      player.play();
    }
  };
  const seekTo = useCallback(
    (f: number) => {
      if (dur.current > 0) void player.seekTo(f * dur.current);
    },
    [player],
  );
  const seekBy = (s: number) => void player.seekTo(Math.max(0, Math.min(dur.current || Infinity, status.currentTime + s)));
  const prev = () => {
    // Like every music player: a few seconds in, "previous" goes back to the start of this track.
    if (status.currentTime > 3 || !hasPrev) void player.seekTo(0);
    else onPrev();
  };
  const cycleRate = () => {
    const next = SPEEDS[(SPEEDS.indexOf(rate) + 1) % SPEEDS.length] ?? 1;
    player.setPlaybackRate(next);
    setRate(next);
  };
  const startOver = () => {
    void player.seekTo(0);
    void clearResume(item.uri);
    setResumedFrom(null);
  };

  const duration = status.duration;
  const shownTime = preview !== null ? preview * duration : status.currentTime;
  const repeatLabel = repeat === 'off' ? 'Repeat off' : repeat === 'all' ? 'Repeat all' : 'Repeat one';

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom + 12 }}>
      <View className="h-16 flex-row items-center justify-between px-5">
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Back"
          className="h-12 w-12 items-center justify-center overflow-hidden rounded-full active:opacity-70"
        >
          <GlassBackground radius={24} />
          <Icon name="arrow-back" size={22} className="text-on-surface" />
        </Pressable>
        <Text className="font-inter-semibold text-[15px] text-on-surface-variant">{position || 'Now playing'}</Text>
        <Pressable
          onPress={onInfo}
          accessibilityRole="button"
          accessibilityLabel="File info"
          className="h-12 w-12 items-center justify-center rounded-full active:bg-surface-container"
        >
          <Icon name="info-outline" size={22} className="text-on-surface" />
        </Pressable>
      </View>

      <View className="flex-1 items-center justify-center px-10">
        <Animated.View
          key={item.uri}
          entering={FadeIn.duration(220)}
          className="aspect-square w-full max-w-[300px] items-center justify-center rounded-[32px] bg-primary-container"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Icon name="music-note" size={96} className="text-on-primary-container" />
        </Animated.View>
      </View>

      <View className="px-6">
        <Text accessibilityRole="header" className="text-center font-inter-semibold text-[20px] tracking-[-0.3px] text-on-surface" numberOfLines={2}>
          {item.title}
        </Text>
        {resumedFrom !== null ? (
          <View className="mt-2 flex-row items-center self-center rounded-full bg-surface-container pl-4">
            <Text className="font-inter text-[13px] text-on-surface-variant">Resumed from {formatDuration(resumedFrom)}</Text>
            <Pressable onPress={startOver} accessibilityRole="button" className="ml-1 h-11 justify-center px-4">
              <Text className="font-inter-semibold text-[13px] text-primary">Start over</Text>
            </Pressable>
          </View>
        ) : (
          <View className="mt-2 h-11" />
        )}

        <View className="mt-2">
          <Scrubber
            value={duration > 0 ? status.currentTime / duration : 0}
            onPreview={setPreview}
            onChange={seekTo}
            label="Seek"
            valueText={`${formatDuration(status.currentTime)} of ${formatDuration(duration)}`}
            step={duration > 0 ? Math.min(1, 10 / duration) : 0.05}
            disabled={duration <= 0}
          />
          <View className="flex-row justify-between">
            <Text className="font-inter text-[12.5px] text-on-surface-variant" style={{ fontVariant: ['tabular-nums'] }}>
              {formatDuration(shownTime)}
            </Text>
            <Text className="font-inter text-[12.5px] text-on-surface-variant" style={{ fontVariant: ['tabular-nums'] }}>
              {formatDuration(duration)}
            </Text>
          </View>
        </View>

        <View className="mt-3 flex-row items-center justify-between">
          <IconButton icon="shuffle" label={shuffle ? 'Shuffle on' : 'Shuffle off'} onPress={onShuffle} active={shuffle} disabled={queueSize < 2} state={{ selected: shuffle }} />
          <IconButton icon="skip-previous" label="Previous" onPress={prev} size={52} iconSize={32} />
          <Pressable
            onPress={toggle}
            accessibilityRole="button"
            accessibilityLabel={status.playing ? 'Pause' : 'Play'}
            className="h-[72px] w-[72px] items-center justify-center rounded-full bg-primary active:opacity-85"
          >
            {!status.isLoaded || status.isBuffering ? (
              <Spinner size={30} color="#ffffff" />
            ) : (
              <Icon name={status.playing ? 'pause' : 'play-arrow'} size={38} className="text-on-primary" />
            )}
          </Pressable>
          <IconButton icon="skip-next" label="Next" onPress={onNext} disabled={!hasNext} size={52} iconSize={32} />
          <IconButton
            icon={repeat === 'one' ? 'repeat-one' : 'repeat'}
            label={`${repeatLabel}. Tap to change.`}
            onPress={onRepeat}
            active={repeat !== 'off'}
          />
        </View>

        <View className="mt-3 flex-row items-center justify-between">
          <Pressable
            onPress={cycleRate}
            accessibilityRole="button"
            accessibilityLabel={`Speed ${rate} times. Tap to change.`}
            className="h-11 min-w-[64px] items-center justify-center rounded-full bg-surface-container px-3 active:bg-surface-container-high"
          >
            <Text className="font-inter-semibold text-[14px] text-on-surface">{rate}×</Text>
          </Pressable>
          <View className="flex-row">
            <IconButton icon="replay-10" label="Back 10 seconds" onPress={() => seekBy(-10)} />
            <IconButton icon="forward-10" label="Forward 10 seconds" onPress={() => seekBy(10)} />
          </View>
          <Pressable
            onPress={onQueue}
            accessibilityRole="button"
            accessibilityLabel={`Queue, ${queueSize} ${queueSize === 1 ? 'item' : 'items'}`}
            className="h-11 flex-row items-center gap-1.5 rounded-full bg-surface-container px-3 active:bg-surface-container-high"
          >
            <Icon name="queue-music" size={20} className="text-on-surface" />
            <Text className="font-inter-semibold text-[14px] text-on-surface">{queueSize}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
