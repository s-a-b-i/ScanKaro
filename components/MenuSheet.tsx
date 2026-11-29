/**
 * A bottom action menu (the "⋯" on a row): a title, a few labelled actions with icons,
 * destructive ones in red, and Cancel.
 */
import { ComponentProps } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackground } from './Glass';
import { Icon } from './Icon';

export type MenuAction = {
  label: string;
  icon: ComponentProps<typeof Icon>['name'];
  onPress: () => void;
  destructive?: boolean;
};

export function MenuSheet({
  visible,
  title,
  subtitle,
  actions,
  onClose,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  actions: MenuAction[];
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/40">
        <Pressable className="flex-1" onPress={onClose} accessibilityLabel="Close menu" />
        <View className="overflow-hidden rounded-t-[28px] px-4 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
          <GlassBackground radius={28} variant="sheet" topOnly />
          <View className="mb-3 h-1 w-10 self-center rounded-full bg-outline-variant" />
          <View className="mb-2 px-2">
            <Text className="font-inter-bold text-[17px] text-on-surface" numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text className="mt-0.5 font-inter text-[13px] text-on-surface-variant" numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          <View className="overflow-hidden rounded-2xl bg-surface-container-lowest">
            {actions.map((a, i) => (
              <Pressable
                key={a.label}
                onPress={() => {
                  onClose();
                  a.onPress();
                }}
                accessibilityRole="button"
                className={`h-14 flex-row items-center gap-3 px-4 active:bg-surface-container ${i > 0 ? 'border-t border-outline-variant/40' : ''}`}
              >
                <Icon name={a.icon} size={21} className={a.destructive ? 'text-error' : 'text-primary'} />
                <Text className={`font-inter-semibold text-[15px] ${a.destructive ? 'text-error' : 'text-on-surface'}`}>
                  {a.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <Pressable onPress={onClose} className="mt-2 h-12 items-center justify-center rounded-2xl active:bg-surface-container">
            <Text className="font-inter-semibold text-[15px] text-on-surface-variant">Cancel</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
