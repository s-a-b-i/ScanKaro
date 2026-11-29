/**
 * First launch only: a light, airy welcome in the sky theme. The logo, name and tagline
 * stay put while three pages swipe underneath (scan, convert, private). Motion follows the
 * finger: each picture drifts and scales with the swipe, its text fades in from the side,
 * and the active dot stretches. "Next" moves on; the last page says "Get Started".
 * Once finished or skipped, it never shows again (also if /onboarding is opened directly).
 */
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  SharedValue,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Icon } from '../components/Icon';
import { Appear, EASE_OUT } from '../components/motion';
import { OnboardScene, ScanLogo, type SceneKind } from '../components/ScanArt';
import { hasSeenOnboarding, markOnboardingSeen } from '../utils/onboarding';

const NAVY = '#10233A';
const MUTED = '#4A5E73';

type Page = { key: SceneKind; title: string; text: string };

const PAGES: Page[] = [
  { key: 'scan', title: 'Scan in seconds', text: 'Turn your documents into digital, effortlessly.' },
  { key: 'convert', title: 'Convert anything', text: 'Save as PDF, Word or Excel, and copy the text in one tap.' },
  { key: 'private', title: 'Private by design', text: 'Everything stays on your phone. No account needed.' },
];

const AnimatedFlatList = Animated.createAnimatedComponent(FlatList<Page>);

/** Glowing line that sweeps over the phone in the first picture. */
function ScanBeam({ sceneWidth }: { sceneWidth: number }) {
  const k = sceneWidth / 360;
  const reduced = useReducedMotion();
  const sweep = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    sweep.set(withRepeat(withTiming(1, { duration: 1700, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [reduced, sweep]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: sweep.get() * 96 * k }] }));
  if (reduced) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: 'absolute', left: 104 * k, width: 164 * k, top: 70 * k, height: 24 * k, justifyContent: 'center' }, style]}
    >
      <LinearGradient colors={['rgba(98,192,242,0)', 'rgba(98,192,242,0.28)', 'rgba(98,192,242,0)']} style={StyleSheet.absoluteFill} />
      <LinearGradient
        colors={['rgba(127,208,255,0)', '#ffffff', 'rgba(127,208,255,0)']}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={{ height: 3, borderRadius: 2 }}
      />
    </Animated.View>
  );
}

/** One page; its picture and text respond to how far it is from the centre. */
function PageView({ item, index, scrollX, width, sceneWidth }: { item: Page; index: number; scrollX: SharedValue<number>; width: number; sceneWidth: number }) {
  const reduced = useReducedMotion();
  // Gentle float on the picture, so the page feels alive while you read it.
  const float = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    float.set(withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [float, reduced]);

  const range = [(index - 1) * width, index * width, (index + 1) * width];
  const sceneStyle = useAnimatedStyle(() => {
    const x = scrollX.get();
    return {
      opacity: interpolate(x, range, [0.2, 1, 0.2], Extrapolation.CLAMP),
      transform: [
        { translateX: interpolate(x, range, [width * 0.35, 0, -width * 0.35], Extrapolation.CLAMP) },
        { translateY: float.get() * -8 },
        { scale: interpolate(x, range, [0.82, 1, 0.82], Extrapolation.CLAMP) },
      ],
    };
  });
  const textStyle = useAnimatedStyle(() => {
    const x = scrollX.get();
    return {
      opacity: interpolate(x, range, [0, 1, 0], Extrapolation.CLAMP),
      transform: [{ translateX: interpolate(x, range, [width * 0.2, 0, -width * 0.2], Extrapolation.CLAMP) }],
    };
  });

  return (
    <View style={{ width, alignItems: 'center' }}>
      <Animated.View style={[{ alignItems: 'center', paddingHorizontal: 32 }, textStyle]}>
        <Text className="text-center font-inter-bold text-[20px] tracking-[-0.3px]" style={{ color: NAVY }}>
          {item.title}
        </Text>
        <Text className="mt-1.5 text-center font-inter-medium text-[16px] leading-[23px]" style={{ color: MUTED }}>
          {item.text}
        </Text>
      </Animated.View>
      <Animated.View style={[{ marginTop: 10, width: sceneWidth }, sceneStyle]}>
        <OnboardScene kind={item.key} width={sceneWidth} />
        {item.key === 'scan' ? <ScanBeam sceneWidth={sceneWidth} /> : null}
      </Animated.View>
    </View>
  );
}

/** Page dot: stretches and turns blue as its page slides in. */
function Dot({ index, scrollX, width }: { index: number; scrollX: SharedValue<number>; width: number }) {
  const style = useAnimatedStyle(() => {
    const t = interpolate(scrollX.get(), [(index - 1) * width, index * width, (index + 1) * width], [0, 1, 0], Extrapolation.CLAMP);
    return { width: 8 + t * 16, opacity: 0.45 + t * 0.55, backgroundColor: t > 0.5 ? '#1A78BE' : '#9FC3E0' };
  });
  return <Animated.View style={[{ height: 8, borderRadius: 4 }, style]} />;
}

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const listRef = useRef<FlatList<Page>>(null);
  const [index, setIndex] = useState(0);
  const [seen, setSeen] = useState<boolean | null>(null);
  const last = index === PAGES.length - 1;

  // Opened again after finishing (e.g. a refresh on /onboarding): go straight to the app.
  useEffect(() => {
    void hasSeenOnboarding().then(setSeen);
  }, []);

  // Logo settles in (driven by a shared value; layout entering animations reposition it on web).
  const logoIn = useSharedValue(0);
  useEffect(() => {
    logoIn.set(withTiming(1, { duration: 560, easing: EASE_OUT }));
  }, [logoIn]);
  const logoStyle = useAnimatedStyle(() => ({
    opacity: logoIn.get(),
    transform: [{ translateY: (1 - logoIn.get()) * 14 }, { scale: 0.92 + logoIn.get() * 0.08 }],
  }));

  const sceneWidth = Math.min(width, 420, Math.max(220, (height - 500) * (360 / 290)));

  const scrollX = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollX.set(e.contentOffset.x);
    },
    onMomentumEnd: (e) => {
      scheduleOnRN(setIndex, Math.round(e.contentOffset.x / width));
    },
  });

  const finish = () => {
    void markOnboardingSeen().then(() => router.replace('/(tabs)'));
  };
  const goTo = (i: number) => {
    listRef.current?.scrollToOffset({ offset: i * width, animated: true });
    setIndex(i);
  };
  const next = () => (last ? finish() : goTo(index + 1));

  if (seen === null) return <View style={{ flex: 1, backgroundColor: '#FFFFFF' }} />;
  if (seen) return <Redirect href="/(tabs)" />;

  return (
    <View style={{ flex: 1 }}>
      <LinearGradient colors={['#FFFFFF', '#F1F7FD', '#E1EFFB']} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />

      {/* Skip */}
      {!last ? (
        <Appear from="fade" delay={500} duration={400} style={{ position: 'absolute', right: 16, top: insets.top + 6, zIndex: 10 }}>
          <Pressable onPress={finish} hitSlop={8} accessibilityRole="button" className="h-11 justify-center px-3 active:opacity-60">
            <Text className="font-inter-semibold text-[15px]" style={{ color: MUTED }}>
              Skip
            </Text>
          </Pressable>
        </Appear>
      ) : null}

      {/* Brand */}
      <View style={{ alignItems: 'center', paddingTop: insets.top + 48 }}>
        <Animated.View style={[{ width: 80, height: 80 }, logoStyle]}>
          <ScanLogo size={80} />
        </Animated.View>
        <Appear delay={90} duration={480}>
          <Text className="mt-4 font-inter-bold text-[34px] tracking-[-0.8px]" style={{ color: NAVY }}>
            ScanKaro
          </Text>
        </Appear>
        <Appear delay={160} duration={480}>
          <Text className="mt-1 font-inter-medium text-[15px]" style={{ color: MUTED }}>
            Scan  •  Convert  •  Protect
          </Text>
        </Appear>
      </View>

      {/* Pages */}
      <Appear from="fade" delay={220} duration={520} style={{ flex: 1, marginTop: 26 }}>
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
          renderItem={({ item, index: i }) => <PageView item={item} index={i} scrollX={scrollX} width={width} sceneWidth={sceneWidth} />}
        />
      </Appear>

      {/* Dots + button */}
      <Appear delay={300} duration={480} style={{ paddingHorizontal: 24, paddingBottom: insets.bottom + 24 }}>
        <View className="mb-6 flex-row justify-center gap-2">
          {PAGES.map((p, i) => (
            <Pressable key={p.key} onPress={() => goTo(i)} hitSlop={8} accessibilityLabel={`Page ${i + 1}`}>
              <Dot index={i} scrollX={scrollX} width={width} />
            </Pressable>
          ))}
        </View>
        <Pressable
          onPress={next}
          accessibilityRole="button"
          accessibilityLabel={last ? 'Get started' : 'Next'}
          className="active:opacity-90"
          style={styles.cta}
        >
          <LinearGradient colors={['#3AA0E4', '#1468B0']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 28 }]} />
          <LinearGradient
            colors={['rgba(255,255,255,0.28)', 'rgba(255,255,255,0)']}
            locations={[0, 0.6]}
            style={[StyleSheet.absoluteFill, { borderRadius: 28 }]}
          />
          <Appear key={last ? 'start' : 'next'} from="fade" duration={200}>
            <Text className="font-inter-semibold text-[17px] text-[#ffffff]">{last ? 'Get Started' : 'Next'}</Text>
          </Appear>
          <Icon name="arrow-forward" size={20} dim={false} className="text-[#ffffff]" />
        </Pressable>
      </Appear>
    </View>
  );
}

const styles = StyleSheet.create({
  cta: {
    height: 56,
    borderRadius: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#1A78BE',
    shadowColor: '#1A78BE',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
});
