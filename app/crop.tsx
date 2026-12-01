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
  const [busy, setBusy] = useState<null | 'prepare' | 'crop' | 'rotate'>(null);
  /** The full photo is on screen (Original): Next crops from the photo again. */
  const [original, setOriginal] = useState(false);
  /** Where the frame starts on the image shown; null = the whole image. */
  const [startFrame, setStartFrame] = useState<DocumentCorners | null>(null);

  // Only the auto-cropped page is shown: a page that still has found edges (not cut out
  // yet) is cropped to them first, then the frame starts on the whole cropped page and
  // further cropping happens inside it.
  useEffect(() => {
    if (!currentPageUri || !currentPageCorners || original) return;
    let cancelled = false;
    setBusy('prepare');
    void (async () => {
      try {
        await nextFrame();
        const cropped = await cropDocumentFromUri(currentPageUri, currentPageCorners);
        if (cancelled) return;
        // Keep the photo and frame, so Original can bring the whole photo back.
        setStartFrame(null);
        updatePage(activeIndex, cropped, null, { uri: currentPageUri, corners: currentPageCorners });
      } catch (error) {
        if (!cancelled) Alert.alert('Crop failed', error instanceof Error ? error.message : 'Could not straighten this page.');
      } finally {
        if (!cancelled) setBusy(null);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPageUri, currentPageCorners, activeIndex]);

  if (!currentPageUri) {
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

  /** Whole photo back (the auto-crop cut off part of the page). */
  const showOriginal = () => {
    if (busy || !currentPageSource) return;
    setOriginal(true);
    // Frame on the old auto-crop, ready to be widened.
    setStartFrame(currentPageSource.corners);
    updatePage(activeIndex, currentPageSource.uri, null, null);
  };

  const rotate = async (degrees: 90 | -90) => {
    if (busy) return;
    setBusy('rotate');
    try {
      // Keep the user's current frame through the rotation.
      const frame = cropRef.current?.isFullPage() ? null : cropRef.current?.getImageCorners();
      const rotated = await rotateJpeg(currentPageUri, degrees);
      // The image was rotated, so its width is the new height and vice versa.
      const corners = frame ? rotateCorners(frame, rotated.height, rotated.width, degrees) : null;
      setStartFrame(corners);
      // Turning the cropped page keeps the photo it came from (for Original).
      updatePage(activeIndex, rotated.uri, null, original ? null : currentPageSource);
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
      // Frame still on the whole (already cropped) page: nothing more to cut.
      const corners = cropRef.current?.isFullPage() ? null : cropRef.current?.getImageCorners();
      if (corners) {
        const croppedUri = await cropDocumentFromUri(currentPageUri, corners);
        // From the full photo, that photo becomes the page's original; a further crop of an
        // already cropped page keeps the photo it came from.
        const source = original ? { uri: currentPageUri, corners } : currentPageSource;
        updatePage(activeIndex, croppedUri, null, source);
      }
      setOriginal(false);
      setStartFrame(null);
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
        {/* A new image (cropped, turned, Original) starts a fresh frame. */}
        <CropFrameEditor
          key={currentPageUri}
          ref={cropRef}
          imageUri={currentPageUri}
          initialImageCorners={busy === 'prepare' ? currentPageCorners : startFrame}
          onHistoryChange={setHistory}
          processing={busy === 'crop' || busy === 'prepare'}
        />
      </View>

      <Text className="pb-3 text-center font-inter text-label-md text-white/50">
        {busy === 'crop' || busy === 'prepare'
          ? 'Straightening page…'
          : original
            ? 'Whole photo: drag the frame onto the page'
            : 'Drag a corner or side to crop more'}
      </Text>

      <View
        className="mx-3 flex-row items-center justify-between overflow-hidden rounded-[36px] px-4 py-2.5"
        style={{ marginBottom: Math.max(insets.bottom, 12) + 4 }}
      >
        <GlassBackground radius={36} variant="media" />
        <ToolButton icon="rotate-left" label="Left" onPress={() => void rotate(-90)} disabled={!!busy} />
        <ToolButton icon="rotate-right" label="Right" onPress={() => void rotate(90)} disabled={!!busy} />
        <ToolButton icon="photo" label="Original" onPress={showOriginal} disabled={!!busy || original || !currentPageSource} />
        <SkyButton label="Next" icon="arrow-forward" onPress={() => void handleNext()} disabled={!!busy} />
      </View>
    </View>
  );
}
