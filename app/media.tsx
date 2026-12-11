/**
 * Media library: the phone's videos and audio, the ones kept in the app (downloads and tool
 * results), recently played, favourites and playlists. Search and sort, a ⋯ menu per file
 * (play, details, favourite, add to playlist, share, delete), and the player one tap away.
 *
 * Route param `tab`: videos | audio | downloaded | recent | favorites | playlists.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as MediaLibrary from 'expo-media-library';
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Linking, Pressable, ScrollView, Text, View } from 'react-native';

import { Spinner as ActivityIndicator, SkeletonRows } from '../components/Loaders';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../components/Icon';
import { MenuAction, MenuSheet } from '../components/MenuSheet';
import { SearchField } from '../components/SearchField';
import { useToast } from '../components/Toast';
import { MediaRow, MediaThumb } from '../components/media/MediaRow';
import { DetailRow, DetailsSheet, NameSheet, PlaylistPickerSheet } from '../components/media/Sheets';
import { ActionButton, guard, IconName, ToolShell } from '../components/tools/ToolKit';
import { useTheme } from '../constants/theme';
import {
  deleteItem,
  filterItems,
  getMediaPermission,
  itemDetails,
  itemSize,
  LibraryItem,
  listKeptMedia,
  loadDeviceMedia,
  MediaPermission,
  requestMediaPermission,
  SortKey,
  sortItems,
  toRef,
} from '../utils/mediaLibrary';
import {
  addToPlaylist,
  clearRecent,
  createPlaylist,
  deletePlaylist,
  forgetUri,
  isFavorite,
  MediaKind,
  MediaRef,
  Playlist,
  removeFromPlaylist,
  renamePlaylist,
  toggleFavorite,
  usePlaybackStore,
} from '../utils/playbackStore';
import { formatDuration, formatSize, mimeOf, onKeptChange, shareFile } from '../utils/toolFiles';

type Tab = 'videos' | 'audio' | 'downloaded' | 'recent' | 'favorites' | 'playlists';

const TABS: { value: Tab; label: string; icon: IconName }[] = [
  { value: 'videos', label: 'Videos', icon: 'movie' },
  { value: 'audio', label: 'Audio', icon: 'music-note' },
  { value: 'downloaded', label: 'Downloaded', icon: 'download' },
  { value: 'recent', label: 'Recent', icon: 'history' },
  { value: 'favorites', label: 'Favorites', icon: 'favorite' },
  { value: 'playlists', label: 'Playlists', icon: 'queue-music' },
];

const SORTS: { value: SortKey; label: string; icon: IconName }[] = [
  { value: 'newest', label: 'Newest first', icon: 'arrow-downward' },
  { value: 'oldest', label: 'Oldest first', icon: 'arrow-upward' },
  { value: 'name', label: 'Name', icon: 'sort-by-alpha' },
  { value: 'size', label: 'Size (largest)', icon: 'data-usage' },
  { value: 'duration', label: 'Duration (longest)', icon: 'timer' },
];

/** At most this many files go to the player as its queue (around the one tapped). */
const QUEUE_MAX = 100;

type DeviceList = { items: LibraryItem[]; done: boolean; total: number; error?: string };

/** What a ⋯ menu is about: always a playable ref, plus the library item when we have one. */
type Target = { ref: MediaRef; item?: LibraryItem; playlistId?: string };

function timeAgo(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(ms).toLocaleDateString();
}

export default function MediaScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const params = useLocalSearchParams<{ tab?: string }>();
  const initialTab = TABS.some((t) => t.value === params.tab) ? (params.tab as Tab) : 'videos';
  const [tab, setTab] = useState<Tab>(initialTab);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('newest');
  const store = usePlaybackStore();

  const [perm, setPerm] = useState<MediaPermission | null>(null);
  const [device, setDevice] = useState<Partial<Record<MediaKind, DeviceList>>>({});
  const [kept, setKept] = useState<LibraryItem[] | null>(null);
  const [openPlaylist, setOpenPlaylist] = useState<string | null>(null);

  const [menu, setMenu] = useState<Target | null>(null);
  const [details, setDetails] = useState<{ title: string; rows: DetailRow[] } | null>(null);
  const [sortMenu, setSortMenu] = useState(false);
  const [picker, setPicker] = useState<MediaRef | null>(null);
  const [nameSheet, setNameSheet] = useState<{ mode: 'new' | 'rename'; id?: string; initial?: string; add?: MediaRef } | null>(null);
  const [playlistMenu, setPlaylistMenu] = useState<Playlist | null>(null);

  useEffect(() => {
    if (params.tab && TABS.some((t) => t.value === params.tab)) setTab(params.tab as Tab);
  }, [params.tab]);

  // App files (kept outputs and downloads)
  const reloadKept = useCallback(() => {
    void listKeptMedia().then(setKept);
  }, []);
  useEffect(() => {
    reloadKept();
    return onKeptChange(reloadKept);
  }, [reloadKept]);

  // Phone media: permission, then each kind is read once (and again when the gallery changes).
  useEffect(() => {
    void getMediaPermission().then(setPerm).catch(() => setPerm({ granted: false, canAskAgain: true }));
  }, []);

  const cancels = useRef<Partial<Record<MediaKind, () => void>>>({});
  const loadKind = useCallback((kind: MediaKind) => {
    cancels.current[kind]?.();
    cancels.current[kind] = loadDeviceMedia(
      kind,
      (items, done, total) => setDevice((d) => ({ ...d, [kind]: { items, done, total } })),
      (e) =>
        setDevice((d) => ({
          ...d,
          [kind]: { items: d[kind]?.items ?? [], done: true, total: 0, error: e instanceof Error ? e.message : 'Could not read your media.' },
        })),
    );
  }, []);

  const deviceKind: MediaKind | null = tab === 'videos' ? 'video' : tab === 'audio' ? 'audio' : null;
  useEffect(() => {
    if (perm?.granted && deviceKind && !device[deviceKind]) loadKind(deviceKind);
  }, [perm?.granted, deviceKind, device, loadKind]);

  useEffect(() => {
    if (!perm?.granted) return;
    const sub = MediaLibrary.addListener(() => {
      (['video', 'audio'] as const).forEach((k) => {
        if (cancels.current[k]) loadKind(k);
      });
    });
    return () => sub.remove();
  }, [perm?.granted, loadKind]);

  useEffect(
    () => () => {
      Object.values(cancels.current).forEach((c) => c?.());
    },
    [],
  );

  // Android reports "can't ask again" before the first request too, so the Allow button shows
  // until we have asked once; only a refusal after that leads to the phone's settings.
  const [asked, setAsked] = useState(false);
  const askPermission = async () => {
    const p = await requestMediaPermission().catch(() => ({ granted: false, canAskAgain: false }));
    setAsked(true);
    setPerm(p);
  };

  // What the current tab lists
  const durations = store?.durations;
  const listItems = useMemo<LibraryItem[]>(() => {
    if (tab === 'videos' || tab === 'audio') {
      const k = tab === 'videos' ? 'video' : 'audio';
      return sortItems(filterItems(device[k]?.items ?? [], query), sort, durations);
    }
    if (tab === 'downloaded') return sortItems(filterItems(kept ?? [], query), sort, durations);
    return [];
  }, [tab, device, kept, query, sort, durations]);

  /** Finds the library item for a remembered file (for details and delete). */
  const findItem = useCallback(
    (uri: string): LibraryItem | undefined =>
      kept?.find((i) => i.uri === uri) ?? device.video?.items.find((i) => i.uri === uri) ?? device.audio?.items.find((i) => i.uri === uri),
    [kept, device],
  );

  const refList = useMemo<MediaRef[]>(() => {
    if (!store) return [];
    const q = query.trim().toLowerCase();
    const src = tab === 'recent' ? store.recent : tab === 'favorites' ? store.favorites : [];
    return q ? src.filter((r) => r.title.toLowerCase().includes(q)) : src;
  }, [store, tab, query]);

  const playlist = useMemo(() => store?.playlists.find((p) => p.id === openPlaylist) ?? null, [store, openPlaylist]);
  useEffect(() => {
    if (openPlaylist && store && !playlist) setOpenPlaylist(null);
  }, [openPlaylist, store, playlist]);

  // Playing
  const play = useCallback(
    (queue: MediaRef[], index: number) => {
      const current = queue[index];
      if (!current) return;
      let start = 0;
      if (queue.length > QUEUE_MAX) start = Math.max(0, Math.min(index - Math.floor(QUEUE_MAX / 2), queue.length - QUEUE_MAX));
      const window = queue.slice(start, start + QUEUE_MAX);
      router.push({
        pathname: '/media-player',
        params: {
          uri: current.uri,
          kind: current.kind,
          title: current.title,
          queue: JSON.stringify(window.map((r) => ({ uri: r.uri, title: r.title, kind: r.kind }))),
          index: String(index - start),
        },
      });
    },
    [router],
  );

  /** Videos open on their own; audio gets the list it was tapped in as its queue. */
  const playFromList = useCallback(
    (refs: MediaRef[], index: number) => {
      const r = refs[index];
      if (!r) return;
      if (r.kind === 'video') play([r], 0);
      else {
        const audio = refs.filter((x) => x.kind === 'audio');
        play(audio, audio.findIndex((x) => x.uri === r.uri));
      }
    },
    [play],
  );

  // Menu actions
  const showDetails = async (t: Target) => {
    const item = t.item ?? findItem(t.ref.uri);
    const rows: DetailRow[] = [{ label: 'Name', value: t.ref.title }];
    if (item) {
      const d = await itemDetails(item);
      const dur = d.duration || store?.durations[item.uri] || 0;
      rows.push({ label: 'Type', value: item.kind === 'video' ? 'Video' : 'Audio' });
      rows.push({ label: 'Size', value: d.size ? formatSize(d.size) : 'Unknown' });
      rows.push({ label: 'Duration', value: dur ? formatDuration(dur) : 'Unknown' });
      if (item.kind === 'video') rows.push({ label: 'Resolution', value: d.width && d.height ? `${d.width} × ${d.height}` : 'Unknown' });
      if (d.createdAt) rows.push({ label: 'Date', value: new Date(d.createdAt).toLocaleString() });
      rows.push({ label: 'Location', value: item.source === 'kept' ? (item.keptSource === 'download' ? 'Downloaded in OmniKit' : 'Kept in OmniKit') : 'On this phone' });
      rows.push({ label: 'Path', value: d.path });
    } else {
      const size = itemSize({ uri: t.ref.uri });
      const dur = store?.durations[t.ref.uri] ?? 0;
      rows.push({ label: 'Type', value: t.ref.kind === 'video' ? 'Video' : 'Audio' });
      rows.push({ label: 'Size', value: size ? formatSize(size) : 'Unknown' });
      rows.push({ label: 'Duration', value: dur ? formatDuration(dur) : 'Unknown' });
      let path = t.ref.uri.replace(/^file:\/\//, '');
      try {
        path = decodeURIComponent(path);
      } catch {
        // keep as is
      }
      rows.push({ label: 'Path', value: path });
    }
    setDetails({ title: t.ref.title, rows });
  };

  const remove = async (t: Target) => {
    const item = t.item ?? findItem(t.ref.uri);
    if (!item) return;
    const run = async () => {
      const ok = await deleteItem(item);
      if (!ok) return;
      await forgetUri(item.uri);
      if (item.source === 'device') {
        const k = item.kind;
        setDevice((d) => (d[k] ? { ...d, [k]: { ...d[k]!, items: d[k]!.items.filter((i) => i.key !== item.key) } } : d));
      }
      toast.show('Deleted');
    };
    if (item.source === 'device') {
      // Android shows its own confirmation for files the app did not create.
      await guard(run, 'Could not delete');
    } else {
      Alert.alert('Delete file?', `"${item.title}" will be removed from OmniKit.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void guard(run, 'Could not delete') },
      ]);
    }
  };

  const menuActions = (t: Target): MenuAction[] => {
    const fav = isFavorite(store, t.ref.uri);
    const item = t.item ?? findItem(t.ref.uri);
    const actions: MenuAction[] = [
      {
        label: 'Play',
        icon: 'play-arrow',
        onPress: () => {
          if (t.playlistId && playlist) {
            const i = playlist.items.findIndex((x) => x.uri === t.ref.uri);
            play(playlist.items, Math.max(0, i));
          } else play([t.ref], 0);
        },
      },
      { label: 'Details', icon: 'info-outline', onPress: () => void guard(() => showDetails(t)) },
      {
        label: fav ? 'Remove from favorites' : 'Add to favorites',
        icon: fav ? 'favorite' : 'favorite-border',
        onPress: () =>
          void toggleFavorite(t.ref).then((now) => toast.show(now ? 'Added to favorites' : 'Removed from favorites')),
      },
      { label: 'Add to playlist', icon: 'playlist-add', onPress: () => setPicker(t.ref) },
    ];
    if (t.playlistId) {
      const pid = t.playlistId;
      actions.push({
        label: 'Remove from playlist',
        icon: 'playlist-remove',
        onPress: () => void removeFromPlaylist(pid, t.ref.uri).then(() => toast.show('Removed from playlist')),
      });
    }
    actions.push({
      label: 'Share',
      icon: 'share',
      onPress: () => void guard(() => shareFile(t.ref.uri, t.ref.title, item?.mimeType ?? mimeOf(t.ref.title)), 'Could not share'),
    });
    if (item) actions.push({ label: 'Delete', icon: 'delete-outline', destructive: true, onPress: () => void remove(t) });
    return actions;
  };

  // Header button for the tab
  const headerRight = (() => {
    if (tab === 'videos' || tab === 'audio' || tab === 'downloaded')
      return (
        <Pressable
          onPress={() => setSortMenu(true)}
          accessibilityRole="button"
          accessibilityLabel={`Sort, now ${SORTS.find((s) => s.value === sort)?.label}`}
          className="h-12 w-12 items-center justify-center rounded-full active:bg-surface-container"
        >
          <Icon name="sort" size={22} className="text-on-surface" />
        </Pressable>
      );
    if (tab === 'recent' && store?.recent.length)
      return (
        <Pressable
          onPress={() =>
            Alert.alert('Clear recently played?', undefined, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Clear', style: 'destructive', onPress: () => void clearRecent() },
            ])
          }
          accessibilityRole="button"
          accessibilityLabel="Clear recently played"
          className="h-12 w-12 items-center justify-center rounded-full active:bg-surface-container"
        >
          <Icon name="delete-sweep" size={22} className="text-on-surface" />
        </Pressable>
      );
    if (tab === 'playlists' && !playlist)
      return (
        <Pressable
          onPress={() => setNameSheet({ mode: 'new' })}
          accessibilityRole="button"
          accessibilityLabel="New playlist"
          className="h-12 w-12 items-center justify-center rounded-full active:bg-surface-container"
        >
          <Icon name="playlist-add" size={24} className="text-on-surface" />
        </Pressable>
      );
    return <View className="w-12" />;
  })();

  // Rendering helpers
  const renderLibraryRow = ({ item, index }: { item: LibraryItem; index: number }) => {
    const resume = store?.resume[item.uri];
    const dur = item.duration || store?.durations[item.uri] || 0;
    return (
      <MediaRow
        uri={item.uri}
        title={item.title}
        kind={item.kind}
        duration={dur}
        size={itemSize(item)}
        favorite={isFavorite(store, item.uri)}
        note={tab === 'downloaded' ? (item.keptSource === 'download' ? 'Downloaded' : 'Tool result') : undefined}
        progress={resume && resume.duration ? resume.position / resume.duration : undefined}
        onPress={() => playFromList(listItems.map(toRef), index)}
        onMenu={() => setMenu({ ref: toRef(item), item })}
      />
    );
  };

  const renderRefRow = (refs: MediaRef[], playlistId?: string) =>
    function refRow({ item: r, index }: { item: MediaRef; index: number }) {
      const resume = store?.resume[r.uri];
      const lib = findItem(r.uri);
      const note = tab === 'recent' ? timeAgo((r as MediaRef & { playedAt?: number }).playedAt ?? 0) : undefined;
      return (
        <MediaRow
          uri={r.uri}
          title={r.title}
          kind={r.kind}
          duration={lib?.duration || store?.durations[r.uri] || 0}
          size={lib ? itemSize(lib) : undefined}
          favorite={tab !== 'favorites' && isFavorite(store, r.uri)}
          note={note}
          progress={resume && resume.duration ? resume.position / resume.duration : undefined}
          onPress={() => (playlistId ? play(refs, index) : playFromList(refs, index))}
          onMenu={() => setMenu({ ref: r, item: lib, playlistId })}
        />
      );
    };

  const listProps = {
    contentContainerStyle: { paddingHorizontal: 12, paddingBottom: insets.bottom + 24 },
    keyboardShouldPersistTaps: 'handled' as const,
    initialNumToRender: 12,
    windowSize: 7,
    removeClippedSubviews: true,
  };

  const content = (() => {
    if (tab === 'videos' || tab === 'audio') {
      const kind: MediaKind = tab === 'videos' ? 'video' : 'audio';
      if (!perm) return <Loading />;
      if (!perm.granted)
        return (
          <Empty
            icon="lock-outline"
            title={`Allow access to your ${tab === 'videos' ? 'videos' : 'audio'}`}
            text={`OmniKit needs permission to list and play the ${tab === 'videos' ? 'videos' : 'music and recordings'} on this phone. Nothing leaves your phone.`}
          >
            {perm.canAskAgain || !asked ? (
              <ActionButton icon="lock-open" label="Allow access" onPress={() => void askPermission()} />
            ) : (
              <ActionButton icon="settings" label="Open settings" onPress={() => void Linking.openSettings()} />
            )}
            {kept?.length ? <ActionButton kind="secondary" icon="download" label="See downloaded files" onPress={() => setTab('downloaded')} /> : null}
          </Empty>
        );
      const d = device[kind];
      if (!d) return <Loading />;
      if (d.error && !d.items.length) return <Empty icon="error-outline" title="Could not read your media" text={d.error} />;
      if (!listItems.length)
        return query ? (
          <Empty icon="search-off" title="No matches" text={`Nothing called "${query.trim()}".`} />
        ) : d.done ? (
          <Empty icon={kind === 'video' ? 'movie' : 'music-note'} title={`No ${tab === 'videos' ? 'videos' : 'audio'} yet`} text={`${tab === 'videos' ? 'Videos' : 'Audio files'} on this phone will show here.`} />
        ) : (
          <Loading />
        );
      return (
        <FlatList
          data={listItems}
          keyExtractor={(i) => i.key}
          renderItem={renderLibraryRow}
          ListHeaderComponent={
            <Text className="px-2 pb-1 font-inter text-[13px] text-on-surface-variant">
              {query ? `${listItems.length} found` : `${d.items.length}${d.done ? '' : ` of ${d.total}`} ${tab === 'videos' ? 'videos' : 'files'}`}
              {!d.done ? '  ·  loading…' : ''}
            </Text>
          }
          {...listProps}
        />
      );
    }

    if (tab === 'downloaded') {
      if (!kept) return <Loading />;
      if (!listItems.length)
        return query ? (
          <Empty icon="search-off" title="No matches" text={`Nothing called "${query.trim()}".`} />
        ) : (
          <Empty
            icon="download"
            title="Nothing kept yet"
            text="Videos and audio you download, or make with the video and audio tools and keep in the app, show here."
          />
        );
      return <FlatList data={listItems} keyExtractor={(i) => i.key} renderItem={renderLibraryRow} {...listProps} />;
    }

    if (!store) return <Loading />;

    if (tab === 'recent' || tab === 'favorites') {
      if (!refList.length)
        return query ? (
          <Empty icon="search-off" title="No matches" text={`Nothing called "${query.trim()}".`} />
        ) : tab === 'recent' ? (
          <Empty icon="history" title="Nothing played yet" text="Videos and audio you play show here, with where you left off." />
        ) : (
          <Empty icon="favorite-border" title="No favorites yet" text="Use ⋯ on any file and choose Add to favorites." />
        );
      return <FlatList data={refList} keyExtractor={(r) => r.uri} renderItem={renderRefRow(refList)} {...listProps} />;
    }

    // Playlists
    if (playlist) {
      const items = query ? playlist.items.filter((i) => i.title.toLowerCase().includes(query.trim().toLowerCase())) : playlist.items;
      return (
        <FlatList
          data={items}
          keyExtractor={(r) => r.uri}
          renderItem={renderRefRow(items, playlist.id)}
          ListHeaderComponent={
            <View className="px-2 pb-3">
              <Pressable
                onPress={() => setOpenPlaylist(null)}
                accessibilityRole="button"
                accessibilityLabel="All playlists"
                className="h-11 flex-row items-center self-start"
              >
                <Icon name="chevron-left" size={22} className="text-primary" />
                <Text className="font-inter-semibold text-[15px] text-primary">All playlists</Text>
              </Pressable>
              <View className="flex-row items-center">
                <View className="flex-1">
                  <Text accessibilityRole="header" className="font-inter-semibold text-[22px] tracking-[-0.4px] text-on-surface" numberOfLines={2}>
                    {playlist.name}
                  </Text>
                  <Text className="font-inter text-[13px] text-on-surface-variant">
                    {playlist.items.length} {playlist.items.length === 1 ? 'item' : 'items'}
                  </Text>
                </View>
                <Pressable
                  onPress={() => setPlaylistMenu(playlist)}
                  accessibilityRole="button"
                  accessibilityLabel={`More for ${playlist.name}`}
                  className="h-11 w-11 items-center justify-center rounded-full active:bg-surface-container"
                >
                  <Icon name="more-vert" size={22} className="text-on-surface-variant" />
                </Pressable>
              </View>
              {playlist.items.length ? (
                <View className="mt-3">
                  <ActionButton icon="play-arrow" label="Play" onPress={() => play(playlist.items, 0)} />
                </View>
              ) : null}
            </View>
          }
          ListEmptyComponent={
            <Text className="px-2 pt-6 text-center font-inter text-[14px] leading-[20px] text-on-surface-variant">
              {query ? 'No matches.' : 'Empty. Use ⋯ on a video or audio file and choose Add to playlist.'}
            </Text>
          }
          {...listProps}
        />
      );
    }
    const q = query.trim().toLowerCase();
    const lists = q ? store.playlists.filter((p) => p.name.toLowerCase().includes(q)) : store.playlists;
    if (!lists.length)
      return query ? (
        <Empty icon="search-off" title="No matches" text={`No playlist called "${query.trim()}".`} />
      ) : (
        <Empty icon="queue-music" title="No playlists yet" text="Make one, then add videos and audio to it from their ⋯ menu.">
          <ActionButton icon="playlist-add" label="New playlist" onPress={() => setNameSheet({ mode: 'new' })} />
        </Empty>
      );
    return (
      <FlatList
        data={lists}
        keyExtractor={(p) => p.id}
        renderItem={({ item: p }) => (
          <Pressable
            onPress={() => setOpenPlaylist(p.id)}
            onLongPress={() => setPlaylistMenu(p)}
            accessibilityRole="button"
            accessibilityLabel={`${p.name}, ${p.items.length} items`}
            accessibilityHint="Opens the playlist. Long-press for more."
            className="min-h-[72px] flex-row items-center rounded-2xl px-2 py-2 active:bg-surface-container"
          >
            {p.items[0] ? (
              <MediaThumb uri={p.items[0].uri} kind={p.items[0].kind} />
            ) : (
              <View className="h-14 w-14 items-center justify-center rounded-xl bg-surface-container-high">
                <Icon name="queue-music" size={24} className="text-on-surface-variant" />
              </View>
            )}
            <View className="ml-3 flex-1">
              <Text className="font-inter-semibold text-[15px] text-on-surface" numberOfLines={1}>
                {p.name}
              </Text>
              <Text className="mt-0.5 font-inter text-[13px] text-on-surface-variant">
                {p.items.length} {p.items.length === 1 ? 'item' : 'items'}
              </Text>
            </View>
            {p.items.length ? (
              <Pressable
                onPress={() => play(p.items, 0)}
                accessibilityRole="button"
                accessibilityLabel={`Play ${p.name}`}
                className="h-11 w-11 items-center justify-center rounded-full bg-primary active:opacity-85"
              >
                <Icon name="play-arrow" size={22} className="text-on-primary" />
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => setPlaylistMenu(p)}
              accessibilityRole="button"
              accessibilityLabel={`More for ${p.name}`}
              className="ml-1 h-11 w-11 items-center justify-center rounded-full active:bg-surface-container-high"
            >
              <Icon name="more-vert" size={22} className="text-on-surface-variant" />
            </Pressable>
          </Pressable>
        )}
        {...listProps}
      />
    );
  })();

  return (
    <ToolShell title="Media" scroll={false} right={headerRight}>
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
          accessibilityRole="tablist"
        >
          {TABS.map((t) => {
            const active = t.value === tab;
            return (
              <Pressable
                key={t.value}
                onPress={() => {
                  setTab(t.value);
                  setOpenPlaylist(null);
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                className={`h-11 flex-row items-center gap-1.5 rounded-full px-4 ${active ? 'bg-primary' : 'bg-surface-container'}`}
              >
                <Icon name={t.icon} size={17} className={active ? 'text-on-primary' : 'text-on-surface-variant'} filled={active} />
                <Text className={`font-inter-semibold text-[14px] ${active ? 'text-on-primary' : 'text-on-surface'}`}>{t.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <View className="px-5 pb-2 pt-3">
          <SearchField value={query} onChangeText={setQuery} placeholder={tab === 'playlists' && !playlist ? 'Search playlists' : 'Search by name'} />
        </View>
      </View>
      <Animated.View key={`${tab}:${playlist?.id ?? ''}`} entering={FadeIn.duration(180)} className="flex-1">
        {content}
      </Animated.View>

      <MenuSheet
        visible={!!menu}
        title={menu?.ref.title ?? ''}
        subtitle={menu ? (menu.ref.kind === 'video' ? 'Video' : 'Audio') : undefined}
        actions={menu ? menuActions(menu) : []}
        onClose={() => setMenu(null)}
      />
      <MenuSheet
        visible={sortMenu}
        title="Sort by"
        actions={SORTS.map((s) => ({
          label: s.value === sort ? `${s.label}  ✓` : s.label,
          icon: s.icon,
          onPress: () => setSort(s.value),
        }))}
        onClose={() => setSortMenu(false)}
      />
      <MenuSheet
        visible={!!playlistMenu}
        title={playlistMenu?.name ?? ''}
        subtitle={playlistMenu ? `${playlistMenu.items.length} items` : undefined}
        actions={
          playlistMenu
            ? [
                ...(playlistMenu.items.length
                  ? [{ label: 'Play', icon: 'play-arrow' as IconName, onPress: () => play(playlistMenu.items, 0) }]
                  : []),
                { label: 'Rename', icon: 'edit', onPress: () => setNameSheet({ mode: 'rename', id: playlistMenu.id, initial: playlistMenu.name }) },
                {
                  label: 'Delete playlist',
                  icon: 'delete-outline',
                  destructive: true,
                  onPress: () => {
                    const p = playlistMenu;
                    Alert.alert(`Delete "${p.name}"?`, 'The files themselves stay where they are.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Delete', style: 'destructive', onPress: () => void deletePlaylist(p.id).then(() => toast.show('Playlist deleted')) },
                    ]);
                  },
                },
              ]
            : []
        }
        onClose={() => setPlaylistMenu(null)}
      />
      <DetailsSheet visible={!!details} title={details?.title ?? ''} rows={details?.rows ?? []} onClose={() => setDetails(null)} />
      <PlaylistPickerSheet
        visible={!!picker}
        playlists={store?.playlists ?? []}
        onClose={() => setPicker(null)}
        onNew={() => {
          const add = picker ?? undefined;
          setPicker(null);
          setNameSheet({ mode: 'new', add });
        }}
        onPick={(p) => {
          const ref = picker;
          setPicker(null);
          if (ref) void addToPlaylist(p.id, [ref]).then((n) => toast.show(n ? `Added to ${p.name}` : `Already in ${p.name}`));
        }}
      />
      <NameSheet
        visible={!!nameSheet}
        title={nameSheet?.mode === 'rename' ? 'Rename playlist' : 'New playlist'}
        initial={nameSheet?.initial ?? ''}
        action={nameSheet?.mode === 'rename' ? 'Rename' : 'Create'}
        onClose={() => setNameSheet(null)}
        onSubmit={(name) => {
          const s = nameSheet;
          setNameSheet(null);
          if (!s) return;
          if (s.mode === 'rename' && s.id) void renamePlaylist(s.id, name);
          else
            void createPlaylist(name, s.add ? [s.add] : []).then((p) => {
              toast.show(s.add ? `Added to ${p.name}` : `${p.name} created`);
              if (!s.add) {
                setTab('playlists');
                setOpenPlaylist(p.id);
              }
            });
        }}
      />
    </ToolShell>
  );
}

function Loading() {
  return (
    <View className="flex-1 px-5 pt-3" accessibilityLabel="Loading">
      <SkeletonRows count={7} thumb={52} />
    </View>
  );
}

function Empty({ icon, title, text, children }: { icon: IconName; title: string; text: string; children?: ReactNode }) {
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 28, paddingTop: 48, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
      <View className="mb-5 h-16 w-16 items-center justify-center self-center rounded-[20px] bg-surface-container">
        <Icon name={icon} size={30} className="text-on-surface-variant" />
      </View>
      <Text className="text-center font-inter-semibold text-[19px] text-on-surface">{title}</Text>
      <Text className="mb-6 mt-2 text-center font-inter text-[14.5px] leading-[21px] text-on-surface-variant">{text}</Text>
      <View className="gap-3">{children}</View>
    </ScrollView>
  );
}
