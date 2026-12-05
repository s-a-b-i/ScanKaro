/**
 * First launch only. A short splash (logo with a moving scan line, name, tagline, loader), then
 * three welcome pages, each with a 3D phone running ScanKaro:
 *   1. Scan  - the app's Home
 *   2. Edit  - a desk photo cropped into a clean page
 *   3. Merge - four different files combined into one PDF
 * Pages swipe, and move on by themselves every few seconds until the user takes over.
 * The sun/moon switch (top right) sets the app's light or dark appearance right here.
 * Once finished or skipped, it never shows again (also if /onboarding is opened directly).
 */
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  interpolateColor,
  SharedValue,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Rect } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { EASE_OUT, PressScale } from '../components/motion';
import { CropArt } from '../components/welcome/CropArt';
import { Glyph } from '../components/welcome/glyphs';
import { HomeArt } from '../components/welcome/HomeArt';
import { F, pop, WELCOME_DARK, WELCOME_LIGHT, WelcomeColors } from '../components/welcome/kit';
import { MergeArt } from '../components/welcome/MergeArt';
import { Phone3D, PHONE_H, PHONE_W } from '../components/welcome/Phone3D';
import { useTheme } from '../constants/theme';
import { useApp } from '../context/AppProvider';
import { hasSeenOnboarding, markOnboardingSeen } from '../utils/onboarding';

type PageKey = 'scan' | 'edit' | 'merge';
type Page = { key: PageKey; tilt: 'r' | 'l'; title: string; text: string };

const PAGES: Page[] = [
  {
    key: 'scan',
    tilt: 'r',
    title: 'Scan any document in seconds',
    text: 'Point your camera. ScanKaro finds the page, straightens it and makes it sharp.',
  },
  {
    key: 'edit',
    tilt: 'l',
    title: 'Edit and perfect every scan',
    text: 'Crop, enhance, sign and erase marks until it looks like the original.',
  },
  {
    key: 'merge',
    tilt: 'r',
    title: 'Many files, one clean PDF',
    text: 'Combine scans, Word files and photos into a single document in one tap.',
  },
];

const AUTO_MS = 7000;
const SPLASH_MS = 2200;

const AnimatedFlatList = Animated.createAnimatedComponent(FlatList<Page>);

/* ------------------------------------------------------------------ splash */

function SplashLogo({ size }: { size: number }) {
  const reduced = useReducedMotion();
  const beam = useSharedValue(0);
  useEffect(() => {
    if (!reduced) beam.set(withRepeat(withTiming(1, { duration: 2400, easing: Easing.inOut(Easing.sin) }), -1, false));
  }, [beam, reduced]);
  const k = size / 1024;
  const beamStyle = useAnimatedStyle(() => {
    const v = beam.get();
    return {
      opacity: interpolate(v, [0, 0.15, 0.5, 0.65, 1], [0, 1, 1, 0, 0], Extrapolation.CLAMP),
      transform: [{ translateY: interpolate(v, [0, 0.5, 1], [-120, 120, 120]) * k }],
    };
  });
  return (
    <View style={{ width: size, height: size, borderRadius: 232 * k, overflow: 'hidden' }}>
      <LinearGradient colors={['#4FB3EC', '#135C9B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <Svg width={size} height={size} viewBox="0 0 1024 1024" style={StyleSheet.absoluteFill}>
        <Path
          d="M287 404V346a48 48 0 0 1 48-48h58M631 298h58a48 48 0 0 1 48 48v58M737 620v58a48 48 0 0 1-48 48h-58M393 726h-58a48 48 0 0 1-48-48v-58"
          fill="none"
          stroke="#fff"
          strokeWidth={45}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path d="M418 356h141l74 74v213a26 26 0 0 1-26 26H418a26 26 0 0 1-26-26V382a26 26 0 0 1 26-26z" fill="#fff" />
        <Path d="M559 356v50a24 24 0 0 0 24 24h50z" fill="#BFD9EE" />
        <Rect x={425} y={436} width={114} height={19} rx={9.5} fill="#CFE0EE" />
        <Rect x={425} y={574} width={175} height={19} rx={9.5} fill="#CFE0EE" />
        <Rect x={425} y={614} width={129} height={19} rx={9.5} fill="#CFE0EE" />
      </Svg>
      <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: size / 2 - 13 * k * 2, height: 26 * k * 2, justifyContent: 'center' }, beamStyle]}>
        <View style={{ position: 'absolute', left: 190 * k, right: 190 * k, height: 26 * k * 2, borderRadius: 13 * k * 2, backgroundColor: 'rgba(159,220,255,0.45)' }} />
        <View style={{ marginHorizontal: 190 * k, height: 19 * k * 2, borderRadius: 10 * k * 2, backgroundColor: '#E8F6FF' }} />
      </Animated.View>
    </View>
  );
}

function Splash({ c, onDone }: { c: WelcomeColors; onDone: () => void }) {
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 1 : 0);
  const spin = useSharedValue(0);
  useEffect(() => {
    if (!reduced) {
      t.set(withTiming(1, { duration: 1200, easing: Easing.linear }));
      spin.set(withRepeat(withTiming(1, { duration: 1100, easing: Easing.linear }), -1, false));
    }
    const id = setTimeout(onDone, reduced ? 800 : SPLASH_MS);
    return () => clearTimeout(id);
  }, [onDone, reduced, spin, t]);

  const logo = useAnimatedStyle(() => {
    const p = Math.min(1, t.get() / 0.75);
    return { opacity: Math.min(1, p * 2), transform: [{ scale: 0.6 + 0.4 * pop(p) }] };
  });
  const name = useAnimatedStyle(() => {
    const p = interpolate(t.get(), [0.2, 0.85], [0, 1], Extrapolation.CLAMP);
    const e = 1 - Math.pow(1 - p, 3);
    return { opacity: e, transform: [{ translateY: 10 * (1 - e) }] };
  });
  const tag = useAnimatedStyle(() => {
    const p = interpolate(t.get(), [0.33, 1], [0, 1], Extrapolation.CLAMP);
    const e = 1 - Math.pow(1 - p, 3);
    return { opacity: e, transform: [{ translateY: 10 * (1 - e) }] };
  });
  const spinner = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.get() * 360}deg` }] }));

  return (
    <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      <Animated.View style={[logo, { shadowColor: '#135c9b', shadowOpacity: 0.35, shadowRadius: 24, shadowOffset: { width: 0, height: 18 }, elevation: 12, borderRadius: 26 }]}>
        <SplashLogo size={112} />
      </Animated.View>
      <Animated.Text style={[styles.splashName, { color: c.ink }, name]}>ScanKaro</Animated.Text>
      <Animated.Text style={[styles.splashTag, { color: c.muted }, tag]}>Scan. Convert. Keep it safe.</Animated.Text>
      <Animated.View style={[styles.spinner, spinner]}>
        {Array.from({ length: 8 }, (_, k) => (
          <View
            key={k}
            style={[
              styles.spinDot,
              { backgroundColor: c.primary, opacity: 0.25 + k * 0.1, transform: [{ rotate: `${k * 45}deg` }, { translateY: -12 }] },
            ]}
          />
        ))}
      </Animated.View>
    </View>
  );
}

/* ------------------------------------------------------------------ decoration */

/** One big brand-blue circle behind the phone; it breathes slowly. */
function BigCircle({ size, isDark }: { size: number; isDark: boolean }) {
  const reduced = useReducedMotion();
  const b = useSharedValue(0);
  useEffect(() => {
    if (!reduced) b.set(withRepeat(withTiming(1, { duration: 3200, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [b, reduced]);
  const s = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.035 * b.get() }] }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }, s]}>
      <LinearGradient
        colors={isDark ? ['#3a8fcf', '#1f6aa8', '#123f66'] : ['#7fd0f7', '#3aa0e4', '#1468b0']}
        locations={[0, 0.5, 1]}
        start={{ x: 0.15, y: 0 }}
        end={{ x: 0.85, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

/** Sun/moon switch: sets the app's appearance to light or dark. */
function ThemeSwitch({ isDark, c, onToggle }: { isDark: boolean; c: WelcomeColors; onToggle: () => void }) {
  const p = useSharedValue(isDark ? 1 : 0);
  useEffect(() => {
    p.set(withTiming(isDark ? 1 : 0, { duration: 420, easing: EASE_OUT }));
  }, [isDark, p]);
  const knob = useAnimatedStyle(() => ({
    transform: [{ translateX: 26 * p.get() }],
    backgroundColor: interpolateColor(p.get(), [0, 1], ['#f5a623', '#2a8fd6']),
  }));
  const sun = useAnimatedStyle(() => ({ opacity: 1 - p.get(), transform: [{ rotate: `${90 * p.get()}deg` }, { scale: 1 - 0.6 * p.get() }] }));
  const moon = useAnimatedStyle(() => ({ opacity: p.get(), transform: [{ rotate: `${-90 * (1 - p.get())}deg` }, { scale: 0.4 + 0.6 * p.get() }] }));
  return (
    <Pressable
      onPress={onToggle}
      hitSlop={10}
      accessibilityRole="switch"
      accessibilityState={{ checked: isDark }}
      accessibilityLabel="Dark theme"
      style={[styles.switch, { backgroundColor: c.s0, borderColor: c.hair }]}
    >
      <View style={styles.switchTrack} pointerEvents="none">
        <Glyph name="sun" size={10} color={c.muted} />
        <Glyph name="moon" size={10} color={c.muted} />
      </View>
      <Animated.View style={[styles.knob, knob]}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.center, sun]}>
          <Glyph name="sun" size={12} color="#fff" sw={2.4} />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, styles.center, moon]}>
          <Glyph name="moon" size={12} color="#fff" sw={2.4} />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ pages */

function PageView({
  page,
  index,
  active,
  scrollX,
  width,
  stageH,
  phoneScale,
  c,
  isDark,
}: {
  page: Page;
  index: number;
  active: boolean;
  scrollX: SharedValue<number>;
  width: number;
  stageH: number;
  phoneScale: number;
  c: WelcomeColors;
  isDark: boolean;
}) {
  const range = [(index - 1) * width, index * width, (index + 1) * width];
  const stage = useAnimatedStyle(() => {
    const x = scrollX.get();
    return {
      opacity: interpolate(x, range, [0, 1, 0], Extrapolation.CLAMP),
      transform: [
        { translateX: interpolate(x, range, [width * 0.25, 0, -width * 0.25], Extrapolation.CLAMP) },
        { translateY: interpolate(x, range, [18, 0, 18], Extrapolation.CLAMP) },
        { scale: interpolate(x, range, [0.94, 1, 0.94], Extrapolation.CLAMP) },
      ],
    };
  });
  const copy = useAnimatedStyle(() => {
    const x = scrollX.get();
    return {
      opacity: interpolate(x, range, [0, 1, 0], Extrapolation.CLAMP),
      transform: [{ translateY: interpolate(x, range, [12, 0, 12], Extrapolation.CLAMP) }],
    };
  });

  return (
    <View style={{ width }}>
      <Animated.View style={[{ height: stageH, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, stage]}>
        <BigCircle size={Math.min(width * 0.86, stageH * 0.78)} isDark={isDark} />
        <View style={{ marginTop: stageH * 0.16 }}>
          <Phone3D tilt={page.tilt} active={active} scale={phoneScale} isDark={isDark}>
            {page.key === 'scan' ? <HomeArt c={c} isDark={isDark} active={active} /> : null}
            {page.key === 'edit' ? <CropArt active={active} /> : null}
            {page.key === 'merge' ? <MergeArt c={c} active={active} /> : null}
          </Phone3D>
        </View>
        {/* The bottom of the phone and circle dissolve into the background. */}
        <LinearGradient
          pointerEvents="none"
          colors={[`${c.bg[2]}00`, `${c.bg[2]}b3`, `${c.bg[2]}f2`, c.bg[2]]}
          locations={[0, 0.35, 0.7, 1]}
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: stageH * 0.34 }}
        />
      </Animated.View>
      <Animated.View style={[{ paddingHorizontal: 28, alignItems: 'center' }, copy]}>
        <Text style={[styles.title, { color: c.ink }]}>{page.title}</Text>
        <Text style={[styles.text, { color: c.muted }]}>{page.text}</Text>
      </Animated.View>
    </View>
  );
}

function Dot({ index, scrollX, width, c }: { index: number; scrollX: SharedValue<number>; width: number; c: WelcomeColors }) {
  const style = useAnimatedStyle(() => {
    const t = interpolate(scrollX.get(), [(index - 1) * width, index * width, (index + 1) * width], [0, 1, 0], Extrapolation.CLAMP);
    return { width: 6 + t * 14, backgroundColor: interpolateColor(t, [0, 1], [c.dot, c.primary]) };
  });
  return <Animated.View style={[{ height: 6, borderRadius: 3 }, style]} />;
}

/* ------------------------------------------------------------------ screen */

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { isDark } = useTheme();
  const { updateSettings } = useApp();
  const c = isDark ? WELCOME_DARK : WELCOME_LIGHT;

  const listRef = useRef<FlatList<Page>>(null);
  const [seen, setSeen] = useState<boolean | null>(null);
  const [splash, setSplash] = useState(true);
  const [index, setIndex] = useState(0);
  const [auto, setAuto] = useState(true);
  const last = index === PAGES.length - 1;

  // Opened again after finishing (e.g. a refresh on /onboarding): go straight to the app.
  useEffect(() => {
    void hasSeenOnboarding().then(setSeen);
  }, []);

  // Light/dark backgrounds cross-fade when the switch is used.
  const dark = useSharedValue(isDark ? 1 : 0);
  useEffect(() => {
    dark.set(withTiming(isDark ? 1 : 0, { duration: 450, easing: EASE_OUT }));
  }, [dark, isDark]);
  const darkBg = useAnimatedStyle(() => ({ opacity: dark.get() }));

  // Splash -> pages.
  const pagesIn = useSharedValue(0);
  const endSplash = useCallback(() => {
    setSplash(false);
    pagesIn.set(withDelay(60, withTiming(1, { duration: 550, easing: EASE_OUT })));
  }, [pagesIn]);
  const pagesStyle = useAnimatedStyle(() => ({ opacity: pagesIn.get(), transform: [{ translateY: 16 * (1 - pagesIn.get()) }] }));

  // Layout: phone stage gets what's left after the text and buttons.
  const top = insets.top + 54;
  const bottomBlock = 24 + 50 + 22 + insets.bottom + 16; // dots, buttons, gaps
  // Room for the title and text: they wrap onto more lines on narrow phones.
  const copyH = width < 380 ? 146 : 128;
  const stageH = Math.max(200, height - top - bottomBlock - copyH);
  // Bigger than the stage on purpose: the bottom runs into the fade, like a phone held up to you.
  const phoneScale = Math.min((stageH * 1.12) / (PHONE_H * 1.12), (width * 0.9) / (PHONE_W * 1.25));

  const scrollX = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollX.set(e.contentOffset.x);
    },
    onBeginDrag: () => {
      scheduleOnRN(setAuto, false);
    },
    onMomentumEnd: (e) => {
      scheduleOnRN(setIndex, Math.round(e.contentOffset.x / width));
    },
  });

  const goTo = useCallback(
    (i: number) => {
      listRef.current?.scrollToOffset({ offset: i * width, animated: true });
      setIndex(i);
    },
    [width],
  );

  // Pages move on by themselves until the user swipes or taps.
  useEffect(() => {
    if (splash || !auto || last) return;
    const id = setTimeout(() => goTo(index + 1), AUTO_MS);
    return () => clearTimeout(id);
  }, [auto, goTo, index, last, splash]);

  const finish = () => {
    void markOnboardingSeen().then(() => router.replace('/(tabs)'));
  };
  const next = () => {
    setAuto(false);
    if (last) finish();
    else goTo(index + 1);
  };
  const toggleTheme = () => {
    void updateSettings({ appearance: isDark ? 'light' : 'dark' });
  };

  if (seen === null) return <View style={{ flex: 1, backgroundColor: c.bg[2] }} />;
  if (seen) return <Redirect href="/(tabs)" />;

  return (
    <View style={{ flex: 1 }}>
      <LinearGradient colors={WELCOME_LIGHT.bg} locations={[0, 0.46, 0.7]} style={StyleSheet.absoluteFill} />
      <Animated.View style={[StyleSheet.absoluteFill, darkBg]} pointerEvents="none">
        <LinearGradient colors={WELCOME_DARK.bg} locations={[0, 0.46, 0.7]} style={StyleSheet.absoluteFill} />
      </Animated.View>

      {splash ? (
        <Splash c={c} onDone={endSplash} />
      ) : (
        <Animated.View style={[{ flex: 1 }, pagesStyle]}>
          {/* Theme switch, top right */}
          <View style={{ position: 'absolute', right: 16, top: insets.top + 12, zIndex: 10 }}>
            <ThemeSwitch isDark={isDark} c={c} onToggle={toggleTheme} />
          </View>

          <View style={{ marginTop: top, height: stageH + copyH }}>
            <AnimatedFlatList
              ref={listRef}
              data={PAGES}
              horizontal
              pagingEnabled
              bounces={false}
              showsHorizontalScrollIndicator={false}
              keyExtractor={(p) => p.key}
              getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
              onScroll={onScroll}
              scrollEventThrottle={16}
              extraData={`${index}-${isDark}`}
              renderItem={({ item, index: i }) => (
                <PageView page={item} index={i} active={i === index} scrollX={scrollX} width={width} stageH={stageH} phoneScale={phoneScale} c={c} isDark={isDark} />
              )}
            />
          </View>

          {/* Dots + buttons */}
          <View style={{ position: 'absolute', left: 24, right: 24, bottom: insets.bottom + 16 }}>
            <View style={styles.dots}>
              {PAGES.map((p, i) => (
                <Pressable
                  key={p.key}
                  onPress={() => {
                    setAuto(false);
                    goTo(i);
                  }}
                  hitSlop={8}
                  accessibilityLabel={`Page ${i + 1}`}
                >
                  <Dot index={i} scrollX={scrollX} width={width} c={c} />
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              {!last ? (
                <PressScale onPress={finish} accessibilityRole="button" wrapperStyle={{ flex: 1 }} style={[styles.btn, { backgroundColor: c.skipBg }]}>
                  <Text style={[styles.btnText, { color: c.primary }]}>Skip</Text>
                </PressScale>
              ) : null}
              <PressScale
                onPress={next}
                accessibilityRole="button"
                accessibilityLabel={last ? 'Get started' : 'Next'}
                wrapperStyle={{ flex: last ? 1 : 1.25 }}
                style={[styles.btn, styles.next]}
              >
                <LinearGradient colors={['#4fb3ec', '#135c9b']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 25 }]} />
                <Text style={[styles.btnText, { color: '#fff' }]}>{last ? 'Get Started' : 'Next'}</Text>
                <Glyph name="arrow" size={18} color="#fff" sw={2.2} />
              </PressScale>
            </View>
          </View>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  splashName: { marginTop: 18, fontSize: 34, fontFamily: F.bold, letterSpacing: -1 },
  splashTag: { marginTop: 4, fontSize: 14, fontFamily: F.medium },
  spinner: { position: 'absolute', bottom: 80, left: '50%', marginLeft: -15, width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  spinDot: { position: 'absolute', width: 6, height: 6, borderRadius: 3 },
  switch: { width: 54, height: 28, borderRadius: 14, borderWidth: 1, justifyContent: 'center' },
  switchTrack: { ...StyleSheet.absoluteFillObject, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 8 },
  knob: { position: 'absolute', left: 2, width: 22, height: 22, borderRadius: 11, overflow: 'hidden' },
  title: { fontSize: 24, lineHeight: 30, fontFamily: F.bold, letterSpacing: -0.5, textAlign: 'center' },
  text: { marginTop: 8, fontSize: 15, lineHeight: 22, fontFamily: F.medium, textAlign: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginBottom: 22 },
  btn: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  next: { overflow: 'hidden' },
  btnText: { fontSize: 16, fontFamily: F.semibold },
});
