/**
 * First launch only. A short splash (the OmniKit logo, name, tagline, loader), then three
 * welcome pages, each with a 3D phone running OmniKit:
 *   1. Hub   - Home: every tool as a circle
 *   2. Media - songs and videos found, downloaded and saved
 *   3. Merge - four different files combined into one PDF
 * Pages swipe, and move on by themselves every few seconds until the user takes over.
 * The sun/moon switch (top right) sets the app's light or dark appearance right here.
 * Once finished or skipped, it never shows again (also if /onboarding is opened directly).
 */
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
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
import { scheduleOnRN } from 'react-native-worklets';

import { EASE_OUT, PressScale } from '../components/motion';
import { BrandLoader } from '../components/Loaders';
import { OmniLogo } from '../components/OmniLogo';
import { Glyph } from '../components/welcome/glyphs';
import { F, pop, WELCOME_DARK, WELCOME_LIGHT, WelcomeColors } from '../components/welcome/kit';
import { Phone3D, PHONE_H, PHONE_W, SCREEN_H, SCREEN_W } from '../components/welcome/Phone3D';
import { useTheme } from '../constants/theme';
import { useApp } from '../context/AppProvider';

type PageKey = 'home' | 'tools' | 'songs' | 'download';
type Page = { key: PageKey; tilt: 'r' | 'l'; title: string; text: string };

const PAGES: Page[] = [
  {
    key: 'home',
    tilt: 'r',
    title: 'Your whole toolkit, one app',
    text: 'Scan, PDF, photo, video and music tools, one tap away on Home.',
  },
  {
    key: 'tools',
    tilt: 'l',
    title: 'Nearly 100 tools, neatly sorted',
    text: 'Every tool grouped by what it works on, with search and favorites.',
  },
  {
    key: 'songs',
    tilt: 'r',
    title: 'Find any song, save it as MP3',
    text: 'Search by name or browse the charts. Hear a preview, then save it.',
  },
  {
    key: 'download',
    tilt: 'l',
    title: 'Download videos from any app',
    text: 'Share a video from YouTube, Instagram or TikTok to OmniKit and pick the quality.',
  },
];

/** Screenshots of the real app, light and dark. */
const SHOTS: Record<PageKey, { light: number; dark: number }> = {
  home: { light: require('../assets/welcome/light-home.jpg'), dark: require('../assets/welcome/dark-home.jpg') },
  tools: { light: require('../assets/welcome/light-tools.jpg'), dark: require('../assets/welcome/dark-tools.jpg') },
  songs: { light: require('../assets/welcome/light-songs.jpg'), dark: require('../assets/welcome/dark-songs.jpg') },
  download: { light: require('../assets/welcome/light-download.jpg'), dark: require('../assets/welcome/dark-download.jpg') },
};

const AUTO_MS = 7000;
const SPLASH_MS = 2200;

const AnimatedFlatList = Animated.createAnimatedComponent(FlatList<Page>);

/* ------------------------------------------------------------------ splash */

function SplashLogo({ size }: { size: number }) {
  return <OmniLogo size={size} />;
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
      <Animated.View style={[logo, { shadowColor: '#2563eb', shadowOpacity: 0.25, shadowRadius: 24, shadowOffset: { width: 0, height: 18 }, elevation: 12, borderRadius: 26 }]}>
        <SplashLogo size={112} />
      </Animated.View>
      <Animated.Text style={[styles.splashName, { color: c.ink }, name]}>OmniKit</Animated.Text>
      <Animated.Text style={[styles.splashTag, { color: c.muted }, tag]}>Every tool, one kit.</Animated.Text>
      <View style={styles.spinner}>
        <BrandLoader size={28} />
      </View>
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
      <View style={[StyleSheet.absoluteFill, { backgroundColor: isDark ? '#1e3a8a' : '#dbeafe' }]} />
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
            {/* Below the notch, top edge kept (the screenshot's status bar was cut off). */}
            <View style={{ position: 'absolute', top: 30, left: 0, width: SCREEN_W, height: SCREEN_H - 30, overflow: 'hidden' }}>
              <Image source={SHOTS[page.key][isDark ? 'dark' : 'light']} style={{ width: SCREEN_W, height: (SCREEN_W * 838) / 400 }} resizeMode="cover" />
            </View>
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

/**
 * The welcome tour as a route: opened again from Settings ("Welcome tour"); finishing goes back.
 * (On first launch the root layout shows <WelcomeTour> over Home instead, with no navigation.)
 */
export default function OnboardingRoute() {
  const router = useRouter();
  return <WelcomeTour onFinish={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} />;
}

export function WelcomeTour({ onFinish }: { onFinish: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { isDark } = useTheme();
  const { updateSettings } = useApp();
  const c = isDark ? WELCOME_DARK : WELCOME_LIGHT;

  const listRef = useRef<FlatList<Page>>(null);
  const [splash, setSplash] = useState(true);
  const [index, setIndex] = useState(0);
  const [auto, setAuto] = useState(true);
  const last = index === PAGES.length - 1;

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

  const finish = onFinish;
  const next = () => {
    setAuto(false);
    if (last) finish();
    else goTo(index + 1);
  };
  const toggleTheme = () => {
    void updateSettings({ appearance: isDark ? 'light' : 'dark' });
  };


  return (
    <View style={{ flex: 1 }}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: WELCOME_LIGHT.bg[2] }]} />
      <Animated.View style={[StyleSheet.absoluteFill, darkBg]} pointerEvents="none">
        <View style={[StyleSheet.absoluteFill, { backgroundColor: WELCOME_DARK.bg[2] }]} />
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
                <View style={[StyleSheet.absoluteFill, { borderRadius: 25, backgroundColor: '#2563eb' }]} />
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
  spinner: { position: 'absolute', bottom: 80, left: '50%', marginLeft: -14, width: 28, height: 28 },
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
