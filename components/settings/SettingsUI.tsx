import { StyleSheet, Text, View } from 'react-native';

import { GlassBackground } from '../Glass';

export function SectionHeader({ title }: { title: string }) {
  return (
    <Text className="mb-2 px-8 font-inter-semibold text-label-md uppercase tracking-wider text-on-surface-variant">
      {title}
    </Text>
  );
}

/** Inset grouped panel in frosted glass, like iOS Settings. */
export function SettingsGroup({ children }: { children: React.ReactNode }) {
  return (
    <View className="mx-margin-mobile" style={styles.shadow}>
      <View className="overflow-hidden rounded-[24px]">
        <GlassBackground radius={24} variant="clear" />
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shadow: {
    borderRadius: 24,
    shadowColor: '#1a3a7a',
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
});
