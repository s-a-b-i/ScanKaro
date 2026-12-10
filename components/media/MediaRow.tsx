/**
 * One video or audio file in the library: thumbnail (a frame for videos, a note for audio), name,
 * duration and size, and a ⋯ button for its menu. Long-press opens the menu too.
 */
import { memo, useEffect, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';

import { Icon } from '../Icon';
import { readyThumb, Thumb, videoThumb } from '../../utils/mediaLibrary';
import type { MediaKind } from '../../utils/playbackStore';
import { formatDuration, formatSize } from '../../utils/toolFiles';

export function MediaThumb({ uri, kind, size = 56, radius = 12 }: { uri: string; kind: MediaKind; size?: number; radius?: number }) {
  const [thumb, setThumb] = useState<Thumb | null | undefined>(() => (kind === 'video' ? readyThumb(uri) : null));

  useEffect(() => {
    if (kind !== 'video') return;
    let alive = true;
    const ready = readyThumb(uri);
    if (ready !== undefined) {
      setThumb(ready);
      return;
    }
    setThumb(undefined);
    void videoThumb(uri).then((t) => alive && setThumb(t));
    return () => {
      alive = false;
    };
  }, [uri, kind]);

  return (
    <View
      className="items-center justify-center overflow-hidden bg-surface-container-high"
      style={{ width: size, height: size, borderRadius: radius }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {kind === 'video' && thumb ? (
        <Image source={{ uri: thumb.uri }} style={{ width: size, height: size }} resizeMode="cover" />
      ) : (
        <Icon name={kind === 'video' ? 'movie' : 'music-note'} size={Math.round(size * 0.42)} className="text-on-surface-variant" />
      )}
      {kind === 'video' && thumb ? (
        <View className="absolute bottom-1 right-1 h-5 w-5 items-center justify-center rounded-full bg-black/55">
          <Icon name="play-arrow" size={13} color="#ffffff" dim={false} />
        </View>
      ) : null}
    </View>
  );
}

type RowProps = {
  uri: string;
  title: string;
  kind: MediaKind;
  /** Seconds; 0 = not known. */
  duration: number;
  /** Bytes; undefined = not read yet, 0 = unknown. */
  size?: number;
  favorite?: boolean;
  /** Extra text after duration and size, e.g. "Played 2 h ago". */
  note?: string;
  /** Resume progress 0..1 (a thin bar under the thumbnail). */
  progress?: number;
  active?: boolean;
  onPress: () => void;
  onMenu?: () => void;
};

export const MediaRow = memo(function MediaRow({ uri, title, kind, duration, size, favorite, note, progress, active, onPress, onMenu }: RowProps) {
  const meta = [duration > 0 ? formatDuration(duration) : null, size ? formatSize(size) : null, note].filter(Boolean).join('  ·  ');
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onMenu}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={`${title}${duration > 0 ? `, ${formatDuration(duration)}` : ''}${favorite ? ', favourite' : ''}`}
      accessibilityHint={onMenu ? 'Plays it. Long-press for more.' : 'Plays it.'}
      className={`min-h-[72px] flex-row items-center rounded-2xl px-2 py-2 active:bg-surface-container ${active ? 'bg-primary-container' : ''}`}
    >
      <View>
        <MediaThumb uri={uri} kind={kind} />
        {progress !== undefined && progress > 0 ? (
          <View className="absolute bottom-0 left-1 right-1 h-[3px] overflow-hidden rounded-full bg-black/30">
            <View className="h-full bg-primary" style={{ width: `${Math.round(Math.min(1, progress) * 100)}%` }} />
          </View>
        ) : null}
      </View>
      <View className="ml-3 flex-1">
        <View className="flex-row items-center">
          <Text
            className={`flex-1 font-inter-semibold text-[15px] ${active ? 'text-on-primary-container' : 'text-on-surface'}`}
            numberOfLines={1}
          >
            {title}
          </Text>
          {favorite ? <Icon name="favorite" size={15} className="ml-1.5 text-primary" filled /> : null}
        </View>
        {meta ? (
          <Text className="mt-0.5 font-inter text-[13px] text-on-surface-variant" numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      {onMenu ? (
        <Pressable
          onPress={onMenu}
          accessibilityRole="button"
          accessibilityLabel={`More for ${title}`}
          className="h-11 w-11 items-center justify-center rounded-full active:bg-surface-container-high"
        >
          <Icon name="more-vert" size={22} className="text-on-surface-variant" />
        </Pressable>
      ) : null}
    </Pressable>
  );
});
