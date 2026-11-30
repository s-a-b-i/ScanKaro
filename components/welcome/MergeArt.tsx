/**
 * Welcome page 3: four different files (a scanned agreement, a Word letter, a receipt photo
 * and an ID card) are picked in order, then fly together into one PDF; the button turns into
 * "Saved to Files" (8 s loop). Laid out in the 190 x 404 phone screen.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Extrapolation, interpolate, SharedValue, useAnimatedStyle } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { Glyph } from './glyphs';
import { F, pop, useLoop, WelcomeColors } from './kit';

const CARD_W = 80;
const CARD_H = 103;

type FileCard = { name: string; type: string; color: string; meta: string; x: number; y: number; r: number; preview: () => ReactNode };

function Lines({ ws, h = 2, color = '#cbd6e1', gap = 2.2 }: { ws: number[]; h?: number; color?: string; gap?: number }) {
  return (
    <View style={{ gap }}>
      {ws.map((w, i) => (
        <View key={i} style={{ height: h, width: `${w}%`, borderRadius: 1, backgroundColor: color }} />
      ))}
    </View>
  );
}

const FILES: FileCard[] = [
  {
    name: 'Tenancy Agreement',
    type: 'PDF',
    color: '#d0453b',
    meta: '2 pages',
    x: 0,
    y: 0,
    r: -10,
    preview: () => (
      <View style={[styles.pv, { paddingTop: 7 }]}>
        <View style={{ height: 2.6, width: '70%', alignSelf: 'center', backgroundColor: '#16212c', borderRadius: 1, marginBottom: 3 }} />
        <Lines ws={[100, 92, 100, 64, 96, 80]} />
        <Svg width={22} height={9} viewBox="0 0 60 18" style={{ marginTop: 3 }}>
          <Path d="M2 14 c8 -12 14 4 20 -4 s8 -8 14 2 s10 -6 16 0" fill="none" stroke="#1c3f8a" strokeWidth={2.4} strokeLinecap="round" />
        </Svg>
      </View>
    ),
  },
  {
    name: 'Offer Letter.docx',
    type: 'DOC',
    color: '#2f5bd3',
    meta: '3 pages',
    x: 86,
    y: 0,
    r: 8,
    preview: () => (
      <View style={[styles.pv, { paddingTop: 0 }]}>
        <LinearGradient colors={['#2f5bd3', '#5b84ea']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ height: 9, marginHorizontal: -8, marginBottom: 5 }} />
        <Lines ws={[56, 100, 96, 100, 88, 100, 60]} />
      </View>
    ),
  },
  {
    name: 'Receipt photo.jpg',
    type: 'JPG',
    color: '#1f8a5b',
    meta: '1 photo',
    x: 0,
    y: 109,
    r: 6,
    preview: () => (
      <View style={[styles.pv, { padding: 0, alignItems: 'center', justifyContent: 'center' }]}>
        <LinearGradient colors={['#c89f78', '#8a5a3b']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={styles.receipt}>
          <View style={{ height: 2, width: '60%', alignSelf: 'center', backgroundColor: '#7d8894', borderRadius: 1, marginBottom: 2.4 }} />
          <Lines ws={[100, 80, 100, 70]} gap={2.4} />
          <View style={{ height: 3, backgroundColor: '#16212c', marginTop: 3, borderRadius: 1 }} />
        </View>
      </View>
    ),
  },
  {
    name: 'CNIC front & back',
    type: 'SCAN',
    color: '#135c9b',
    meta: '1 page',
    x: 86,
    y: 109,
    r: -6,
    preview: () => (
      <View style={[styles.pv, { backgroundColor: '#eef3f8', paddingHorizontal: 7, paddingVertical: 6, gap: 4 }]}>
        {[0, 1].map((k) => (
          <View key={k} style={styles.idCard}>
            {k === 0 ? <LinearGradient colors={['#9fc3e6', '#5d8fc2']} style={{ width: 12, borderRadius: 2 }} /> : null}
            <View style={{ flex: 1, justifyContent: 'center', marginLeft: k === 0 ? 4 : 0 }}>
              <Lines ws={[60, 100, 80]} color="#cbd6e1" />
            </View>
          </View>
        ))}
      </View>
    ),
  },
];

// The middle of the 166 x 212 area, where the cards meet.
const MID_X = 83 - CARD_W / 2;
const MID_Y = 106 - CARD_H / 2;

function Card({ f, k, t, c }: { f: FileCard; k: number; t: SharedValue<number>; c: WelcomeColors }) {
  const dx = MID_X - f.x;
  const dy = MID_Y - f.y;
  const move = useAnimatedStyle(() => {
    const v = t.get();
    const enter = interpolate(v, [0, 0.06], [0, 1], Extrapolation.CLAMP);
    const raw = interpolate(v, [0.4, 0.54], [0, 1], Extrapolation.CLAMP);
    const go = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
    const shrink = interpolate(v, [0.54, 0.6], [0, 1], Extrapolation.CLAMP);
    return {
      opacity: v < 0.54 ? enter : 1 - shrink,
      transform: [
        { translateX: dx * go },
        { translateY: dy * go + 8 * (1 - enter) },
        { rotate: `${f.r * go}deg` },
        { scale: (0.96 + 0.04 * enter) * (1 - 0.3 * go - 0.1 * shrink) },
      ],
    };
  });
  const badge = useAnimatedStyle(() => {
    const start = 0.1 + k * 0.06;
    const p = interpolate(t.get(), [start, start + 0.05], [0, 1], Extrapolation.CLAMP);
    return { transform: [{ scale: pop(p) }] };
  });

  return (
    <Animated.View style={[styles.card, { left: f.x, top: f.y, backgroundColor: c.s1, borderColor: c.hair }, move]}>
      {f.preview()}
      <View style={styles.sel}>
        <Animated.View style={[styles.selOn, badge]}>
          <LinearGradient colors={['#4fb3ec', '#135c9b']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 7 }]} />
          <Text style={[styles.tx, { fontSize: 6.5, fontFamily: F.heavy, color: '#fff' }]}>{k + 1}</Text>
        </Animated.View>
      </View>
      <Text numberOfLines={1} style={[styles.tx, { fontSize: 6.4, fontFamily: F.bold, color: c.ink, marginTop: 5 }]}>{f.name}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
        <View style={[styles.type, { backgroundColor: f.color }]}>
          <Text style={[styles.tx, { fontSize: 4.6, fontFamily: F.heavy, color: '#fff', letterSpacing: 0.2 }]}>{f.type}</Text>
        </View>
        <Text style={[styles.tx, { fontSize: 5.4, fontFamily: F.regular, color: c.muted, marginLeft: 3 }]}>{f.meta}</Text>
      </View>
    </Animated.View>
  );
}

export function MergeArt({ c, active }: { c: WelcomeColors; active: boolean }) {
  const t = useLoop(8000, active, 0.34);

  const result = useAnimatedStyle(() => {
    const v = t.get();
    const p = interpolate(v, [0.54, 0.66], [0, 1], Extrapolation.CLAMP);
    const out = interpolate(v, [0.92, 0.97], [0, 1], Extrapolation.CLAMP);
    return { opacity: Math.min(1, p * 1.6) * (1 - out), transform: [{ scale: (0.6 + 0.4 * pop(p)) * (1 - 0.04 * out) }] };
  });
  const ok = useAnimatedStyle(() => {
    const v = t.get();
    const p = interpolate(v, [0.62, 0.69], [0, 1], Extrapolation.CLAMP);
    const out = interpolate(v, [0.94, 0.98], [0, 1], Extrapolation.CLAMP);
    return { transform: [{ scale: pop(p) * (1 - out) }] };
  });
  const press = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(t.get(), [0.35, 0.375, 0.41], [1, 0.94, 1], Extrapolation.CLAMP) }],
  }));
  const ripple = useAnimatedStyle(() => {
    const v = t.get();
    return {
      opacity: interpolate(v, [0.35, 0.37, 0.44], [0, 0.9, 0], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(v, [0.35, 0.44], [0.2, 2.2], Extrapolation.CLAMP) }],
    };
  });
  const label1 = useAnimatedStyle(() => {
    const v = t.get();
    const p = interpolate(v, [0, 0.5, 0.54, 0.94, 1], [1, 1, 0, 0, 1], Extrapolation.CLAMP);
    return { opacity: p, transform: [{ translateY: -6 * (1 - p) }] };
  });
  const label2 = useAnimatedStyle(() => {
    const v = t.get();
    const p = interpolate(v, [0, 0.52, 0.58, 0.92, 0.97], [0, 0, 1, 1, 0], Extrapolation.CLAMP);
    return { opacity: p, transform: [{ translateY: 6 * (1 - p) }] };
  });

  return (
    <View style={styles.ui}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Glyph name="back" size={11} color={c.ink} />
        <Text style={[styles.tx, { fontSize: 9.5, fontFamily: F.bold, color: c.ink, marginLeft: 6, letterSpacing: -0.2 }]}>Merge files</Text>
        <View style={[styles.count, { backgroundColor: c.s2 }]}>
          <Text style={[styles.tx, { fontSize: 6.2, fontFamily: F.bold, color: c.primary }]}>4 selected</Text>
        </View>
      </View>
      <Text style={[styles.tx, { fontSize: 6.4, fontFamily: F.regular, color: c.muted, marginTop: 4, marginBottom: 9 }]}>Tap files in the order you want them.</Text>

      <View style={{ height: 212 }}>
        {FILES.map((f, k) => (
          <Card key={f.name} f={f} k={k} t={t} c={c} />
        ))}

        {/* The combined PDF */}
        <Animated.View style={[styles.result, result]} accessibilityLabel="One combined PDF of seven pages">
          <View style={{ width: 96, height: 130 }}>
            <View style={[styles.pg, { backgroundColor: '#eef3f8', transform: [{ translateX: -6 }, { translateY: 4 }, { rotate: '-8deg' }] }]} />
            <View style={[styles.pg, { backgroundColor: '#f6f9fc', transform: [{ translateX: 5 }, { translateY: 2 }, { rotate: '5deg' }] }]} />
            <View style={[styles.pg, { paddingVertical: 10, paddingHorizontal: 9 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                <View style={[styles.type, { backgroundColor: '#d0453b' }]}>
                  <Text style={[styles.tx, { fontSize: 4.6, fontFamily: F.heavy, color: '#fff' }]}>PDF</Text>
                </View>
                <Text style={[styles.tx, { fontSize: 6.6, fontFamily: F.heavy, color: '#16212c', marginLeft: 4 }]}>Merged document</Text>
              </View>
              <Lines ws={[100, 90, 100, 70, 96, 84]} h={2.2} gap={3} />
              <View style={{ flexDirection: 'row', gap: 3, marginTop: 8 }}>
                <View style={[styles.thumb, { backgroundColor: '#fff', gap: 2, paddingTop: 3, paddingHorizontal: 2 }]}>
                  <Lines ws={[100, 100, 100, 70]} h={1} gap={2} color="#d5dee7" />
                </View>
                <View style={[styles.thumb, { backgroundColor: '#fff' }]}>
                  <View style={{ height: 4, backgroundColor: '#5b84ea' }} />
                </View>
                <View style={[styles.thumb, { overflow: 'hidden' }]}>
                  <LinearGradient colors={['#c89f78', '#8a5a3b']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                </View>
                <View style={[styles.thumb, { backgroundColor: '#fff', justifyContent: 'center' }]}>
                  <View style={{ height: 3, backgroundColor: '#eef3f8' }} />
                </View>
              </View>
            </View>
            <Animated.View style={[styles.ok, { borderColor: c.s0 }, ok]}>
              <Glyph name="check" size={11} color="#fff" sw={3} />
            </Animated.View>
          </View>
          <Text style={[styles.tx, { fontSize: 7.4, fontFamily: F.bold, color: c.ink, marginTop: 12 }]}>Merged document.pdf</Text>
          <Text style={[styles.tx, { fontSize: 5.8, fontFamily: F.regular, color: c.muted, marginTop: 1 }]}>7 pages · 2.4 MB</Text>
        </Animated.View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 12 }}>
        <Text style={[styles.tx, { fontSize: 6.4, fontFamily: F.regular, color: c.muted }]}>Save as</Text>
        {['PDF', 'Word', 'Images'].map((o) => {
          const on = o === 'PDF';
          return (
            <View key={o} style={[styles.opt, { backgroundColor: on ? c.primary : c.s2 }]}>
              <Text style={[styles.tx, { fontSize: 6.4, fontFamily: F.semibold, color: on ? c.s0 : c.muted }]}>{o}</Text>
            </View>
          );
        })}
      </View>

      <Animated.View style={[styles.cta, press]}>
        <LinearGradient colors={['#4fb3ec', '#135c9b']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <Animated.View style={[styles.ctaLabel, label1]}>
          <Glyph name="merge" size={10} color="#fff" sw={2.2} />
          <Text style={[styles.tx, styles.ctaText]}>Merge 4 files into PDF</Text>
        </Animated.View>
        <Animated.View style={[styles.ctaLabel, label2]}>
          <Glyph name="check" size={10} color="#fff" sw={2.8} />
          <Text style={[styles.tx, styles.ctaText]}>Saved to Files</Text>
        </Animated.View>
        <Animated.View style={[styles.ripple, ripple]} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  ui: { flex: 1, paddingTop: 30, paddingHorizontal: 12 },
  tx: { includeFontPadding: false },
  count: { marginLeft: 'auto', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 8 },
  card: { position: 'absolute', width: CARD_W, height: CARD_H, borderRadius: 11, borderWidth: 1, padding: 5 },
  pv: { height: 62, borderRadius: 7, overflow: 'hidden', backgroundColor: '#fff', paddingHorizontal: 8, paddingVertical: 7, borderWidth: 0.5, borderColor: 'rgba(14,40,70,0.1)' },
  receipt: { width: 34, height: 52, marginTop: 5, backgroundColor: '#fbfaf6', borderRadius: 2, transform: [{ rotate: '-7deg' }], paddingVertical: 5, paddingHorizontal: 4 },
  idCard: { height: 22, borderRadius: 3, backgroundColor: '#fff', flexDirection: 'row', padding: 3, borderWidth: 0.5, borderColor: '#d5dee7' },
  sel: { position: 'absolute', right: 8, top: 8, width: 13, height: 13, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.92)', borderWidth: 1.2, borderColor: '#b9c8d6' },
  selOn: { position: 'absolute', left: -1.2, top: -1.2, width: 13, height: 13, borderRadius: 7, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  type: { paddingHorizontal: 3, paddingVertical: 1, borderRadius: 3 },
  result: { position: 'absolute', left: 83 - 56, top: 106 - 88, width: 112, alignItems: 'center' },
  pg: { position: 'absolute', left: 0, top: 0, width: 96, height: 130, borderRadius: 6, backgroundColor: '#fff', borderWidth: 0.5, borderColor: 'rgba(14,40,70,0.12)' },
  thumb: { flex: 1, height: 22, borderRadius: 2, borderWidth: 0.5, borderColor: '#dbe5ee', backgroundColor: '#eef4f9' },
  ok: { position: 'absolute', right: -6, top: -6, width: 20, height: 20, borderRadius: 10, backgroundColor: '#1f8a5b', alignItems: 'center', justifyContent: 'center', borderWidth: 2.5 },
  opt: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8 },
  cta: { position: 'absolute', left: 12, right: 12, bottom: 14, height: 28, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  ctaLabel: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 4 },
  ctaText: { fontSize: 7.6, fontFamily: F.bold, color: '#fff' },
  ripple: { position: 'absolute', width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.4)' },
});
