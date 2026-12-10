/**
 * Building blocks shared by the image, video, audio, media and file tools, so every tool looks
 * and behaves the same: a header with a round back button, an intro with the pick buttons, option
 * rows, a primary action, and a result card with Save / Share / Keep.
 */
import { useRouter } from 'expo-router';
import { ComponentProps, ReactNode, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackground } from '../Glass';
import { Icon } from '../Icon';
import { LoadingOverlay } from '../LoadingOverlay';
import { useToast } from '../Toast';
import { goBackOr } from '../../utils/navigation';
import { formatSize, keepFile, kindOf, mimeOf, saveToFolder, saveToGallery, shareFile } from '../../utils/toolFiles';

export type IconName = ComponentProps<typeof Icon>['name'];

export type Busy = { message: string; progress?: number | null; onCancel?: () => void } | null;

type ShellProps = {
  title: string;
  subtitle?: string;
  busy?: Busy;
  right?: ReactNode;
  /** Scrolls the content (default). False for screens that lay out their own full-height content. */
  scroll?: boolean;
  /** Pinned under the content (e.g. the main action). */
  footer?: ReactNode;
  children: ReactNode;
};

export function ToolShell({ title, subtitle, busy, right, scroll = true, footer, children }: ShellProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
      <LoadingOverlay visible={!!busy} message={busy?.message} progress={busy?.progress} onCancel={busy?.onCancel} />
      <View className="h-16 flex-row items-center justify-between px-5">
        <Pressable
          onPress={() => goBackOr(router, '/(tabs)/tools')}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={6}
          className="h-12 w-12 items-center justify-center overflow-hidden rounded-full active:opacity-70"
        >
          <GlassBackground radius={24} />
          <Icon name="arrow-back" size={22} className="text-on-surface" />
        </Pressable>
        <View className="flex-1 items-center px-2">
          <Text accessibilityRole="header" className="font-inter-semibold text-[17px] text-on-surface" numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text className="font-inter text-[12.5px] text-on-surface-variant" numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <View className="min-w-12 flex-row items-center justify-end">{right}</View>
      </View>
      {scroll ? (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: footer ? 24 : insets.bottom + 32 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        <View className="flex-1">{children}</View>
      )}
      {footer ? <View style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: insets.bottom + 14 }}>{footer}</View> : null}
    </View>
  );
}

/** First view of a tool: what it does, and how to start. */
export function ToolIntro({ icon, title, text, children }: { icon: IconName; title: string; text: string; children?: ReactNode }) {
  return (
    <View className="pt-10">
      <View className="mb-6 h-20 w-20 items-center justify-center self-center rounded-[24px] bg-surface-container">
        <Icon name={icon} size={36} className="text-on-surface" />
      </View>
      <Text className="text-center font-inter-semibold text-[24px] tracking-[-0.5px] text-on-surface">{title}</Text>
      <Text className="mb-8 mt-2 text-center font-inter text-[15px] leading-[21px] text-on-surface-variant">{text}</Text>
      <View className="gap-3">{children}</View>
    </View>
  );
}

export function ActionButton({
  label,
  icon,
  onPress,
  kind = 'primary',
  disabled,
  flex,
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  flex?: boolean;
}) {
  const cls =
    kind === 'primary'
      ? 'bg-primary active:opacity-85'
      : kind === 'danger'
        ? 'bg-[#D93025] active:opacity-85'
        : 'border border-outline-variant active:bg-surface-container';
  const fg = kind === 'secondary' ? 'text-on-surface' : 'text-on-primary';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      className={`h-14 flex-row items-center justify-center gap-2 rounded-full px-5 ${cls} ${flex ? 'flex-1' : ''} ${disabled ? 'opacity-40' : ''}`}
    >
      {icon ? <Icon name={icon} size={20} className={kind === 'danger' ? 'text-[#ffffff]' : fg} /> : null}
      <Text className={`font-inter-semibold text-[16px] ${kind === 'danger' ? 'text-[#ffffff]' : fg}`} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A titled group of options. */
export function Section({ title, children, hint }: { title: string; children: ReactNode; hint?: string }) {
  return (
    <View className="mt-5">
      <Text className="mb-2 font-inter-semibold text-[14px] text-on-surface-variant">{title}</Text>
      {children}
      {hint ? <Text className="mt-1.5 font-inter text-[12.5px] leading-[17px] text-on-surface-variant">{hint}</Text> : null}
    </View>
  );
}

/** Pick one of a few choices. */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            className={`h-10 justify-center rounded-full px-4 ${active ? 'bg-primary' : 'bg-surface-container'}`}
          >
            <Text className={`font-inter-semibold text-[14px] ${active ? 'text-on-primary' : 'text-on-surface'}`}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A number (or text) field with a label to its left. */
export function Field({
  label,
  value,
  onChange,
  numeric,
  placeholder,
  suffix,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  numeric?: boolean;
  placeholder?: string;
  suffix?: string;
}) {
  return (
    <View className="h-14 flex-row items-center rounded-2xl bg-surface-container px-4">
      <Text className="font-inter text-[15px] text-on-surface-variant">{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        keyboardType={numeric ? 'decimal-pad' : 'default'}
        placeholder={placeholder}
        placeholderTextColor="#8e8e93"
        accessibilityLabel={label}
        className="ml-3 flex-1 text-right font-inter-semibold text-[16px] text-on-surface"
      />
      {suffix ? <Text className="ml-1.5 font-inter text-[15px] text-on-surface-variant">{suffix}</Text> : null}
    </View>
  );
}

/** A slider replacement that works everywhere: − value + with fixed steps. */
export function Stepper({
  label,
  value,
  onChange,
  min,
  max,
  step,
  format = (v) => String(v),
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
}) {
  const set = (v: number) => onChange(Math.max(min, Math.min(max, Math.round(v / step) * step)));
  return (
    <View className="h-14 flex-row items-center rounded-2xl bg-surface-container px-2">
      <Text className="ml-2 flex-1 font-inter text-[15px] text-on-surface-variant">{label}</Text>
      <Pressable onPress={() => set(value - step)} accessibilityLabel={`Less ${label}`} className="h-10 w-10 items-center justify-center rounded-full active:bg-surface-container-high">
        <Icon name="remove" size={20} className="text-on-surface" />
      </Pressable>
      <Text className="w-20 text-center font-inter-semibold text-[16px] text-on-surface" accessibilityLiveRegion="polite">
        {format(value)}
      </Text>
      <Pressable onPress={() => set(value + step)} accessibilityLabel={`More ${label}`} className="h-10 w-10 items-center justify-center rounded-full active:bg-surface-container-high">
        <Icon name="add" size={20} className="text-on-surface" />
      </Pressable>
    </View>
  );
}

export type ResultFile = { uri: string; name: string; mimeType?: string; size?: number };

/**
 * What a tool made: names and sizes, and what to do with it. `before` (bytes) shows how much a
 * compressor saved. Keep puts the files in the app's library (media player, file manager).
 */
export function ResultActions({
  files,
  before,
  origin,
  onDone,
  alreadyKept,
}: {
  files: ResultFile[];
  before?: number;
  origin?: string;
  onDone?: () => void;
  /** The files are in the app's Files already (e.g. downloads): no Keep button. */
  alreadyKept?: boolean;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [kept, setKept] = useState(!!alreadyKept);
  const total = files.reduce((s, f) => s + (f.size ?? 0), 0);
  const galleryOk = files.every((f) => ['image', 'video'].includes(kindOf(f.mimeType ?? mimeOf(f.name))));

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      Alert.alert('Could not finish', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View className="mt-5">
      <LoadingOverlay visible={!!busy} message={busy ?? ''} />
      <View className="rounded-2xl bg-surface-container px-4 py-3">
        {files.slice(0, 6).map((f) => (
          <View key={f.uri} className="flex-row items-center py-1.5">
            <Icon name="insert-drive-file" size={18} className="text-on-surface-variant" />
            <Text className="ml-2 flex-1 font-inter text-[14px] text-on-surface" numberOfLines={1}>
              {f.name}
            </Text>
            {f.size ? <Text className="ml-2 font-inter text-[13px] text-on-surface-variant">{formatSize(f.size)}</Text> : null}
          </View>
        ))}
        {files.length > 6 ? <Text className="py-1 font-inter text-[13px] text-on-surface-variant">and {files.length - 6} more</Text> : null}
        {before && total ? (
          <Text className="mt-1 font-inter-semibold text-[14px] text-primary">
            {formatSize(before)} → {formatSize(total)}
            {total < before ? `  (${Math.round((1 - total / before) * 100)}% smaller)` : ''}
          </Text>
        ) : null}
      </View>
      <View className="mt-4 flex-row gap-3">
        <ActionButton
          flex
          kind="secondary"
          icon="share"
          label="Share"
          onPress={() =>
            void run('Opening share…', async () => {
              if (files.length === 1) await shareFile(files[0].uri, files[0].name, files[0].mimeType);
              else for (const f of files) await shareFile(f.uri, f.name, f.mimeType);
            })
          }
        />
        <ActionButton
          flex
          icon={kept ? 'check' : 'library-add'}
          label={kept ? (alreadyKept ? 'In Files' : 'Kept') : 'Keep in app'}
          disabled={kept}
          onPress={() =>
            void run('Keeping…', async () => {
              for (const f of files) await keepFile(f.uri, f.name, { mimeType: f.mimeType, origin });
              setKept(true);
              toast.show(files.length === 1 ? 'Kept in Files' : `${files.length} files kept in Files`);
            })
          }
        />
      </View>
      <View className="mt-3 flex-row gap-3">
        {galleryOk ? (
          <ActionButton
            flex
            kind="secondary"
            icon="photo-library"
            label="To gallery"
            onPress={() =>
              void run('Saving to gallery…', async () => {
                await saveToGallery(files.map((f) => f.uri));
                toast.show('Saved to your gallery');
              })
            }
          />
        ) : null}
        <ActionButton
          flex
          kind="secondary"
          icon="folder"
          label="To folder"
          onPress={() =>
            void run('Saving…', async () => {
              const n = await saveToFolder(files);
              if (n) toast.show(n === 1 ? 'Saved' : `${n} files saved`);
            })
          }
        />
      </View>
      {onDone ? (
        <Pressable onPress={onDone} accessibilityRole="button" className="mt-4 h-12 items-center justify-center">
          <Text className="font-inter-semibold text-[15px] text-primary">Start over</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Wraps a tool action: shows its error as an alert instead of failing silently. */
export async function guard(fn: () => Promise<void>, title = 'Something went wrong') {
  try {
    await fn();
  } catch (e) {
    if (e instanceof Error && e.message === 'cancelled') return;
    Alert.alert(title, e instanceof Error ? e.message : 'Please try again.');
  }
}
