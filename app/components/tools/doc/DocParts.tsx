/**
 * Small pieces shared by the document tools (Office to PDF, Unlock PDF, Searchable PDF,
 * PDF properties): the picked-file card, a first-page preview, a password field, notices
 * and copyable info rows.
 */
import * as Clipboard from 'expo-clipboard';
import { ReactNode, useEffect, useState } from 'react';
import { Image, Pressable, Text, TextInput, View } from 'react-native';

import { Spinner as ActivityIndicator } from '../../Loaders';

import { Icon } from '../../Icon';
import { useToast } from '../../Toast';
import { IconName } from '../ToolKit';
import { renderPage } from '../../../utils/pdfRender';
import { formatSize } from '../../../utils/toolFiles';

export function FileCard({ name, size, icon, detail, onChange }: { name: string; size?: number; icon: IconName; detail?: string; onChange?: () => void }) {
  return (
    <View className="mt-6 flex-row items-center rounded-2xl bg-surface-container px-4 py-3">
      <View className="h-11 w-11 items-center justify-center rounded-xl bg-surface-container-high">
        <Icon name={icon} size={22} className="text-on-surface" />
      </View>
      <View className="ml-3 flex-1">
        <Text className="font-inter-semibold text-[15px] text-on-surface" numberOfLines={2}>
          {name}
        </Text>
        <Text className="mt-0.5 font-inter text-[13px] text-on-surface-variant" numberOfLines={2}>
          {[size ? formatSize(size) : '', detail ?? ''].filter(Boolean).join(' · ')}
        </Text>
      </View>
      {onChange ? (
        <Pressable onPress={onChange} accessibilityRole="button" accessibilityLabel="Pick another file" hitSlop={8} className="ml-2 h-10 justify-center rounded-full px-3 active:bg-surface-container-high">
          <Text className="font-inter-semibold text-[14px] text-primary">Change</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The first page of a PDF, rendered on the device. Shows nothing if it can't be drawn. */
export function PdfFirstPage({ uri, maxHeight = 320 }: { uri: string; maxHeight?: number }) {
  const [page, setPage] = useState<{ uri: string; ratio: number } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setPage(null);
    setFailed(false);
    renderPage(uri, 0, 900, 80)
      .then((p) => alive && setPage({ uri: p.uri, ratio: p.width / Math.max(1, p.height) }))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [uri]);
  if (failed) return null;
  return (
    <View className="mt-5 items-center rounded-2xl bg-surface-container p-3">
      {page ? (
        <Image
          source={{ uri: page.uri }}
          style={{ width: '100%', aspectRatio: page.ratio, maxHeight, borderRadius: 6, backgroundColor: '#ffffff' }}
          resizeMode="contain"
          accessibilityLabel="First page of the PDF"
        />
      ) : (
        <View className="h-40 items-center justify-center">
          <ActivityIndicator />
        </View>
      )}
    </View>
  );
}

export function PasswordField({
  value,
  onChange,
  placeholder = 'Password',
  onSubmit,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  onSubmit?: () => void;
}) {
  const [shown, setShown] = useState(false);
  return (
    <View className="h-14 flex-row items-center rounded-2xl bg-surface-container pl-4 pr-1">
      <Icon name="lock" size={20} className="text-on-surface-variant" />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor="#8e8e93"
        secureTextEntry={!shown}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        textContentType="password"
        returnKeyType="done"
        onSubmitEditing={onSubmit}
        accessibilityLabel={placeholder}
        className="ml-3 flex-1 font-inter text-[16px] text-on-surface"
      />
      <Pressable
        onPress={() => setShown((s) => !s)}
        accessibilityRole="button"
        accessibilityLabel={shown ? 'Hide password' : 'Show password'}
        className="h-12 w-12 items-center justify-center rounded-full active:bg-surface-container-high"
      >
        <Icon name={shown ? 'visibility-off' : 'visibility'} size={20} className="text-on-surface-variant" />
      </Pressable>
    </View>
  );
}

export function Notice({ text, icon = 'info-outline', tone = 'plain' }: { text: string; icon?: IconName; tone?: 'plain' | 'warn' | 'good' }) {
  const bg = tone === 'warn' ? 'bg-[#FFF4E5]' : tone === 'good' ? 'bg-[#E8F5E9]' : 'bg-surface-container';
  const fg = tone === 'warn' ? 'text-[#8A4B00]' : tone === 'good' ? 'text-[#1B5E20]' : 'text-on-surface-variant';
  return (
    <View className={`mt-4 flex-row rounded-2xl px-4 py-3 ${bg}`}>
      <Icon name={icon} size={18} className={fg} />
      <Text className={`ml-2.5 flex-1 font-inter text-[13.5px] leading-[19px] ${fg}`}>{text}</Text>
    </View>
  );
}

/** A label and value; tapping copies the value. */
export function InfoRow({ label, value, last }: { label: string; value: string; last?: boolean }) {
  const toast = useToast();
  const empty = !value;
  return (
    <Pressable
      onPress={async () => {
        if (empty) return;
        await Clipboard.setStringAsync(value);
        toast.show(`${label} copied`);
      }}
      disabled={empty}
      accessibilityRole="button"
      accessibilityLabel={empty ? `${label}: not set` : `${label}: ${value}. Tap to copy`}
      className={`flex-row items-start px-4 py-3 active:bg-surface-container-high ${last ? '' : 'border-b border-outline-variant/40'}`}
    >
      <Text className="w-[38%] font-inter text-[14px] text-on-surface-variant">{label}</Text>
      <Text className={`ml-3 flex-1 font-inter text-[14px] ${empty ? 'text-on-surface-variant' : 'text-on-surface'}`} selectable>
        {empty ? '—' : value}
      </Text>
      {empty ? null : <Icon name="content-copy" size={16} className="ml-2 mt-0.5 text-on-surface-variant" />}
    </Pressable>
  );
}

export function InfoGroup({ children }: { children: ReactNode }) {
  return <View className="overflow-hidden rounded-2xl bg-surface-container">{children}</View>;
}
