import { LinearGradient } from 'expo-linear-gradient';
import { Tabs, useFocusEffect } from 'expo-router';
import { ComponentProps, useCallback } from 'react';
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

import { Icon } from '../../components/Icon';
import { EASE_OUT } from '../../components/motion';
import { TAB_BAR_GAP, TAB_BAR_HEIGHT } from '../../components/ui';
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
const RADIUS = 30;
/**
 * Scan button: a rhombus (a square turned 45 degrees, so all four sides are equal) inside
 * a matching rhombus halo, lifted above the bar's centre. Sizes are side lengths; the
 * diagonals (side x sqrt 2) set the space it takes up.
 */
const SCAN = 50;
const HALO = 62;
const CORNER = 9;
const SCAN_D = Math.round(SCAN * Math.SQRT2);
const HALO_D = Math.round(HALO * Math.SQRT2);
const LIFT = 18;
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
 * Frosted bar with four tabs and a raised rhombus scan button in the middle (the app's
 * primary action). The button breathes with a soft pulse; tapping it grows a dark circle
 * from the button to fill the screen, and the camera fades up inside it. Coming back, the
 * circle shrinks into the button again.
 */
function SkyTabBar({ state, navigation }: any) {
  const insets = useSafeAreaInsets();
  const startScan = useStartScan();
  const { isDark, colors } = useTheme();
  const a = accent(isDark);
  const { width: W, height: H } = useWindowDimensions();
  const reduced = useReducedMotion();
  const bottom = Math.max(insets.bottom, TAB_BAR_GAP);

  // Press feedback on the rhombus.
  const press = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: press.get() }] }));

  // Pulse: a rhombus ring that grows and fades from the halo, about every two seconds.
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
  )
  const pulseStyle = useAnimatedStyle(() => ({
    opacity: 0.55 * (1 - pulse.get()),
    transform: [{ rotate: '45deg' }, { scale: 1 + pulse.get() * 0.45 }],
  }));

  // Reveal: circle centred on the button, big enough to cover the screen from there.
  const cx = W / 2;
  const cy = H - bottom - HEIGHT / 2 - LIFT;
  const radius = Math.hypot(Math.max(cx, W - cx), cy) + 8;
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
  const go = (name: string) => {
    const route = state.routes.find((r: { name: string }) => r.name === name);
    const event = navigation.emit({ type: 'tabPress', target: route?.key, canPreventDefault: true });
    if (activeName !== name && !event.defaultPrevented) navigation.navigate(name);
  };
  const tab = (i: number) => (
    <TabButton
      key={TABS[i].name}
      tab={TABS[i]}
      focused={activeName === TABS[i].name}
      idle={a.tabIdle}
      onPress={() => go(TABS[i].name)}
    />
  );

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
          {/* Azure Silk: solid surface with a fine blue edge. */}
          <View
            style={[
              StyleSheet.absoluteFill,
              styles.clip,
              { backgroundColor: a.bar, borderWidth: 1, borderColor: a.barEdge },
            ]}
          />

          <View style={styles.row}>
            {tab(0)}
            {tab(1)}
            <View style={{ width: HALO_D - 4 }} />
            {tab(2)}
            {tab(3)}
          </View>
        </View>

        {/* Scan */}
        <View pointerEvents="box-none" style={styles.scanSlot}>
          <View style={styles.slotBox}>
            <Animated.View pointerEvents="none" style={[styles.pulse, { borderColor: a.button[0] }, pulseStyle]} />
            <View pointerEvents="none" style={[styles.halo, { backgroundColor: a.halo, borderColor: a.haloRim }]} />
            <Animated.View style={pressStyle}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Scan document"
                accessibilityHint="Opens the camera"
                onPress={openCamera}
                onPressIn={() => press.set(withTiming(0.9, { duration: 110, easing: EASE_OUT }))}
                onPressOut={() => press.set(withTiming(1, { duration: 180, easing: EASE_OUT }))}
                style={styles.scanHit}
              >
                <View style={[styles.scan, { shadowColor: a.glow, backgroundColor: a.button[1] }]}>
                  <LinearGradient
                    colors={a.button}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={[StyleSheet.absoluteFill, { borderRadius: CORNER }]}
                  />
                  {/* Glassy highlight on the upper-left faces. */}
                  <LinearGradient
                    colors={['rgba(255,255,255,0.4)', 'rgba(255,255,255,0)']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 0.6, y: 0.6 }}
                    style={[StyleSheet.absoluteFill, { borderRadius: CORNER }]}
                  />
                </View>
                <Icon name="document-scanner" size={26} dim={false} className="text-[#ffffff]" />
              </Pressable>
            </Animated.View>
          </View>
        </View>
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
  wrap: { position: 'absolute', left: 14, right: 14 },
  bar: {
    height: HEIGHT,
    borderRadius: RADIUS,
    shadowOpacity: 0.14,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
  clip: { borderRadius: RADIUS, overflow: 'hidden' },
  row: { flex: 1, flexDirection: 'row', paddingHorizontal: 6 },
  scanSlot: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: (HEIGHT - HALO_D) / 2 - LIFT,
    alignItems: 'center',
  },
  slotBox: { width: HALO_D, height: HALO_D, alignItems: 'center', justifyContent: 'center' },
  pulse: {
    position: 'absolute',
    width: HALO,
    height: HALO,
    borderRadius: CORNER + 4,
    borderWidth: 2,
  },
  halo: {
    position: 'absolute',
    width: HALO,
    height: HALO,
    borderRadius: CORNER + 4,
    borderWidth: 1,
    transform: [{ rotate: '45deg' }],
  },
  scanHit: { width: SCAN_D, height: SCAN_D, alignItems: 'center', justifyContent: 'center' },
  scan: {
    position: 'absolute',
    width: SCAN,
    height: SCAN,
    borderRadius: CORNER,
    transform: [{ rotate: '45deg' }],
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
});
