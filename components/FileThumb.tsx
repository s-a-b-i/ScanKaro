/**
 * A file's picture for lists: a video's frame (or its online thumbnail), a song's cover, the
 * image itself, or a clear type tile (music note, PDF, document). Plus TypeTag, the small
 * "VIDEO" / "AUDIO" / "PDF" label shown with a file's name.
 */
import * as VideoThumbnails from 'expo-video-thumbnails';
import { useEffect, useState } from 'react';
import { Image, Text, View } from 'react-native';

import { useTheme } from '../constants/theme';
import { extOf, KeptFile } from '../utils/toolFiles';
import { tint } from './CircleTool';
import { Icon } from './Icon';

type FileLike = { uri: string; name: string; kind: KeptFile['kind']; mimeType?: string };

/** Video frames made this session, by file. */
const frames = new Map<string, string | null>();

function useVideoFrame(uri: string, enabled: boolean) {
  const [frame, setFrame] = useState<string | null>(frames.get(uri) ?? null);
  useEffect(() => {
    if (!enabled || frames.has(uri)) return;
    let alive = true;
    VideoThumbnails.getThumbnailAsync(uri, { time: 1000, quality: 0.6 })
      .then((r) => r.uri)
      .catch(() => null)
      .then((u) => {
        frames.set(uri, u);
        if (alive) setFrame(u);
      });
    return () => {
      alive = false;
    };
  }, [enabled, uri]);
  return frame;
}

const LOOK: Record<string, { label: string; color: string; icon: React.ComponentProps<typeof Icon>['name'] }> = {
  video: { label: 'VIDEO', color: '#ea580c', icon: 'movie' },
  audio: { label: 'AUDIO', color: '#16a34a', icon: 'music-note' },
  image: { label: 'IMAGE', color: '#7c3aed', icon: 'image' },
  pdf: { label: 'PDF', color: '#e11d48', icon: 'picture-as-pdf' },
  document: { label: 'DOC', color: '#2563eb', icon: 'description' },
  other: { label: 'FILE', color: '#64748b', icon: 'insert-drive-file' },
};

function lookOf(f: FileLike) {
  if (f.kind === 'document' && (extOf(f.name) === 'pdf' || f.mimeType === 'application/pdf')) return LOOK.pdf;
  return LOOK[f.kind] ?? LOOK.other;
}

/** The small type label shown before or after a file's name. */
export function TypeTag({ file }: { file: FileLike }) {
  const { isDark } = useTheme();
  const l = lookOf(file);
  const ext = extOf(file.name).toUpperCase();
  const label = file.kind === 'audio' || file.kind === 'video' ? `${l.label}${ext ? ` · ${ext}` : ''}` : ext || l.label;
  return (
    <View className="self-start rounded-md px-1.5 py-[1px]" style={{ backgroundColor: tint(l.color, isDark ? 0.22 : 0.12) }}>
      <Text className="font-inter-bold text-[10px] tracking-[0.3px]" style={{ color: l.color }}>
        {label}
      </Text>
    </View>
  );
}

export function FileThumb({ file, thumb, width = 64, height = 48 }: { file: FileLike; thumb?: string; width?: number; height?: number }) {
  const { isDark } = useTheme();
  const l = lookOf(file);
  const frame = useVideoFrame(file.uri, file.kind === 'video' && !thumb);
  const picture = thumb ?? (file.kind === 'video' ? frame : file.kind === 'image' ? file.uri : null);

  return (
    <View
      className="items-center justify-center overflow-hidden rounded-xl"
      style={{ width, height, backgroundColor: picture ? (isDark ? '#1c1c1c' : '#e5e7eb') : tint(l.color, isDark ? 0.2 : 0.1) }}
    >
      {picture ? (
        <Image source={{ uri: picture }} style={{ width, height }} resizeMode="cover" />
      ) : (
        <Icon name={l.icon} size={Math.round(Math.min(width, height) * 0.46)} dim={false} color={l.color} />
      )}
      {file.kind === 'video' && picture ? (
        <View className="absolute h-6 w-6 items-center justify-center rounded-full" style={{ backgroundColor: 'rgba(0,0,0,0.55)' }}>
          <Icon name="play-arrow" size={16} dim={false} color="#ffffff" />
        </View>
      ) : null}
      {file.kind === 'audio' && picture ? (
        <View className="absolute bottom-1 right-1 h-5 w-5 items-center justify-center rounded-full" style={{ backgroundColor: 'rgba(0,0,0,0.55)' }}>
          <Icon name="music-note" size={12} dim={false} color="#ffffff" />
        </View>
      ) : null}
    </View>
  );
}
