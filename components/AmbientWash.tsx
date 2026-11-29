import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet } from 'react-native';

import { accent } from '../constants/brand';
import { useTheme } from '../constants/theme';

/** Soft sky-blue wash behind the top of a screen; fades into the page background. */
export function AmbientWash({ height = 320 }: { height?: number }) {
  const { isDark } = useTheme();
  return (
    <LinearGradient
      pointerEvents="none"
      colors={accent(isDark).wash}
      style={[StyleSheet.absoluteFill, { height, bottom: undefined }]}
    />
  );
}
