/**
 * Remove fingers: paint over a finger, thumb or anything else that shouldn't be on the
 * page, then Remove fills it from the surrounding paper (utils/inpaint.ts). Can be done
 * several times; Undo takes back a mark or the last removal. Done keeps the result.
 */
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Image, LayoutChangeEvent, Pressable, Text, View } from 'react-native';

import { Spinner as ActivityIndicator } from '../components/Loaders';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { InkCanvas, type ViewTransform } from '../components/annotate/InkCanvas';
import { GlassBackground } from '../components/Glass';
import { Icon } from '../components/Icon';
import { EDITOR_BG, SkyButton } from '../components/SkyButton';
import { useScan } from '../context/ScanProvider';
import { getImageSizeFromUri } from '../utils/documentScan';
import type { Stroke } from '../utils/ink';
import { eraseAreas } from '../utils/inpaint';
import { goBackOr } from '../utils/navigation';

/** Brush widths in screen points. */
const BRUSHES = [
  { key: 's', label: 'Thin', size: 22 },
  { key: 'm', label: 'Medium', size: 40 },
  { key: 'l', label: 'Wide', size: 64 },
] as const;

const MARK = '#62C0F2';

export default function FingersScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { currentPageUri, activeIndex, updatePage } = useScan();

  const [imageUri, setImageUri] = useState(currentPageUri);
  /** Earlier versions of the page (one per Remove), for Undo. */
  const [history, setHistory] = useState<string[]>([]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [brush, setBrush] = useState<(typeof BRUSHES)[number]['key']>('m');
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!imageUri) return;
    let cancelled = false;
    void getImageSizeFromUri(imageUri).then((s) => {
      if (!cancelled) setSize(s);
    });
    return () => {
      cancelled = true;
    };
  }, [imageUri]);

  // The page fitted inside the drawing area; strokes are stored in page pixels.
  const transform: ViewTransform | null = useMemo(() => {
    if (!size || !area.width || !area.height) return null;
    const scale = Math.min(area.width / size.width, area.height / size.height);
    return { scale, offsetX: (area.width - size.width * scale) / 2, offsetY: (area.height - size.height * scale) / 2 };
  }, [area, size]);

  const brushSize = BRUSHES.find((b) => b.key === brush)!.size;
  const changed = imageUri !== currentPageUri;

  if (!currentPageUri || !imageUri) {
    return (
      <View className="flex-1 items-center justify-center px-8" style={{ backgroundColor: EDITOR_BG }}>
        <Text className="mb-4 text-center font-inter text-body-lg text-white/70">No page selected.</Text>
        <Pressable onPress={() => goBackOr(router, '/enhance')} className="rounded-full bg-primary px-6 py-3">
          <Text className="font-inter-semibold text-body-lg text-on-primary">Go back</Text>
        </Pressable>
      </View>
    );
  }

  const remove = async () => {
    if (busy || strokes.length === 0) return;
    setBusy(true);
    try {
      const out = await eraseAreas(
        imageUri,
        strokes.map((s) => ({ points: s.points, width: s.width })),
      );
      setHistory((h) => [...h, imageUri]);
      setImageUri(out.uri);
      setStrokes([]);
    } catch (error) {
      Alert.alert('Could not remove it', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const undo = () => {
    if (strokes.length > 0) {
      setStrokes((s) => s.slice(0, -1));
      return;
    }
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setImageUri(prev);
  };

  const done = () => {
    if (changed) {
      // The cleaned page replaces this page. Its earlier original (for re-cropping) is
      // dropped, so a later crop can't bring the finger back.
      updatePage(activeIndex, imageUri, null, null);
    }
    goBackOr(router, '/enhance');
  };

  const close = () => {
    if (!changed && strokes.length === 0) {
      goBackOr(router, '/enhance');
      return;
    }
    Alert.alert('Leave without saving?', 'The fingers you removed come back.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Leave without saving', style: 'destructive', onPress: () => goBackOr(router, '/enhance') },
    ]);
  };

  const canUndo = strokes.length > 0 || history.length > 0;

  return (
    <View className="flex-1" style={{ paddingTop: insets.top, backgroundColor: EDITOR_BG }}>
      <View className="h-14 flex-row items-center justify-between px-2">
        <Pressable
          accessibilityLabel="Close"
          onPress={close}
          hitSlop={8}
          className="h-11 w-11 items-center justify-center rounded-full active:bg-white/10"
        >
          <Icon name="close" size={24} className="text-white" />
        </Pressable>
        <Text className="font-inter-semibold text-body-lg text-white">Remove fingers</Text>
        <Pressable
          onPress={undo}
          disabled={!canUndo || busy}
          accessibilityLabel="Undo"
          hitSlop={4}
          className={`h-11 w-11 items-center justify-center rounded-full active:bg-white/10 ${canUndo && !busy ? '' : 'opacity-30'}`}
        >
          <Icon name="undo" size={22} dim={false} className="text-white" />
        </Pressable>
      </View>

      <View
        className="flex-1 py-4"
        style={{ paddingHorizontal: 24 }}
      >
        <View style={{ flex: 1 }} onLayout={(e: LayoutChangeEvent) => setArea(e.nativeEvent.layout)}>
          {transform && size ? (
            <>
              <Image
                source={{ uri: imageUri }}
                style={{
                  position: 'absolute',
                  left: transform.offsetX,
                  top: transform.offsetY,
                  width: size.width * transform.scale,
                  height: size.height * transform.scale,
                }}
                resizeMode="stretch"
              />
              <InkCanvas
                width={area.width}
                height={area.height}
                transform={transform}
                strokes={strokes}
                tool={busy ? null : { color: MARK, width: brushSize / transform.scale, opacity: 0.55 }}
                onStrokeEnd={(s) => setStrokes((list) => [...list, s])}
              />
            </>
          ) : (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator color="#62C0F2" />
            </View>
          )}
          {busy ? (
            <View className="absolute inset-0 items-center justify-center" style={{ backgroundColor: 'rgba(11,20,29,0.45)' }}>
              <View className="flex-row items-center gap-2 overflow-hidden rounded-full px-4 py-2.5">
                <GlassBackground radius={20} variant="media" />
                <ActivityIndicator size="small" color="#FFFFFF" />
                <Text className="font-inter-semibold text-[14px] text-[#ffffff]">Removing…</Text>
              </View>
            </View>
          ) : null}
        </View>
      </View>

      <Text className="pb-3 text-center font-inter text-label-md text-white/50">
        {strokes.length > 0 ? 'Cover the whole finger and its shadow, then tap Remove' : 'Paint over a finger or thumb on the page'}
      </Text>

      <View
        className="mx-3 overflow-hidden rounded-[32px] px-4 py-3"
        style={{ marginBottom: Math.max(insets.bottom, 12) + 4 }}
      >
        <GlassBackground radius={32} variant="media" />
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            {BRUSHES.map((b) => {
              const on = b.key === brush;
              return (
                <Pressable
                  key={b.key}
                  onPress={() => setBrush(b.key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${b.label} brush`}
                  className="h-12 w-12 items-center justify-center rounded-full"
                  style={{ backgroundColor: on ? 'rgba(98,192,242,0.22)' : 'transparent', borderWidth: on ? 1.5 : 0, borderColor: MARK }}
                >
                  <View style={{ width: 6 + b.size * 0.3, height: 6 + b.size * 0.3, borderRadius: 99, backgroundColor: on ? MARK : 'rgba(255,255,255,0.7)' }} />
                </Pressable>
              );
            })}
          </View>
          {strokes.length > 0 ? (
            <SkyButton label="Remove" icon="auto-fix-high" onPress={() => void remove()} disabled={busy} />
          ) : (
            <SkyButton label="Done" icon="check" onPress={done} disabled={busy} />
          )}
        </View>
      </View>
    </View>
  );
}
