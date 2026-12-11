/**
 * Songs: results appear as you type a song or artist (Deezer and iTunes catalogues, with
 * covers and 30-second previews), with YouTube and SoundCloud tabs for everything else. Tap the
 * download button to save a song as MP3 or M4A (found and saved from YouTube). A pasted link
 * (YouTube, SoundCloud, Spotify, Apple Music…) shows that one song. Saved songs are listed
 * below and open in the player.
 */
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Pressable, Text, TextInput, View } from 'react-native';

import { Spinner as ActivityIndicator, SkeletonRows } from '../components/Loaders';

import { tint } from '../components/CircleTool';
import { Icon } from '../components/Icon';
import { FullPlayer, MiniPlayer, PlayItem, useSongPlayer } from '../components/songs/SongPlayer';
import { SongsHome } from '../components/songs/SongsHome';
import { useToast } from '../components/Toast';
import { guard, ToolShell } from '../components/tools/ToolKit';
import { addHistory } from '../utils/downloader';
import { normalizeUrl } from '../utils/downloaderParse';
import { openKeptFile } from '../utils/openKept';
import { searchCatalog, searchSuggestions } from '../utils/songCatalog';
import { formatDuration, formatSize, KeptFile, listKept, onKeptChange } from '../utils/toolFiles';
import {
  downloadSong,
  musicService,
  refreshEngine,
  searchSongs,
  songFromLink,
  songQueryFromLink,
  SongResult,
  videoFetchAvailable,
} from '../utils/videoSites';

type Source = 'catalog' | 'youtube' | 'soundcloud';
type RowState = { progress: number | null; stage: string } | { done: KeptFile } | undefined;

const GREEN = '#16a34a';
const isLink = (s: string) => /^\s*(https?:\/\/|www\.)/i.test(s) || /\bhttps?:\/\/\S+/i.test(s);

const TABS: { key: Source; label: string }[] = [
  { key: 'catalog', label: 'Songs' },
  { key: 'youtube', label: 'YouTube' },
  { key: 'soundcloud', label: 'SoundCloud' },
];

export default function SongsScreen() {
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ q?: string }>();
  const [query, setQuery] = useState(params.q ?? '');
  const [source, setSource] = useState<Source>('catalog');
  const [format, setFormat] = useState<'mp3' | 'm4a'>('mp3');
  const [results, setResults] = useState<SongResult[] | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [saved, setSaved] = useState<KeptFile[]>([]);
  const cancels = useRef<Record<string, () => void>>({});
  const searchSeq = useRef(0);

  // The song player (full songs, streamed; saved songs from the phone).
  const sp = useSongPlayer();
  const [playerOpen, setPlayerOpen] = useState(false);

  const loadSaved = useCallback(
    () => void listKept().then((all) => setSaved(all.filter((f) => f.kind === 'audio' && f.source === 'download').slice(0, 30))),
    [],
  );
  useEffect(() => {
    loadSaved();
    void refreshEngine();
    return onKeptChange(loadSaved);
  }, [loadSaved]);

  // Search as you type: catalogue results and suggestions quickly; YouTube / SoundCloud
  // (slower, they run yt-dlp) once typing pauses.
  useEffect(() => {
    const q = query.trim();
    const seq = ++searchSeq.current;
    if (q.length < 2) {
      setResults(null);
      setSuggestions([]);
      setNote(null);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    const wait = isLink(q) ? 0 : source === 'catalog' ? 300 : 800;
    const timer = setTimeout(() => {
      setLoading(true);
      void (async () => {
        try {
          if (!isLink(q)) void searchSuggestions(q, ctrl.signal).then((s) => seq === searchSeq.current && setSuggestions(s));
          const found = await runSearch(q, source, ctrl.signal, (n) => seq === searchSeq.current && setNote(n));
          if (seq === searchSeq.current) setResults(found);
        } catch (e) {
          if (seq === searchSeq.current && !ctrl.signal.aborted) {
            setResults([]);
            setNote(e instanceof Error ? e.message : 'Search failed. Try again.');
          }
        } finally {
          if (seq === searchSeq.current) setLoading(false);
        }
      })();
    }, wait);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, source]);

  const paste = async () => {
    const text = (await Clipboard.getStringAsync()).trim();
    if (!text) return toast.show('Nothing to paste');
    setQuery(text);
  };

  /** Plays a song from the results (they become the queue, so Next goes down the list). */
  const playSong = (song: SongResult) => {
    if (sp.current?.id === song.id) {
      sp.toggle();
      return;
    }
    const list = results ?? [song];
    const items: PlayItem[] = list.map((r) => {
      const st = rows[r.id];
      const kept = st && 'done' in st ? st.done : null;
      return { id: r.id, title: r.title, artist: r.uploader, thumbnail: r.thumbnail, song: r, localUri: kept?.uri };
    });
    sp.playQueue(items, Math.max(0, list.findIndex((r) => r.id === song.id)));
  };

  /** Plays the saved songs, starting at `f`. */
  const playSaved = (f: KeptFile) => {
    const items: PlayItem[] = saved.map((k) => ({ id: k.id, title: k.name.replace(/\.[a-z0-9]+$/i, ''), localUri: k.uri }));
    sp.playQueue(items, Math.max(0, saved.findIndex((k) => k.id === f.id)));
  };

  const download = (song: SongResult) => {
    const state = rows[song.id];
    if (state && 'done' in state) return openKeptFile(router, state.done);
    if (state) return; // already saving
    const set = (s: RowState) => setRows((r) => ({ ...r, [song.id]: s }));
    set({ progress: null, stage: 'starting' });
    const job = downloadSong(
      song,
      format,
      (progress, stage) => set({ progress, stage }),
      (kept) =>
        addHistory({ id: kept.id, url: song.url, pageUrl: song.url, name: kept.name, mimeType: kept.mimeType, size: kept.size, fileUri: kept.uri, at: Date.now(), thumb: song.thumbnail }),
    );
    cancels.current[song.id] = job.cancel;
    job.promise
      .then((kept) => {
        set({ done: kept });
        toast.show(`Saved “${kept.name}”`);
      })
      .catch((e: Error) => {
        set(undefined);
        if (e.message !== 'cancelled') void guard(() => Promise.reject(e), 'Could not save the song');
      })
      .finally(() => delete cancels.current[song.id]);
  };

  if (!videoFetchAvailable) {
    return (
      <ToolShell title="Songs">
        <Text className="mt-6 font-inter text-[15px] text-on-surface-variant">Song downloads work in OmniKit for Android.</Text>
      </ToolShell>
    );
  }

  const typing = query.trim().length >= 2;

  return (
    <ToolShell title="Songs" footer={sp.current ? <MiniPlayer p={sp} onOpen={() => setPlayerOpen(true)} /> : undefined}>
      <FullPlayer
        p={sp}
        visible={playerOpen && !!sp.current}
        onClose={() => setPlayerOpen(false)}
        saveState={(() => {
          const id = sp.current?.id;
          const st = id ? rows[id] : undefined;
          return st ? ('done' in st ? 'saved' : 'saving') : 'idle';
        })()}
        onSave={() => {
          const song = sp.current?.song;
          if (song) download(song);
        }}
      />
      {/* Search */}
      <View className="mt-2 flex-row items-center rounded-full bg-surface-container pl-4 pr-1.5">
        <Icon name="search" size={21} className="text-on-surface-variant" />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search a song, artist or paste a link"
          placeholderTextColor="#8e8e93"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Song, artist or link"
          className="h-[52px] flex-1 px-3 font-inter text-[15.5px] text-on-surface"
        />
        {loading ? <ActivityIndicator size="small" color={GREEN} style={{ marginRight: 8 }} /> : null}
        {query ? (
          <Pressable onPress={() => setQuery('')} accessibilityLabel="Clear" hitSlop={6} className="h-11 w-11 items-center justify-center">
            <Icon name="close" size={19} className="text-on-surface-variant" />
          </Pressable>
        ) : (
          <Pressable onPress={() => void paste()} accessibilityRole="button" className="h-10 justify-center rounded-full bg-surface-container-high px-4 active:opacity-70">
            <Text className="font-inter-semibold text-[14px] text-on-surface">Paste</Text>
          </Pressable>
        )}
      </View>

      {/* Suggestions as you type */}
      {suggestions.length && typing && !isLink(query) ? (
        <View className="mt-2.5 flex-row flex-wrap" style={{ gap: 6 }}>
          {suggestions.map((s) => (
            <Pressable key={s} onPress={() => setQuery(s)} className="h-8 flex-row items-center rounded-full border border-outline-variant/60 px-3 active:bg-surface-container">
              <Icon name="north-west" size={13} className="text-on-surface-variant" />
              <Text className="ml-1 font-inter text-[13px] text-on-surface" numberOfLines={1}>
                {s}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {/* Where to search, and the format to save in */}
      <View className="mt-3 flex-row items-center">
        <View className="flex-1 flex-row rounded-full bg-surface-container p-1">
          {TABS.map((t) => {
            const on = source === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => setSource(t.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                className={`h-9 flex-1 items-center justify-center rounded-full ${on ? 'bg-primary' : ''}`}
                style={undefined}
              >
                <Text className={`font-inter-semibold text-[13.5px] ${on ? 'text-on-primary' : 'text-on-surface-variant'}`}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Pressable
          onPress={() => setFormat(format === 'mp3' ? 'm4a' : 'mp3')}
          accessibilityRole="button"
          accessibilityLabel={`Save as ${format.toUpperCase()}. Tap to change.`}
          className="ml-2 h-11 flex-row items-center rounded-full px-3.5"
          style={{ backgroundColor: tint(GREEN, 0.12) }}
        >
          <Icon name="swap-vert" size={16} dim={false} color={GREEN} />
          <Text className="ml-1 font-inter-semibold text-[13.5px]" style={{ color: GREEN }}>
            {format.toUpperCase()}
          </Text>
        </Pressable>
      </View>

      {note ? <Text className="mt-3 font-inter text-[13px] leading-[18px] text-on-surface-variant">{note}</Text> : null}

      {/* Results */}
      {typing && loading ? (
        <View className="mt-4">
          <SkeletonRows count={6} thumb={58} />
        </View>
      ) : typing && results ? (
        <View className="mt-3">
          {results.length === 0 && !loading ? (
            <View className="items-center py-10">
              <Icon name="music-off" size={32} className="text-on-surface-variant" />
              <Text className="mt-2 font-inter text-[14px] text-on-surface-variant">
                No songs found{source === 'catalog' ? '. Try the YouTube tab.' : '.'}
              </Text>
            </View>
          ) : (
            results.map((song) => (
              <SongRow
                key={song.id}
                song={song}
                state={rows[song.id]}
                format={format}
                playing={sp.current?.id === song.id}
                paused={sp.current?.id === song.id && !sp.status.playing && !sp.loading}
                onPlay={() => playSong(song)}
                onDownload={() => download(song)}
                onCancel={() => cancels.current[song.id]?.()}
              />
            ))
          )}
        </View>
      ) : null}

      {!typing ? (
        <SongsHome
          onPick={(q, src) => {
            setSource(src ?? 'catalog');
            setQuery(q);
          }}
        />
      ) : null}

      {/* Saved songs */}
      {saved.length && !typing ? (
        <View className="mt-6">
          <View className="mb-2 flex-row items-center justify-between">
            <Text className="font-inter-bold text-[17px] text-on-surface">Your songs</Text>
            <Pressable onPress={() => router.push({ pathname: '/media', params: { tab: 'audio' } })} hitSlop={8} className="h-10 justify-center">
              <Text className="font-inter-semibold text-[14px] text-primary">Music player</Text>
            </Pressable>
          </View>
          {saved.map((f) => (
            <Pressable
              key={f.id}
              onPress={() => playSaved(f)}
              accessibilityRole="button"
              accessibilityHint="Plays the song"
              className="mb-1.5 flex-row items-center rounded-2xl px-2 py-2 active:bg-surface-container"
            >
              <View className="h-11 w-11 items-center justify-center rounded-xl" style={{ backgroundColor: tint(GREEN, 0.12) }}>
                <Icon name="music-note" size={21} dim={false} color={GREEN} />
              </View>
              <View className="ml-3 flex-1">
                <Text className="font-inter-medium text-[14.5px] text-on-surface" numberOfLines={1}>
                  {f.name.replace(/\.[a-z0-9]+$/i, '')}
                </Text>
                <Text className="font-inter text-[12.5px] text-on-surface-variant">{formatSize(f.size)}</Text>
              </View>
              <Icon name="play-circle-outline" size={26} dim={false} color={GREEN} />
            </Pressable>
          ))}
        </View>
      ) : null}

      <Text className="mb-6 mt-6 font-inter text-[12px] leading-[17px] text-on-surface-variant">
        Song info from Deezer and iTunes. Only save songs you have the right to keep.
      </Text>
    </ToolShell>
  );
}

/** Finds songs for `q`: a link (one song), or a search in the chosen place. */
async function runSearch(q: string, source: Source, signal: AbortSignal, setNote: (n: string | null) => void): Promise<SongResult[]> {
  setNote(null);
  if (isLink(q)) {
    const url = normalizeUrl(q);
    const service = musicService(url);
    if (service) {
      const name = await songQueryFromLink(url);
      setNote(`${service} songs are protected, so these are matches for “${name}”.`);
      return searchCatalog(name, signal).then((r) => (r.length ? r : searchSongs(name, 'youtube')));
    }
    return [await songFromLink(url)];
  }
  if (source === 'catalog') return searchCatalog(q, signal);
  return searchSongs(q, source);
}

function SongRow({
  song,
  state,
  format,
  playing,
  paused,
  onPlay,
  onDownload,
  onCancel,
}: {
  song: SongResult;
  state: RowState;
  format: string;
  /** This is the song in the player. */
  playing: boolean;
  paused: boolean;
  onPlay: () => void;
  onDownload: () => void;
  onCancel: () => void;
}) {
  const done = !!state && 'done' in state;
  const saving = !!state && !('done' in state);
  const sub = [song.uploader, song.album, song.duration ? formatDuration(song.duration) : null].filter(Boolean).join(' · ');
  const status =
    saving && state && !('done' in state)
      ? state.stage === 'converting'
        ? `Making ${format.toUpperCase()}…`
        : state.progress != null
          ? `Saving ${Math.round(state.progress * 100)}%`
          : 'Finding the song…'
      : done
        ? 'Saved · tap to play'
        : null;
  return (
    <Pressable
      onPress={onPlay}
      accessibilityRole="button"
      accessibilityLabel={`${song.title}${song.uploader ? `, ${song.uploader}` : ''}`}
      className="flex-row items-center rounded-2xl py-2 active:bg-surface-container"
    >
      <View className="h-[58px] w-[58px] overflow-hidden rounded-xl bg-surface-container">
        {song.thumbnail ? (
          <Image source={{ uri: song.thumbnail }} style={{ width: 58, height: 58 }} resizeMode="cover" />
        ) : (
          <View className="flex-1 items-center justify-center">
            <Icon name="music-note" size={24} className="text-on-surface-variant" />
          </View>
        )}
        <View className="absolute inset-0 items-center justify-center" style={{ backgroundColor: playing ? 'rgba(0,0,0,0.4)' : 'transparent' }}>
          <View className="h-7 w-7 items-center justify-center rounded-full" style={{ backgroundColor: playing ? GREEN : 'rgba(0,0,0,0.45)' }}>
            <Icon name={playing && !paused ? 'graphic-eq' : 'play-arrow'} size={18} dim={false} color="#ffffff" />
          </View>
        </View>
      </View>
      <View className="ml-3 flex-1">
        <Text className="font-inter-semibold text-[15px] leading-[19px] text-on-surface" numberOfLines={1}>
          {song.title}
        </Text>
        <Text className="mt-0.5 font-inter text-[12.5px] text-on-surface-variant" numberOfLines={1}>
          {sub}
        </Text>
        {status ? (
          <Text className="mt-0.5 font-inter-semibold text-[12px]" style={{ color: GREEN }} numberOfLines={1}>
            {status}
          </Text>
        ) : null}
      </View>
      {saving ? (
        <Pressable onPress={onCancel} accessibilityLabel="Cancel" hitSlop={6} className="h-11 w-11 items-center justify-center">
          <ActivityIndicator size="small" color={GREEN} />
        </Pressable>
      ) : (
        <Pressable
          onPress={onDownload}
          accessibilityRole="button"
          accessibilityLabel={done ? 'Play' : `Save as ${format.toUpperCase()}`}
          hitSlop={4}
          className="h-11 w-11 items-center justify-center rounded-full"
          style={{ backgroundColor: tint(GREEN, done ? 0.18 : 0.12) }}
        >
          <Icon name={done ? 'play-arrow' : 'download'} size={22} dim={false} color={GREEN} />
        </Pressable>
      )}
    </Pressable>
  );
}
