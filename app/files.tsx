/**
 * File manager: everything the tools made, downloaded or the user added, by type, with folders,
 * favourites, search and sort; plus the photos on the phone. Rename, move, share, save, delete.
 *
 * Android's scoped storage lets an app browse only its own files and the shared media library
 * (photos, videos, music). Other files come in through the system picker (Add files), which
 * copies them here.
 */
import * as DocumentPicker from 'expo-document-picker';
import * as MediaLibrary from 'expo-media-library';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Image, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { FileThumb as KeptThumb, TypeTag } from '../components/FileThumb';
import { Icon } from '../components/Icon';
import { SkeletonRows } from '../components/Loaders';
import { downloadHistory } from '../utils/downloader';
import { MenuAction, MenuSheet } from '../components/MenuSheet';
import { SearchField } from '../components/SearchField';
import { TextPrompt } from '../components/tools/TextPrompt';
import { Busy, guard, Segmented, ToolShell } from '../components/tools/ToolKit';
import { useToast } from '../components/Toast';
import { openKeptFile } from '../utils/openKept';
import {
  deleteKept,
  extOf,
  FileKind,
  folderOfKept,
  formatSize,
  keepFile,
  keptFolder,
  KeptFile,
  listKept,
  moveKept,
  onKeptChange,
  renameKept,
  saveToFolder,
  saveToGallery,
  setFavoriteKept,
  shareFile,
  userFolders,
} from '../utils/toolFiles';

type Tab = 'recent' | 'document' | 'image' | 'video' | 'audio' | 'downloads' | 'favorites' | 'phone';
const TABS: { value: Tab; label: string }[] = [
  { value: 'recent', label: 'Recent' },
  { value: 'document', label: 'Documents' },
  { value: 'image', label: 'Images' },
  { value: 'video', label: 'Videos' },
  { value: 'audio', label: 'Audio' },
  { value: 'downloads', label: 'Downloads' },
  { value: 'favorites', label: 'Favorites' },
  { value: 'phone', label: 'On this phone' },
];
type Sort = 'new' | 'name' | 'size';

const KIND_ICON: Record<FileKind, 'description' | 'image' | 'movie' | 'music-note' | 'insert-drive-file'> = {
  document: 'description',
  image: 'image',
  video: 'movie',
  audio: 'music-note',
  other: 'insert-drive-file',
};

function FileThumb({ f }: { f: KeptFile }) {
  return (
    <View className="h-12 w-12 items-center justify-center overflow-hidden rounded-xl bg-surface-container-high">
      {f.kind === 'image' ? (
        <Image source={{ uri: f.uri }} style={{ width: 48, height: 48 }} resizeMode="cover" />
      ) : (
        <Icon name={f.mimeType === 'application/pdf' ? 'picture-as-pdf' : KIND_ICON[f.kind]} size={22} className="text-on-surface-variant" />
      )}
    </View>
  );
}

export default function FilesScreen() {
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ tab?: Tab }>();
  const [tab, setTab] = useState<Tab>(params.tab && TABS.some((t) => t.value === params.tab) ? params.tab : 'recent');
  const [files, setFiles] = useState<KeptFile[]>([]);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('new');
  const [folder, setFolder] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [menu, setMenu] = useState<KeptFile | null>(null);
  const [prompt, setPrompt] = useState<null | { kind: 'rename'; file: KeptFile } | { kind: 'folder'; file?: KeptFile }>(null);
  const [mover, setMover] = useState<KeptFile | null>(null);

  const [loaded, setLoaded] = useState(false);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const load = useCallback(() => {
    void listKept().then((all) => {
      setFiles([...all]);
      setLoaded(true);
    });
    // Covers and video thumbnails saved with downloads.
    void downloadHistory().then((h) => setThumbs(Object.fromEntries(h.filter((e) => e.thumb).map((e) => [e.id, e.thumb!]))));
  }, []);
  useEffect(() => {
    load();
    return onKeptChange(load);
  }, [load]);
  useEffect(() => setFolder(''), [tab]);

  const kindTab = tab === 'document' || tab === 'image' || tab === 'video' || tab === 'audio' ? (tab as FileKind) : null;
  const folders = useMemo(() => (kindTab ? userFolders(kindTab) : []), [kindTab, files]);

  const shown = useMemo(() => {
    let list = files;
    if (tab === 'downloads') list = list.filter((f) => f.source === 'download');
    else if (tab === 'favorites') list = list.filter((f) => f.favorite);
    else if (kindTab) list = list.filter((f) => f.kind === kindTab && folderOfKept(f) === folder);
    const q = query.trim().toLowerCase();
    if (q) list = list.filter((f) => f.name.toLowerCase().includes(q));
    const sorted = [...list].sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'size' ? b.size - a.size : b.createdAt - a.createdAt));
    return tab === 'recent' && !q ? sorted.slice(0, 50) : sorted;
  }, [files, tab, kindTab, folder, query, sort]);

  const addFiles = () =>
    guard(async () => {
      const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
      if (r.canceled || !r.assets.length) return;
      for (let i = 0; i < r.assets.length; i++) {
        const a = r.assets[i];
        setBusy({ message: `Adding ${i + 1} of ${r.assets.length}…`, progress: i / r.assets.length });
        await keepFile(a.uri, a.name, { source: 'import', mimeType: a.mimeType ?? undefined, move: true });
      }
      setBusy(null);
      toast.show(r.assets.length === 1 ? 'File added' : `${r.assets.length} files added`);
    }).finally(() => setBusy(null));

  const details = (f: KeptFile) =>
    Alert.alert(
      f.name,
      [
        `Type: ${extOf(f.name).toUpperCase() || f.mimeType}`,
        `Size: ${formatSize(f.size)}`,
        `Added: ${new Date(f.createdAt).toLocaleString()}`,
        `From: ${f.source === 'download' ? f.origin ?? 'a download' : f.source === 'import' ? 'added by you' : f.origin ? `the ${f.origin} tool` : 'a tool'}`,
        `Folder: ${folderOfKept(f) || 'top'}`,
      ].join('\n'),
    );

  const remove = (f: KeptFile) =>
    Alert.alert('Delete file?', `${f.name} will be removed from this phone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void guard(() => deleteKept([f.id])) },
    ]);

  const actions = (f: KeptFile): MenuAction[] => [
    { label: 'Open', icon: 'open-in-new', onPress: () => openKeptFile(router, f) },
    { label: 'Share', icon: 'share', onPress: () => void guard(() => shareFile(f.uri, f.name, f.mimeType)) },
    { label: f.favorite ? 'Remove from favorites' : 'Add to favorites', icon: f.favorite ? 'star' : 'star-border', onPress: () => void guard(() => setFavoriteKept(f.id, !f.favorite)) },
    { label: 'Rename', icon: 'drive-file-rename-outline', onPress: () => setPrompt({ kind: 'rename', file: f }) },
    { label: 'Move to folder', icon: 'drive-file-move', onPress: () => setMover(f) },
    ...(f.kind === 'image' || f.kind === 'video'
      ? [{ label: 'Save to gallery', icon: 'photo-library' as const, onPress: () => void guard(async () => { await saveToGallery([f.uri]); toast.show('Saved to your gallery'); }) }]
      : []),
    { label: 'Save to a folder', icon: 'save-alt', onPress: () => void guard(async () => { const n = await saveToFolder([f]); if (n) toast.show('Saved'); }) },
    { label: 'Details', icon: 'info', onPress: () => details(f) },
    { label: 'Delete', icon: 'delete', destructive: true, onPress: () => remove(f) },
  ];

  const moveTargets = mover ? ['', ...userFolders(mover.kind)].filter((d) => d !== folderOfKept(mover)) : [];

  return (
    <ToolShell
      title="Files"
      busy={busy}
      scroll={false}
      right={
        <Pressable onPress={() => void addFiles()} accessibilityRole="button" accessibilityLabel="Add files" hitSlop={6} className="h-12 w-12 items-center justify-center rounded-full active:bg-surface-container">
          <Icon name="add" size={26} className="text-on-surface" />
        </Pressable>
      }
    >
      <View className="px-5">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-5" contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }} style={{ flexGrow: 0 }}>
          {TABS.map((t) => {
            const active = t.value === tab;
            return (
              <Pressable
                key={t.value}
                onPress={() => setTab(t.value)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                className={`h-9 justify-center rounded-full px-4 ${active ? 'bg-primary' : 'bg-surface-container'}`}
              >
                <Text className={`font-inter-semibold text-[14px] ${active ? 'text-on-primary' : 'text-on-surface'}`}>{t.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {tab === 'phone' ? (
        <PhonePane />
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(f) => f.id}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
          ListHeaderComponent={
            <View className="pb-2 pt-3">
              <SearchField value={query} onChangeText={setQuery} placeholder="Search files" />
              <View className="mt-3">
                <Segmented<Sort>
                  value={sort}
                  onChange={setSort}
                  options={[
                    { value: 'new', label: 'Newest' },
                    { value: 'name', label: 'Name' },
                    { value: 'size', label: 'Size' },
                  ]}
                />
              </View>
              {kindTab ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-3" contentContainerStyle={{ gap: 8 }}>
                  {['', ...folders].map((d) => (
                    <Pressable
                      key={d || '__top'}
                      onPress={() => setFolder(d)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: folder === d }}
                      className={`h-9 flex-row items-center gap-1.5 rounded-xl px-3 ${folder === d ? 'bg-primary/15' : 'bg-surface-container'}`}
                    >
                      <Icon name={d ? 'folder' : 'folder-open'} size={17} className="text-on-surface" />
                      <Text className="font-inter-semibold text-[13.5px] text-on-surface">{d || 'All'}</Text>
                    </Pressable>
                  ))}
                  <Pressable
                    onPress={() => setPrompt({ kind: 'folder' })}
                    accessibilityRole="button"
                    className="h-9 flex-row items-center gap-1 rounded-xl border border-dashed border-outline-variant px-3"
                  >
                    <Icon name="create-new-folder" size={17} className="text-on-surface-variant" />
                    <Text className="font-inter-semibold text-[13.5px] text-on-surface-variant">New folder</Text>
                  </Pressable>
                </ScrollView>
              ) : null}
            </View>
          }
          ListEmptyComponent={
            !loaded ? (
              <View className="pt-2">
                <SkeletonRows count={7} thumb={52} />
              </View>
            ) : (
            <View className="items-center px-6 py-16">
              <Icon name={tab === 'favorites' ? 'star-border' : 'folder-open'} size={40} className="text-on-surface-variant" />
              <Text className="mt-3 text-center font-inter-semibold text-[16px] text-on-surface">
                {query ? 'No matching files' : tab === 'favorites' ? 'No favorites yet' : 'Nothing here yet'}
              </Text>
              <Text className="mt-1 text-center font-inter text-[14px] leading-[20px] text-on-surface-variant">
                {tab === 'favorites'
                  ? 'Open a file’s menu and choose Add to favorites.'
                  : 'Files you keep from the tools, your downloads, and files you add with + show up here.'}
              </Text>
            </View>
            )
          }
          renderItem={({ item: f }) => (
            <Pressable
              onPress={() => openKeptFile(router, f)}
              onLongPress={() => setMenu(f)}
              accessibilityRole="button"
              accessibilityLabel={`${f.name}, ${formatSize(f.size)}`}
              accessibilityHint="Opens the file. Long-press for more."
              className="mb-1 flex-row items-center rounded-2xl px-1 py-2 active:bg-surface-container"
            >
              <KeptThumb file={f} thumb={thumbs[f.id]} width={f.kind === 'audio' ? 52 : 68} height={52} />
              <View className="ml-3 mr-1 flex-1">
                <TypeTag file={f} />
                <Text className="mt-1 font-inter-semibold text-[14.5px] text-on-surface" numberOfLines={1}>
                  {f.name.replace(/\.[a-z0-9]{2,4}$/i, '')}
                </Text>
                <Text className="mt-0.5 font-inter text-[12.5px] text-on-surface-variant" numberOfLines={1}>
                  {formatSize(f.size)} · {new Date(f.createdAt).toLocaleDateString()}
                  {f.source === 'download' ? ' · Downloaded' : ''}
                </Text>
              </View>
              {f.favorite ? <Icon name="star" size={16} filled className="mr-1 text-[#F5A524]" /> : null}
              <Pressable onPress={() => setMenu(f)} accessibilityLabel={`More for ${f.name}`} hitSlop={6} className="h-11 w-11 items-center justify-center">
                <Icon name="more-vert" size={20} className="text-on-surface-variant" />
              </Pressable>
            </Pressable>
          )}
        />
      )}

      <MenuSheet visible={!!menu} title={menu?.name ?? ''} subtitle={menu ? `${formatSize(menu.size)} · ${new Date(menu.createdAt).toLocaleDateString()}` : undefined} actions={menu ? actions(menu) : []} onClose={() => setMenu(null)} />

      <MenuSheet
        visible={!!mover}
        title="Move to"
        subtitle={mover?.name}
        actions={[
          ...moveTargets.map((d) => ({
            label: d || `${mover?.kind === 'document' ? 'Documents' : mover?.kind === 'image' ? 'Images' : mover?.kind === 'video' ? 'Videos' : mover?.kind === 'audio' ? 'Audio' : 'Other'} (top)`,
            icon: 'folder' as const,
            onPress: () => {
              const f = mover!;
              void guard(async () => {
                await moveKept(f.id, d);
                toast.show(`Moved to ${d || 'the top folder'}`);
              });
            },
          })),
          { label: 'New folder…', icon: 'create-new-folder' as const, onPress: () => setPrompt({ kind: 'folder', file: mover! }) },
        ]}
        onClose={() => setMover(null)}
      />

      <TextPrompt
        visible={!!prompt}
        title={prompt?.kind === 'rename' ? 'Rename file' : 'New folder'}
        initial={prompt?.kind === 'rename' ? prompt.file.name.replace(/\.[^.]+$/, '') : ''}
        placeholder={prompt?.kind === 'rename' ? 'File name' : 'Folder name'}
        action={prompt?.kind === 'rename' ? 'Rename' : 'Create'}
        onCancel={() => setPrompt(null)}
        onSubmit={(text) => {
          const p = prompt;
          setPrompt(null);
          if (!p) return;
          void guard(async () => {
            if (p.kind === 'rename') {
              await renameKept(p.file.id, text);
              toast.show('Renamed');
            } else if (p.file) {
              await moveKept(p.file.id, text);
              toast.show(`Moved to ${text}`);
            } else if (kindTab) {
              const dir = keptFolder(kindTab);
              const sub = dir.createDirectory(text.replace(/[\\/:*?"<>|]+/g, '_'));
              setFolder(sub.name);
              load();
            }
          });
        }}
      />
    </ToolShell>
  );
}

/** Photos on the phone, plus shortcuts to the phone's videos and music in the media library. */
function PhonePane() {
  const router = useRouter();
  const toast = useToast();
  const { width } = useWindowDimensions();
  const [perm, requestPerm] = MediaLibrary.usePermissions({ granularPermissions: ['photo'] });
  const [assets, setAssets] = useState<MediaLibrary.Asset[]>([]);
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [more, setMore] = useState(true);
  const [menu, setMenu] = useState<MediaLibrary.Asset | null>(null);
  const size = Math.floor((width - 40 - 3 * 4) / 4);

  const page = useCallback(
    async (reset = false) => {
      const r = await MediaLibrary.getAssetsAsync({ mediaType: 'photo', first: 60, after: reset ? undefined : cursor, sortBy: [[MediaLibrary.SortBy.creationTime, false]] });
      setAssets((a) => (reset ? r.assets : [...a, ...r.assets]));
      setCursor(r.endCursor);
      setMore(r.hasNextPage);
    },
    [cursor],
  );
  useEffect(() => {
    if (perm?.granted) void page(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perm?.granted]);

  const shortcuts = (
    <View className="mb-4 mt-3 flex-row gap-3">
      {[
        { label: 'Videos', icon: 'movie' as const, onPress: () => router.push({ pathname: '/media', params: { tab: 'videos' } }) },
        { label: 'Music', icon: 'library-music' as const, onPress: () => router.push({ pathname: '/media', params: { tab: 'audio' } }) },
        { label: 'Scans', icon: 'description' as const, onPress: () => router.push('/(tabs)') },
      ].map((s) => (
        <Pressable key={s.label} onPress={s.onPress} accessibilityRole="button" className="h-20 flex-1 items-center justify-center rounded-2xl bg-surface-container active:opacity-80">
          <Icon name={s.icon} size={24} className="text-on-surface" />
          <Text className="mt-1.5 font-inter-semibold text-[13.5px] text-on-surface">{s.label}</Text>
        </Pressable>
      ))}
    </View>
  );

  if (!perm?.granted) {
    return (
      <View className="px-5">
        {shortcuts}
        <View className="items-center rounded-2xl bg-surface-container p-6">
          <Icon name="photo-library" size={32} className="text-on-surface-variant" />
          <Text className="mt-2 text-center font-inter text-[14px] leading-[20px] text-on-surface-variant">Allow access to show the photos on this phone.</Text>
          <Pressable onPress={() => void requestPerm()} accessibilityRole="button" className="mt-4 h-11 justify-center rounded-full bg-primary px-5 active:opacity-85">
            <Text className="font-inter-semibold text-[15px] text-on-primary">Allow access</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <>
      <FlatList
        data={assets}
        keyExtractor={(a) => a.id}
        numColumns={4}
        columnWrapperStyle={{ gap: 4 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, gap: 4 }}
        ListHeaderComponent={shortcuts}
        onEndReached={() => more && void page()}
        onEndReachedThreshold={0.6}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push({ pathname: '/file-viewer', params: { uri: item.uri, name: item.filename, mime: 'image/*' } })}
            onLongPress={() => setMenu(item)}
            accessibilityRole="imagebutton"
            accessibilityLabel={item.filename}
            accessibilityHint="Opens the photo. Long-press for more."
          >
            <Image source={{ uri: item.uri }} style={{ width: size, height: size, borderRadius: 8 }} />
          </Pressable>
        )}
      />
      <MenuSheet
        visible={!!menu}
        title={menu?.filename ?? ''}
        subtitle={menu ? `${menu.width}×${menu.height} · ${new Date(menu.creationTime).toLocaleDateString()}` : undefined}
        actions={
          menu
            ? [
                {
                  label: 'Share',
                  icon: 'share',
                  onPress: () =>
                    void guard(async () => {
                      const info = await MediaLibrary.getAssetInfoAsync(menu);
                      await shareFile(info.localUri ?? menu.uri, menu.filename);
                    }),
                },
                {
                  label: 'Copy to Files',
                  icon: 'library-add',
                  onPress: () =>
                    void guard(async () => {
                      const info = await MediaLibrary.getAssetInfoAsync(menu);
                      await keepFile(info.localUri ?? menu.uri, menu.filename, { source: 'import' });
                      toast.show('Copied to Files');
                    }),
                },
                {
                  label: 'Delete from phone',
                  icon: 'delete',
                  destructive: true,
                  onPress: () =>
                    void guard(async () => {
                      const id = menu.id;
                      if (await MediaLibrary.deleteAssetsAsync([id])) setAssets((a) => a.filter((x) => x.id !== id));
                    }),
                },
              ]
            : []
        }
        onClose={() => setMenu(null)}
      />
    </>
  );
}
