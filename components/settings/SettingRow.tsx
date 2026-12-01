import { ComponentProps } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { Icon } from '../Icon';
import { useTheme } from '../../constants/theme';

/**
 * Each row's own colour (light / dark), so rows are easy to tell apart at a glance.
 * The icon sits in a small glass circle tinted with it.
 */
export const TILE_COLORS = {
  blue: { light: '#1a56db', dark: '#7aa7ff' },
  indigo: { light: '#4f46e5', dark: '#a5b4fc' },
  teal: { light: '#0e7490', dark: '#67d3e8' },
  green: { light: '#15803d', dark: '#6ee7a0' },
  orange: { light: '#ea580c', dark: '#fdba74' },
  pink: { light: '#db2777', dark: '#f9a8d4' },
  red: { light: '#dc2626', dark: '#fca5a5' },
  gray: { light: '#475569', dark: '#cbd5e1' },
} as const;

export type TileColor = keyof typeof TILE_COLORS;

export function tileColor(color: TileColor, isDark: boolean) {
  return TILE_COLORS[color][isDark ? 'dark' : 'light'];
}

/** A small glass circle with a coloured line icon (settings rows, the Appearance header). */
export function SettingIcon({ icon, color }: { icon: ComponentProps<typeof Icon>['name']; color: TileColor }) {
  const { isDark } = useTheme();
  const c = tileColor(color, isDark);
  return (
    <View
      style={[
        styles.tile,
        { backgroundColor: `${c}${isDark ? '33' : '1f'}`, borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.9)' },
      ]}
    >
      <Icon name={icon} size={19} dim={false} color={c} />
    </View>
  );
}

type SettingRowProps = {
  icon: ComponentProps<typeof Icon>['name'];
  label: string;
  subtitle?: string;
  value?: string;
  onPress?: () => void;
  showChevron?: boolean;
  toggle?: { value: boolean; onChange: (v: boolean) => void };
  /** Colour of the icon and its glass circle. */
  color?: TileColor;
  destructive?: boolean;
};

export function SettingRow({
  icon,
  label,
  subtitle,
  value,
  onPress,
  showChevron = true,
  toggle,
  color = 'blue',
  destructive,
}: SettingRowProps) {
  const { colors } = useTheme();
  const content = (
    <View className="min-h-[60px] flex-row items-center gap-3 px-4 py-3">
      <SettingIcon icon={icon} color={destructive ? 'red' : color} />
      <View className="min-w-0 flex-1">
        <Text
          className={`font-inter-semibold text-[15.5px] ${destructive ? 'text-error' : 'text-on-surface'}`}
          numberOfLines={1}
        >
          {label}
        </Text>
        {subtitle ? (
          <Text className="mt-0.5 font-inter text-[13px] leading-[17px] text-on-surface-variant" numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text className="max-w-[45%] font-inter-medium text-[14px] text-on-surface-variant" numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {toggle ? (
        <Switch
          value={toggle.value}
          onValueChange={toggle.onChange}
          trackColor={{ false: colors['surface-container-highest'], true: colors.primary }}
          thumbColor={toggle.value ? colors['on-primary'] : '#ffffff'}
        />
      ) : showChevron ? (
        <Icon name="chevron-right" size={20} className="-mr-1 text-on-surface-variant/50" />
      ) : null}
    </View>
  );

  if (onPress && !toggle) {
    return (
      <Pressable onPress={onPress} className="active:bg-on-surface/5">
        {content}
      </Pressable>
    );
  }

  return content;
}

/** Hairline divider inset to line up with the row label (past the icon). */
export function SettingDivider() {
  return <View className="ml-[64px] h-px bg-outline-variant/50" />;
}

const styles = StyleSheet.create({
  tile: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
