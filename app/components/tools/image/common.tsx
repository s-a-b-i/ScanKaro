/** Pieces shared by the image tools: picking, the picked-images strip, batches, colours. */
import { useCallback, useRef, useState } from 'react';
import { Alert, Image, LayoutChangeEvent, Pressable, ScrollView, Text, View } from 'react-native';

import { Icon } from '../../Icon';
import { ActionButton, Busy, Field } from '../ToolKit';
import { InImage, parseHex, pickGalleryImages, pickImageFiles } from '../../../utils/imageTools';

export type Accept = 'any' | 'png' | 'jpeg';

const ACCEPT_TYPES: Record<Accept, string[]> = {
  any: ['image/*'],
  png: ['image/png'],
  jpeg: ['image/jpeg'],
};
const ACCEPT_LABEL: Record<Accept, string> = { any: 'images', png: 'PNG images', jpeg: 'JPG images' };

function accepts(img: InImage, accept: Accept) {
  if (accept === 'png') return img.mimeType === 'image/png';
  if (accept === 'jpeg') return img.mimeType === 'image/jpeg';
  return img.mimeType.startsWith('image/');
}

/** Gallery and Files buttons. Files the tool cannot take are left out, with a note. */
export function PickButtons({
  multiple,
  accept = 'any',
  onPicked,
  compact,
}: {
  multiple: boolean;
  accept?: Accept;
  onPicked: (images: InImage[]) => void;
  compact?: boolean;
}) {
  const take = (all: InImage[]) => {
    const ok = all.filter((i) => accepts(i, accept));
    const skipped = all.length - ok.length;
    if (skipped) Alert.alert('Some files skipped', `${skipped} file${skipped === 1 ? ' is' : 's are'} not ${ACCEPT_LABEL[accept]} and ${skipped === 1 ? 'was' : 'were'} left out.`);
    if (ok.length) onPicked(ok);
  };
  const run = (fn: () => Promise<InImage[]>) =>
    void fn()
      .then(take)
      .catch((e) => Alert.alert('Could not open', e instanceof Error ? e.message : 'Please try again.'));
  return (
    <View className={compact ? 'flex-row gap-3' : 'gap-3'}>
      <ActionButton flex={compact} icon="photo-library" label={compact ? 'Gallery' : multiple ? 'Choose photos' : 'Choose a photo'} onPress={() => run(() => pickGalleryImages(multiple))} kind={compact ? 'secondary' : 'primary'} />
      <ActionButton flex={compact} icon="folder-open" label={compact ? 'Files' : 'Choose from files'} kind="secondary" onPress={() => run(() => pickImageFiles(multiple, ACCEPT_TYPES[accept]))} />
    </View>
  );
}

/** The picked images as thumbnails, each removable, with a button to add more. */
export function ImageStrip({ images, onRemove, onAdd }: { images: InImage[]; onRemove: (i: number) => void; onAdd?: () => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 4 }}>
      {images.map((img, i) => (
        <View key={`${img.uri}-${i}`} className="h-24 w-24 overflow-hidden rounded-2xl bg-surface-container">
          <Image source={{ uri: img.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityLabel={img.name} />
          <Pressable
            onPress={() => onRemove(i)}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${img.name}`}
            hitSlop={8}
            className="absolute right-1 top-1 h-8 w-8 items-center justify-center rounded-full bg-black/60"
          >
            <Icon name="close" size={16} color="#ffffff" />
          </Pressable>
        </View>
      ))}
      {onAdd ? (
        <Pressable
          onPress={onAdd}
          accessibilityRole="button"
          accessibilityLabel="Add more images"
          className="h-24 w-24 items-center justify-center rounded-2xl border border-dashed border-outline-variant active:bg-surface-container"
        >
          <Icon name="add" size={28} className="text-on-surface-variant" />
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

/**
 * Runs a tool over many files with progress and a Cancel button. Cancel stops between files;
 * the files already done are returned.
 */
export function useBatch() {
  const [busy, setBusy] = useState<Busy>(null);
  const cancelled = useRef(false);

  const run = useCallback(async <T, R>(items: T[], verb: string, fn: (item: T, i: number) => Promise<R>): Promise<{ results: R[]; stopped: boolean }> => {
    cancelled.current = false;
    const results: R[] = [];
    const onCancel = items.length > 1 ? () => (cancelled.current = true) : undefined;
    try {
      for (let i = 0; i < items.length; i++) {
        if (cancelled.current) return { results, stopped: true };
        setBusy({
          message: items.length > 1 ? `${verb} ${i + 1} of ${items.length}…` : `${verb}…`,
          progress: items.length > 1 ? i / items.length : null,
          onCancel,
        });
        results.push(await fn(items[i], i));
      }
      return { results, stopped: false };
    } finally {
      setBusy(null);
    }
  }, []);

  return { busy, setBusy, run };
}

/** Before / After switch. */
export function BeforeAfter({ before, onChange }: { before: boolean; onChange: (before: boolean) => void }) {
  return (
    <View className="my-3 flex-row self-center rounded-full bg-surface-container p-1" accessibilityRole="radiogroup">
      {(['Before', 'After'] as const).map((label) => {
        const active = (label === 'Before') === before;
        return (
          <Pressable
            key={label}
            onPress={() => onChange(label === 'Before')}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            className={`h-11 w-28 items-center justify-center rounded-full ${active ? 'bg-primary' : ''}`}
          >
            <Text className={`font-inter-semibold text-[15px] ${active ? 'text-on-primary' : 'text-on-surface-variant'}`}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export const SWATCHES = ['#FFFFFF', '#000000', '#E53935', '#FB8C00', '#FDD835', '#43A047', '#1E88E5', '#8E24AA', '#9E9E9E'];

/** Colour swatches plus a HEX field for any colour. */
export function ColorChoice({ value, onChange, colors = SWATCHES }: { value: string; onChange: (hex: string) => void; colors?: string[] }) {
  const [hex, setHex] = useState(value);
  return (
    <View>
      <View className="flex-row flex-wrap gap-2.5">
        {colors.map((c) => {
          const active = c.toUpperCase() === value.toUpperCase();
          return (
            <Pressable
              key={c}
              onPress={() => {
                onChange(c);
                setHex(c);
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={`Colour ${c}`}
              className={`h-11 w-11 items-center justify-center rounded-full ${active ? 'border-2 border-primary' : 'border border-outline-variant'}`}
            >
              <View style={{ backgroundColor: c, width: 32, height: 32, borderRadius: 16 }} />
            </Pressable>
          );
        })}
      </View>
      <View className="mt-2.5">
        <Field
          label="HEX"
          value={hex}
          placeholder="#1E88E5"
          onChange={(t) => {
            setHex(t);
            const c = parseHex(t);
            if (c) onChange(t.startsWith('#') ? t.toUpperCase() : `#${t.toUpperCase()}`);
          }}
        />
      </View>
    </View>
  );
}

/** Size of a box once laid out. */
export function useBoxSize() {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((s) => (s && Math.abs(s.width - width) < 1 && Math.abs(s.height - height) < 1 ? s : { width, height }));
  }, []);
  return { size, onLayout };
}

/** Largest `aspect` (w/h) box that fits in `box`. */
export function fitIn(box: { width: number; height: number }, aspect: number) {
  const w = Math.min(box.width, box.height * aspect);
  return { width: w, height: w / aspect };
}
