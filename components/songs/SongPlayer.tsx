/**
 * The Songs player. Plays the full song straight from the internet (its stream address comes
 * from yt-dlp; nothing is downloaded), or a saved song from the phone. A bar at the bottom of
 * the Songs screen shows what is playing; tapping it opens the full player: cover, seek bar,
 * play / pause, stop, back and forward 10 seconds, previous / next, repeat, and Save as MP3.
 * Also on the lock screen and in the notification.
 */
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Modal, Pressable, Text, View } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as VideoFetch from '../../modules/video-fetch';
import { useTheme } from '../../constants/theme';
import { formatDuration } from '../../utils/toolFiles';
import type { SongResult } from '../../utils/videoSites';
import { Icon } from '../Icon';
import { Spinner } from '../Loaders';
import { Scrubber } from '../media/Scrubber';

const GREEN = '#16a34a';

export type PlayItem = {
  id: string;
  title: string;
  artist?: string;
  thumbnail?: string;
  /** A saved song on the phone. */
  localUri?: string;
  /** A song found online (played from its stream). */
  song?: SongResult;
};

type Repeat = 'off' | 'all' | 'one';

/** Stream addresses found this session (they stay valid for hours). */
const streams = new Map<string, { at: number; source: { uri: string; headers?: Record<string, string> } }>();
const STREAM_TTL = 60 * 60 * 1000;

async function sourceFor(item: PlayItem): Promise<{ uri: string; headers?: Record<string, string> }> {
  if (item.localUri) return { uri: item.localUri };
  const song = item.song;
  if (!song) throw new Error('Nothing to play.');
  const hit = streams.get(item.id);
  if (hit && Date.now() - hit.at < STREAM_TTL) return hit.source;
  const s = await VideoFetch.stream(song.url);
  if (!s.url) throw new Error('This song can’t be played right now.');
  const source = { uri: s.url, headers: Object.keys(s.headers ?? {}).length ? s.headers : undefined };
  streams.set(item.id, { at: Date.now(), source });
  return source;
}

export function useSongPlayer() {
  const player = useAudioPlayer(null, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const [queue, setQueue] = useState<PlayItem[]>([]);
  const [index, setIndex] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [repeat, setRepeat] = useState<Repeat>('off');
  const loadSeq = useRef(0);
  const current = index >= 0 ? queue[index] : undefined;

  useEffect(() => {
    void setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' }).catch(() => undefined);
    return () => {
      try {
        player.clearLockScreenControls();
      } catch {
        // already gone
      }
    };
  }, [player]);

  // Load and start the current song.
  useEffect(() => {
    if (!current) return;
    const seq = ++loadSeq.current;
    setLoading(true);
    setNote(null);
    player.pause();
    void (async () => {
      try {
        let source: { uri: string; headers?: Record<string, string> };
        try {
          source = await sourceFor(current);
        } catch (e) {
          // No full stream: the 30-second preview, if the catalogue has one.
          if (!current.song?.preview) throw e;
          source = { uri: current.song.preview };
          if (seq === loadSeq.current) setNote('Playing a 30-second preview: the full song could not be found.');
        }
        if (seq !== loadSeq.current) return;
        player.replace(source);
        player.play();
        try {
          player.setActiveForLockScreen(
            true,
            { title: current.title, artist: current.artist, albumTitle: 'OmniKit', artworkUrl: current.thumbnail },
            { showSeekBackward: true, showSeekForward: true },
          );
        } catch {
          // Lock screen controls are a nicety.
        }
      } catch (e) {
        if (seq === loadSeq.current) setNote(e instanceof Error ? e.message : 'This song can’t be played.');
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    })();
    // Get the next song's address ready, so "next" starts quickly.
    const nextItem = queue[index + 1];
    if (nextItem && !nextItem.localUri) {
      const t = setTimeout(() => void sourceFor(nextItem).catch(() => undefined), 4000);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, index]);

  const playQueue = useCallback((items: PlayItem[], at: number) => {
    setQueue(items);
    setIndex(at);
  }, []);

  const next = useCallback(() => {
    if (!queue.length) return;
    if (index + 1 < queue.length) setIndex(index + 1);
    else if (repeat === 'all') setIndex(0);
  }, [index, queue.length, repeat]);

  const prev = useCallback(() => {
    // Back to the start of the song first, like music apps; again goes to the previous one.
    if (status.currentTime > 3 || index <= 0) void player.seekTo(0);
    else setIndex(index - 1);
  }, [index, player, status.currentTime]);

  // At the end of a song: again (repeat one), or the next one.
  useEffect(() => {
    if (!status.didJustFinish) return;
    if (repeat === 'one') {
      void player.seekTo(0);
      player.play();
    } else next();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.didJustFinish]);

  const toggle = useCallback(() => {
    if (status.playing) player.pause();
    else {
      if (status.duration > 0 && status.currentTime >= status.duration - 0.3) void player.seekTo(0);
      player.play();
    }
  }, [player, status.playing, status.duration, status.currentTime]);

  const stop = useCallback(() => {
    player.pause();
    void player.seekTo(0);
  }, [player]);

  const close = useCallback(() => {
    player.pause();
    try {
      player.clearLockScreenControls();
    } catch {
      // ignore
    }
    setIndex(-1);
    setQueue([]);
  }, [player]);

  const skip = useCallback((by: number) => void player.seekTo(Math.max(0, Math.min(status.duration || 0, status.currentTime + by))), [player, status.duration, status.currentTime]);

  return {
    player,
    status,
    current,
    queue,
    index,
    loading: loading || (!!current && !status.isLoaded) || status.isBuffering,
    note,
    repeat,
    setRepeat,
    playQueue,
    next,
    prev,
    toggle,
    stop,
    close,
    skip,
    hasNext: index + 1 < queue.length || (repeat === 'all' && queue.length > 1),
  };
}

export type SongPlayerState = ReturnType<typeof useSongPlayer>;

function Cover({ item, size, radius }: { item: PlayItem; size: number; radius: number }) {
  return (
    <View className="items-center justify-center overflow-hidden bg-surface-container" style={{ width: size, height: size, borderRadius: radius }}>
      {item.thumbnail ? (
        <Image source={{ uri: item.thumbnail }} style={{ width: size, height: size }} resizeMode="cover" />
      ) : (
        <Icon name="music-note" size={Math.round(size * 0.42)} dim={false} color={GREEN} />
      )}
    </View>
  );
}

function Round({ icon, label, onPress, size = 48, iconSize = 26, disabled, filled }: { icon: React.ComponentProps<typeof Icon>['name']; label: string; onPress: () => void; size?: number; iconSize?: number; disabled?: boolean; filled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      className="items-center justify-center rounded-full active:opacity-70"
      style={{ width: size, height: size, opacity: disabled ? 0.35 : 1, backgroundColor: filled ? GREEN : 'transparent' }}
    >
      <Icon name={icon} size={iconSize} dim={false} className={filled ? 'text-[#ffffff]' : 'text-on-surface'} />
    </Pressable>
  );
}

/** The bar under the Songs screen (its footer): what is playing, play / pause and next. */
export function MiniPlayer({ p, onOpen }: { p: SongPlayerState; onOpen: () => void }) {
  const { isDark } = useTheme();
  if (!p.current) return null;
  const progress = p.status.duration > 0 ? p.status.currentTime / p.status.duration : 0;
  return (
    <Animated.View entering={SlideInDown.duration(220)}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`Now playing ${p.current.title}. Open the player.`}
        className="overflow-hidden rounded-2xl border border-outline-variant bg-surface-container"
        style={{ elevation: 12, shadowColor: '#000', shadowOpacity: isDark ? 0.5 : 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } }}
      >
        <View className="flex-row items-center p-2">
          <Cover item={p.current} size={46} radius={10} />
          <View className="ml-3 flex-1">
            <Text className="font-inter-semibold text-[14.5px] text-on-surface" numberOfLines={1}>
              {p.current.title}
            </Text>
            <Text className="font-inter text-[12.5px] text-on-surface-variant" numberOfLines={1}>
              {p.loading ? 'Loading…' : p.current.artist ?? ''}
            </Text>
          </View>
          <Pressable onPress={p.toggle} accessibilityRole="button" accessibilityLabel={p.status.playing ? 'Pause' : 'Play'} hitSlop={6} className="h-11 w-11 items-center justify-center">
            {p.loading ? <Spinner size={24} color={GREEN} /> : <Icon name={p.status.playing ? 'pause' : 'play-arrow'} size={30} dim={false} className="text-on-surface" />}
          </Pressable>
          <Pressable onPress={p.next} disabled={!p.hasNext} accessibilityRole="button" accessibilityLabel="Next song" hitSlop={6} className="h-11 w-11 items-center justify-center" style={{ opacity: p.hasNext ? 1 : 0.35 }}>
            <Icon name="skip-next" size={28} className="text-on-surface" />
          </Pressable>
        </View>
        <View className="h-[3px] bg-surface-container-high">
          <View className="h-full" style={{ width: `${Math.min(100, progress * 100)}%`, backgroundColor: GREEN }} />
        </View>
      </Pressable>
    </Animated.View>
  );
}

/** The full player. */
export function FullPlayer({
  p,
  visible,
  onClose,
  onSave,
  saveState,
}: {
  p: SongPlayerState;
  visible: boolean;
  onClose: () => void;
  onSave?: () => void;
  /** "saving" while it downloads, "saved" once it is in Your songs. */
  saveState?: 'idle' | 'saving' | 'saved';
}) {
  const insets = useSafeAreaInsets();
  const c = p.current;
  if (!c) return null;
  const { currentTime, duration, playing } = p.status;
  const fraction = duration > 0 ? currentTime / duration : 0;
  const nextRepeat: Record<Repeat, Repeat> = { off: 'all', all: 'one', one: 'off' };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View className="flex-1 bg-background px-6" style={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }}>
        <View className="flex-row items-center justify-between">
          <Round icon="keyboard-arrow-down" label="Close player" onPress={onClose} iconSize={30} />
          <Text className="font-inter-semibold text-[13px] uppercase tracking-[0.6px] text-on-surface-variant">Now playing</Text>
          <Round
            icon="close"
            label="Stop and close"
            onPress={() => {
              p.close();
              onClose();
            }}
            iconSize={24}
          />
        </View>

        <View className="flex-1 items-center justify-center">
          <Cover item={c} size={280} radius={24} />
        </View>

        <Text className="text-center font-inter-bold text-[22px] leading-[28px] text-on-surface" numberOfLines={2}>
          {c.title}
        </Text>
        {c.artist ? (
          <Text className="mt-1 text-center font-inter text-[15px] text-on-surface-variant" numberOfLines={1}>
            {c.artist}
          </Text>
        ) : null}
        {p.note ? <Text className="mt-2 text-center font-inter text-[12.5px] text-on-surface-variant">{p.note}</Text> : null}

        <View className="mt-5">
          <Scrubber
            value={fraction}
            onChange={(f) => void p.player.seekTo(f * (duration || 0))}
            label="Song position"
            valueText={`${formatDuration(currentTime)} of ${formatDuration(duration)}`}
            disabled={!duration}
          />
          <View className="mt-1 flex-row justify-between">
            <Text className="font-inter text-[12px] text-on-surface-variant">{formatDuration(currentTime)}</Text>
            <Text className="font-inter text-[12px] text-on-surface-variant">{duration ? formatDuration(duration) : '--:--'}</Text>
          </View>
        </View>

        {/* Main controls */}
        <View className="mt-4 flex-row items-center justify-between">
          <Round icon="skip-previous" label="Previous" onPress={p.prev} iconSize={32} size={52} />
          <Round icon="replay-10" label="Back 10 seconds" onPress={() => p.skip(-10)} iconSize={30} />
          <Pressable
            onPress={p.toggle}
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Pause' : 'Play'}
            className="h-[76px] w-[76px] items-center justify-center rounded-full active:opacity-85"
            style={{ backgroundColor: GREEN }}
          >
            {p.loading ? <Spinner size={32} color="#ffffff" /> : <Icon name={playing ? 'pause' : 'play-arrow'} size={42} dim={false} color="#ffffff" />}
          </Pressable>
          <Round icon="forward-10" label="Forward 10 seconds" onPress={() => p.skip(10)} iconSize={30} />
          <Round icon="skip-next" label="Next" onPress={p.next} disabled={!p.hasNext} iconSize={32} size={52} />
        </View>

        {/* Extra controls */}
        <View className="mt-6 flex-row items-center justify-between">
          <Pressable onPress={p.stop} accessibilityRole="button" className="h-11 flex-row items-center rounded-full bg-surface-container px-4 active:opacity-80">
            <Icon name="stop" size={20} className="text-on-surface" />
            <Text className="ml-1 font-inter-semibold text-[13.5px] text-on-surface">Stop</Text>
          </Pressable>
          <Pressable
            onPress={() => p.setRepeat(nextRepeat[p.repeat])}
            accessibilityRole="button"
            accessibilityLabel={`Repeat: ${p.repeat}`}
            className="h-11 flex-row items-center rounded-full px-4 active:opacity-80"
            style={{ backgroundColor: p.repeat === 'off' ? undefined : 'rgba(22,163,74,0.15)' }}
          >
            <Icon name={p.repeat === 'one' ? 'repeat-one' : 'repeat'} size={20} dim={false} color={p.repeat === 'off' ? undefined : GREEN} className={p.repeat === 'off' ? 'text-on-surface-variant' : undefined} />
            <Text className={`ml-1 font-inter-semibold text-[13.5px] ${p.repeat === 'off' ? 'text-on-surface-variant' : ''}`} style={p.repeat === 'off' ? undefined : { color: GREEN }}>
              {p.repeat === 'off' ? 'Repeat' : p.repeat === 'all' ? 'Repeat all' : 'Repeat one'}
            </Text>
          </Pressable>
          {onSave && !c.localUri ? (
            <Pressable
              onPress={onSave}
              disabled={saveState !== 'idle'}
              accessibilityRole="button"
              className="h-11 flex-row items-center rounded-full px-4 active:opacity-80"
              style={{ backgroundColor: 'rgba(22,163,74,0.15)' }}
            >
              {saveState === 'saving' ? <Spinner size={18} color={GREEN} /> : <Icon name={saveState === 'saved' ? 'check' : 'download'} size={20} dim={false} color={GREEN} />}
              <Text className="ml-1 font-inter-semibold text-[13.5px]" style={{ color: GREEN }}>
                {saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving…' : 'Save MP3'}
              </Text>
            </Pressable>
          ) : (
            <View className="w-[96px]" />
          )}
        </View>
      </View>
    </Modal>
  );
}
