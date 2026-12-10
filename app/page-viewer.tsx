/**
 * One page of a saved document, full screen: swipe between pages, pinch or double-tap to
 * zoom. Edit opens the page in Enhance (filters, crop, rotate, remove fingers) and saves it
 * back over this page; Sign opens the signer; Delete removes the page.
 */
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, Text, useWindowDimensions, View } from 'react-native';

import { Spinner as ActivityIndicator } from '../components/Loaders';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ZoomableImage } from '../components/document/ZoomableImage';
import { GlassBackground } from '../components/Glass';
import { Icon } from '../components/Icon';
import { EDITOR_BG } from '../components/SkyButton';
import { useApp } from '../context/AppProvider';
import { useScan } from '../context/ScanProvider';
import { getDocumentById } from '../services';
import { localDocumentService } from '../services/local/library';
import type { DocumentItem } from '../types';
import { goBackOr } from '../utils/navigation';

const BAR_SPACE = 132;

export default function PageViewerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { id, page } = useLocalSearchParams<{ id: string; page?: string }>();
  const { refreshDocuments } = useApp();
  const { reset, addPage } = useScan();

  const [doc, setDoc] = useState<DocumentItem | null>(null);
  const [index, setIndex] = useState(() => Math.max(0, Number(page) || 0));
  const [zoomed, setZoomed] = useState(false);
  const [busy, setBusy] = useState(false);
  const list = useRef<FlatList<string>>(null);

  // Reload on every visit: Edit and Sign come back here with the page changed.
  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      void getDocumentById(id).then((d) => {
        setDoc(d);
        setIndex((i) => Math.min(i, Math.max(0, (d?.pageUrls?.length ?? 1) - 1)));
      });
    }, [id]),
  );

  const pages = doc?.pageUrls?.length ? doc.pageUrls : doc?.image ? [doc.image] : [];
  const pageH = height - insets.top - 56 - BAR_SPACE - insets.bottom;

  const edit = () => {
    const uri = pages[index];
    if (!doc || !uri) return;
    // Enhance works on the scan session: put just this page in it, then save it back here.
    reset();
    addPage(uri);
    router.push({ pathname: '/enhance', params: { editDoc: doc.id, editPage: String(index) } });
  };

  const sign = () => {
    if (!doc) return;
    router.push({ pathname: '/annotate/[id]', params: { id: doc.id, page: String(index) } });
  };

  const remove = () => {
    if (!doc) return;
    if (pages.length <= 1) {
      Alert.alert('Last page', 'A document needs at least one page. Delete the document from its menu instead.');
      return;
    }
    Alert.alert(`Delete page ${index + 1}?`, 'This page will be permanently removed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            setBusy(true);
            try {
              await localDocumentService.deletePage(doc.id, index);
              await refreshDocuments();
              const next = await getDocumentById(doc.id);
              setDoc(next);
              setIndex((i) => Math.min(i, Math.max(0, (next?.pageUrls?.length ?? 1) - 1)));
            } catch (error) {
              Alert.alert('Could not delete', error instanceof Error ? error.message : 'Please try again.');
            } finally {
              setBusy(false);
            }
          })(),
      },
    ]);
  };

  return (
    <View className="flex-1" style={{ paddingTop: insets.top, backgroundColor: EDITOR_BG }}>
      <View className="h-14 flex-row items-center px-2">
        <Pressable
          accessibilityLabel="Back"
          onPress={() => goBackOr(router, '/(tabs)')}
          hitSlop={8}
          className="h-11 w-11 items-center justify-center rounded-full active:bg-white/10"
        >
          <Icon name="arrow-back" size={24} className="text-white" />
        </Pressable>
        <View className="min-w-0 flex-1 px-2">
          <Text className="font-inter-semibold text-[16px] text-white" numberOfLines={1}>
            {doc?.title ?? ''}
          </Text>
          {pages.length ? (
            <Text className="font-inter text-[12px] text-white/60">
              Page {index + 1} of {pages.length}
            </Text>
          ) : null}
        </View>
      </View>

      {!doc ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color="#62C0F2" />
        </View>
      ) : (
        <FlatList
          ref={list}
          data={pages}
          horizontal
          pagingEnabled
          scrollEnabled={!zoomed}
          showsHorizontalScrollIndicator={false}
          keyExtractor={(uri, i) => `${uri}-${i}`}
          initialScrollIndex={Math.min(index, Math.max(0, pages.length - 1))}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item }) => (
            <View style={{ width, height: pageH, alignItems: 'center', justifyContent: 'center' }}>
              <ZoomableImage uri={item} width={width - 24} height={pageH - 16} onZoomChange={setZoomed} />
            </View>
          )}
        />
      )}

      <View
        className="mx-3 flex-row items-center justify-around overflow-hidden rounded-[36px] px-2 py-2.5"
        style={{ marginBottom: Math.max(insets.bottom, 12) + 4 }}
      >
        <GlassBackground radius={36} variant="media" />
        <BarButton icon="auto-fix-high" label="Edit" hint="Filters, crop, rotate" onPress={edit} disabled={!doc || busy} />
        <BarButton icon="draw" label="Sign" onPress={sign} disabled={!doc || busy} />
        <BarButton icon="delete-outline" label="Delete" onPress={remove} disabled={!doc || busy} />
      </View>
    </View>
  );
}

function BarButton({
  icon,
  label,
  hint,
  onPress,
  disabled,
}: {
  icon: 'auto-fix-high' | 'draw' | 'delete-outline';
  label: string;
  hint?: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      className={`min-w-[72px] items-center gap-1 py-1 active:opacity-60 ${disabled ? 'opacity-35' : ''}`}
    >
      <Icon name={icon} size={24} className="text-white" />
      <Text className="font-inter-medium text-[11px] text-white/80">{label}</Text>
    </Pressable>
  );
}
