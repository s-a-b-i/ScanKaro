import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Tabs, useFocusEffect } from 'expo-router';
import { ComponentProps, useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { GlassBackground } from '../../components/Glass';
import { Icon } from '../../components/Icon';
import { EASE_OUT } from '../../components/motion';
import { SCAN_FAB, SCAN_FAB_GAP, TAB_BAR_GAP, TAB_BAR_HEIGHT } from '../../components/ui';
import { accent } from '../../constants/brand';
import { useTheme } from '../../constants/theme';
import { useStartScan } from '../../hooks/useStartScan';

type IconName = ComponentProps<typeof Icon>['name'];

const TABS: { name: string; label: string; icon: IconName }[] = [
  { name: 'index', label: 'Home', icon: 'home' },
  { name: 'folders', label: 'Files', icon: 'folder' },
  { name: 'tools', label: 'Tools', icon: 'handyman' },
  { name: 'settings', label: 'Settings', icon: 'settings' },
];

const HEIGHT = TAB_BAR_HEIGHT;
/** Fully rounded pill bar; the selected tab sits in a smaller pill that slides between tabs. */
const RADIUS = HEIGHT / 2;
const PAD = 5;
const SIDE = 14;
/** The scan button's right edge lines up a little inside the bar's right end. */
const FAB_RIGHT = SIDE + 6;
/** Camera background; the reveal circle has the same colour so the hand-off is seamless. */
const CAMERA_BG = '#05090D';

function TabButton({ tab, focused, idle, onPress }: { tab: (typeof TABS)[number]; focused: boolean; idle: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={tab.label}
      onPress={onPress}
      className="flex-1 items-center justify-center active:opacity-60"
    >
      {focused ? (
        <Icon name={tab.icon} size={25} filled dim={false} className="text-primary" />
      ) : (
        <Icon name={tab.icon} size={25} color={idle} dim={false} />
      )}
      <Text
        className={`mt-1 text-[11.5px] ${focused ? 'font-inter-semibold text-primary' : 'font-inter-medium'}`}
        style={focused ? undefined : { color: idle }}
        numberOfLines={1}
      >
        {tab.label}
      </Text>
    </Pressable>
  );
}

/**
 * Liquid-glass bar with four tabs, and the scan button (the app's primary action) floating
 * on the right just above it: a round glass button tinted brand blue, with a soft pulse.
 * Tapping it grows a dark circle from the button to fill the screen and the camera fades up
 * inside it; coming back, the circle shrinks into the button again.
 */
function SkyTabBar({ state, navigation }: any) {
  const insets = useSafeAreaInsets();
  const startScan = useStartScan();
  const { isDark, colors } = useTheme();
  const a = accent(isDark);
  const { width: W, height: H } = useWindowDimensions();
  const reduced = useReducedMotion();
  const bottom = Math.max(insets.bottom, TAB_BAR_GAP);
  const fabBottom = bottom + HEIGHT + SCAN_FAB_GAP;

  // Press feedback on the scan button.
  const press = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: press.get() }] }));

  // Pulse: a ring that grows and fades from the button, about every two seconds.
  // Runs only while the tabs are on screen (stops under the camera or other screens).
  const pulse = useSharedValue(0);
  useFocusEffect(
    useCallback(() => {
      if (reduced) return;
      pulse.set(0);
      pulse.set(withRepeat(withTiming(1, { duration: 2200, easing: EASE_OUT }), -1, false));
      return () => {
        cancelAnimation(pulse);
        pulse.set(0);
      };
    }, [pulse, reduced]),
  );
  const pulseStyle = useAnimatedStyle(() => ({
    opacity: 0.35 * (1 - pulse.get()),
    transform: [{ scale: 1 + pulse.get() * 0.16 }],
  }));

  // Reveal: circle centred on the button, big enough to cover the screen from there.
  const cx = W - FAB_RIGHT - SCAN_FAB / 2;
  const cy = H - fabBottom - SCAN_FAB / 2;
  const radius = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) + 8;
  const reveal = useSharedValue(0);
  const revealStyle = useAnimatedStyle(() => ({
    opacity: reveal.get() > 0.001 ? 1 : 0,
    transform: [{ scale: Math.max(reveal.get(), 0.001) }],
  }));

  const openCamera = () => {
    if (reduced) {
      startScan();
      return;
    }
    reveal.set(
      withTiming(1, { duration: 420, easing: Easing.bezier(0.65, 0, 0.35, 1) }, (done) => {
        if (done) scheduleOnRN(startScan);
      }),
    );
  };

  // Back on the tabs after the camera: shrink the circle into the button.
  useFocusEffect(
    useCallback(() => {
      if (reveal.get() > 0) reveal.set(withTiming(0, { duration: 360, easing: EASE_OUT }));
    }, [reveal]),
  );

  const activeName = state.routes[state.index]?.name;
  const activeIndex = Math.max(0, TABS.findIndex((t) => t.name === activeName));

  // Selected-tab pill: slides to the tab you pick.
  const [rowW, setRowW] = useState(0);
  const tabW = rowW / TABS.length;
  const slide = useSharedValue(activeIndex);
  useEffect(() => {
    slide.set(reduced ? activeIndex : withTiming(activeIndex, { duration: 320, easing: EASE_OUT }));
  }, [activeIndex, reduced, slide]);
  const pillStyle = useAnimatedStyle(() => ({ width: tabW, transform: [{ translateX: slide.get() * tabW }] }));
  const go = (name: string) => {
    const route = state.routes.find((r: { name: string }) => r.name === name);
    const event = navigation.emit({ type: 'tabPress', target: route?.key, canPreventDefault: true });
    if (activeName !== name && !event.defaultPrevented) navigation.navigate(name);
  };

  const glassTint = isDark
    ? (['rgba(122,167,255,0.55)', 'rgba(47,110,224,0.82)'] as const)
    : (['rgba(79,142,247,0.72)', 'rgba(26,86,219,0.88)'] as const);

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {/* Content fades out behind the bar. */}
      <LinearGradient
        pointerEvents="none"
        colors={[`${colors.background}00`, `${colors.background}E6`]}
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: HEIGHT + bottom + 36 }}
      />

      <View pointerEvents="box-none" style={[styles.wrap, { bottom }]}>
        <View style={[styles.bar, { shadowColor: isDark ? '#000' : '#1A5C8A' }]}>
          <View style={[StyleSheet.absoluteFill, styles.clip]}>
            <GlassBackground radius={RADIUS} />
          </View>
          <View style={styles.row} onLayout={(e) => setRowW(e.nativeEvent.layout.width)}>
            {rowW > 0 ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.pill,
                  { backgroundColor: isDark ? 'rgba(122,167,255,0.16)' : 'rgba(26,86,219,0.10)', borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.9)' },
                  pillStyle,
                ]}
              />
            ) : null}
            {TABS.map((t) => (
              <TabButton key={t.name} tab={t} focused={activeName === t.name} idle={a.tabIdle} onPress={() => go(t.name)} />
            ))}
          </View>
        </View>
      </View>

      {/* Scan: liquid-glass button floating on the right, above the bar. */}
      <View pointerEvents="box-none" style={[styles.fabSlot, { bottom: fabBottom, right: FAB_RIGHT }]}>
        <Animated.View pointerEvents="none" style={[styles.ring, { borderColor: a.button[0] }, pulseStyle]} />
        {/* Soft coloured glow under the glass (Android draws no shadow for see-through views). */}
        <View pointerEvents="none" style={[styles.glow, { backgroundColor: isDark ? 'rgba(0,0,0,0.35)' : 'rgba(26,86,219,0.22)' }]} />
        <Animated.View style={pressStyle}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Scan document"
            accessibilityHint="Opens the camera"
            onPress={openCamera}
            onPressIn={() => press.set(withTiming(0.95, { duration: 110, easing: EASE_OUT }))}
            onPressOut={() => press.set(withTiming(1, { duration: 180, easing: EASE_OUT }))}
            style={[styles.fab, { shadowColor: a.glow }]}
          >
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.fabClip]}>
              <BlurView
                intensity={Platform.OS === 'ios' ? 50 : 40}
                tint={isDark ? 'dark' : 'light'}
                experimentalBlurMethod="dimezisBlurView"
                style={StyleSheet.absoluteFill}
              />
              <LinearGradient colors={glassTint} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={StyleSheet.absoluteFill} />
              {/* Light caught on the upper half, and a small bright glint. */}
              <LinearGradient
                colors={['rgba(255,255,255,0.55)', 'rgba(255,255,255,0.08)', 'rgba(255,255,255,0)']}
                locations={[0, 0.45, 0.6]}
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.glint} />
              <View style={[StyleSheet.absoluteFill, styles.rim]} />
            </View>
            <Icon name="document-scanner" size={27} dim={false} className="text-[#ffffff]" />
          </Pressable>
        </Animated.View>
      </View>

      {/* Camera reveal circle (above everything, never takes touches). */}
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            left: cx - radius,
            top: cy - radius,
            width: radius * 2,
            height: radius * 2,
            borderRadius: radius,
            backgroundColor: CAMERA_BG,
          },
          revealStyle,
        ]}
      />
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs tabBar={(props) => <SkyTabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="folders" />
      <Tabs.Screen name="tools" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: SIDE, right: SIDE },
  bar: {
    height: HEIGHT,
    borderRadius: RADIUS,
    shadowOpacity: 0.14,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
  },
  clip: { borderRadius: RADIUS, overflow: 'hidden' },
  row: { position: 'absolute', left: PAD, right: PAD, top: PAD, bottom: PAD, flexDirection: 'row' },
  pill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: RADIUS - PAD, borderWidth: 1 },
  fabSlot: { position: 'absolute', width: SCAN_FAB, height: SCAN_FAB, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: SCAN_FAB, height: SCAN_FAB, borderRadius: SCAN_FAB / 2, borderWidth: 2 },
  glow: { position: 'absolute', width: SCAN_FAB, height: SCAN_FAB, borderRadius: SCAN_FAB / 2, top: 7, transform: [{ scale: 1.04 }] },
  fab: {
    width: SCAN_FAB,
    height: SCAN_FAB,
    borderRadius: SCAN_FAB / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
  },
  fabClip: { borderRadius: SCAN_FAB / 2, overflow: 'hidden' },
  glint: { position: 'absolute', top: 7, left: 14, width: 16, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.55)', transform: [{ rotate: '-25deg' }] },
  rim: { borderRadius: SCAN_FAB / 2, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.7)' },
});
