/**
 * A real-looking 3D handset for the welcome pages: a titanium body with thickness, side
 * buttons, a black glass front with a polished rim, a reflection that slides over the screen,
 * and a soft floor shadow. It turns a few degrees and floats while its page is on screen.
 *
 * React Native has no translateZ, so the body is a stack of thin rounded slabs. Each slab gets
 * the same rotation as the front plus the screen-space shift a point that far behind the
 * screen would have, so the edge shows on the correct side as the phone turns.
 *
 * Everything is laid out in a 206 x 420 design box (the screen inside is 190 x 404) and scaled.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { SharedValue, useAnimatedStyle, useDerivedValue } from 'react-native-reanimated';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';

import { useLoop } from './kit';

export const PHONE_W = 206;
export const PHONE_H = 420;
export const SCREEN_W = 190;
export const SCREEN_H = 404;

const SLABS = 12;
const GAP = 1.5; // design px between slabs -> about 18 px of body
const PERSPECTIVE = 1000;
const DEG = Math.PI / 180;

/** Lighter in the middle of the edge, darker toward front and back: a rounded, lit frame. */
const SLAB_COLORS = Array.from({ length: SLABS }, (_, i) => {
  const t = i / (SLABS - 1);
  const light = Math.max(0, 1 - Math.abs(t - 0.4) * 2.2);
  const mix = (a: number, b: number) => Math.round(a + (b - a) * light);
  return `rgb(${mix(28, 168)},${mix(38, 184)},${mix(52, 202)})`;
});

type Pose = { rx: SharedValue<number>; ry: SharedValue<number>; rz: number };

function Slab({ i, pose }: { i: number; pose: Pose }) {
  const d = (i + 1) * GAP;
  const style = useAnimatedStyle(() => {
    const rx = pose.rx.get();
    const ry = pose.ry.get();
    // Where a point d behind the screen lands after rotateY then rotateX.
    const dx = -d * Math.sin(ry * DEG);
    const dy = d * Math.cos(ry * DEG) * Math.sin(rx * DEG);
    return {
      transform: [
        { translateX: dx },
        { translateY: dy },
        { perspective: PERSPECTIVE },
        { rotateX: `${rx}deg` },
        { rotateY: `${ry}deg` },
        { rotateZ: `${pose.rz}deg` },
      ],
    };
  });
  const buttons = i >= 4 && i <= 7;
  return (
    <Animated.View style={[styles.slab, { backgroundColor: SLAB_COLORS[i] }, style]}>
      {buttons ? (
        <>
          <View style={[styles.btn, { right: -2.5, top: 118, height: 58, backgroundColor: SLAB_COLORS[i] }]} />
          <View style={[styles.btn, { left: -2.5, top: 62, height: 20, backgroundColor: SLAB_COLORS[i] }]} />
          <View style={[styles.btn, { left: -2.5, top: 98, height: 40, backgroundColor: SLAB_COLORS[i] }]} />
          <View style={[styles.btn, { left: -2.5, top: 146, height: 40, backgroundColor: SLAB_COLORS[i] }]} />
        </>
      ) : null}
    </Animated.View>
  );
}

type Props = {
  /** Which way it leans: 'r' shows the right edge, 'l' the left. */
  tilt: 'r' | 'l';
  active: boolean;
  /** Design px -> screen px. */
  scale: number;
  isDark: boolean;
  /** The app UI, laid out in 190 x 404. */
  children: ReactNode;
};

export function Phone3D({ tilt, active, scale, isDark, children }: Props) {
  const baseY = tilt === 'r' ? -24 : 24;
  const rz = tilt === 'r' ? 6 : -6;
  const clock = useLoop(8000, active);

  // 0 -> 1 -> 0 over the loop: a slow turn toward the viewer and a small lift.
  const ry = useDerivedValue(() => baseY * (1 - 0.3 * ((1 - Math.cos(clock.get() * 2 * Math.PI)) / 2)));
  const rx = useDerivedValue(() => 10 - 3 * ((1 - Math.cos(clock.get() * 2 * Math.PI)) / 2));
  const pose: Pose = { rx, ry, rz };

  const lift = useAnimatedStyle(() => {
    const s = (1 - Math.cos(clock.get() * 2 * Math.PI)) / 2;
    return { transform: [{ translateY: -12 * s }] };
  });
  const front = useAnimatedStyle(() => ({
    transform: [{ perspective: PERSPECTIVE }, { rotateX: `${rx.get()}deg` }, { rotateY: `${ry.get()}deg` }, { rotateZ: `${rz}deg` }],
  }));
  const glare = useAnimatedStyle(() => {
    const s = (1 - Math.cos(clock.get() * 2 * Math.PI)) / 2;
    return { transform: [{ translateX: (-0.12 + 0.24 * s) * SCREEN_W * 1.8 }] };
  });
  const shadow = useAnimatedStyle(() => {
    const s = (1 - Math.cos(clock.get() * 2 * Math.PI)) / 2;
    return { opacity: 1 - 0.3 * s, transform: [{ scaleX: 1 - 0.16 * s }, { scaleY: 1 - 0.16 * s }] };
  });

  const boxW = PHONE_W * 1.25;
  const boxH = PHONE_H * 1.12;
  const shade = isDark ? '0,0,0' : '14,40,70';

  return (
    <View style={{ width: boxW * scale, height: boxH * scale, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: boxW, height: boxH, transform: [{ scale }], alignItems: 'center', justifyContent: 'center' }}>
        {/* Floor shadow */}
        <Animated.View style={[{ position: 'absolute', bottom: 0, width: 200, height: 40 }, shadow]} pointerEvents="none">
          <Svg width={200} height={40}>
            <Defs>
              <RadialGradient id="phoneShadow" cx="50%" cy="50%" rx="50%" ry="50%">
                <Stop offset="0" stopColor={`rgb(${shade})`} stopOpacity={isDark ? 0.6 : 0.4} />
                <Stop offset="0.55" stopColor={`rgb(${shade})`} stopOpacity={isDark ? 0.25 : 0.16} />
                <Stop offset="1" stopColor={`rgb(${shade})`} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Ellipse cx={100} cy={20} rx={100} ry={20} fill="url(#phoneShadow)" />
          </Svg>
        </Animated.View>

        <Animated.View style={[{ width: PHONE_W, height: PHONE_H, marginTop: -16 }, lift]}>
          {Array.from({ length: SLABS }, (_, k) => SLABS - 1 - k).map((i) => (
            <Slab key={i} i={i} pose={pose} />
          ))}

          <Animated.View style={[styles.face, front]}>
            <LinearGradient colors={['#0b1118', '#05080c', '#121a24']} locations={[0, 0.6, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 36 }]} />
            <View style={styles.rim} pointerEvents="none" />
            <View style={[styles.screen, { backgroundColor: isDark ? '#132029' : '#ffffff' }]}>
              {children}
              <View style={styles.island} />
              <Animated.View pointerEvents="none" style={[styles.glare, glare]}>
                <LinearGradient
                  colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.20)', 'rgba(255,255,255,0.05)', 'rgba(255,255,255,0)']}
                  locations={[0.4, 0.47, 0.52, 0.58]}
                  start={{ x: 0, y: 0.25 }}
                  end={{ x: 1, y: 0.75 }}
                  style={StyleSheet.absoluteFill}
                />
              </Animated.View>
            </View>
          </Animated.View>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  slab: { position: 'absolute', left: 0, top: 0, width: PHONE_W, height: PHONE_H, borderRadius: 36 },
  btn: { position: 'absolute', width: 4, borderRadius: 2 },
  face: { position: 'absolute', left: 0, top: 0, width: PHONE_W, height: PHONE_H, borderRadius: 36, padding: 8 },
  rim: { ...StyleSheet.absoluteFillObject, borderRadius: 36, borderWidth: 1.6, borderColor: '#c9d4df' },
  screen: { width: SCREEN_W, height: SCREEN_H, borderRadius: 29, overflow: 'hidden' },
  island: { position: 'absolute', top: 9, left: SCREEN_W / 2 - 31, width: 62, height: 17, borderRadius: 10, backgroundColor: '#0e1620' },
  glare: { position: 'absolute', left: -SCREEN_W * 0.4, top: -SCREEN_H * 0.4, width: SCREEN_W * 1.8, height: SCREEN_H * 1.8 },
});
