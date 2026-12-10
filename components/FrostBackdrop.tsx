/**
 * A soft, colourful backdrop for frosted-glass screens (Settings). Glass only reads as glass
 * when there is something behind it to blur: a cool base with a few large, very soft glows
 * (cobalt, sky, a hint of violet). It stays still while the content scrolls over it.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';

import { useTheme } from '../constants/theme';

type Glow = { id: string; cx: number; cy: number; r: number; color: string; opacity: number };

export function FrostBackdrop() {
  // Flat page background: the coloured glows are off.
  return null;
}

export function FrostBackdropGlow() {
  const { isDark } = useTheme();
  const { width: W, height: H } = useWindowDimensions();

  const base = isDark ? (['#0d1630', '#0a1020', '#0a1020'] as const) : (['#dfe8fb', '#eef3fb', '#f3f6fa'] as const);
  const glows: Glow[] = [
    { id: 'fb1', cx: W * 0.1, cy: H * 0.08, r: W * 0.75, color: '#1a56db', opacity: isDark ? 0.55 : 0.3 },
    { id: 'fb2', cx: W * 0.95, cy: H * 0.3, r: W * 0.7, color: '#38bdf8', opacity: isDark ? 0.35 : 0.28 },
    { id: 'fb3', cx: W * 0.3, cy: H * 0.7, r: W * 0.7, color: '#8b7cf6', opacity: isDark ? 0.28 : 0.16 },
  ];

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient colors={base} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
      <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
        <Defs>
          {glows.map((g) => (
            <RadialGradient key={g.id} id={g.id} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={g.color} stopOpacity={g.opacity} />
              <Stop offset="0.6" stopColor={g.color} stopOpacity={g.opacity * 0.35} />
              <Stop offset="1" stopColor={g.color} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        {glows.map((g) => (
          <Circle key={g.id} cx={g.cx} cy={g.cy} r={g.r} fill={`url(#${g.id})`} />
        ))}
      </Svg>
    </View>
  );
}
