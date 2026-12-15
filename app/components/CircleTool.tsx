/**
 * The app's tool button: a light, see-through tint of the tool's colour with the icon in that
 * colour, and a short name under it.
 * Home and the Tools tab both use it, four to a row.
 */
import { ComponentProps } from 'react';
import { Text, View } from 'react-native';

import { useTheme } from '../constants/theme';
import { Icon } from './Icon';
import { PressScale } from './motion';

export type CircleIcon = ComponentProps<typeof Icon>['name'];

/** Eight clearly different colours; neighbours in a row of four never share one. */
export const CIRCLE_COLORS = [
  '#2563eb', // blue
  '#e11d48', // rose
  '#16a34a', // green
  '#f59e0b', // amber
  '#7c3aed', // violet
  '#0891b2', // cyan
  '#ea580c', // orange
  '#db2777', // pink
] as const;

/** `hex` (#rrggbb) at `alpha` opacity. */
export function tint(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** A lighter version of `hex`, for icons on dark backgrounds. */
export function lighten(hex: string, amount = 0.35): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  return `rgb(${mix((n >> 16) & 255)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}

/** A colour that stays with a tool wherever it shows (from its key). */
export function colorFor(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return CIRCLE_COLORS[h % CIRCLE_COLORS.length];
}

export function CircleTool({
  label,
  icon,
  color,
  width,
  size = 58,
  onPress,
  onLongPress,
  hint,
}: {
  label: string;
  icon: CircleIcon;
  color: string;
  width: number;
  size?: number;
  onPress: () => void;
  onLongPress?: () => void;
  hint?: string;
}) {
  const { isDark } = useTheme();
  return (
    <PressScale
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      scale={0.94}
      wrapperStyle={{ width }}
      className="items-center pb-1 pt-1"
    >
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: tint(color, isDark ? 0.22 : 0.12),
          borderWidth: 1,
          borderColor: tint(color, isDark ? 0.3 : 0.16),
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name={icon} size={Math.round(size * 0.44)} dim={false} color={isDark ? lighten(color) : color} />
      </View>
      <View style={{ height: 32, marginTop: 7, alignSelf: 'stretch', paddingHorizontal: 2 }}>
        <Text className="text-center font-inter-medium text-[12px] leading-[15px] text-on-surface" numberOfLines={2}>
          {label}
        </Text>
      </View>
    </PressScale>
  );
}
