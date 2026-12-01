/**
 * One page from our own camera, for "Add page" (Enhance, Manage pages). Replaces Google's
 * scanner screen so the app keeps its look: live page outline while aiming, then a review
 * with real crop handles, rotate left/right and Retake. "Use" hands the photo and its page
 * corners back to whoever asked (utils/pageCapture.ts).
 */
import { useFocusEffect, useRouter } from 'expo-router';
import { useCameraPermissions } from 'expo-camera';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackground, GlassButton } from '../components/Glass';
import { Icon } from '../components/Icon';
import { PressScale } from '../components/motion';
import { CropFrameEditor, type CropFrameEditorRef } from '../components/scan/CropFrameEditor';
import { DocCamera, type DocCameraHandle, type FlashSetting, type LiveQuad } from '../components/scan/DocCamera';
import { LiveQuadOverlay } from '../components/scan/LiveQuadOverlay';
import { EDITOR_BG, SkyButton } from '../components/SkyButton';
import { getImageSizeFromUri } from '../utils/documentScan';
import type { DocumentCorners } from '../utils/documentFrame';
import { prepareGalleryImage } from '../utils/galleryImport';
import { rotateCorners, rotateJpeg } from '../utils/imageFiles';
import { finishPageCapture } from '../utils/pageCapture';

const FLASH_ORDER: FlashSetting[] = ['off', 'auto', 'on', 'torch'];
const FLASH_LABEL: Record<FlashSetting, string> = { off: 'Off', auto: 'Auto', on: 'On', torch: 'Torch' };

type Photo = { uri: string; corners: DocumentCorners | null };

export default function CapturePageScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const [permission, requestPermission] = useCameraPermissions();

  const camRef = useRef<DocCameraHandle>(null);
  const cropRef = useRef<CropFrameEditorRef>(null);
  const [flash, setFlash] = useState<FlashSetting>('off');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState<null | 'shoot' | 'rotate' | 'use'>(null);
  /** The photo being reviewed; null while aiming. */
  const [photo, setPhoto] = useState<Photo | null>(null);
  /** Page found in the photo (for the Auto / All toggle). */
  const [detected, setDetected] = useState<DocumentCorners | null>(null);
  const [framed, setFramed] = useState<'auto' | 'all'>('auto');
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });

  // Live outline, in screen points (same "cover" mapping as the main scanner).
  const [livePoints, setLivePoints] = useState<{ x: number; y: number }[] | null>(null);
  const lastLive = useRef<LiveQuad | null>(null);
  const misses = useRef(0);
  const onQuad = useCallback(
    (quad: LiveQuad | null) => {
      if (!quad) {
        // One missed frame is normal (motion blur); a run of misses means the page left.
        if (++misses.current < 4) return;
        lastLive.current = null;
        setLivePoints(null);
        return;
      }
      misses.current = 0;
      lastLive.current = quad;
      const s = Math.max(W / quad.frameW, H / quad.frameH);
      const ox = (W - quad.frameW * s) / 2;
      const oy = (H - quad.frameH * s) / 2;
      setLivePoints(quad.points.map((p) => ({ x: p.x * quad.frameW * s + ox, y: p.y * quad.frameH * s + oy })));
    },
    [H, W],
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

  // Leaving by any route (back gesture, Close) answers "no page"; Use answers first.
  useEffect(() => () => finishPageCapture(null), []);

  const close = useCallback(() => {
    finishPageCapture(null);
    router.back();
  }, [router]);

  const retake = useCallback(() => {
    // The camera starts again: the shutter waits for its preview.
    setReady(false);
    setPhoto(null);
    setDetected(null);
    setLivePoints(null);
    lastLive.current = null;
  }, []);

  // Android Back: from the review it goes back to the camera, not out of the screen.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (photo && !busy) {
        retake();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [busy, photo, retake]);

  const shoot = async () => {
    if (busy || !ready) return;
    setBusy('shoot');
    const liveAtShot = lastLive.current;
    try {
      const shot = await camRef.current?.capture();
      if (!shot?.uri) return;
      const page = await prepareGalleryImage(shot.uri).catch(() => ({ uri: shot.uri, corners: null }));
      let corners = page.corners;
      if (!corners && liveAtShot) {
        // The photo gave no page: use the outline seen when the button was pressed. Through
        // the screen, since the live image (preview snapshot or 4:3 frame) and the photo
        // can have different shapes; both fill the screen ("cover").
        const size = await getImageSizeFromUri(page.uri);
        const fs = Math.max(W / liveAtShot.frameW, H / liveAtShot.frameH);
        const ps = Math.max(W / size.width, H / size.height);
        const toPhoto = (p: { x: number; y: number }) => {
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
      setDetected(corners);
      setFramed(corners ? 'auto' : 'all');
      setPhoto({ uri: page.uri, corners });
    } catch (error) {
      Alert.alert('Could not take the photo', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const rotate = async (degrees: 90 | -90) => {
    if (!photo || busy) return;
    setBusy('rotate');
    try {
      // Keep the frame where the user left it through the turn.
      const frame = cropRef.current?.isFullPage() ? null : cropRef.current?.getImageCorners() ?? null;
      const turned = await rotateJpeg(photo.uri, degrees);
      // The photo was turned, so its old width is the new height.
      const turn = (c: DocumentCorners | null) => (c ? rotateCorners(c, turned.height, turned.width, degrees) : null);
      setDetected((d) => turn(d));
      setPhoto({ uri: turned.uri, corners: turn(frame) });
    } catch (error) {
      Alert.alert('Rotate failed', error instanceof Error ? error.message : 'Could not rotate this photo.');
    } finally {
      setBusy(null);
    }
  };

  const toggleFrame = () => {
    if (framed === 'auto') {
      cropRef.current?.setFrame(null);
      setFramed('all');
    } else if (detected) {
      cropRef.current?.setFrame(detected);
      setFramed('auto');
    }
  };

  const use = () => {
    if (!photo || busy) return;
    setBusy('use');
    const corners = cropRef.current?.isFullPage() ? null : cropRef.current?.getImageCorners() ?? null;
    finishPageCapture({ uri: photo.uri, corners });
    router.back();
  };

  // ---------------------------------------------------------------------------
  // Review: crop handles + rotate, like the Crop screen.
  // ---------------------------------------------------------------------------
  if (photo) {
    return (
      <View className="flex-1" style={{ paddingTop: insets.top, backgroundColor: EDITOR_BG }}>
        <View className="h-14 flex-row items-center justify-between px-2">
          <Pressable
            accessibilityLabel="Retake"
            onPress={retake}
            disabled={!!busy}
            hitSlop={8}
            className="h-11 flex-row items-center gap-1.5 rounded-full px-3 active:bg-white/10"
          >
            <Icon name="replay" size={22} dim={false} className="text-white" />
            <Text className="font-inter-semibold text-[14px] text-white">Retake</Text>
          </Pressable>
          <View className="flex-row items-center">
            <Pressable
              onPress={() => cropRef.current?.undo()}
              disabled={!history.canUndo}
              accessibilityLabel="Undo"
              hitSlop={4}
              className={`h-11 w-11 items-center justify-center rounded-full active:bg-white/10 ${history.canUndo ? '' : 'opacity-30'}`}
            >
              <Icon name="undo" size={22} dim={false} className="text-white" />
            </Pressable>
            <Pressable
              onPress={() => cropRef.current?.redo()}
              disabled={!history.canRedo}
              accessibilityLabel="Redo"
              hitSlop={4}
              className={`h-11 w-11 items-center justify-center rounded-full active:bg-white/10 ${history.canRedo ? '' : 'opacity-30'}`}
            >
              <Icon name="redo" size={22} dim={false} className="text-white" />
            </Pressable>
          </View>
        </View>

        {/* Side margin keeps corner handles out of Android's edge-swipe Back zone. */}
        <View className="flex-1 py-4" style={{ paddingHorizontal: 30 }}>
          <CropFrameEditor
            key={photo.uri}
            ref={cropRef}
            imageUri={photo.uri}
            initialImageCorners={photo.corners}
            onHistoryChange={setHistory}
          />
        </View>

        <Text className="pb-3 text-center font-inter text-label-md text-white/50">
          {busy === 'rotate' ? 'Turning photo…' : detected ? 'Drag a corner or side onto the page edge' : 'No page edges found. Drag the corners onto the page'}
        </Text>

        <View
          className="mx-3 flex-row items-center justify-between overflow-hidden rounded-[36px] px-4 py-2.5"
          style={{ marginBottom: Math.max(insets.bottom, 12) + 4 }}
        >
          <GlassBackground radius={36} variant="media" />
          <ToolButton icon="rotate-left" label="Left" onPress={() => void rotate(-90)} disabled={!!busy} />
          <ToolButton icon="rotate-right" label="Right" onPress={() => void rotate(90)} disabled={!!busy} />
          <ToolButton
            icon={framed === 'auto' ? 'fullscreen' : 'crop-free'}
            label={framed === 'auto' ? 'All' : 'Auto'}
            onPress={toggleFrame}
            disabled={!!busy || (framed === 'all' && !detected)}
          />
          <SkyButton label="Use" icon="check" onPress={use} disabled={!!busy} />
        </View>
      </View>
    );
  }

  // ---------------------------------------------------------------------------
  // Camera
  // ---------------------------------------------------------------------------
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

      {allowed ? <LiveQuadOverlay points={busy ? null : livePoints} width={W} height={H} /> : null}

      <View style={[styles.topBar, { top: insets.top + 8 }]}>
        <GlassButton variant="media" size={44} onPress={close} accessibilityLabel="Close">
          <Icon name="close" size={22} dim={false} className="text-[#ffffff]" />
        </GlassButton>
        <View className="flex-1 items-center px-2">
          <View className="max-w-full overflow-hidden rounded-full px-4 py-2">
            <GlassBackground radius={20} variant="media" />
            <Text className="font-inter-semibold text-[13px] text-[#ffffff]" numberOfLines={1}>
              {livePoints ? 'Page found. Tap to take it' : 'Point at the page'}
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
          <PressScale
            onPress={() => void shoot()}
            disabled={!ready || !!busy}
            accessibilityRole="button"
            accessibilityLabel="Take photo"
            scale={0.9}
            style={[styles.shutterRing, (!ready || !!busy) && { opacity: busy ? 1 : 0.4 }]}
          >
            <View style={styles.shutterInner}>{busy === 'shoot' ? <ActivityIndicator color="#1F84CB" /> : null}</View>
          </PressScale>
        </View>
      ) : null}
    </View>
  );
}

function ToolButton({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: 'rotate-left' | 'rotate-right' | 'fullscreen' | 'crop-free';
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label === 'Left' ? 'Rotate left' : label === 'Right' ? 'Rotate right' : label === 'All' ? 'Use the whole photo' : 'Frame the found page'}
      className={`min-w-[64px] items-center gap-1 py-1 active:opacity-60 ${disabled ? 'opacity-35' : ''}`}
    >
      <Icon name={icon} size={24} className="text-white" />
      <Text className="font-inter-medium text-[11px] text-white/80">{label}</Text>
    </Pressable>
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
