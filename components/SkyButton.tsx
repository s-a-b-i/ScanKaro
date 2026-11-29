/**
 * The primary action on dark editing screens (Crop, Enhance, Annotate): a sky-to-cerulean
 * gradient pill with white text, the same as the camera and the welcome screens.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { ComponentProps, ReactNode } from 'react';
import { StyleSheet, Text, ViewStyle } from 'react-native';

import { ACCENT } from '../constants/brand';
import { Icon } from './Icon';
import { PressScale } from './motion';

/** Background of the dark editing screens (matches the camera and the dark theme). */
export const EDITOR_BG = '#0B141D';

export function SkyButton({
  label,
  icon,
  iconOnly,
  onPress,
  disabled,
  height = 48,
  style,
  children,
}: {
  label: string;
  icon?: ComponentProps<typeof Icon>['name'];
  /** Show only the icon (label is still read out). */
  iconOnly?: boolean;
  onPress: () => void;
  disabled?: boolean;
  height?: number;
  style?: ViewStyle;
  children?: ReactNode;
}) {
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      scale={0.96}
      style={[
        styles.base,
        { height, borderRadius: height / 2, paddingHorizontal: iconOnly ? 0 : 20, width: iconOnly ? height * 1.3 : undefined },
        disabled ? { opacity: 0.45 } : null,
        style,
      ]}
    >
      <LinearGradient
        colors={ACCENT.light.button}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[StyleSheet.absoluteFill, { borderRadius: height / 2 }]}
      />
      {iconOnly ? null : <Text className="font-inter-semibold text-[16px] text-[#ffffff]">{label}</Text>}
      {icon ? <Icon name={icon} size={iconOnly ? 24 : 20} dim={false} className="text-[#ffffff]" /> : null}
      {children}
    </PressScale>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#1F84CB',
    shadowColor: '#1F84CB',
    shadowOpacity: 0.4,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 5,
  },
});
