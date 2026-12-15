/**
 * A file name that is edited where it is shown: tap the name (or its pencil) and it becomes
 * a text field; Done on the keyboard, or tapping away, keeps it. An empty name puts the old
 * one back. Used in the Enhance and document headers.
 */
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { Icon } from './Icon';

type Props = {
  value: string;
  onChange: (name: string) => void;
  /** Text colour class for the name, e.g. "text-white" on the dark editor. */
  textClass?: string;
  /** Pencil colour class. */
  iconClass?: string;
  /** Underline colour while editing. */
  underline?: string;
  align?: 'left' | 'center';
};

export const MAX_TITLE_LENGTH = 80;

export function EditableTitle({
  value,
  onChange,
  textClass = 'text-on-surface',
  iconClass = 'text-on-surface-variant',
  underline = '#1F84CB',
  align = 'left',
}: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const input = useRef<TextInput>(null);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [editing, value]);

  const commit = () => {
    const name = draft.replace(/\s+/g, ' ').trim();
    setEditing(false);
    if (name && name !== value) onChange(name);
    else setDraft(value);
  };

  if (editing) {
    return (
      <View className="w-full" style={{ borderBottomWidth: 1.5, borderBottomColor: underline }}>
        {/* No inner padding, and the box is only as tall as the text (it sits in a column,
            so flex-1 would stretch it to the header's height): the underline hugs the name. */}
        <TextInput
          ref={input}
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={commit}
          onBlur={commit}
          autoFocus
          selectTextOnFocus
          maxLength={MAX_TITLE_LENGTH}
          returnKeyType="done"
          accessibilityLabel="File name"
          className={`font-inter-semibold text-[17px] ${textClass}`}
          style={{ textAlign: align, paddingVertical: 0, paddingHorizontal: 0, includeFontPadding: false, lineHeight: 22 }}
        />
      </View>
    );
  }

  return (
    <Pressable
      onPress={() => setEditing(true)}
      accessibilityRole="button"
      accessibilityLabel={`File name: ${value}. Tap to rename.`}
      hitSlop={6}
      className={`w-full flex-row items-center gap-1.5 active:opacity-60 ${align === 'center' ? 'justify-center' : ''}`}
    >
      <Text className={`shrink font-inter-semibold text-[17px] ${textClass}`} numberOfLines={1}>
        {value}
      </Text>
      <Icon name="edit" size={16} dim={false} className={iconClass} />
    </Pressable>
  );
}
