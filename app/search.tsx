/**
 * Search: one place to find a document, whether DoItAll made it or not.
 *  - "On this phone": recent photos from the phone (tap one to scan it) and a way into the
 *    phone's own file browser (PDF, Word, Excel, PowerPoint, text... open in the file viewer).
 *  - "Recent in DoItAll": saved documents and unsaved scans (drafts), newest first.
 * Typing searches DoItAll's documents (titles and scanned text), drafts, and the phone's
 * photos by file name.
 */
import * as DocumentPicker from 'expo-document-picker';
import * as MediaLibrary from 'expo-media-library';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Image, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AmbientWash } from '../components/AmbientWash';
import { DocumentListItem } from '../components/DocumentListItem';
import { DraftListItem, draftTitle } from '../components/DraftListItem';
import { Icon } from '../components/Icon';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { MenuSheet } from '../components/MenuSheet';
import { Appear, PressScale } from '../components/motion';
import { shadows } from '../components/ui';
import { useTheme } from '../constants/theme';
import { useApp } from '../context/AppProvider';
import { useScan } from '../context/ScanProvider';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useDeleteWithUndo } from '../hooks/useDeleteWithUndo';
import { useDraftActions, useRecentItems } from '../hooks/useRecentItems';
import { prepareGalleryImage } from '../utils/galleryImport';
import { goBackOr } from '../utils/navigation';
import type { ScanDraft } from '../utils/scanDraft';

/** How many of the phone's newest photos are read for the strip and for name search. */
const PHONE_PHOTOS = 300;

type PhonePhoto = { id: string; uri: string; name: string; at: number };

/** The phone's newest photos, once the user allows it. */
function usePhonePhotos() {
  const [photos, setPhotos] = useState<PhonePhoto[]>([]);
  const [access, setAccess] = useState<'unknown' | 'granted' | 'ask' | 'blocked' | 'unavailable'>('unknown');

  const load = useCallback(async () => {
    try {
      const page = await MediaLibrary.getAssetsAsync({
        first: PHONE_PHOTOS,
        mediaType: MediaLibrary.MediaType.photo,
        sortBy: [[MediaLibrary.SortBy.creationTime, false]],
      });
      setPhotos(page.assets.map((a) => ({ id: a.id, uri: a.uri, name: a.filename, at: a.creationTime })));
    } catch {
      setPhotos([]);
    }
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') {
      setAccess('unavailable');
      return;
    }
    void MediaLibrary.getPermissionsAsync().then((p) => {
      if (p.granted) {
        setAccess('granted');
        void load();
      } else setAccess('ask'); // Not asked yet reads as "can't ask again" on Android: offer Allow first.
    });
  }, [load]);

  const allow = async () => {
    const p = await MediaLibrary.requestPermissionsAsync();
    if (p.granted) {
      setAccess('granted');
      void load();
    } else setAccess(p.canAskAgain ? 'ask' : 'blocked');
  };

  return { photos, access, allow };
}

export default function SearchScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { searchResults, runSearch, clearSearch, toggleFavorite } = useApp();
  const { reset, addPage } = useScan();
  const deleteWithUndo = useDeleteWithUndo();
  const inputRef = useRef<TextInput>(null);

  const [query, setQuery] = useState('');
  const q = useDebouncedValue(query).trim();
  const searching = q.length >= 2;

  const { items: recent, refreshDrafts } = useRecentItems(30);
  const { continueDraft, confirmDiscard } = useDraftActions(refreshDrafts);
  const [menuDraft, setMenuDraft] = useState<ScanDraft | null>(null);
  const { photos, access, allow } = usePhonePhotos();
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (searching) runSearch(q);
    else clearSearch();
  }, [q, searching, runSearch, clearSearch]);
  // Leaving search clears its results for the next visit.
  useEffect(() => () => clearSearch(), [clearSearch]);

  const lower = q.toLowerCase();
  const draftHits = useMemo(
    () => (searching ? recent.filter((r) => r.kind === 'draft' && draftTitle(r.draft).toLowerCase().includes(lower)) : []),
    [lower, recent, searching],
  );
  const photoHits = useMemo(() => (searching ? photos.filter((p) => p.name.toLowerCase().includes(lower)) : []), [lower, photos, searching]);
  const docHits = searchResults ?? [];

  const scanPhoto = async (photo: PhonePhoto) => {
    if (importing) return;
    setImporting(true);
    try {
      const page = await prepareGalleryImage(photo.uri);
      reset();
      addPage(page.uri, page.corners);
      router.push('/crop');
    } catch (error) {
      Alert.alert('Could not open this photo', error instanceof Error ? error.message : 'Please try another one.');
    } finally {
      setImporting(false);
    }
  };

  /** Any file from the phone: PDFs open in the PDF viewer, everything else in the file viewer. */
  const openPhoneFiles = async () => {
    const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    const file = picked.canceled ? undefined : picked.assets[0];
    if (!file) return;
    router.push({ pathname: '/file-viewer', params: { uri: file.uri, name: file.name, mime: file.mimeType ?? '' } });
  };

  const sectionTitle = (t: string, right?: string) => (
    <View className="mb-2.5 mt-6 flex-row items-center justify-between">
      <Text accessibilityRole="header" className="font-inter-bold text-[17px] text-on-surface">
        {t}
      </Text>
      {right ? <Text className="font-inter text-[13px] text-on-surface-variant">{right}</Text> : null}
    </View>
  );

  const photoTile = (p: PhonePhoto) => (
    <PressScale
      key={p.id}
      onPress={() => void scanPhoto(p)}
      accessibilityRole="button"
      accessibilityLabel={`Scan ${p.name}`}
      scale={0.95}
      className="h-[132px] w-[100px] overflow-hidden rounded-2xl bg-surface-container"
    >
      <Image source={{ uri: p.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
    </PressScale>
  );

  const filesTile = (
    <PressScale
      onPress={() => void openPhoneFiles()}
      accessibilityRole="button"
      accessibilityLabel="Browse files on this phone"
      scale={0.95}
      className="h-[132px] w-[100px] items-center justify-center gap-2 rounded-2xl bg-surface-container-lowest px-2"
      style={shadows.soft}
    >
      <Icon name="folder-open" size={26} className="text-primary" />
      <Text className="text-center font-inter-semibold text-[12px] text-on-surface">Files on phone</Text>
    </PressScale>
  );

  const phoneStrip = (list: PhonePhoto[]) => (
    <FlatList
      horizontal
      data={list}
      keyExtractor={(p) => p.id}
      renderItem={({ item }) => photoTile(item)}
      ListHeaderComponent={filesTile}
      ListHeaderComponentStyle={{ marginRight: 10 }}
      ItemSeparatorComponent={() => <View style={{ width: 10 }} />}
      showsHorizontalScrollIndicator={false}
      initialNumToRender={6}
      windowSize={5}
      contentContainerStyle={{ paddingHorizontal: 20 }}
      style={{ marginHorizontal: -20 }}
    />
  );

  const accessCard =
    access === 'ask' || access === 'blocked' ? (
      <View className="mb-1 flex-row items-center gap-3 rounded-2xl bg-surface-container-lowest p-4" style={shadows.soft}>
        <Icon name="photo-library" size={24} className="text-primary" />
        <View className="flex-1">
          <Text className="font-inter-semibold text-[14px] text-on-surface">See your recent photos here</Text>
          <Text className="mt-0.5 font-inter text-[12.5px] text-on-surface-variant">
            {access === 'blocked' ? 'Allow Photos for DoItAll in your phone settings.' : 'Scan any photo on your phone in one tap.'}
          </Text>
        </View>
        {access === 'ask' ? (
          <Pressable onPress={() => void allow()} className="h-9 justify-center rounded-full bg-primary px-4 active:opacity-85">
            <Text className="font-inter-semibold text-[13px] text-on-primary">Allow</Text>
          </Pressable>
        ) : null}
      </View>
    ) : null;

  const renderRecent = (item: (typeof recent)[number]) =>
    item.kind === 'doc' ? (
      <DocumentListItem
        key={item.key}
        document={item.doc}
        onPress={() => router.push(`/document/${item.doc.id}`)}
        onToggleFavorite={() => toggleFavorite(item.doc.id)}
        onDelete={() => void deleteWithUndo([item.doc.id])}
      />
    ) : (
      <DraftListItem key={item.key} draft={item.draft} onContinue={() => continueDraft(item.draft)} onMenu={() => setMenuDraft(item.draft)} />
    );

  const nothingFound = searching && docHits.length === 0 && draftHits.length === 0 && photoHits.length === 0;

  return (
    <View className="flex-1 bg-background">
      <AmbientWash height={220} />
      <LoadingOverlay visible={importing} message="Finding page edges…" />

      {/* Search bar */}
      <View className="flex-row items-center gap-2 px-4" style={{ paddingTop: insets.top + 8 }}>
        <Pressable
          onPress={() => goBackOr(router, '/(tabs)')}
          accessibilityLabel="Back"
          className="h-11 w-11 items-center justify-center rounded-full active:bg-surface-container"
        >
          <Icon name="arrow-back" size={22} className="text-on-surface" />
        </Pressable>
        <View className="h-12 flex-1 flex-row items-center rounded-full bg-surface-container-lowest px-4" style={shadows.soft}>
          <Icon name="search" size={20} className="text-primary" />
          <TextInput
            ref={inputRef}
            autoFocus
            value={query}
            onChangeText={setQuery}
            placeholder="Search documents, text, photos"
            placeholderTextColor={colors['on-surface-variant']}
            returnKeyType="search"
            className="ml-2 flex-1 py-0 font-inter text-[16px] text-on-surface"
            style={Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : undefined}
          />
          {query.length > 0 ? (
            <Pressable
              onPress={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              accessibilityLabel="Clear search"
              hitSlop={10}
              className="h-7 w-7 items-center justify-center rounded-full bg-on-surface/10"
            >
              <Icon name="close" size={14} className="text-on-surface-variant" />
            </Pressable>
          ) : null}
        </View>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 32 }}
      >
        {searching ? (
          <Appear key="results" from="fade" duration={200}>
            {nothingFound ? (
              <View className="items-center py-14">
                <Icon name="search-off" size={34} className="text-on-surface-variant" />
                <Text className="mt-3 font-inter-semibold text-[16px] text-on-surface">Nothing found for “{q}”</Text>
                <Text className="mt-1 text-center font-inter text-[13.5px] text-on-surface-variant">
                  Try another word, or look through the files on your phone.
                </Text>
                <Pressable onPress={() => void openPhoneFiles()} className="mt-5 h-11 flex-row items-center gap-2 rounded-full bg-primary px-5 active:opacity-85">
                  <Icon name="folder-open" size={18} dim={false} className="text-on-primary" />
                  <Text className="font-inter-semibold text-[14px] text-on-primary">Files on phone</Text>
                </Pressable>
              </View>
            ) : null}

            {docHits.length + draftHits.length > 0 ? (
              <>
                {sectionTitle('In DoItAll', `${docHits.length + draftHits.length}`)}
                {draftHits.map(renderRecent)}
                {docHits.map((doc) => renderRecent({ kind: 'doc', key: `doc-${doc.id}`, at: 0, doc }))}
              </>
            ) : null}

            {photoHits.length > 0 ? (
              <>
                {sectionTitle('Photos on this phone', `${photoHits.length}`)}
                {phoneStrip(photoHits)}
              </>
            ) : null}

            {!nothingFound ? (
              <Pressable onPress={() => void openPhoneFiles()} className="mt-6 flex-row items-center gap-3 rounded-2xl bg-surface-container-lowest p-4 active:opacity-80" style={shadows.soft}>
                <Icon name="folder-open" size={22} className="text-primary" />
                <View className="flex-1">
                  <Text className="font-inter-semibold text-[14px] text-on-surface">Search all files on this phone</Text>
                  <Text className="mt-0.5 font-inter text-[12.5px] text-on-surface-variant">PDFs and documents from other apps</Text>
                </View>
                <Icon name="chevron-right" size={20} className="text-on-surface-variant" />
              </Pressable>
            ) : null}
          </Appear>
        ) : (
          <Appear key="browse" from="fade" duration={200}>
            {access !== 'unavailable' ? (
              <>
                {sectionTitle('On this phone', access === 'granted' && photos.length ? 'Newest first' : undefined)}
                {accessCard}
                {access === 'granted' ? phoneStrip(photos.slice(0, 40)) : null}
              </>
            ) : null}

            {sectionTitle('Recent in DoItAll')}
            {recent.length === 0 ? (
              <Text className="font-inter text-[14px] text-on-surface-variant">Your scans and drafts will appear here.</Text>
            ) : (
              recent.map(renderRecent)
            )}
          </Appear>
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
