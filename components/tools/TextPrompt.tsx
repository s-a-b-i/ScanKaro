/** A small sheet that asks for one line of text (rename, new folder…). */
import { useEffect, useState } from 'react';
import { Modal, Pressable, Text, TextInput, View } from 'react-native';

import { KeyboardAvoid } from '../KeyboardAvoid';

export function TextPrompt({
  visible,
  title,
  initial = '',
  placeholder,
  action = 'Save',
  onCancel,
  onSubmit,
}: {
  visible: boolean;
  title: string;
  initial?: string;
  placeholder?: string;
  action?: string;
  onCancel: () => void;
  onSubmit: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  useEffect(() => {
    if (visible) setText(initial);
  }, [visible, initial]);
  const ok = text.trim().length > 0;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoid inModal style={{ flex: 1 }}>
        <View className="flex-1 items-center justify-center bg-black/40 px-6">
          <View className="w-full max-w-sm rounded-3xl bg-surface p-5">
            <Text accessibilityRole="header" className="font-inter-semibold text-[17px] text-on-surface">
              {title}
            </Text>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={placeholder}
              placeholderTextColor="#8e8e93"
              autoFocus
              selectTextOnFocus
              onSubmitEditing={() => ok && onSubmit(text.trim())}
              accessibilityLabel={title}
              className="mt-4 h-12 rounded-xl bg-surface-container px-3 font-inter text-[16px] text-on-surface"
            />
            <View className="mt-5 flex-row justify-end gap-2">
              <Pressable onPress={onCancel} accessibilityRole="button" className="h-11 justify-center rounded-full px-4 active:bg-surface-container">
                <Text className="font-inter-semibold text-[15px] text-on-surface">Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => ok && onSubmit(text.trim())}
                disabled={!ok}
                accessibilityRole="button"
                className={`h-11 justify-center rounded-full bg-primary px-5 ${ok ? 'active:opacity-85' : 'opacity-40'}`}
              >
                <Text className="font-inter-semibold text-[15px] text-on-primary">{action}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}
