/**
 * Welcome page 2: a printed agreement photographed on a wooden desk. The crop frame draws
 * itself around the page, handles pop in, a scan line sweeps down, then the desk fades away
 * and the clean, flat page appears with the filter chips (7 s loop).
 * The photo and the result are illustrations, not output from the app.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Extrapolation, interpolate, SharedValue, useAnimatedProps, useAnimatedStyle } from 'react-native-reanimated';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Line,
  LinearGradient as SvgGradient,
  Path,
  Polygon,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';

import { Glyph } from './glyphs';
import { F, useLoop } from './kit';

const AnimatedPolygon = Animated.createAnimatedComponent(Polygon);
const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedRect = Animated.createAnimatedComponent(Rect);

// Page corners in the 290 x 400 photo.
const P: [number, number][] = [
  [62, 58],
  [244, 72],
  [230, 336],
  [48, 322],
];
const PTS = P.map((p) => p.join(',')).join(' ');
const HANDLES = P.concat(P.map((p, i) => {
  const q = P[(i + 1) % 4];
  return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as [number, number];
}));
const SHADE = `M0 0H290V400H0Z M${P.map((p) => p.join(' ')).join(' L')} Z`;
const GRAIN = Array.from({ length: 26 }, (_, i) => i * 16);

function Handle({ t, x, y, i }: { t: SharedValue<number>; x: number; y: number; i: number }) {
  const big = i < 4;
  const props = useAnimatedProps(() => {
    const d = i * 0.04 / 7;
    const p = interpolate(t.get(), [0.22 + d, 0.28 + d], [0, 1], Extrapolation.CLAMP);
    return { r: (big ? 7 : 4.5) * (0.2 + 0.8 * p), opacity: p };
  });
  return <AnimatedCircle cx={x} cy={y} fill="#fff" stroke="#135c9b" strokeWidth={2} animatedProps={props} />;
}

function Lines({ ys, ws }: { ys: number[]; ws: number[] }) {
  return (
    <>
      {ys.map((y, i) => (
        <Rect key={y} x={16} y={y} width={ws[i]} height={2.6} rx={1} fill="#7d8894" />
      ))}
    </>
  );
}

function Desk({ t }: { t: SharedValue<number> }) {
  const frame = useAnimatedProps(() => ({
    strokeDashoffset: interpolate(t.get(), [0.1, 0.28], [900, 0], Extrapolation.CLAMP),
  }));
  const shade = useAnimatedProps(() => ({ opacity: interpolate(t.get(), [0.18, 0.28], [0, 1], Extrapolation.CLAMP) }));
  const sweep = useAnimatedProps(() => {
    const v = t.get();
    return {
      y: interpolate(v, [0.3, 0.44], [-40, 330], Extrapolation.CLAMP),
      opacity: interpolate(v, [0.3, 0.32, 0.44, 0.46], [0, 1, 1, 0], Extrapolation.CLAMP),
    };
  });

  return (
    <Svg width="100%" height="100%" viewBox="0 0 290 400" preserveAspectRatio="xMidYMid slice">
      <Defs>
        <SvgGradient id="wood" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#8a5a3b" />
          <Stop offset="0.5" stopColor="#6e4329" />
          <Stop offset="1" stopColor="#4f2f1d" />
        </SvgGradient>
        <RadialGradient id="light" cx="35%" cy="30%" r="85%">
          <Stop offset="0" stopColor="#fff" stopOpacity={0.16} />
          <Stop offset="1" stopColor="#000" stopOpacity={0.32} />
        </RadialGradient>
        <SvgGradient id="paper" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#ffffff" />
          <Stop offset="1" stopColor="#e9e6df" />
        </SvgGradient>
        <SvgGradient id="sweep" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#4fb3ec" stopOpacity={0} />
          <Stop offset="0.8" stopColor="#4fb3ec" stopOpacity={0.45} />
          <Stop offset="1" stopColor="#e8f6ff" stopOpacity={0.95} />
        </SvgGradient>
        <ClipPath id="paperClip">
          <Polygon points={PTS} />
        </ClipPath>
      </Defs>

      {/* Desk */}
      <Rect width={290} height={400} fill="url(#wood)" />
      {GRAIN.map((y) => (
        <G key={y}>
          <Path d={`M0 ${y + 8} C60 ${y + 4} 120 ${y + 12} 180 ${y + 7} S260 ${y + 4} 290 ${y + 9}`} fill="none" stroke="#3b2214" strokeOpacity={0.28} strokeWidth={1.2} />
          <Path d={`M0 ${y + 14} C80 ${y + 12} 150 ${y + 16} 290 ${y + 13}`} fill="none" stroke="#c48a5f" strokeOpacity={0.18} strokeWidth={0.8} />
        </G>
      ))}

      {/* Pen */}
      <G transform="rotate(-32 250 40)">
        <Rect x={196} y={30} width={96} height={8} rx={4} fill="#1d2b3a" />
        <Rect x={196} y={30} width={22} height={8} rx={3} fill="#c9a44c" />
        <Path d="M292 30 l10 4 -10 4z" fill="#d8d8d8" />
      </G>

      {/* Mug */}
      <Circle cx={264} cy={374} r={46} fill="#000" opacity={0.12} />
      <Circle cx={262} cy={371} r={43} fill="#000" opacity={0.14} />
      <Circle cx={258} cy={366} r={40} fill="#f1f4f7" />
      <Circle cx={258} cy={366} r={32} fill="#4a2a17" />
      <Circle cx={252} cy={360} r={10} fill="#6b3f22" opacity={0.6} />

      {/* Page shadow and page */}
      <Polygon points={P.map(([x, y]) => `${x + 7},${y + 11}`).join(' ')} fill="#000" opacity={0.18} />
      <Polygon points={P.map(([x, y]) => `${x + 4},${y + 6}`).join(' ')} fill="#000" opacity={0.22} />
      <Polygon points={PTS} fill="url(#paper)" />
      <G clipPath="url(#paperClip)">
        <G transform="matrix(1.0111 0.0778 -0.0538 1.0154 62 58)">
          <SvgText x={90} y={24} textAnchor="middle" fontFamily={F.bold} fontSize={11} fill="#1b2430">
            TENANCY AGREEMENT
          </SvgText>
          <Rect x={40} y={32} width={100} height={2.4} rx={1} fill="#9aa6b3" />
          <Lines ys={[48, 56, 64, 72, 80]} ws={[148, 140, 150, 132, 96]} />
          <SvgText x={16} y={100} fontFamily={F.bold} fontSize={6.5} fill="#1b2430">
            1. Parties
          </SvgText>
          <Lines ys={[108, 116, 124, 132]} ws={[146, 150, 138, 110]} />
          <SvgText x={16} y={152} fontFamily={F.bold} fontSize={6.5} fill="#1b2430">
            2. Rent and term
          </SvgText>
          <Lines ys={[160, 168, 176, 184]} ws={[150, 128, 146, 90]} />
          <Path d="M18 226 c8 -10 14 4 20 -4 s8 -8 14 2 s10 -6 16 0" fill="none" stroke="#1c3f8a" strokeWidth={1.6} strokeLinecap="round" />
          <Line x1={16} y1={232} x2={76} y2={232} stroke="#9aa6b3" strokeWidth={1.4} />
          <Line x1={106} y1={232} x2={166} y2={232} stroke="#9aa6b3" strokeWidth={1.4} />
          <Circle cx={134} cy={214} r={13} fill="none" stroke="#b23a48" strokeWidth={1.4} opacity={0.75} />
        </G>
        <AnimatedRect x={0} width={290} height={40} fill="url(#sweep)" animatedProps={sweep} />
      </G>
      <Rect width={290} height={400} fill="url(#light)" />

      {/* Crop overlay */}
      <AnimatedPath d={SHADE} fill="#07121c" fillOpacity={0.45} fillRule="evenodd" animatedProps={shade} />
      <AnimatedPolygon points={PTS} fill="none" stroke="#4fb3ec" strokeWidth={2.4} strokeLinejoin="round" strokeDasharray={[900, 900]} animatedProps={frame} />
      {HANDLES.map(([x, y], i) => (
        <Handle key={i} t={t} x={x} y={y} i={i} />
      ))}
    </Svg>
  );
}

function L({ w = '100%' }: { w?: `${number}%` }) {
  return <View style={{ height: 2.2, borderRadius: 1, backgroundColor: '#c3cfdb', width: w }} />;
}

export function CropArt({ active }: { active: boolean }) {
  const t = useLoop(7000, active, 0.3);

  const desk = useAnimatedStyle(() => {
    const v = t.get();
    return {
      opacity: interpolate(v, [0, 0.44, 0.52, 0.92, 1], [1, 1, 0, 0, 1], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(v, [0, 0.44, 0.52, 0.92, 1], [1, 1, 1.04, 1.04, 1], Extrapolation.CLAMP) }],
    };
  });
  const result = useAnimatedStyle(() => {
    const v = t.get();
    return {
      opacity: interpolate(v, [0, 0.44, 0.52, 0.92, 1], [0, 0, 1, 1, 0], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(v, [0, 0.44, 0.52, 0.92, 1], [0.94, 0.94, 1, 1, 0.94], Extrapolation.CLAMP) }],
    };
  });
  const first = useAnimatedStyle(() => ({ opacity: interpolate(t.get(), [0, 0.44, 0.5, 0.94, 1], [1, 1, 0, 0, 1], Extrapolation.CLAMP) }));
  const second = useAnimatedStyle(() => ({ opacity: interpolate(t.get(), [0, 0.44, 0.5, 0.94, 1], [0, 0, 1, 1, 0], Extrapolation.CLAMP) }));

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: '#0b1824' }]}>
      {/* Top bar */}
      <View style={styles.bar}>
        <Glyph name="back" size={11} color="#fff" />
        <View style={{ width: 60, height: 12 }}>
          <Animated.Text style={[styles.title, first]}>Crop</Animated.Text>
          <Animated.Text style={[styles.title, second]}>Enhance</Animated.Text>
        </View>
        <View style={styles.done}>
          <LinearGradient colors={['#4fb3ec', '#135c9b']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 9 }]} />
          <Text style={[styles.tx, { fontSize: 7.5, fontFamily: F.semibold, color: '#fff' }]}>Done</Text>
        </View>
      </View>

      {/* Photo -> clean page */}
      <View style={styles.view}>
        <Animated.View style={[StyleSheet.absoluteFill, desk]}>
          <Desk t={t} />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, styles.result, result]}>
          <View style={styles.page} accessibilityLabel="The cleaned, flat scan of the agreement">
            <Text style={[styles.tx, { fontSize: 8.5, fontFamily: F.bold, color: '#16212c', textAlign: 'center' }]}>TENANCY AGREEMENT</Text>
            <Text style={[styles.tx, { fontSize: 5, fontFamily: F.regular, color: '#5a6b7d', textAlign: 'center', marginBottom: 4 }]}>Made on 1 December 2026</Text>
            <L /><L w="86%" /><L /><L w="70%" />
            <Text style={styles.sec}>1. Parties</Text>
            <L /><L /><L w="86%" /><L w="70%" />
            <Text style={styles.sec}>2. Rent and term</Text>
            <L /><L w="86%" /><L /><L w="70%" />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 8 }}>
              <View>
                <Svg width={44} height={14} viewBox="0 0 60 18">
                  <Path d="M2 14 c8 -12 14 4 20 -4 s8 -8 14 2 s10 -6 16 0" fill="none" stroke="#1c3f8a" strokeWidth={1.6} strokeLinecap="round" />
                </Svg>
                <Text style={[styles.tx, { fontSize: 4.6, fontFamily: F.regular, color: '#5a6b7d' }]}>Tenant</Text>
              </View>
              <Text style={[styles.tx, { fontSize: 4.6, fontFamily: F.regular, color: '#5a6b7d' }]}>Page 1 of 2</Text>
            </View>
          </View>
        </Animated.View>
      </View>

      {/* Tools -> filter chips */}
      <View style={styles.tools}>
        <Animated.View style={[styles.toolRow, first]}>
          {([['crop', 'Crop', '#fff'], ['rotate', 'Rotate', '#b8cadb'], ['filter', 'Filters', '#b8cadb'], ['sign', 'Sign', '#b8cadb']] as const).map(([icon, label, color]) => (
            <View key={label} style={{ alignItems: 'center', gap: 3 }}>
              <Glyph name={icon} size={13} color={color} />
              <Text style={[styles.tx, { fontSize: 6, fontFamily: F.medium, color: '#b8cadb' }]}>{label}</Text>
            </View>
          ))}
        </Animated.View>
        <Animated.View style={[styles.toolRow, { gap: 5 }, second]}>
          {['Original', 'Enhance', 'No shadow', 'B&W'].map((chip) => {
            const on = chip === 'Enhance';
            return (
              <View key={chip} style={[styles.chip, on && { backgroundColor: '#fff' }]}>
                <Text style={[styles.tx, { fontSize: 6.6, fontFamily: on ? F.bold : F.medium, color: on ? '#135c9b' : '#cfe0ee' }]}>{chip}</Text>
              </View>
            );
          })}
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tx: { includeFontPadding: false },
  bar: { position: 'absolute', left: 0, right: 0, top: 0, height: 52, paddingTop: 30, paddingHorizontal: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', zIndex: 3 },
  title: { position: 'absolute', left: 0, right: 0, textAlign: 'center', fontSize: 9, fontFamily: F.semibold, color: '#fff', includeFontPadding: false },
  done: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 9, overflow: 'hidden' },
  view: { position: 'absolute', left: 0, right: 0, top: 52, bottom: 58, overflow: 'hidden' },
  result: { backgroundColor: '#13232f', alignItems: 'center', justifyContent: 'center' },
  page: { width: 150, height: 212, backgroundColor: '#fff', borderRadius: 3, paddingVertical: 13, paddingHorizontal: 12, gap: 4 },
  sec: { fontSize: 5.4, fontFamily: F.bold, color: '#135c9b', marginTop: 4, includeFontPadding: false },
  tools: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 58, alignItems: 'center', justifyContent: 'center' },
  toolRow: { position: 'absolute', flexDirection: 'row', gap: 14, alignItems: 'center' },
  chip: { paddingHorizontal: 7, paddingVertical: 4, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.08)' },
});
