/**
 * Colour picker: tap or drag on the image; a magnifier shows the spot and the exact pixel's
 * colour is read (Skia) as HEX, RGB and HSL, with copy buttons and a short list of picks.
 */
import { SkImage } from '@shopify/react-native-skia';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';

import { Icon } from '../../Icon';
import { useToast } from '../../Toast';
import { ActionButton, IconName, Section, ToolIntro, ToolShell, guard } from '../ToolKit';
import { PickButtons, fitIn, useBoxSize } from './common';
import { hslText, InImage, pixelAt, rasterImage, Rgb, rgbText, toHex } from '../../../utils/imageTools';
import type { Busy } from '../ToolKit';

const LOUPE = 104;
const ZOOM = 5;
const MAX_SAVED = 12;

export function ColorPickerTool({ title, icon, introTitle, intro }: { title: string; icon: IconName; introTitle: string; intro: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState<Busy>(null);
  const [image, setImage] = useState<InImage | null>(null);
  const [sk, setSk] = useState<SkImage | null>(null);
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const [touching, setTouching] = useState(false);
  const [color, setColor] = useState<Rgb | null>(null);
  const [saved, setSaved] = useState<string[]>([]);
  const { size: box, onLayout } = useBoxSize();

  useEffect(() => {
    setSk(null);
    setPoint(null);
    setColor(null);
    if (!image) return;
    void guard(async () => {
      setBusy({ message: 'Opening image…' });
      try {
        setSk((await rasterImage(image.uri)).image);
      } finally {
        setBusy(null);
      }
    }, 'Could not open this image');
  }, [image]);

  const shown = box && sk ? fitIn(box, sk.width() / sk.height()) : null;

  const pick = (x: number, y: number) => {
    if (!shown || !sk) return;
    const px = Math.max(0, Math.min(shown.width - 0.01, x));
    const py = Math.max(0, Math.min(shown.height - 0.01, y));
    setPoint({ x: px, y: py });
    try {
      const c = pixelAt(sk, (px / shown.width) * sk.width(), (py / shown.height) * sk.height());
      setColor({ r: c.r, g: c.g, b: c.b });
    } catch {
      // Keep the last colour.
    }
  };

  const copy = (text: string) =>
    void Clipboard.setStringAsync(text).then(
      () => toast.show(`Copied ${text}`),
      () => toast.show('Could not copy'),
    );

  const keep = () => {
    if (!color) return;
    const hex = toHex(color);
    setSaved((cur) => [hex, ...cur.filter((c) => c !== hex)].slice(0, MAX_SAVED));
  };

  if (!image) {
    return (
      <ToolShell title={title} busy={busy}>
        <ToolIntro icon={icon} title={introTitle} text={intro}>
          <PickButtons multiple={false} onPicked={(imgs) => setImage(imgs[0])} />
        </ToolIntro>
      </ToolShell>
    );
  }

  const gesture = Gesture.Pan()
    .runOnJS(true)
    .minDistance(0)
    .onBegin((e) => {
      setTouching(true);
      pick(e.x, e.y);
    })
    .onUpdate((e) => pick(e.x, e.y))
    .onFinalize(() => setTouching(false));

  const hex = color ? toHex(color) : null;
  const rows = color
    ? [
        { label: 'HEX', value: hex! },
        { label: 'RGB', value: rgbText(color) },
        { label: 'HSL', value: hslText(color) },
      ]
    : [];

  return (
    <ToolShell
      title={title}
      busy={busy}
      scroll={false}
      right={
        <Pressable onPress={() => setImage(null)} accessibilityRole="button" accessibilityLabel="Choose another image" className="h-12 w-12 items-center justify-center rounded-full active:bg-surface-container">
          <Icon name="photo-library" size={22} className="text-on-surface" />
        </Pressable>
      }
    >
      <View className="px-5" style={{ flex: 1.2 }}>
        <View onLayout={onLayout} className="flex-1 items-center justify-center overflow-hidden rounded-2xl bg-surface-container">
          {shown ? (
            <GestureDetector gesture={gesture}>
              <View style={{ width: shown.width, height: shown.height }} accessibilityLabel="Image. Touch to pick a colour.">
                <Image source={{ uri: image.uri }} style={{ width: shown.width, height: shown.height }} resizeMode="stretch" />
                {point ? (
                  <>
                    <View
                      pointerEvents="none"
                      style={{ position: 'absolute', left: point.x - 9, top: point.y - 9, width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#ffffff', backgroundColor: hex ?? 'transparent' }}
                    />
                    {touching ? <Loupe uri={image.uri} shown={shown} point={point} hex={hex} /> : null}
                  </>
                ) : null}
              </View>
            </GestureDetector>
          ) : null}
        </View>
        <Text className="mt-1.5 text-center font-inter text-[12.5px] text-on-surface-variant">Touch and drag on the image to pick a colour.</Text>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        {color ? (
          <>
            <View className="mt-4 flex-row items-center gap-3">
              <View style={{ width: 56, height: 56, borderRadius: 16, backgroundColor: hex! }} className="border border-outline-variant" />
              <View className="flex-1">
                <Text className="font-inter-semibold text-[20px] text-on-surface" accessibilityLiveRegion="polite">{hex}</Text>
                <Text className="font-inter text-[13px] text-on-surface-variant">{rgbText(color)}</Text>
              </View>
              <ActionButton kind="secondary" icon="bookmark-add" label="Save" onPress={keep} />
            </View>
            <View className="mt-3 gap-2">
              {rows.map((r) => (
                <View key={r.label} className="h-14 flex-row items-center rounded-2xl bg-surface-container pl-4 pr-1">
                  <Text className="w-12 font-inter-semibold text-[14px] text-on-surface-variant">{r.label}</Text>
                  <Text className="flex-1 font-inter text-[15px] text-on-surface" selectable>
                    {r.value}
                  </Text>
                  <Pressable onPress={() => copy(r.value)} accessibilityRole="button" accessibilityLabel={`Copy ${r.label} ${r.value}`} className="h-12 w-12 items-center justify-center rounded-full active:bg-surface-container-high">
                    <Icon name="content-copy" size={20} className="text-on-surface" />
                  </Pressable>
                </View>
              ))}
            </View>
          </>
        ) : (
          <Text className="mt-6 text-center font-inter text-[14px] text-on-surface-variant">{sk ? 'No colour picked yet.' : ' '}</Text>
        )}
        {saved.length ? (
          <Section title="Saved colours" hint="Tap a colour to copy its HEX.">
            <View className="flex-row flex-wrap gap-2.5">
              {saved.map((c) => (
                <Pressable key={c} onPress={() => copy(c)} accessibilityRole="button" accessibilityLabel={`Copy ${c}`} className="items-center">
                  <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: c }} className="border border-outline-variant" />
                  <Text className="mt-1 font-inter text-[11px] text-on-surface-variant">{c}</Text>
                </Pressable>
              ))}
            </View>
          </Section>
        ) : null}
      </ScrollView>
    </ToolShell>
  );
}

/** A round magnifier above the finger, centred on the picked spot. */
function Loupe({ uri, shown, point, hex }: { uri: string; shown: { width: number; height: number }; point: { x: number; y: number }; hex: string | null }) {
  const above = point.y - LOUPE - 28 >= 0;
  const left = Math.max(-LOUPE / 4, Math.min(shown.width - (LOUPE * 3) / 4, point.x - LOUPE / 2));
  const top = above ? point.y - LOUPE - 28 : point.y + 28;
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left,
        top,
        width: LOUPE,
        height: LOUPE,
        borderRadius: LOUPE / 2,
        overflow: 'hidden',
        borderWidth: 3,
        borderColor: hex ?? '#ffffff',
        backgroundColor: '#000',
      }}
    >
      <Image
        source={{ uri }}
        resizeMode="stretch"
        style={{ position: 'absolute', width: shown.width * ZOOM, height: shown.height * ZOOM, left: LOUPE / 2 - point.x * ZOOM - 3, top: LOUPE / 2 - point.y * ZOOM - 3 }}
      />
      <View style={{ position: 'absolute', left: LOUPE / 2 - 3 - 5, top: LOUPE / 2 - 3 - 5, width: 10, height: 10, borderWidth: 1.5, borderColor: '#ffffff' }} />
    </View>
  );
}
