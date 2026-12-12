import { LinearGradient } from 'expo-linear-gradient';
import { Tabs, useFocusEffect } from 'expo-router';
import { ComponentProps, useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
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

  // Pulse: a ring that grows and fades from the button, three times when the tabs show.
  // Never endless: a forever-running ring redraws the screen ~50 times a second while
  // idle, which costs half a core on a low-end phone (measured on a Nokia C31).
  const pulse = useSharedValue(0);
  useFocusEffect(
    useCallback(() => {
      if (reduced) return;
      pulse.set(0);
      pulse.set(withRepeat(withTiming(1, { duration: 2200, easing: EASE_OUT }), 3, false));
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

  // Build the other tabs quietly a moment after launch: the first visit to a tab (Tools is a
  // big screen) otherwise takes a few seconds on a slow phone, which feels like a dead tap.
  useEffect(() => {
    const t = setTimeout(() => {
      for (const name of ['tools', 'folders', 'settings']) {
        try {
          navigation.preload(name);
        } catch {
          // Older navigation: tabs load on first visit.
        }
      }
    }, 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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


  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {/* Content fades out behind the bar. */}
      <LinearGradient
        pointerEvents="none"
        colors={[`${colors.background}00`, `${colors.background}E6`]}
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: HEIGHT + bottom + 36 }}
      />

      <View pointerEvents="box-none" style={[styles.wrap, { bottom }]}>
        <View
          style={[
            styles.bar,
            {
              backgroundColor: a.bar,
              borderColor: isDark ? '#262626' : '#e2e8f0',
              shadowColor: isDark ? '#000' : '#0f172a',
            },
          ]}
        >
          <View style={styles.row} onLayout={(e) => setRowW(e.nativeEvent.layout.width)}>
            {rowW > 0 ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.pill,
                  { backgroundColor: isDark ? 'rgba(96,165,250,0.16)' : 'rgba(37,99,235,0.10)', borderColor: 'transparent' },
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

      {/* Scan: a solid blue button floating on the right, just above the bar. Solid (not
          see-through) so Android draws its real soft shadow and it reads cleanly in light mode. */}
      <View pointerEvents="box-none" style={[styles.fabSlot, { bottom: fabBottom, right: FAB_RIGHT }]}>
        <Animated.View pointerEvents="none" style={[styles.ring, { borderColor: a.button[0] }, pulseStyle]} />
        <Animated.View style={pressStyle}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Scan document"
            accessibilityHint="Opens the camera"
            onPress={openCamera}
            onPressIn={() => press.set(withTiming(0.95, { duration: 110, easing: EASE_OUT }))}
            onPressOut={() => press.set(withTiming(1, { duration: 180, easing: EASE_OUT }))}
            style={[styles.fab, { backgroundColor: a.button[1], shadowColor: isDark ? '#000' : '#1a56db' }]}
          >
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.fabClip]}>
              <View style={[StyleSheet.absoluteFill, { backgroundColor: a.button[1] }]} />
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
    borderWidth: 1,
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  clip: { borderRadius: RADIUS, overflow: 'hidden' },
  row: { position: 'absolute', left: PAD, right: PAD, top: PAD, bottom: PAD, flexDirection: 'row' },
  pill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: RADIUS - PAD, borderWidth: 1 },
  fabSlot: { position: 'absolute', width: SCAN_FAB, height: SCAN_FAB, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: SCAN_FAB, height: SCAN_FAB, borderRadius: SCAN_FAB / 2, borderWidth: 2 },
  fab: {
    width: SCAN_FAB,
    height: SCAN_FAB,
    borderRadius: SCAN_FAB / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.32,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  fabClip: { borderRadius: SCAN_FAB / 2, overflow: 'hidden' },
  rim: { borderRadius: SCAN_FAB / 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' },
});
