/**
 * Media player for videos and audio.
 *
 * Params: `uri`, `kind` ('video' | 'audio'), `title`, optional `queue` (JSON [{ uri, title, kind? }])
 * and `index` (where in the queue to start). The queue may mix videos and audio; each file opens
 * in the matching player. Repeat, shuffle and the queue live here; the players are in
 * components/media (VideoStage, AudioStage). Every file played goes to "Recently played".
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { AudioStage, Repeat } from '../components/media/AudioStage';
import { QueueSheet } from '../components/media/QueueSheet';
import { DetailsSheet } from '../components/media/Sheets';
import { VideoStage } from '../components/media/VideoStage';
import { ActionButton } from '../components/tools/ToolKit';
import { itemSize } from '../utils/mediaLibrary';
import { goBackOr } from '../utils/navigation';
import { addRecent, MediaKind, MediaRef, usePlaybackStore } from '../utils/playbackStore';
import { formatDuration, formatSize, kindOf } from '../utils/toolFiles';

function asKind(k: unknown, fallbackName: string): MediaKind {
  if (k === 'video' || k === 'audio') return k;
  return kindOf(fallbackName) === 'video' ? 'video' : 'audio';
}

function nameFromUri(uri: string) {
  const last = uri.split('?')[0].split('/').pop() ?? 'Media';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

function parseQueue(params: { uri?: string; kind?: string; title?: string; queue?: string; index?: string }): { queue: MediaRef[]; index: number } {
  let queue: MediaRef[] = [];
  if (params.queue) {
    try {
      const raw = JSON.parse(params.queue) as { uri?: unknown; title?: unknown; kind?: unknown }[];
      if (Array.isArray(raw))
        queue = raw
          .filter((r) => typeof r?.uri === 'string' && r.uri)
          .map((r) => {
            const uri = r.uri as string;
            const title = typeof r.title === 'string' && r.title ? r.title : nameFromUri(uri);
            return { uri, title, kind: asKind(r.kind ?? params.kind, title) };
          });
    } catch {
      queue = [];
    }
  }
  if (!queue.length && params.uri) {
    const title = params.title || nameFromUri(params.uri);
    queue = [{ uri: params.uri, title, kind: asKind(params.kind, title) }];
  }
  let index = Number(params.index ?? 0);
  if (!Number.isInteger(index) || index < 0 || index >= queue.length) index = 0;
  if (params.uri) {
    // The uri param wins if the index does not point at it.
    if (queue[index]?.uri !== params.uri) {
      const at = queue.findIndex((q) => q.uri === params.uri);
      if (at >= 0) index = at;
    }
  }
  return { queue, index };
}

export default function MediaPlayerScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ uri?: string; kind?: string; title?: string; queue?: string; index?: string }>();
  const initial = useMemo(() => parseQueue(params), [params.uri, params.queue, params.index]); // eslint-disable-line react-hooks/exhaustive-deps

  const [queue, setQueue] = useState<MediaRef[]>(initial.queue);
  const [index, setIndex] = useState(initial.index);
  const [repeat, setRepeat] = useState<Repeat>('off');
  const [shuffle, setShuffle] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [info, setInfo] = useState(false);
  const store = usePlaybackStore();

  /** Indices played this round (shuffle) and the way back (previous in shuffle). */
  const played = useRef(new Set<string>());
  const history = useRef<number[]>([]);

  useEffect(() => {
    setQueue(initial.queue);
    setIndex(initial.index);
    history.current = [];
    played.current.clear();
  }, [initial]);

  const current = queue[index];

  useEffect(() => {
    if (current) void addRecent(current);
  }, [current?.uri]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickNext = useCallback(
    (auto: boolean): number | null => {
      const n = queue.length;
      if (!current || n === 0) return null;
      if (shuffle && n > 1) {
        played.current.add(current.uri);
        let pool = queue.map((_, i) => i).filter((i) => i !== index && !played.current.has(queue[i].uri));
        if (!pool.length) {
          if (auto && repeat !== 'all') return null;
          played.current.clear();
          pool = queue.map((_, i) => i).filter((i) => i !== index);
        }
        return pool[Math.floor(Math.random() * pool.length)] ?? null;
      }
      if (index + 1 < n) return index + 1;
      if (repeat === 'all' && n > 1) return 0;
      return null;
    },
    [queue, index, shuffle, repeat, current],
  );

  const goTo = useCallback(
    (i: number) => {
      if (i === index || i < 0 || i >= queue.length) return;
      history.current.push(index);
      setIndex(i);
    },
    [index, queue.length],
  );

  const next = useCallback(
    (auto = false) => {
      const i = pickNext(auto);
      if (i !== null) goTo(i);
    },
    [pickNext, goTo],
  );
  const onEnded = useCallback(() => next(true), [next]);

  const prev = useCallback(() => {
    if (shuffle && history.current.length) {
      const i = history.current.pop()!;
      if (i < queue.length) setIndex(i);
      return;
    }
    if (index > 0) setIndex(index - 1);
    else if (repeat === 'all' && queue.length > 1) setIndex(queue.length - 1);
  }, [shuffle, index, repeat, queue.length]);

  const hasNext = queue.length > 1 && (shuffle || index + 1 < queue.length || repeat === 'all');
  const hasPrev = queue.length > 1 && ((shuffle && history.current.length > 0) || index > 0 || repeat === 'all');

  const removeAt = (i: number) => {
    if (queue.length <= 1) return;
    const nextQueue = queue.filter((_, j) => j !== i);
    history.current = [];
    setQueue(nextQueue);
    if (i < index) setIndex(index - 1);
    else if (i === index) setIndex(Math.min(index, nextQueue.length - 1));
  };

  const back = () => goBackOr(router, '/media');
  const position = queue.length > 1 ? `${index + 1} of ${queue.length}` : '';

  if (!current) {
    return (
      <View className="flex-1 items-center justify-center bg-background px-8">
        <Text className="text-center font-inter-semibold text-[18px] text-on-surface">Nothing to play</Text>
        <Text className="mb-6 mt-2 text-center font-inter text-[14.5px] text-on-surface-variant">The file was not found.</Text>
        <ActionButton label="Back" icon="arrow-back" onPress={back} />
      </View>
    );
  }

  const size = itemSize({ uri: current.uri });
  const dur = store?.durations[current.uri] ?? 0;
  let path = current.uri.replace(/^file:\/\//, '');
  try {
    path = decodeURIComponent(path);
  } catch {
    // keep as is
  }

  return (
    <View className="flex-1 bg-background">
      {current.kind === 'video' ? (
        <VideoStage
          key={`${index}:${current.uri}`}
          item={current}
          position={position}
          loop={repeat === 'one'}
          hasPrev={hasPrev}
          hasNext={hasNext}
          onPrev={prev}
          onNext={() => next(false)}
          onEnded={onEnded}
          onBack={back}
        />
      ) : (
        <AudioStage
          item={current}
          position={position}
          repeat={repeat}
          shuffle={shuffle}
          hasPrev={hasPrev}
          hasNext={hasNext}
          queueSize={queue.length}
          onRepeat={() => setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))}
          onShuffle={() => {
            played.current.clear();
            history.current = [];
            setShuffle((s) => !s);
          }}
          onPrev={prev}
          onNext={() => next(false)}
          onEnded={onEnded}
          onQueue={() => setShowQueue(true)}
          onBack={back}
          onInfo={() => setInfo(true)}
        />
      )}
      <QueueSheet
        visible={showQueue}
        queue={queue}
        index={index}
        onClose={() => setShowQueue(false)}
        onJump={(i) => {
          setShowQueue(false);
          goTo(i);
        }}
        onRemove={removeAt}
      />
      <DetailsSheet
        visible={info}
        title={current.title}
        onClose={() => setInfo(false)}
        rows={[
          { label: 'Type', value: current.kind === 'video' ? 'Video' : 'Audio' },
          { label: 'Size', value: size ? formatSize(size) : 'Unknown' },
          { label: 'Duration', value: dur ? formatDuration(dur) : 'Unknown' },
          { label: 'Path', value: path },
        ]}
      />
    </View>
  );
}
