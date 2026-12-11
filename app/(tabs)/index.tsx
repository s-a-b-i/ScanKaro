import * as DocumentPicker from 'expo-document-picker';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CircleIcon, CircleTool, tint } from '../../components/CircleTool';
import { FileThumb, TypeTag } from '../../components/FileThumb';
import { Icon } from '../../components/Icon';
import { OmniLogo } from '../../components/OmniLogo';
import { useTabBarInset } from '../../components/ui';
import { DocumentListItem } from '../../components/DocumentListItem';
import { DraftListItem, draftTitle } from '../../components/DraftListItem';
import { MenuSheet } from '../../components/MenuSheet';
import { useApp } from '../../context/AppProvider';
import { useDeleteWithUndo } from '../../hooks/useDeleteWithUndo';
import { useDraftActions, useRecentItems } from '../../hooks/useRecentItems';
import { useStartScan } from '../../hooks/useStartScan';
import { openKeptFile } from '../../utils/openKept';
import { formatSize, KeptFile, listKept, onKeptChange } from '../../utils/toolFiles';
import type { ScanDraft } from '../../utils/scanDraft';

/** How many items Recent shows. */
const RECENT_COUNT = 6;

const KIND_STYLE: Record<KeptFile['kind'], { icon: CircleIcon; color: string }> = {
  video: { icon: 'movie', color: '#ea580c' },
  audio: { icon: 'music-note', color: '#16a34a' },
  image: { icon: 'image', color: '#7c3aed' },
  document: { icon: 'description', color: '#e11d48' },
  other: { icon: 'insert-drive-file', color: '#64748b' },
};

/** A file made with a tool or downloaded: coloured kind circle, name, size and date. */
function KeptRow({ file, thumb, onPress }: { file: KeptFile; thumb?: string; onPress: () => void }) {
  // The name without its extension (the tag says what it is), kept to one short line.
  const title = file.name.replace(/\.[a-z0-9]{2,4}$/i, '');
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={file.name}
      className="mb-2 flex-row items-center rounded-2xl bg-surface-container-low p-2.5 active:bg-surface-container"
    >
      <FileThumb file={file} thumb={thumb} width={file.kind === 'audio' ? 52 : 72} height={52} />
      <View className="ml-3 mr-2 flex-1">
        <TypeTag file={file} />
        <Text className="mt-1 font-inter-semibold text-[14.5px] leading-[19px] text-on-surface" numberOfLines={1} ellipsizeMode="tail">
          {title}
        </Text>
        <Text className="mt-0.5 font-inter text-[12px] text-on-surface-variant" numberOfLines={1}>
          {file.source === 'download' ? 'Downloaded' : 'Made with tools'} · {formatSize(file.size)} · {new Date(file.createdAt).toLocaleDateString()}
        </Text>
      </View>
      <Icon name="chevron-right" size={20} className="text-on-surface-variant" />
    </Pressable>
  );
}

type HomeTool = { key: string; label: string; icon: CircleIcon; color: string; onPress: () => void };

const SIDE = 20;
const COLS = 4;

/**
 * Home: the app's name, a search bar and the main tools as coloured circles, four to a row.
 * Everything else is one tap away in the Tools tab.
 */
export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomInset = useTabBarInset();
  const startScan = useStartScan();
  const { width } = useWindowDimensions();
  const cell = Math.floor((width - SIDE * 2) / COLS);
  const { toggleFavorite } = useApp();
  const deleteWithUndo = useDeleteWithUndo();

  // Recent: scans, unsaved drafts and kept files (tool results, added files), newest first.
  const { items: recentDocs, refreshDrafts } = useRecentItems(RECENT_COUNT);
  const { continueDraft, confirmDiscard } = useDraftActions(refreshDrafts);
  const [menuDraft, setMenuDraft] = useState<ScanDraft | null>(null);
  const [kept, setKept] = useState<KeptFile[]>([]);
  const loadKept = useCallback(() => void listKept().then((all) => setKept(all.slice(0, RECENT_COUNT))), []);
  useEffect(() => onKeptChange(loadKept), [loadKept]);
  useFocusEffect(loadKept);
  const recent = [
    ...recentDocs.map((r) => ({ at: r.at, key: r.key, item: r })),
    ...kept.map((f) => ({ at: f.createdAt, key: `file-${f.id}`, item: { kind: 'file' as const, file: f } })),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT_COUNT);

  const section = (name: string) => () => router.push({ pathname: '/(tabs)/tools', params: { section: name } });
  /** Starts one tool from the Tools tab (it picks the file or document itself). */
  const run = (key: string) => () => router.push({ pathname: '/(tabs)/tools', params: { run: key } });
  /** Any file from the phone, in the right viewer (PDF, Word, Excel, PowerPoint, text, image). */
  const openFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    const a = r.canceled ? undefined : r.assets[0];
    if (a) router.push({ pathname: '/file-viewer', params: { uri: a.uri, name: a.name, mime: a.mimeType ?? '' } });
  };
  const tools: HomeTool[] = [
    { key: 'scan', label: 'Scan', icon: 'document-scanner', color: '#2563eb', onPress: () => startScan() },
    { key: 'import', label: 'Import', icon: 'add-photo-alternate', color: '#16a34a', onPress: run('importImg') },
    { key: 'pdf', label: 'PDF tools', icon: 'picture-as-pdf', color: '#e11d48', onPress: section('PDF') },
    { key: 'convert', label: 'Convert', icon: 'transform', color: '#ea580c', onPress: () => router.push('/convert-to-pdf') },
    { key: 'open', label: 'Open a file', icon: 'file-open', color: '#0891b2', onPress: () => void openFile() },
    { key: 'sign', label: 'Sign', icon: 'draw', color: '#7c3aed', onPress: run('sign') },
    { key: 'ocr', label: 'Extract text', icon: 'text-snippet', color: '#db2777', onPress: run('ocr') },
    { key: 'all', label: 'All tools', icon: 'apps', color: '#d97706', onPress: () => router.push('/(tabs)/tools') },
  ];

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingTop: insets.top + 14, paddingBottom: bottomInset, paddingHorizontal: SIDE }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View className="flex-row items-center">
          <OmniLogo size={34} />
          <Text className="ml-2.5 flex-1 font-inter-bold text-[24px] tracking-[-0.5px] text-on-surface" numberOfLines={1}>
            DoItAll
          </Text>
          <Pressable
            onPress={() => router.push('/(tabs)/settings')}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            hitSlop={6}
            className="h-11 w-11 items-center justify-center rounded-full active:bg-surface-container"
          >
            <Icon name="settings" size={24} className="text-on-surface-variant" />
          </Pressable>
        </View>

        <Pressable
          onPress={() => router.push('/search')}
          accessibilityRole="search"
          accessibilityLabel="Search documents and files"
          className="mt-5 h-[50px] flex-row items-center rounded-full bg-surface-container px-5 active:opacity-80"
        >
          <Icon name="search" size={22} className="text-on-surface-variant" />
          <Text className="ml-2.5 flex-1 font-inter text-[16px] text-on-surface-variant" numberOfLines={1}>
            Search documents and files
          </Text>
        </Pressable>

        <Text accessibilityRole="header" className="mb-4 mt-8 font-inter-bold text-[18px] text-on-surface">
          Tools
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
          {tools.map((t) => (
            <CircleTool key={t.key} label={t.label} icon={t.icon} color={t.color} width={cell} onPress={t.onPress} />
          ))}
        </View>

        <View className="mb-2 mt-8 flex-row items-center justify-between">
          <Text accessibilityRole="header" className="font-inter-bold text-[18px] text-on-surface">
            Recent
          </Text>
          {recent.length ? (
            <Pressable onPress={() => router.push('/files')} hitSlop={8} className="h-11 flex-row items-center">
              <Text className="font-inter-semibold text-[15px] text-primary">See all</Text>
              <Icon name="chevron-right" size={20} className="text-primary" />
            </Pressable>
          ) : null}
        </View>
        {recent.length === 0 ? (
          <View className="items-center rounded-2xl bg-surface-container-low px-4 py-8">
            <Icon name="history" size={30} className="text-on-surface-variant" />
            <Text className="mt-2 font-inter text-[14px] text-on-surface-variant">Your scans, downloads and files will show here.</Text>
          </View>
        ) : (
          recent.map(({ key, item }) =>
            item.kind === 'file' ? (
              <KeptRow key={key} file={item.file} onPress={() => openKeptFile(router, item.file)} />
            ) : item.kind === 'doc' ? (
              <DocumentListItem
                key={key}
                document={item.doc}
                onPress={() => router.push(`/document/${item.doc.id}`)}
                onToggleFavorite={() => toggleFavorite(item.doc.id)}
                onDelete={() => void deleteWithUndo([item.doc.id])}
              />
            ) : (
              <DraftListItem key={key} draft={item.draft} onContinue={() => continueDraft(item.draft)} onMenu={() => setMenuDraft(item.draft)} />
            ),
          )
        )}
      </ScrollView>

      <MenuSheet
        visible={!!menuDraft}
        title={menuDraft ? draftTitle(menuDraft) : ''}
        subtitle={menuDraft ? `Draft, ${menuDraft.pages.length} page${menuDraft.pages.length === 1 ? '' : 's'}, not saved yet` : undefined}
        onClose={() => setMenuDraft(null)}
        actions={
          menuDraft
            ? [
                { label: 'Continue editing', icon: 'edit', onPress: () => continueDraft(menuDraft) },
                { label: 'Discard draft', icon: 'delete-outline', destructive: true, onPress: () => confirmDiscard(menuDraft) },
              ]
            : []
        }
      />
    </View>
  );
}
