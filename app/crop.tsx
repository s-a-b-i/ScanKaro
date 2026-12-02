import { useLocalSearchParams, useRouter } from 'expo-router';
import { ComponentProps, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../components/Icon';
import { EDITOR_BG, SkyButton } from '../components/SkyButton';
import { GlassBackground } from '../components/Glass';
import { CropFrameEditor, CropFrameEditorRef } from '../components/scan/CropFrameEditor';
import { useScan } from '../context/ScanProvider';
import { cropDocumentFromUri } from '../utils/documentScan';
import type { DocumentCorners } from '../utils/documentFrame';
import { rotateCorners, rotateJpeg } from '../utils/imageFiles';
import { goBackOr } from '../utils/navigation';

/** Lets the "Processing" overlay paint before heavy JS work blocks the thread. */
const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 60));

function ToolButton({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: ComponentProps<typeof Icon>['name'];
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      className={`min-w-[64px] items-center gap-1 py-1 active:opacity-60 ${disabled ? 'opacity-35' : ''}`}
    >
      <Icon name={icon} size={24} className="text-white" />
      <Text className="font-inter-medium text-[11px] text-white/80">{label}</Text>
    </Pressable>
  );
}

export default function CropScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { currentPageUri, currentPageCorners, currentPageSource, pageCount, activeIndex, updatePage } = useScan();
  // from=enhance: return to that Enhance. filter: the scan mode's filter (e.g. gray for receipts).
  const { from, filter } = useLocalSearchParams<{ from?: string; filter?: string }>();

  const cropRef = useRef<CropFrameEditorRef>(null);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  const [busy, setBusy] = useState<null | 'crop' | 'rotate'>(null);
  // Always edit the original photo: an already cut-out page reopens on the photo it came
  // from, with the frame where it was. The editor opens zoomed onto that frame, and the
  // frame can be pulled out past it into the rest of the photo.
  const photoOfPage = (): { uri: string; frame: DocumentCorners | null } | null => {
    if (!currentPageUri) return null;
    return currentPageSource
      ? { uri: currentPageSource.uri, frame: currentPageSource.corners }
      : { uri: currentPageUri, frame: currentPageCorners ?? null };
  };
  const [photo, setPhoto] = useState(photoOfPage);
  const shownIndex = useRef(activeIndex);
  useEffect(() => {
    // Another page opened (our own updates to this page must not reset the editor).
    if (shownIndex.current === activeIndex && photo) return;
    shownIndex.current = activeIndex;
    setPhoto(photoOfPage());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, currentPageUri]);

  if (!currentPageUri || !photo) {
    return (
      <View className="flex-1 items-center justify-center px-8" style={{ backgroundColor: EDITOR_BG }}>
        <Text className="mb-4 text-center font-inter text-body-lg text-white/70">
          No page selected. Capture a scan first.
        </Text>
        <Pressable onPress={() => router.replace('/scan')} className="rounded-full bg-primary px-6 py-3">
          <Text className="font-inter-semibold text-body-lg text-on-primary">Go to Scanner</Text>
        </Pressable>
      </View>
    );
  }

  const rotate = async (degrees: 90 | -90) => {
    if (busy) return;
    setBusy('rotate');
    try {
      // Turn the photo and keep the user's current frame on the same part of it.
      const frame = cropRef.current?.isFullPage() ? null : cropRef.current?.getImageCorners() ?? null;
      const rotated = await rotateJpeg(photo.uri, degrees);
      // The image was rotated, so its width is the new height and vice versa.
      setPhoto({ uri: rotated.uri, frame: frame ? rotateCorners(frame, rotated.height, rotated.width, degrees) : null });
    } catch (error) {
      Alert.alert('Rotate failed', error instanceof Error ? error.message : 'Could not rotate this page.');
    } finally {
      setBusy(null);
    }
  };

  const handleNext = async () => {
    if (busy) return;
    setBusy('crop');
    try {
      await nextFrame();
      const corners = cropRef.current?.isFullPage() ? null : cropRef.current?.getImageCorners();
      if (corners) {
        // The photo and frame stay with the page, so Crop reopens on them.
        const croppedUri = await cropDocumentFromUri(photo.uri, corners);
        updatePage(activeIndex, croppedUri, null, { uri: photo.uri, corners });
      } else if (photo.uri !== currentPageUri || currentPageSource || currentPageCorners) {
        // Frame on the whole photo: the page is the whole photo.
        updatePage(activeIndex, photo.uri, null, null);
      }
      if (from === 'enhance' && router.canGoBack()) {
        // Back to the same Enhance: keeps its filter and the originals it can restore.
        router.back();
      } else {
        router.push(filter ? { pathname: '/enhance', params: { filter } } : '/enhance');
      }
    } catch (error) {
      Alert.alert('Crop failed', error instanceof Error ? error.message : 'Could not straighten this page.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View className="flex-1" style={{ paddingTop: insets.top, backgroundColor: EDITOR_BG }}>

      <View className="h-14 flex-row items-center justify-between px-2">
        <Pressable accessibilityLabel="Back"
          onPress={() => goBackOr(router, '/scan')}
          hitSlop={8}
          className="h-11 w-11 items-center justify-center rounded-full active:bg-white/10"
        >
          <Icon name="arrow-back" size={24} className="text-white" />
        </Pressable>
        <Text className="font-inter-semibold text-body-lg text-white">
          {pageCount > 1 ? `Crop  ·  ${activeIndex + 1}/${pageCount}` : 'Crop'}
        </Text>
        <View className="flex-row items-center">
          <Pressable
            onPress={() => cropRef.current?.undo()}
            disabled={!history.canUndo}
            accessibilityLabel="Undo"
            hitSlop={4}
            className={`h-11 w-11 items-center justify-center rounded-full active:bg-white/10 ${history.canUndo ? '' : 'opacity-30'}`}
          >
            <Icon name="undo" size={22} dim={false} className="text-white" />
          </Pressable>
          <Pressable
            onPress={() => cropRef.current?.redo()}
            disabled={!history.canRedo}
            accessibilityLabel="Redo"
            hitSlop={4}
            className={`h-11 w-11 items-center justify-center rounded-full active:bg-white/10 ${history.canRedo ? '' : 'opacity-30'}`}
          >
            <Icon name="redo" size={22} dim={false} className="text-white" />
          </Pressable>
        </View>
      </View>

      {/* Side margin keeps corner handles out of Android's edge-swipe Back zone. */}
      <View className="flex-1 py-4" style={{ paddingHorizontal: 30 }}>
        {/* A new photo (turned) starts a fresh editor, zoomed onto its frame. */}
        <CropFrameEditor
          key={photo.uri}
          ref={cropRef}
          imageUri={photo.uri}
          initialImageCorners={photo.frame}
          onHistoryChange={setHistory}
          processing={busy === 'crop'}
        />
      </View>

      <Text className="pb-3 text-center font-inter text-label-md text-white/50">
        {busy === 'crop' ? 'Straightening page…' : 'Drag a corner or side. Pull it past the edge to take in more.'}
      </Text>

      <View
        className="mx-3 flex-row items-center justify-between overflow-hidden rounded-[36px] px-4 py-2.5"
        style={{ marginBottom: Math.max(insets.bottom, 12) + 4 }}
      >
        <GlassBackground radius={36} variant="media" />
        <ToolButton icon="rotate-left" label="Left" onPress={() => void rotate(-90)} disabled={!!busy} />
        <ToolButton icon="rotate-right" label="Right" onPress={() => void rotate(90)} disabled={!!busy} />
        <ToolButton icon="photo" label="Full photo" onPress={() => cropRef.current?.showWholePhoto()} disabled={!!busy} />
        <SkyButton label="Next" icon="arrow-forward" onPress={() => void handleNext()} disabled={!!busy} />
      </View>
    </View>
  );
}
