/**
 * One page from our own camera, for "Add page" (Enhance, Manage pages): live page outline,
 * Auto capture (the photo is taken by itself once the page holds still) or Manual, flash.
 * The photo and its found edges go back to the screen that asked (utils/pageCapture.ts),
 * which opens Crop on just the found page.
 */
import { useFocusEffect, useRouter } from 'expo-router';
import { useCameraPermissions } from 'expo-camera';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackground, GlassButton } from '../components/Glass';
import { Icon } from '../components/Icon';
import { PressScale } from '../components/motion';
import { DocCamera, type DocCameraHandle, type FlashSetting, type LiveQuad } from '../components/scan/DocCamera';
import { LiveQuadOverlay } from '../components/scan/LiveQuadOverlay';
import { SkyButton } from '../components/SkyButton';
import { getImageSizeFromUri } from '../utils/documentScan';
import type { DocumentCorners } from '../utils/documentFrame';
import { prepareGalleryImage } from '../utils/galleryImport';
import { finishPageCapture } from '../utils/pageCapture';

const FLASH_ORDER: FlashSetting[] = ['off', 'auto', 'on', 'torch'];
const FLASH_LABEL: Record<FlashSetting, string> = { off: 'Off', auto: 'Auto', on: 'On', torch: 'Torch' };
/** How long the found page must hold still before Auto capture takes it. */
const AUTO_HOLD_MS = 900;

type Pt = { x: number; y: number };

export default function CapturePageScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const [permission, requestPermission] = useCameraPermissions();

  const camRef = useRef<DocCameraHandle>(null);
  const [flash, setFlash] = useState<FlashSetting>('off');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [autoCapture, setAutoCapture] = useState(true);
  const progress = useSharedValue(0);

  // Live outline, in screen points (same "cover" mapping as the main scanner).
  const [livePoints, setLivePoints] = useState<Pt[] | null>(null);
  const lastLive = useRef<LiveQuad | null>(null);
  const misses = useRef(0);
  const prevPoints = useRef<Pt[] | null>(null);
  const stableSince = useRef(0);
  const shootRef = useRef<() => Promise<void>>(async () => {});

  const onQuad = useCallback(
    (quad: LiveQuad | null) => {
      if (!quad) {
        // One missed frame is normal (motion blur); a run of misses means the page left.
        if (++misses.current < 4) return;
        lastLive.current = null;
        prevPoints.current = null;
        setLivePoints(null);
        progress.set(withTiming(0, { duration: 160 }));
        return;
      }
      misses.current = 0;
      lastLive.current = quad;
      const s = Math.max(W / quad.frameW, H / quad.frameH);
      const ox = (W - quad.frameW * s) / 2;
      const oy = (H - quad.frameH * s) / 2;
      const pts = quad.points.map((p) => ({ x: p.x * quad.frameW * s + ox, y: p.y * quad.frameH * s + oy }));
      setLivePoints(pts);
      if (!autoCapture) return;
      const now = Date.now();
      const prev = prevPoints.current;
      const moved = prev ? Math.max(...pts.map((p, i) => Math.hypot(p.x - prev[i].x, p.y - prev[i].y))) : Infinity;
      if (moved > W * 0.025 || quad.score < 0.45) stableSince.current = now;
      prevPoints.current = pts;
      const held = (now - stableSince.current) / AUTO_HOLD_MS;
      progress.set(withTiming(Math.min(1, held), { duration: 120 }));
      if (held >= 1) void shootRef.current();
    },
    [H, W, autoCapture, progress],
  );

  // Camera only while this screen is in front and the app is active.
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => setAppActive(st === 'active'));
    return () => sub.remove();
  }, []);

  // Leaving by any route (back gesture, Close) answers "no page"; a photo answers first.
  useEffect(() => () => finishPageCapture(null), []);

  const close = () => {
    finishPageCapture(null);
    router.back();
  };

  const shoot = async () => {
    if (busy || !ready) return;
    setBusy(true);
    progress.set(0);
    const liveAtShot = lastLive.current;
    try {
      const shot = await camRef.current?.capture();
      if (!shot?.uri) return;
      const page = await prepareGalleryImage(shot.uri).catch(() => ({ uri: shot.uri, corners: null }));
      let corners: DocumentCorners | null = page.corners;
      if (!corners && liveAtShot) {
        // The photo gave no page: use the outline seen at the shutter. Through the screen,
        // since the live image and the photo can differ in shape; both fill it ("cover").
        const size = await getImageSizeFromUri(page.uri);
        const fs = Math.max(W / liveAtShot.frameW, H / liveAtShot.frameH);
        const ps = Math.max(W / size.width, H / size.height);
        const toPhoto = (p: Pt) => {
          const sx = p.x * liveAtShot.frameW * fs + (W - liveAtShot.frameW * fs) / 2;
          const sy = p.y * liveAtShot.frameH * fs + (H - liveAtShot.frameH * fs) / 2;
          return {
            x: Math.min(size.width, Math.max(0, (sx - (W - size.width * ps) / 2) / ps)),
            y: Math.min(size.height, Math.max(0, (sy - (H - size.height * ps) / 2) / ps)),
          };
        };
        const [tl, tr, br, bl] = liveAtShot.points.map(toPhoto);
        corners = { topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl };
      }
      finishPageCapture({ uri: page.uri, corners });
      router.back();
    } catch (error) {
      Alert.alert('Could not take the photo', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };
  shootRef.current = shoot;

  const allowed = !!permission?.granted;
  return (
    <View className="flex-1 bg-black">
      {allowed ? (
        <DocCamera
          ref={camRef}
          active={focused && appActive}
          facing="back"
          flash={flash}
          detect={!busy}
          onQuad={onQuad}
          onReady={() => setReady(true)}
        />
      ) : (
        <View className="flex-1 items-center justify-center px-10">
          <Text className="mb-5 text-center font-inter text-body-lg text-white/80">
            Allow camera access to photograph the page.
          </Text>
          <SkyButton label="Allow camera" icon="photo-camera" onPress={() => void requestPermission()} />
        </View>
      )}

      {allowed ? <LiveQuadOverlay points={busy ? null : livePoints} progress={progress} width={W} height={H} /> : null}

      <View style={[styles.topBar, { top: insets.top + 8 }]}>
        <GlassButton variant="media" size={44} onPress={close} accessibilityLabel="Close">
          <Icon name="close" size={22} dim={false} className="text-[#ffffff]" />
        </GlassButton>
        <View className="flex-1 items-center px-2">
          <View className="max-w-full overflow-hidden rounded-full px-4 py-2">
            <GlassBackground radius={20} variant="media" />
            <Text className="font-inter-semibold text-[13px] text-[#ffffff]" numberOfLines={1}>
              {!livePoints ? 'Point at the page' : autoCapture ? 'Hold still…' : 'Page found. Tap to take it'}
            </Text>
          </View>
        </View>
        {allowed ? (
          <Pressable
            onPress={() => setFlash((f) => FLASH_ORDER[(FLASH_ORDER.indexOf(f) + 1) % FLASH_ORDER.length])}
            accessibilityRole="button"
            accessibilityLabel={`Flash: ${FLASH_LABEL[flash]}. Tap to change.`}
            className="h-11 flex-row items-center gap-1 overflow-hidden rounded-full px-3 active:opacity-70"
          >
            <GlassBackground radius={22} variant="media" />
            <Icon
              name={flash === 'off' ? 'flash-off' : flash === 'torch' ? 'flashlight-on' : 'flash-on'}
              size={20}
              dim={false}
              className="text-[#ffffff]"
            />
            <Text className="font-inter-semibold text-[12px]" style={{ color: flash === 'off' ? 'rgba(255,255,255,0.75)' : '#FFD60A' }}>
              {FLASH_LABEL[flash]}
            </Text>
          </Pressable>
        ) : (
          <View style={{ width: 44 }} />
        )}
      </View>

      {allowed ? (
        <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 14) + 18 }]}>
          <Pressable
            onPress={() => {
              setAutoCapture((a) => !a);
              progress.set(0);
            }}
            accessibilityRole="switch"
            accessibilityState={{ checked: autoCapture }}
            accessibilityLabel="Auto capture"
            className="mb-5 h-[42px] flex-row items-center gap-1.5 rounded-full px-3.5 active:opacity-80"
            style={{ backgroundColor: autoCapture ? '#FFFFFF' : 'rgba(255,255,255,0.14)' }}
          >
            <Icon name={autoCapture ? 'auto-awesome' : 'touch-app'} size={15} dim={false} color={autoCapture ? '#1F84CB' : '#FFFFFF'} />
            <Text className="font-inter-semibold text-[13px]" style={{ color: autoCapture ? '#10233A' : 'rgba(255,255,255,0.9)' }}>
              {autoCapture ? 'Auto capture' : 'Manual'}
            </Text>
          </Pressable>
          <PressScale
            onPress={() => void shoot()}
            disabled={!ready || busy}
            accessibilityRole="button"
            accessibilityLabel="Take photo"
            scale={0.9}
            style={[styles.shutterRing, !ready && !busy && { opacity: 0.4 }]}
          >
            <View style={styles.shutterInner}>{busy ? <ActivityIndicator color="#1F84CB" /> : null}</View>
          </PressScale>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  shutterRing: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 4,
    borderColor: '#62C0F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
