/**
 * Welcome page 1: the app's current Home inside the phone (greeting, search, scan card,
 * Quick tools, Recent, tab bar). Tiles pop in, recent rows slide in, the scan card shines
 * and "Scan Now" gets a tap. Laid out in the 190 x 404 phone screen.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Extrapolation, interpolate, SharedValue, useAnimatedStyle } from 'react-native-reanimated';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

import { ScanLogo } from '../ScanArt';
import { Glyph } from './glyphs';
import { F, pop, useEnter, useLoop, WelcomeColors } from './kit';

const HERO_W = 170;

function PopIn({ t, delay, children, style }: { t: SharedValue<number>; delay: number; children: ReactNode; style?: object }) {
  const s = useAnimatedStyle(() => {
    const p = Math.min(1, Math.max(0, (t.get() * 1200 - delay) / 600));
    const v = pop(p);
    return { opacity: Math.min(1, p * 2), transform: [{ scale: 0.6 + 0.4 * v }] };
  });
  return <Animated.View style={[style, s]}>{children}</Animated.View>;
}

function SlideIn({ t, delay, children }: { t: SharedValue<number>; delay: number; children: ReactNode }) {
  const s = useAnimatedStyle(() => {
    const p = Math.min(1, Math.max(0, (t.get() * 1200 - delay) / 700));
    const e = 1 - Math.pow(1 - p, 3);
    return { opacity: e, transform: [{ translateX: 14 * (1 - e) }] };
  });
  return <Animated.View style={s}>{children}</Animated.View>;
}

function HeroArt() {
  return (
    <Svg width={54} height={54} viewBox="0 0 60 60">
      <Ellipse cx={30} cy={40} rx={27} ry={3.2} fill="#fff" opacity={0.25} />
      <G fill="none" stroke="#fff" strokeWidth={2.6} strokeLinecap="round">
        <Path d="M8 18v-6a4 4 0 0 1 4-4h6M42 8h6a4 4 0 0 1 4 4v6M52 42v6a4 4 0 0 1-4 4h-6M18 52h-6a4 4 0 0 1-4-4v-6" />
      </G>
      <G transform="rotate(-8 30 30)">
        <Rect x={17} y={11} width={26} height={36} rx={3.5} fill="#fff" />
        <Rect x={21} y={17} width={14} height={2} rx={1} fill="#a9cdec" />
        <Rect x={21} y={23} width={18} height={2} rx={1} fill="#a9cdec" />
        <Rect x={21} y={29} width={18} height={2} rx={1} fill="#a9cdec" />
        <Rect x={21} y={35} width={12} height={2} rx={1} fill="#a9cdec" />
        <Circle cx={24} cy={17.5} r={3.4} fill="#ddeefa" />
        <Path d="M22.4 17.6l1.2 1.2 2.4-2.6" fill="none" stroke="#2a8fd6" strokeWidth={1.3} strokeLinecap="round" />
      </G>
      <Path d="M54 9l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1z" fill="#fff" />
    </Svg>
  );
}

export function HomeArt({ c, isDark, active }: { c: WelcomeColors; isDark: boolean; active: boolean }) {
  const enter = useEnter(active, 1400);
  const loop = useLoop(6000, active, 0);

  const shine = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(loop.get(), [0, 0.6, 0.85, 1], [-HERO_W, -HERO_W, HERO_W, HERO_W], Extrapolation.CLAMP) }, { rotate: '20deg' }],
  }));
  const tap = useAnimatedStyle(() => {
    const t = loop.get();
    return {
      opacity: interpolate(t, [0, 0.7, 0.74, 0.88, 1], [0, 0, 0.9, 0, 0], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(t, [0, 0.7, 0.88, 1], [0.2, 0.2, 1.6, 1.6], Extrapolation.CLAMP) }],
    };
  });
  const bob = useAnimatedStyle(() => {
    const s = Math.sin(loop.get() * Math.PI * 4);
    return { transform: [{ translateY: -1.5 - 1.5 * s }, { rotate: `${-1 + 3 * s}deg` }] };
  });

  const hero = isDark ? (['#4d8fbf', '#1f5f91', '#123f66'] as const) : (['#6cc6f3', '#2a8fd6', '#135c9b'] as const);
  const idGrad = isDark ? (['#3f7fae', '#1a5584', '#123f66'] as const) : (['#4fa8de', '#1f6fae', '#135c9b'] as const);
  const box = { backgroundColor: c.s1, borderColor: c.hair, borderWidth: 1 };

  return (
    <View style={styles.ui}>
      {/* Header */}
      <View style={styles.row}>
        <View style={[styles.logo, { backgroundColor: c.s2, borderColor: c.hair }]}>
          <ScanLogo size={15} />
        </View>
        <View style={{ flex: 1, marginLeft: 6 }}>
          <Text style={[styles.t, { fontSize: 6.2, color: c.muted, fontFamily: F.medium }]}>Good afternoon</Text>
          <Text style={[styles.t, { fontSize: 10.5, color: c.ink, fontFamily: F.bold, letterSpacing: -0.3 }]}>ScanKaro</Text>
        </View>
        <View style={[styles.round, { backgroundColor: c.s2 }]}><Glyph name="help" size={10} color={c.primary} /></View>
        <View style={[styles.round, { backgroundColor: c.s2, marginLeft: 4 }]}><Glyph name="gear" size={10} color={c.primary} /></View>
      </View>

      {/* Search */}
      <View style={[styles.search, box]}>
        <Glyph name="search" size={9} color={c.muted} />
        <Text style={[styles.t, { fontSize: 6.8, color: c.muted, fontFamily: F.regular, marginLeft: 5 }]}>Search documents and text</Text>
      </View>

      {/* Scan card */}
      <View style={styles.hero}>
        <LinearGradient colors={hero} locations={[0, 0.55, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <Animated.View style={[styles.shine, shine]} pointerEvents="none">
          <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.35)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
        </Animated.View>
        <Text style={[styles.t, { fontSize: 10, color: '#fff', fontFamily: F.bold, letterSpacing: -0.2 }]}>Scan a Document</Text>
        <Text style={[styles.t, { fontSize: 5.8, color: 'rgba(255,255,255,0.9)', fontFamily: F.medium, marginTop: 2, width: 100 }]}>Use your camera or import a photo</Text>
        <View style={styles.go}>
          <Text style={[styles.t, { fontSize: 7, color: '#2a8fd6', fontFamily: F.bold, marginRight: 4 }]}>Scan Now</Text>
          <Glyph name="arrow" size={8} color="#2a8fd6" sw={2.4} />
          <Animated.View style={[styles.tap, tap]} />
        </View>
        <Animated.View style={[{ position: 'absolute', right: 8, top: 9 }, bob]}>
          <HeroArt />
        </Animated.View>
      </View>

      {/* Quick tools */}
      <View style={styles.label}>
        <Text style={[styles.t, { fontSize: 8.6, color: c.ink, fontFamily: F.bold }]}>Quick tools</Text>
        <View style={styles.row}>
          <Text style={[styles.t, { fontSize: 6.8, color: c.primary, fontFamily: F.semibold }]}>All tools</Text>
          <Glyph name="chev" size={7} color={c.primary} sw={2.4} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', height: 81, gap: 5 }}>
        <PopIn t={enter} delay={150} style={{ flex: 1 }}>
          <View style={[styles.tile, { flex: 1, overflow: 'hidden', borderWidth: 0 }]}>
            <LinearGradient colors={idGrad} locations={[0, 0.6, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={StyleSheet.absoluteFill} />
            <Glyph name="idcard" size={15} color="#fff" sw={1.8} />
            <View>
              <Text style={[styles.t, { fontSize: 8, color: '#fff', fontFamily: F.semibold }]}>ID card</Text>
              <Text style={[styles.t, { fontSize: 5.4, color: 'rgba(255,255,255,0.85)', fontFamily: F.medium }]}>Both sides, one page</Text>
            </View>
          </View>
        </PopIn>
        <View style={{ flex: 2, gap: 5 }}>
          <View style={{ flex: 1, flexDirection: 'row', gap: 5 }}>
            <PopIn t={enter} delay={220} style={{ flex: 1 }}>
              <View style={[styles.tile, box, { flex: 1 }]}>
                <Glyph name="qr" size={12} color={c.primary} sw={1.8} />
                <Text style={[styles.t, { fontSize: 6.8, color: c.ink, fontFamily: F.semibold }]}>QR scan</Text>
              </View>
            </PopIn>
            <PopIn t={enter} delay={290} style={{ flex: 1 }}>
              <View style={[styles.tile, box, { flex: 1 }]}>
                <Glyph name="translate" size={12} color={c.primary} sw={1.8} />
                <Text style={[styles.t, { fontSize: 6.8, color: c.ink, fontFamily: F.semibold }]}>Translate</Text>
              </View>
            </PopIn>
          </View>
          <PopIn t={enter} delay={360} style={{ flex: 1 }}>
            <View style={[styles.tile, box, { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start' }]}>
              <Glyph name="lock" size={13} color={c.primary} sw={1.8} />
              <View style={{ marginLeft: 7 }}>
                <Text style={[styles.t, { fontSize: 6.8, color: c.ink, fontFamily: F.semibold }]}>Locker</Text>
                <Text style={[styles.t, { fontSize: 5.4, color: c.muted, fontFamily: F.medium }]}>Private, PIN protected</Text>
              </View>
            </View>
          </PopIn>
        </View>
      </View>

      {/* Recent */}
      <View style={styles.label}>
        <Text style={[styles.t, { fontSize: 8.6, color: c.ink, fontFamily: F.bold }]}>Recent</Text>
        <View style={styles.row}>
          <Text style={[styles.t, { fontSize: 6.8, color: c.primary, fontFamily: F.semibold }]}>See all</Text>
          <Glyph name="chev" size={7} color={c.primary} sw={2.4} />
        </View>
      </View>
      {[
        ['Tenancy Agreement', 'PDF · 2 pages · Today'],
        ['Electricity Bill · Nov', 'PDF · 1 page · Yesterday'],
      ].map(([title, sub], i) => (
        <SlideIn key={title} t={enter} delay={550 + i * 120}>
          <View style={[styles.recent, box]}>
            <View style={styles.thumb}>
              <View style={[styles.line, { width: '60%', backgroundColor: '#135c9b' }]} />
              <View style={styles.line} />
              <View style={styles.line} />
              <View style={[styles.line, { width: '70%' }]} />
            </View>
            <View style={{ flex: 1, marginLeft: 7 }}>
              <Text style={[styles.t, { fontSize: 7.2, color: c.ink, fontFamily: F.semibold }]}>{title}</Text>
              <Text style={[styles.t, { fontSize: 5.8, color: c.muted, fontFamily: F.regular }]}>{sub}</Text>
            </View>
            <Text style={[styles.t, { fontSize: 8, color: c.muted, fontFamily: F.bold, letterSpacing: 1 }]}>···</Text>
          </View>
        </SlideIn>
      ))}

      {/* Tab bar */}
      <View style={[styles.tabbar, { backgroundColor: c.s0, borderColor: c.hair }]}>
        <Tab icon="home" label="Home" color={c.primary} bold />
        <Tab icon="folder" label="Files" color={c.muted} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <View style={[styles.diamond, { backgroundColor: c.s0, borderColor: c.hair }]}>
            <LinearGradient colors={['#6cc6f3', '#135c9b']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.diamondFill} />
            <View style={{ transform: [{ rotate: '-45deg' }] }}>
              <Glyph name="scan" size={12} color="#fff" sw={2.2} />
            </View>
          </View>
        </View>
        <Tab icon="grid" label="Tools" color={c.muted} />
        <Tab icon="gear" label="Settings" color={c.muted} />
      </View>
    </View>
  );
}

function Tab({ icon, label, color, bold }: { icon: 'home' | 'folder' | 'grid' | 'gear'; label: string; color: string; bold?: boolean }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Glyph name={icon} size={11} color={color} />
      <Text style={[styles.t, { fontSize: 5, color, fontFamily: bold ? F.bold : F.medium, marginTop: 1 }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  ui: { flex: 1, paddingTop: 30, paddingHorizontal: 10 },
  t: { includeFontPadding: false },
  row: { flexDirection: 'row', alignItems: 'center' },
  logo: { width: 22, height: 22, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  round: { width: 19, height: 19, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  search: { marginVertical: 8, height: 22, borderRadius: 11, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 },
  hero: { height: 72, borderRadius: 14, padding: 10, overflow: 'hidden' },
  shine: { position: 'absolute', top: -30, bottom: -30, width: 70 },
  go: { position: 'absolute', left: 10, bottom: 9, flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 10 },
  tap: { position: 'absolute', left: 10, top: '50%', marginTop: -11, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(19,92,155,0.35)' },
  label: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, marginBottom: 6 },
  tile: { borderRadius: 11, padding: 6, justifyContent: 'space-between' },
  recent: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4, paddingHorizontal: 6, borderRadius: 10, marginBottom: 4 },
  thumb: { width: 17, height: 21, borderRadius: 3, backgroundColor: '#fff', paddingVertical: 3, paddingHorizontal: 2.5, gap: 1.6, borderWidth: 0.5, borderColor: '#d5dee7' },
  line: { height: 1.3, borderRadius: 1, backgroundColor: '#c9d6e3' },
  tabbar: { position: 'absolute', left: 6, right: 6, bottom: 6, height: 34, borderRadius: 14, borderWidth: 1, flexDirection: 'row', alignItems: 'center' },
  // A rounded square turned 45°: a ring in the bar colour around the blue rhombus.
  diamond: { width: 31, height: 31, borderRadius: 9, borderWidth: 1, transform: [{ translateY: -9 }, { rotate: '45deg' }], alignItems: 'center', justifyContent: 'center' },
  diamondFill: { position: 'absolute', left: 3, top: 3, width: 23, height: 23, borderRadius: 7 },
});
