/**
 * Bottom sheets of the media library and player: file details, a name prompt (new / rename
 * playlist) and "Add to playlist".
 */
import { ReactNode, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../constants/theme';
import { GlassBackground } from '../Glass';
import { Icon } from '../Icon';
import { KeyboardAvoid } from '../KeyboardAvoid';
import type { Playlist } from '../../utils/playbackStore';

function Sheet({ visible, onClose, children, title }: { visible: boolean; onClose: () => void; children: ReactNode; title: string }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoid inModal style={{ flex: 1 }}>
        <View className="flex-1 justify-end bg-black/40">
          <Pressable className="flex-1" onPress={onClose} accessibilityLabel="Close" />
          <View className="max-h-[80%] overflow-hidden rounded-t-[28px] px-4 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
            <GlassBackground radius={28} variant="sheet" topOnly />
            <View className="mb-3 h-1 w-10 self-center rounded-full bg-outline-variant" />
            <Text accessibilityRole="header" className="mb-3 px-2 font-inter-bold text-[17px] text-on-surface" numberOfLines={2}>
              {title}
            </Text>
            {children}
          </View>
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}

export type DetailRow = { label: string; value: string };

export function DetailsSheet({ visible, title, rows, onClose }: { visible: boolean; title: string; rows: DetailRow[]; onClose: () => void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <ScrollView className="rounded-2xl bg-surface-container-lowest" style={{ flexGrow: 0 }}>
        {rows.map((r, i) => (
          <View
            key={r.label}
            accessible
            accessibilityLabel={`${r.label}: ${r.value}`}
            className={`min-h-[52px] flex-row items-start px-4 py-3 ${i > 0 ? 'border-t border-outline-variant/40' : ''}`}
          >
            <Text className="w-28 font-inter text-[14px] text-on-surface-variant">{r.label}</Text>
            <Text selectable className="flex-1 font-inter-medium text-[14px] text-on-surface">
              {r.value}
            </Text>
          </View>
        ))}
      </ScrollView>
      <Pressable onPress={onClose} accessibilityRole="button" className="mt-2 h-12 items-center justify-center rounded-2xl active:bg-surface-container">
        <Text className="font-inter-semibold text-[15px] text-primary">Done</Text>
      </Pressable>
    </Sheet>
  );
}

export function NameSheet({
  visible,
  title,
  initial = '',
  action,
  onSubmit,
  onClose,
}: {
  visible: boolean;
  title: string;
  initial?: string;
  action: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const [name, setName] = useState(initial);
  const input = useRef<TextInput>(null);

  useEffect(() => {
    if (!visible) return;
    setName(initial);
    const t = setTimeout(() => input.current?.focus(), 300);
    return () => clearTimeout(t);
  }, [visible, initial]);

  const submit = () => {
    const n = name.trim();
    if (!n) return;
    onSubmit(n);
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <TextInput
        ref={input}
        value={name}
        onChangeText={setName}
        placeholder="Playlist name"
        placeholderTextColor={`${colors['on-surface-variant']}99`}
        returnKeyType="done"
        onSubmitEditing={submit}
        maxLength={60}
        accessibilityLabel="Playlist name"
        className="h-14 rounded-2xl bg-surface-container px-4 font-inter text-[16px] text-on-surface"
      />
      <View className="mt-3 flex-row gap-3">
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          className="h-12 flex-1 items-center justify-center rounded-full border border-outline-variant active:bg-surface-container"
        >
          <Text className="font-inter-semibold text-[15px] text-on-surface">Cancel</Text>
        </Pressable>
        <Pressable
          onPress={submit}
          disabled={!name.trim()}
          accessibilityRole="button"
          accessibilityState={{ disabled: !name.trim() }}
          className={`h-12 flex-1 items-center justify-center rounded-full bg-primary active:opacity-85 ${name.trim() ? '' : 'opacity-40'}`}
        >
          <Text className="font-inter-semibold text-[15px] text-on-primary">{action}</Text>
        </Pressable>
      </View>
    </Sheet>
  );
}

export function PlaylistPickerSheet({
  visible,
  playlists,
  onPick,
  onNew,
  onClose,
}: {
  visible: boolean;
  playlists: Playlist[];
  onPick: (p: Playlist) => void;
  onNew: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Add to playlist">
      <ScrollView className="rounded-2xl bg-surface-container-lowest" style={{ flexGrow: 0 }}>
        <Pressable onPress={onNew} accessibilityRole="button" className="h-14 flex-row items-center gap-3 px-4 active:bg-surface-container">
          <Icon name="playlist-add" size={22} className="text-primary" />
          <Text className="font-inter-semibold text-[15px] text-primary">New playlist</Text>
        </Pressable>
        {playlists.map((p) => (
          <Pressable
            key={p.id}
            onPress={() => onPick(p)}
            accessibilityRole="button"
            accessibilityLabel={`${p.name}, ${p.items.length} items`}
            className="h-14 flex-row items-center gap-3 border-t border-outline-variant/40 px-4 active:bg-surface-container"
          >
            <Icon name="queue-music" size={22} className="text-on-surface-variant" />
            <Text className="flex-1 font-inter-semibold text-[15px] text-on-surface" numberOfLines={1}>
              {p.name}
            </Text>
            <Text className="font-inter text-[13px] text-on-surface-variant">{p.items.length}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <Pressable onPress={onClose} accessibilityRole="button" className="mt-2 h-12 items-center justify-center rounded-2xl active:bg-surface-container">
        <Text className="font-inter-semibold text-[15px] text-on-surface-variant">Cancel</Text>
      </Pressable>
    </Sheet>
  );
}
