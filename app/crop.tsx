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
  const { currentPageUri, currentPageCorners, currentPageSource, pageCorners, pageCount, activeIndex, updatePage } = useScan();
  // A page cropped before reopens on its full original photo, frame where it was left.
  const sourceUri = currentPageSource?.uri ?? currentPageUri;
  const startCorners = currentPageSource ? currentPageSource.corners : currentPageCorners;
  // Detected page edges of the photo (for Auto).
  const detected = (sourceUri ? pageCorners[sourceUri] : null) ?? (currentPageSource ? null : currentPageCorners);
  // from=enhance: return to that Enhance. filter: the scan mode's filter (e.g. gray for receipts).
  const { from, filter } = useLocalSearchParams<{ from?: string; filter?: string }>();

  const cropRef = useRef<CropFrameEditorRef>(null);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  const [busy, setBusy] = useState<null | 'crop' | 'rotate'>(null);
  // "auto" = frame on the detected page, "all" = frame on the whole image.
  const [mode, setMode] = useState<'auto' | 'all'>(startCorners ? 'auto' : 'all');

  useEffect(() => {
    setMode(startCorners ? 'auto' : 'all');
  }, [sourceUri, startCorners]);

  if (!currentPageUri || !sourceUri) {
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

  const toggleFrame = () => {
    if (mode === 'auto') {
      cropRef.current?.setFrame(null);
      setMode('all');
    } else if (detected ?? startCorners) {
      cropRef.current?.setFrame(detected ?? startCorners);
      setMode('auto');
    }
  };

  const rotate = async (degrees: 90 | -90) => {
    if (busy) return;
    setBusy('rotate');
    try {
      // Keep the user's current frame through the rotation.
      const frame = cropRef.current?.isFullPage() ? null : cropRef.current?.getImageCorners();
      const rotated = await rotateJpeg(sourceUri, degrees);
      // The source was rotated, so its width is the new height and vice versa.
      const corners = frame ? rotateCorners(frame, rotated.height, rotated.width, degrees) : null;
      // The rotated photo is the page again (not cropped yet).
      updatePage(activeIndex, rotated.uri, corners, null);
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
      // Frame on the whole image: nothing to crop (scanner pages are already straightened).
      const corners = cropRef.current?.isFullPage() ? null : cropRef.current?.getImageCorners();
      if (corners) {
        // Always crop from the original photo, and remember it for the next visit.
        const croppedUri = await cropDocumentFromUri(sourceUri, corners);
        updatePage(activeIndex, croppedUri, null, { uri: sourceUri, corners });
      } else if (currentPageSource) {
        // Frame back on the whole photo: the page is the uncropped original again.
        updatePage(activeIndex, sourceUri, null, null);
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
        <CropFrameEditor
          ref={cropRef}
          imageUri={sourceUri}
          initialImageCorners={startCorners}
          onHistoryChange={setHistory}
          processing={busy === 'crop'}
        />
      </View>

      <Text className="pb-3 text-center font-inter text-label-md text-white/50">
        {busy === 'crop' ? 'Straightening page…' : 'Drag a corner or side onto the page edge'}
      </Text>

      <View
        className="flex-row items-center justify-between overflow-hidden rounded-t-[28px] px-4 pt-3"
        style={{ paddingBottom: Math.max(insets.bottom, 12) + 4 }}
      >
        <GlassBackground radius={28} variant="media" topOnly />
        <ToolButton icon="rotate-left" label="Left" onPress={() => void rotate(-90)} disabled={!!busy} />
        <ToolButton icon="rotate-right" label="Right" onPress={() => void rotate(90)} disabled={!!busy} />
        <ToolButton
          icon={mode === 'auto' ? 'fullscreen' : 'crop-free'}
          label={mode === 'auto' ? 'All' : 'Auto'}
          onPress={toggleFrame}
          disabled={!!busy || (mode === 'all' && !(detected ?? startCorners))}
        />
        <SkyButton label="Next" icon="arrow-forward" onPress={() => void handleNext()} disabled={!!busy} />
      </View>
    </View>
  );
}
