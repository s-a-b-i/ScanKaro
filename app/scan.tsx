import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarcodeScanningResult, CameraView, scanFromURLAsync, useCameraPermissions } from 'expo-camera';
import { LinearGradient } from 'expo-linear-gradient';
import { ActivityIndicator, Alert, AppState, Image, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Polygon } from 'react-native-svg';

import { Icon } from '../components/Icon';
import { GlassBackground, GlassButton } from '../components/Glass';
import { Appear, EASE_OUT, PressScale } from '../components/motion';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { DocCamera, type DocCameraHandle, type LiveQuad } from '../components/scan/DocCamera';
import { LiveQuadOverlay } from '../components/scan/LiveQuadOverlay';
import { BARCODE_TYPES, QrResultSheet } from '../components/scan/QrResultSheet';
import { useScan } from '../context/ScanProvider';
import { cropDocumentFromUri, getImageSizeFromUri } from '../utils/documentScan';
import { importFromGallery, prepareGalleryImage, type PreparedImport } from '../utils/galleryImport';
import { composeIdCard } from '../utils/idCard';
import { splitSpread } from '../utils/imageFiles';
import { pickImages, pickScanImage } from '../utils/scanPicker';
import { ID_PHOTO_SIZES } from '../utils/idPhoto';
import { addQrHistory, formatName } from '../utils/qr';
import { parseCode, type Parsed } from '../utils/qrParse';
import { formatStamp, stampImage } from '../utils/timestamp';
import { goBackOr } from '../utils/navigation';


const SCAN_MODES = ['auto', 'single', 'batch', 'id', 'passport', 'card', 'qr', 'receipt', 'book', 'whiteboard', 'slides', 'timestamp', 'idphoto'] as const;
type ScanMode = (typeof SCAN_MODES)[number];

export default function ScanScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { folderId: folderParam, mode: modeParam, size: sizeParam } = useLocalSearchParams<{ folderId?: string; mode?: string; size?: string }>();
  const { pageCount, pages, setFolderId, addPage, discard } = useScan();

  const [mode, setMode] = useState<ScanMode>(() =>
    // "auto" (older links) is now Batch with Auto capture on.
    modeParam === 'auto'
      ? 'batch'
      : modeParam && (SCAN_MODES as readonly string[]).includes(modeParam)
        ? (modeParam as ScanMode)
        : 'single',
  );
  /** Keeps shooting: each page is cropped to its found edges and counted; Done opens Enhance. */
  const batchMode = mode === 'batch';
  /**
   * Auto capture (like Google's scanner): once the found page holds still, the photo is
   * taken by itself. On by default; the Auto capture / Manual switch turns it off.
   */
  const [autoCapture, setAutoCapture] = useState(true);
  const autoOn = autoCapture && AUTO_CAPTURE_MODES.includes(mode);
  const [importing, setImporting] = useState(false);
  const [busyMessage, setBusyMessage] = useState('Finding page edges…');

  useEffect(() => {
    if (folderParam) {
      setFolderId(folderParam);
    }
  }, [folderParam, setFolderId]);

  /** Puts front and back on one page, then opens Enhance (No Shadow keeps card photos natural). */
  const finishIdCard = async (cardUris: string[]) => {
    if (cardUris.length < 2) {
      // Only one side captured: keep it, and let the user add the back or go on without it.
      const front = cardUris[0];
      Alert.alert('Only one side captured', 'Scan the back of the card too, or use just this side.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Use front only',
          onPress: () => {
            addPage(front);
            router.push({ pathname: '/enhance', params: { filter: 'noShadow' } });
          },
        },
        {
          text: 'Scan the back',
          // Stay on the camera: the next photo is the back.
          onPress: () => setIdFront(front),
        },
      ]);
      return;
    }
    setBusyMessage('Putting both sides on one page…');
    setImporting(true);
    try {
      const page = await composeIdCard(cardUris[0], cardUris[1]);
      addPage(page);
      router.push({ pathname: '/enhance', params: { filter: 'noShadow' } });
    } catch (error) {
      Alert.alert('Could not combine the sides', error instanceof Error ? error.message : 'Please scan the card again.');
    } finally {
      setImporting(false);
      setBusyMessage('Finding page edges…');
    }
  };

  /** Whiteboard and Slides open Enhance with their filter; Timestamp stamps the date and time on each page. */
  const finishSpecial = async (uris: string[]) => {
    if (mode === 'timestamp') {
      setBusyMessage('Adding date and time…');
      setImporting(true);
      try {
        const label = formatStamp();
        for (const uri of uris) addPage((await stampImage(uri, label)).uri);
      } catch (error) {
        Alert.alert('Could not add the timestamp', error instanceof Error ? error.message : 'Please try again.');
        return;
      } finally {
        setImporting(false);
        setBusyMessage('Finding page edges…');
      }
      router.push('/enhance');
      return;
    }
    uris.forEach((uri) => addPage(uri));
    router.push({ pathname: '/enhance', params: { filter: mode } });
  };

  /** Each two-page spread becomes two pages (left, then right). */
  const finishBook = async (spreads: string[]) => {
    setBusyMessage('Splitting pages…');
    setImporting(true);
    try {
      for (const spread of spreads) {
        const [left, right] = await splitSpread(spread);
        addPage(left.uri);
        addPage(right.uri);
      }
      router.push('/enhance');
    } catch (error) {
      Alert.alert('Could not split pages', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setImporting(false);
      setBusyMessage('Finding page edges…');
    }
  };

  const handleClose = () => {
    if (pageCount > 0) {
      Alert.alert('Discard scan?', 'Your captured pages will be lost.', [
        { text: 'Keep Scanning', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            discard();
            goBackOr(router, '/(tabs)');
          },
        },
      ]);
      return;
    }
    goBackOr(router, '/(tabs)');
  };

  /** Sends one prepared photo (from the camera or the gallery) through the selected mode. */
  const handlePage = async (page: PreparedImport, source: 'camera' | 'gallery') => {
    if (mode === 'card' || mode === 'book' || mode === 'whiteboard' || mode === 'slides' || mode === 'timestamp') {
      // Crop to the detected edges straight away, then continue like a scanner scan.
      const uri = page.corners ? await cropDocumentFromUri(page.uri, page.corners) : page.uri;
      setImporting(false);
      if (mode === 'card') router.push({ pathname: '/card', params: { uri } });
      else if (mode === 'book') await finishBook([uri]);
      else await finishSpecial([uri]);
      return;
    }

    if (batchMode) {
      // No crop screen while shooting: crop to the found page now. The original photo and
      // corners stay with the page, so Crop (from Enhance) starts from the found outline.
      if (page.corners) {
        const uri = await cropDocumentFromUri(page.uri, page.corners);
        addPage(uri, null, { uri: page.uri, corners: page.corners });
      } else {
        addPage(page.uri);
      }
      // From the camera, keep shooting (Done opens Enhance); a gallery photo goes on at once.
      if (source === 'gallery') router.push('/enhance');
      return;
    }

    // Crop opens zoomed onto the found page, with the frame on it; Next crops and straightens.
    addPage(page.uri, page.corners);
    // Receipts keep their Gray filter after the crop step.
    router.push(mode === 'receipt' ? { pathname: '/crop', params: { filter: 'gray' } } : '/crop');
  };

  const handleImportFromGallery = async () => {
    if (importing) return;
    if (mode === 'id') {
      // Pick the front, then the back.
      const photos = await pickImages(2);
      if (photos.length === 0) return;
      if (photos.length < 2) {
        Alert.alert('Pick both sides', 'Select two photos: the front and then the back of the card.');
        return;
      }
      setImporting(true);
      try {
        const cards = [];
        for (const photo of photos.slice(0, 2)) {
          const prepared = await prepareGalleryImage(photo);
          cards.push(prepared.corners ? await cropDocumentFromUri(prepared.uri, prepared.corners) : prepared.uri);
        }
        setImporting(false);
        await finishIdCard(cards);
      } catch (error) {
        Alert.alert('Import failed', error instanceof Error ? error.message : 'Could not import these photos.');
      } finally {
        setImporting(false);
      }
      return;
    }
    try {
      // Opens the gallery directly, then finds the page edges in the chosen photo.
      const page = await importFromGallery(() => setImporting(true));
      if (!page) return;
      await handlePage(page, 'gallery');
    } catch (error) {
      Alert.alert('Import failed', error instanceof Error ? error.message : 'Could not import this photo.');
    } finally {
      setImporting(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Live camera
  // ---------------------------------------------------------------------------
  const cameraRef = useRef<CameraView>(null);
  const docCamRef = useRef<DocCameraHandle>(null);
  const preview = useSharedValue(0);
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraReady, setCameraReady] = useState(false);

  // The camera runs only while this screen is visible and the app is in front. Under another
  // screen (Crop, Tools…) or in the background it is released: saves battery and avoids two
  // camera sessions fighting (a black preview).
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
  const cameraOn = focused && appActive;
  useEffect(() => {
    if (!cameraOn) {
      setCameraReady(false);
      preview.set(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraOn]);
  const [flash, setFlash] = useState<FlashSetting>('off');
  /** ID photo uses the front camera by default; everything else the back camera. */
  const [facing, setFacing] = useState<'front' | 'back'>(mode === 'idphoto' ? 'front' : 'back');
  const [idSizeKey, setIdSizeKey] = useState(() =>
    ID_PHOTO_SIZES.some((z) => z.key === sizeParam) ? (sizeParam as string) : ID_PHOTO_SIZES[0].key,
  );
  const idSize = ID_PHOTO_SIZES.find((z) => z.key === idSizeKey) ?? ID_PHOTO_SIZES[0];
  const [capturing, setCapturing] = useState(false);
  /** ID mode: the cropped front, kept while the back is taken. */
  const [idFront, setIdFront] = useState<string | null>(null);
  /** The photo just taken, frozen on screen while its page edges are found. */
  const [shot, setShot] = useState<Shot | null>(null);
  const [qrResult, setQrResult] = useState<Parsed | null>(null);
  const qrLocked = useRef(false);
  const reduced = useReducedMotion();
  const { width: W, height: H } = useWindowDimensions();

  // Live page outline (every mode except QR and ID photo), in screen points.
  const [livePoints, setLivePoints] = useState<{ x: number; y: number }[] | null>(null);
  const lastLive = useRef<LiveQuad | null>(null);
  const autoProgress = useSharedValue(0);
  const stableSince = useRef(0);
  const prevPoints = useRef<{ x: number; y: number }[] | null>(null);
  /** Auto: the outline of the last auto-captured page; the next auto shot needs a new page. */
  const lastAutoShot = useRef<{ x: number; y: number }[] | null>(null);
  const lostSinceShot = useRef(true);
  /** Frames in a row without a page: the outline hides (and Auto re-arms) only after a few. */
  const misses = useRef(0);
  const autoBusy = useRef(false);
  const captureRef = useRef<() => Promise<void>>(async () => {});

  const group = GROUP_OF[mode];
  /** Modes whose intro was dismissed in this visit. */
  const [introDone, setIntroDone] = useState<Partial<Record<ScanMode, boolean>>>({});
  const showIntro = !!INTRO[mode] && !introDone[mode] && !shot;
  const masked = MASKED.includes(mode);

  // Preview fades up from black once the camera delivers frames (the screen opens on black).
  useEffect(() => {
    if (cameraReady) preview.set(withTiming(1, { duration: 320, easing: EASE_OUT }));
  }, [cameraReady, preview]);
  const previewStyle = useAnimatedStyle(() => ({ opacity: preview.get() }));

  // Shutter flash: a quick white blink, the visual "click".
  const blinkV = useSharedValue(0);
  const blinkStyle = useAnimatedStyle(() => ({ opacity: blinkV.get() }));
  const blink = () => {
    blinkV.set(withSequence(withTiming(0.7, { duration: 60 }), withTiming(0, { duration: 240, easing: EASE_OUT })));
  };

  // Guide frame for the current mode, centred in the space above the controls.
  const topSpace = insets.top + 64;
  const bottomSpace = Math.max(insets.bottom, 14) + 238;
  const frame = useMemo(() => {
    const availH = H - topSpace - bottomSpace;
    const ratio = mode === 'idphoto' ? idSize.heightMm / idSize.widthMm : FRAME_RATIO[mode];
    const maxW = W * (mode === 'qr' ? 0.66 : mode === 'receipt' ? 0.62 : 0.84);
    const w = Math.min(maxW, (availH * 0.86) / ratio, mode === 'qr' ? 270 : 9999);
    const h = w * ratio;
    return { x: (W - w) / 2, y: topSpace + (availH - h) / 2, w, h };
  }, [H, W, bottomSpace, mode, topSpace, idSize]);

  // QR: the frame moves onto the code that was found, then the result opens.
  const qrX = useSharedValue(frame.x);
  const qrY = useSharedValue(frame.y);
  const qrW = useSharedValue(frame.w);
  const qrH = useSharedValue(frame.h);
  const qrHit = useSharedValue(0);
  useEffect(() => {
    if (qrLocked.current) return;
    qrX.set(frame.x);
    qrY.set(frame.y);
    qrW.set(frame.w);
    qrH.set(frame.h);
  }, [frame, qrH, qrW, qrX, qrY]);
  const qrBoxStyle = useAnimatedStyle(() => ({ left: qrX.get(), top: qrY.get(), width: qrW.get(), height: qrH.get() }));
  const qrCornerStyle = useAnimatedStyle(() => ({ borderColor: qrHit.get() > 0.5 ? '#62C0F2' : '#FFFFFF' }));

  const onBarcode = (scan: BarcodeScanningResult) => {
    if (mode !== 'qr' || qrLocked.current || qrResult) return;
    qrLocked.current = true;
    const content = scan.raw || scan.data;
    const b = scan.bounds;
    const valid = b && b.size.width > 8 && b.size.height > 8 && b.origin.x >= 0 && b.origin.y >= 0 && b.origin.x < W && b.origin.y < H;
    const pad = 14;
    const t = { duration: reduced ? 0 : 220, easing: EASE_OUT };
    if (valid) {
      qrX.set(withTiming(b.origin.x - pad, t));
      qrY.set(withTiming(b.origin.y - pad, t));
      qrW.set(withTiming(b.size.width + pad * 2, t));
      qrH.set(withTiming(b.size.height + pad * 2, t));
    }
    qrHit.set(withTiming(1, { duration: 160 }));
    addQrHistory(content, scan.type);
    const parsed = parseCode(content, formatName(scan.type));
    setTimeout(() => setQrResult(parsed), reduced ? 0 : 420);
  };

  const closeQr = () => {
    setQrResult(null);
    qrHit.set(withTiming(0, { duration: 160 }));
    const t = { duration: 240, easing: EASE_OUT };
    qrX.set(withTiming(frame.x, t));
    qrY.set(withTiming(frame.y, t));
    qrW.set(withTiming(frame.w, t));
    qrH.set(withTiming(frame.h, t));
    // Small delay so the camera does not read the same code again at once.
    setTimeout(() => (qrLocked.current = false), 700);
  };

  const scanQrPhoto = async () => {
    const uri = await pickScanImage();
    if (!uri) return;
    try {
      const [found] = await scanFromURLAsync(uri, BARCODE_TYPES);
      if (!found) {
        Alert.alert('No code found', 'Try a sharper photo with the whole code visible.');
        return;
      }
      qrLocked.current = true;
      addQrHistory(found.raw || found.data, found.type);
      setQrResult(parseCode(found.raw || found.data, formatName(found.type)));
    } catch {
      Alert.alert('No code found', 'Try a sharper photo with the whole code visible.');
    }
  };

  // Capture: the photo freezes, the found page outline draws in, then it moves on.
  const outline = useSharedValue(0);
  const outlineStyle = useAnimatedStyle(() => ({ opacity: outline.get(), transform: [{ scale: 1.04 - 0.04 * outline.get() }] }));
  const fly = useSharedValue(0);
  const shotStyle = useAnimatedStyle(() => {
    const f = fly.get();
    // Batch: the page shrinks into the page counter at the bottom right.
    const tx = (W / 2 - 64) * f;
    const ty = (H / 2 - Math.max(insets.bottom, 14) - 150) * f;
    return { opacity: 1 - f * 0.9, transform: [{ translateX: tx }, { translateY: ty }, { scale: 1 - f * 0.84 }] };
  });
  const pause = (ms: number) => new Promise((r) => setTimeout(r, reduced ? 0 : ms));

  const capture = async () => {
    if (capturing || importing || !cameraReady || shot) return;
    setCapturing(true);
    autoProgress.set(0);
    // The outline seen at the moment of the shot: used if the photo itself gives no page.
    const liveAtShot = lastLive.current;
    blink();
    try {
      const photo = await docCamRef.current?.capture();
      if (!photo?.uri) return;
      if (mode === 'idphoto') {
        // The preview fills the screen ("cover"): map the frame to photo pixels. The maker
        // frames the head itself and uses this only if it finds no face.
        const s = Math.max(W / photo.width, H / photo.height);
        const ox = (photo.width * s - W) / 2;
        const oy = (photo.height * s - H) / 2;
        const box = { x: (frame.x + ox) / s, y: (frame.y + oy) / s, width: frame.w / s, height: frame.h / s };
        router.push({ pathname: '/id-photo', params: { photo: photo.uri, size: idSize.key, frame: JSON.stringify(box) } });
        return;
      }
      outline.set(0);
      fly.set(0);
      setShot({ uri: photo.uri, w: photo.width, h: photo.height, points: null, phase: 'finding' });

      let page: PreparedImport;
      try {
        page = await prepareGalleryImage(photo.uri);
      } catch {
        page = { uri: photo.uri, corners: null };
      }
      if (!page.corners && liveAtShot) {
        // Photo and live frames see the same view (both 4:3): reuse the live outline.
        const size = await getImageSizeFromUri(page.uri);
        const [tl, tr, br, bl] = liveAtShot.points.map((p) => ({ x: p.x * size.width, y: p.y * size.height }));
        page = { ...page, corners: { topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl } };
      }

      // Show the found page on the frozen photo (working-image pixels -> screen, "cover" fit).
      if (page.corners) {
        const size = await getImageSizeFromUri(page.uri);
        const s = Math.max(W / size.width, H / size.height);
        const ox = (W - size.width * s) / 2;
        const oy = (H - size.height * s) / 2;
        const c = page.corners;
        const pts = [c.topLeft, c.topRight, c.bottomRight, c.bottomLeft].map((p) => ({
          x: p.x * s + ox,
          y: p.y * s + oy,
        }));
        setShot((cur) => (cur ? { ...cur, points: pts, phase: 'found' } : cur));
        outline.set(withTiming(1, { duration: 260, easing: EASE_OUT }));
        await pause(560);
      } else {
        setShot((cur) => (cur ? { ...cur, phase: 'none' } : cur));
        await pause(300);
      }

      if (mode === 'id') {
        const side = page.corners ? await cropDocumentFromUri(page.uri, page.corners) : page.uri;
        if (!idFront) {
          setIdFront(side);
          setShot(null);
          return;
        }
        const front = idFront;
        setIdFront(null);
        setShot(null);
        await finishIdCard([front, side]);
        return;
      }

      if (batchMode) {
        fly.set(withTiming(1, { duration: reduced ? 0 : 340, easing: EASE_OUT }));
        await handlePage(page, 'camera');
        await pause(340);
        setShot(null);
        return;
      }

      await handlePage(page, 'camera');
      setShot(null);
    } catch (error) {
      setShot(null);
      Alert.alert('Could not take the photo', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setCapturing(false);
    }
  };
  captureRef.current = capture;

  /**
   * Each live detection: move the outline, and in Auto, capture once the page has held
   * still for a moment (a white line runs around the outline meanwhile). After an auto
   * shot, the next one waits for a different page (or the page leaving the view).
   */
  const onLiveQuad = useCallback(
    (quad: LiveQuad | null) => {
      if (!quad) {
        // One missed frame is normal (motion blur); only a run of misses means the page left.
        misses.current++;
        if (misses.current < 4) return;
        lastLive.current = null;
        setLivePoints(null);
        prevPoints.current = null;
        lostSinceShot.current = true;
        autoProgress.set(withTiming(0, { duration: 160 }));
        return;
      }
      misses.current = 0;
      lastLive.current = quad;
      const s = Math.max(W / quad.frameW, H / quad.frameH);
      const ox = (W - quad.frameW * s) / 2;
      const oy = (H - quad.frameH * s) / 2;
      const pts = quad.points.map((p) => ({ x: p.x * quad.frameW * s + ox, y: p.y * quad.frameH * s + oy }));
      setLivePoints(pts);
      if (!autoOn) return;

      const now = Date.now();
      const moved = (a: { x: number; y: number }[] | null, b: { x: number; y: number }[]) =>
        a ? Math.max(...b.map((p, i) => Math.hypot(p.x - a[i].x, p.y - a[i].y))) : Infinity;
      if (moved(prevPoints.current, pts) > W * 0.025 || quad.score < 0.45) stableSince.current = now;
      prevPoints.current = pts;
      const samePage = !lostSinceShot.current && moved(lastAutoShot.current, pts) < W * 0.12;
      if (samePage) {
        autoProgress.set(0);
        return;
      }
      const held = (now - stableSince.current) / AUTO_HOLD_MS;
      autoProgress.set(withTiming(Math.min(1, held), { duration: 120 }));
      if (held >= 1 && !autoBusy.current) {
        autoBusy.current = true;
        lastAutoShot.current = pts;
        lostSinceShot.current = false;
        stableSince.current = now;
        void captureRef.current().finally(() => {
          autoBusy.current = false;
        });
      }
    },
    [H, W, autoProgress, autoOn],
  );

  // Selected mode stays centred in the strip.
  const stripRef = useRef<ScrollView>(null);
  const itemX = useRef<Record<string, { x: number; w: number }>>({});
  useEffect(() => {
    const it = itemX.current[group.key];
    if (it) stripRef.current?.scrollTo({ x: Math.max(0, it.x + it.w / 2 - W / 2), animated: !reduced });
  }, [group.key, reduced, W]);

  const selectMode = (next: ScanMode) => {
    if (next === mode) return;
    const apply = () => {
      setLivePoints(null);
      lastLive.current = null;
      lastAutoShot.current = null;
      autoProgress.set(0);
      setFacing(next === 'idphoto' ? 'front' : 'back');
      setIdFront(null);
      setQrResult(null);
      qrLocked.current = false;
      setMode(next);
    };
    if (pageCount > 0 || idFront) {
      Alert.alert('Change mode?', 'Pages you captured in this mode will be discarded.', [
        { text: 'Keep scanning', style: 'cancel' },
        {
          text: 'Change',
          style: 'destructive',
          onPress: () => {
            discard();
            apply();
          },
        },
      ]);
      return;
    }
    apply();
  };

  const subs = group.subs;
  const groups = GROUPS;
  const hint =
    mode === 'id'
      ? idFront
        ? 'Now the back of the card'
        : 'Point at the front of the card'
      : autoOn && (mode === 'single' || mode === 'batch')
        ? mode === 'batch'
          ? 'Hold steady on each page, then tap Done'
          : 'Hold steady: the page is taken by itself'
        : MODE_HINT[mode];
  const canUseCamera = !!permission?.granted;
  const batchCount = batchMode ? pageCount : 0;
  const flashInfo = FLASH[flash];

  return (
    <View style={{ flex: 1, backgroundColor: '#05090D' }}>
      <LoadingOverlay visible={importing && !shot} message={busyMessage} />

      {/* Live preview */}
      {canUseCamera && cameraOn ? (
        <Animated.View style={[StyleSheet.absoluteFill, previewStyle]}>
          {mode === 'qr' ? (
            // QR and barcodes: expo-camera's code reader.
            <CameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              facing="back"
              enableTorch={flash === 'torch'}
              onCameraReady={() => setCameraReady(true)}
              barcodeScannerSettings={BARCODE_SETTINGS}
              onBarcodeScanned={!qrResult ? onBarcode : undefined}
            />
          ) : (
            <DocCamera
              ref={docCamRef}
              active={cameraOn}
              facing={facing}
              flash={flash}
              detect={mode !== 'idphoto' && !shot && !showIntro && !capturing}
              onQuad={onLiveQuad}
              onReady={() => setCameraReady(true)}
            />
          )}
        </Animated.View>
      ) : null}

      {/* Live page outline: found by the camera itself, no fixed frame. */}
      {canUseCamera && cameraOn && mode !== 'qr' && mode !== 'idphoto' && !shot && !showIntro ? (
        <LiveQuadOverlay points={livePoints} progress={autoProgress} width={W} height={H} />
      ) : null}

      {/* Guide: mask + frame + what goes where, per mode */}
      {canUseCamera && !shot && !showIntro && masked ? (
        <Appear key={mode} from="fade" duration={240} style={StyleSheet.absoluteFill} pointerEvents="none">
          <FrameMask W={W} H={H} frame={frame} radius={mode === 'idphoto' ? 8 : 20} />
          {mode === 'qr' ? (
            <Animated.View style={[{ position: 'absolute' }, qrBoxStyle]}>
              <Corners size={30} thick={4} animatedStyle={qrCornerStyle} />
            </Animated.View>
          ) : (
            <View style={{ position: 'absolute', left: frame.x, top: frame.y, width: frame.w, height: frame.h }}>
              <PersonOutline w={frame.w} h={frame.h} />
            </View>
          )}
        </Appear>
      ) : null}

      {!canUseCamera ? (
        <Appear from="fade" duration={260} style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingBottom: 150 }]}>
          <View className="mb-5 h-20 w-20 items-center justify-center rounded-3xl" style={{ backgroundColor: 'rgba(98,192,242,0.16)' }}>
            <Icon name="photo-camera" size={36} className="text-[#ffffff]" />
          </View>
          <Text className="text-center font-inter-bold text-[22px] text-[#ffffff]">Allow the camera</Text>
          <Text className="mt-2 text-center font-inter text-[15px] leading-[21px]" style={{ color: 'rgba(255,255,255,0.72)' }}>
            ScanKaro needs the camera to scan pages and codes. You can also import a photo below.
          </Text>
          <Pressable
            onPress={() => void requestPermission()}
            className="mt-6 h-12 justify-center rounded-full px-7 active:opacity-85"
            style={{ backgroundColor: '#1F84CB' }}
          >
            <Text className="font-inter-semibold text-[16px] text-[#ffffff]">Allow camera</Text>
          </Pressable>
        </Appear>
      ) : null}

      {/* The capture, frozen while its page is found */}
      {shot ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, shotStyle]}>
          <Image source={{ uri: shot.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,9,13,0.25)' }]} />
          {shot.points ? (
            <Animated.View style={[StyleSheet.absoluteFill, outlineStyle]}>
              <Svg width={W} height={H}>
                <Polygon
                  points={shot.points.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="rgba(98,192,242,0.16)"
                  stroke="#62C0F2"
                  strokeWidth={3}
                  strokeLinejoin="round"
                />
                {shot.points.map((p, i) => (
                  <Circle key={i} cx={p.x} cy={p.y} r={7} fill="#FFFFFF" stroke="#1F84CB" strokeWidth={3} />
                ))}
              </Svg>
            </Animated.View>
          ) : null}
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: bottomSpace + 18, alignItems: 'center' }}>
            <View className="flex-row items-center gap-2 overflow-hidden rounded-full px-4 py-2.5">
              <GlassBackground radius={20} variant="media" />
              {shot.phase === 'finding' ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Icon name={shot.phase === 'found' ? 'check-circle' : 'crop-free'} size={18} dim={false} className="text-[#ffffff]" />
              )}
              <Text className="font-inter-semibold text-[14px] text-[#ffffff]">
                {shot.phase === 'finding' ? 'Finding the page…' : shot.phase === 'found' ? 'Page found' : 'Adjust the edges next'}
              </Text>
            </View>
          </View>
        </Animated.View>
      ) : null}

      {/* Feature intro (ID copies, passport, business card, timestamp), CamScanner-style */}
      {showIntro && canUseCamera ? (
        <Appear key={`intro-${mode}`} from="fade" duration={260} style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,9,13,0.55)' }]}>
          <View style={{ flex: 1, paddingTop: topSpace, paddingBottom: bottomSpace, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center' }}>
            <Appear key={`art-${mode}`} from="zoom" duration={320}>
              <IntroArt mode={mode} />
            </Appear>
            <Text className="mt-5 text-center font-inter-bold text-[19px] text-[#ffffff]">{INTRO[mode]?.title}</Text>
            <Text className="mt-1.5 text-center font-inter text-[14px] leading-[20px]" style={{ color: 'rgba(255,255,255,0.78)' }}>
              {INTRO[mode]?.text}
            </Text>
            <PressScale
              onPress={() => setIntroDone((d) => ({ ...d, [mode]: true }))}
              accessibilityRole="button"
              scale={0.97}
              wrapperStyle={{ alignSelf: 'stretch', marginTop: 18 }}
              style={styles.cta}
            >
              <LinearGradient
                colors={['#4FB3EC', '#135C9B']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[StyleSheet.absoluteFill, { borderRadius: 26 }]}
              />
              <Text className="font-inter-semibold text-[16px] text-[#ffffff]">{INTRO[mode]?.cta}</Text>
            </PressScale>
          </View>
        </Appear>
      ) : null}

      {/* Shutter flash */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#ffffff' }, blinkStyle]} />

      {/* Top bar: close, what to do, flash */}
      <Appear from="fade" duration={260} style={[styles.topBar, { top: insets.top + 8 }]}>
        <GlassButton variant="media" size={44} onPress={handleClose} accessibilityLabel="Close">
          <Icon name="close" size={22} dim={false} className="text-[#ffffff]" />
        </GlassButton>
        <View className="flex-1 items-center px-2">
          <View className="max-w-full overflow-hidden rounded-full px-4 py-2">
            <GlassBackground radius={20} variant="media" />
            <Text className="font-inter-semibold text-[13px] text-[#ffffff]" numberOfLines={1}>
              {hint}
            </Text>
          </View>
        </View>
        {mode === 'qr' ? (
          <GlassButton variant="media" size={44} onPress={() => router.push('/qr-history')} accessibilityLabel="Scan history" style={{ marginRight: 8 }}>
            <Icon name="history" size={21} dim={false} className="text-[#ffffff]" />
          </GlassButton>
        ) : null}
        {canUseCamera && mode === 'idphoto' ? (
          <GlassButton
            variant="media"
            size={44}
            onPress={() => setFacing((f) => (f === 'front' ? 'back' : 'front'))}
            accessibilityLabel={facing === 'front' ? 'Use the back camera' : 'Use the front camera'}
          >
            <Icon name="flip-camera-android" size={22} dim={false} className="text-[#ffffff]" />
          </GlassButton>
        ) : canUseCamera ? (
          <Pressable
            onPress={() => setFlash((f) => FLASH_ORDER[(FLASH_ORDER.indexOf(f) + 1) % FLASH_ORDER.length])}
            accessibilityRole="button"
            accessibilityLabel={`Flash: ${flashInfo.label}. Tap to change.`}
            className="h-11 flex-row items-center gap-1 overflow-hidden rounded-full px-3 active:opacity-70"
          >
            <GlassBackground radius={22} variant="media" />
            <Icon name={flashInfo.icon} size={20} dim={false} className="text-[#ffffff]" />
            <Text className="font-inter-semibold text-[12px]" style={{ color: flash === 'off' ? 'rgba(255,255,255,0.75)' : '#FFD60A' }}>
              {flashInfo.label}
            </Text>
          </Pressable>
        ) : (
          <View style={{ width: 44 }} />
        )}
      </Appear>

      {/* Bottom: sub-options, capture row, mode strip */}
      <Appear duration={340} style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 14) + 6 }]}>
        <LinearGradient colors={['rgba(5,9,13,0)', 'rgba(5,9,13,0.85)', 'rgba(5,9,13,0.97)']} style={StyleSheet.absoluteFill} />

        {/* Sub-options of the current mode: one connected switch (e.g. Single | Batch) */}
        <View style={{ height: 50, alignItems: 'center', justifyContent: 'center' }}>
          {mode === 'idphoto' ? (
            <Appear key="sizes" from="fade" duration={200}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}>
                {ID_PHOTO_SIZES.map((z) => {
                  const on = z.key === idSize.key;
                  return (
                    <Pressable
                      key={z.key}
                      onPress={() => setIdSizeKey(z.key)}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: on }}
                      className="h-11 justify-center rounded-xl px-3.5"
                      style={{ backgroundColor: on ? '#FFFFFF' : 'rgba(255,255,255,0.14)' }}
                    >
                      <Text className="font-inter-bold text-[13px]" style={{ color: on ? '#10233A' : '#FFFFFF' }}>
                        {z.label}
                      </Text>
                      <Text className="font-inter text-[11px]" style={{ color: on ? '#4A5E73' : 'rgba(255,255,255,0.7)' }}>
                        {z.widthMm} × {z.heightMm} mm
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </Appear>
          ) : subs.length > 1 || AUTO_CAPTURE_MODES.includes(mode) ? (
            <Appear key={group.key} from="fade" duration={200} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {subs.length > 1 ? <SegmentedSwitch options={subs} value={mode} onChange={(m) => selectMode(m)} /> : null}
              {AUTO_CAPTURE_MODES.includes(mode) ? (
                <AutoCaptureSwitch
                  on={autoCapture}
                  onChange={(on) => {
                    setAutoCapture(on);
                    autoProgress.set(0);
                  }}
                />
              ) : null}
            </Appear>
          ) : null}
        </View>

        {/* Modes: text strip, the active one in sky blue with a small bar above */}
        <ScrollView
          ref={stripRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginTop: 8 }}
          contentContainerStyle={{ paddingHorizontal: W / 2 - 40, alignItems: 'center', gap: 4 }}
        >
          {groups.map((g) => {
            const on = g.key === group.key;
            return (
              <Pressable
                key={g.key}
                onLayout={(e) => {
                  const { x, width: w } = e.nativeEvent.layout;
                  itemX.current[g.key] = { x, w };
                  if (on) stripRef.current?.scrollTo({ x: Math.max(0, x + w / 2 - W / 2), animated: false });
                }}
                onPress={() => selectMode(g.subs[0].mode)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                className="h-11 items-center justify-center px-3"
                style={{ flexShrink: 0 }}
              >
                <View style={{ height: 3, width: 18, borderRadius: 2, marginBottom: 7, backgroundColor: on ? '#62C0F2' : 'transparent' }} />
                <Text className="font-inter-semibold text-[14px]" style={{ color: on ? '#62C0F2' : 'rgba(255,255,255,0.72)' }} numberOfLines={1}>
                  {g.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View className="mt-4 flex-row items-center justify-between px-8">
          {/* All tools */}
          <PressScale
            onPress={() => router.push('/pdf-tools')}
            accessibilityRole="button"
            accessibilityLabel="All tools"
            scale={0.9}
            className="w-16 items-center"
          >
            <Icon name="category" size={24} className="text-[#ffffff]" />
            <Text className="mt-1 font-inter-medium text-[11px] text-[#ffffff]">All tools</Text>
          </PressScale>

          {/* Shutter. QR reads codes by itself; an intro starts with its own button. */}
          {mode === 'qr' ? (
            <View style={[styles.shutterRing, { borderColor: 'rgba(98,192,242,0.6)' }]} accessibilityLabel="Looking for a code">
              <Icon name="qr-code-scanner" size={28} dim={false} className="text-[#ffffff]" />
            </View>
          ) : showIntro ? (
            <View style={{ width: 78, height: 78 }} />
          ) : (
            <PressScale
              onPress={() => void capture()}
              disabled={!canUseCamera}
              accessibilityRole="button"
              accessibilityLabel={autoOn ? 'Take photo now (Auto capture also takes it by itself)' : mode === 'id' && idFront ? 'Take the back side' : 'Take photo'}
              scale={0.9}
              style={[styles.shutterRing, !canUseCamera && { opacity: 0.4 }]}
            >
              <View style={styles.shutterInner}>
                {capturing ? (
                  <ActivityIndicator color="#1F84CB" />
                ) : autoOn ? (
                  <Icon name="auto-awesome" size={26} dim={false} className="text-primary" />
                ) : null}
              </View>
            </PressScale>
          )}

          {/* Right: batch pages (Done), or Import */}
          {batchCount > 0 ? (
            <Appear from="zoom" duration={220} style={{ width: 64, alignItems: 'center' }}>
              <PressScale
                onPress={() => router.push('/enhance')}
                accessibilityRole="button"
                accessibilityLabel={`Done, ${batchCount} page${batchCount === 1 ? '' : 's'}`}
                scale={0.9}
                className="h-[50px] w-[50px] items-center justify-center overflow-hidden rounded-2xl"
                style={{ borderWidth: 2, borderColor: '#ffffff' }}
              >
                {pages[pages.length - 1] ? (
                  <Image source={{ uri: pages[pages.length - 1] }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                ) : null}
                <View className="h-7 min-w-7 items-center justify-center rounded-full px-1.5" style={{ backgroundColor: '#1F84CB' }}>
                  <Text className="font-inter-bold text-[13px] text-[#ffffff]">{batchCount}</Text>
                </View>
              </PressScale>
            </Appear>
          ) : (
            <PressScale
              onPress={() => void (mode === 'qr' ? scanQrPhoto() : handleImportFromGallery())}
              accessibilityRole="button"
              accessibilityLabel={mode === 'qr' ? 'Read a code from a photo' : 'Import images'}
              scale={0.9}
              className="w-16 items-center"
            >
              <Icon name="photo-library" size={24} className="text-[#ffffff]" />
              <Text className="mt-1 font-inter-medium text-[11px] text-[#ffffff]">Import</Text>
            </PressScale>
          )}
        </View>
      </Appear>

      <QrResultSheet result={qrResult} onClose={closeQr} />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Guides
// ---------------------------------------------------------------------------

type Shot = {
  uri: string;
  w: number;
  h: number;
  /** Found page corners in screen points (TL, TR, BR, BL), or null while finding. */
  points: { x: number; y: number }[] | null;
  phase: 'finding' | 'found' | 'none';
};

/** Constant so the camera session is not rebuilt; reading is switched by the handler. */
const BARCODE_SETTINGS = { barcodeTypes: BARCODE_TYPES };

type FlashSetting = 'off' | 'auto' | 'on' | 'torch';
const FLASH_ORDER: FlashSetting[] = ['off', 'auto', 'on', 'torch'];
const FLASH: Record<FlashSetting, { label: string; icon: IconName }> = {
  off: { label: 'Off', icon: 'flash-off' },
  auto: { label: 'Auto', icon: 'flash-on' },
  on: { label: 'On', icon: 'flash-on' },
  torch: { label: 'Torch', icon: 'flashlight-on' },
};

type IconName = ComponentProps<typeof Icon>['name'];
type Group = { key: string; label: string; subs: { mode: ScanMode; label: string; icon: IconName }[] };

/** Main modes along the bottom; sub-options appear above the shutter. */
const GROUPS: Group[] = [
  {
    key: 'docs',
    label: 'Docs',
    subs: [
      { mode: 'single', label: 'Single', icon: 'description' },
      { mode: 'batch', label: 'Batch', icon: 'filter-none' },
    ],
  },
  {
    key: 'ids',
    label: 'ID & cards',
    subs: [
      { mode: 'id', label: 'ID card', icon: 'badge' },
      { mode: 'passport', label: 'Passport', icon: 'menu-book' },
      { mode: 'card', label: 'Business card', icon: 'contact-page' },
    ],
  },
  { key: 'qr', label: 'QR & barcode', subs: [{ mode: 'qr', label: 'QR & barcode', icon: 'qr-code-scanner' }] },
  { key: 'book', label: 'Book', subs: [{ mode: 'book', label: 'Book', icon: 'menu-book' }] },
  { key: 'receipt', label: 'Receipt', subs: [{ mode: 'receipt', label: 'Receipt', icon: 'receipt-long' }] },
  {
    key: 'board',
    label: 'Board',
    subs: [
      { mode: 'whiteboard', label: 'Whiteboard', icon: 'developer-board' },
      { mode: 'slides', label: 'Slides', icon: 'slideshow' },
    ],
  },
  { key: 'timestamp', label: 'Timestamp', subs: [{ mode: 'timestamp', label: 'Timestamp', icon: 'schedule' }] },
  { key: 'idphoto', label: 'ID photo', subs: [{ mode: 'idphoto', label: 'ID photo', icon: 'face' }] },
];

const GROUP_OF = Object.fromEntries(GROUPS.flatMap((g) => g.subs.map((s) => [s.mode, g]))) as Record<ScanMode, Group>;

/** Modes that still show a frame: the QR target and the ID photo's head-and-shoulders area. */
const MASKED: ScanMode[] = ['qr', 'idphoto'];

/** Auto captures once the page has held still this long. */
const AUTO_HOLD_MS = 900;

/** Guide frame height / width per mode. */
const FRAME_RATIO: Record<ScanMode, number> = {
  auto: 1.38,
  single: 1.38,
  batch: 1.38,
  id: 0.63,
  passport: 0.7,
  card: 0.58,
  qr: 1,
  receipt: 2.1,
  book: 0.72,
  whiteboard: 0.66,
  slides: 0.58,
  timestamp: 1.38,
  idphoto: 45 / 35,
};

/** Short instruction at the top of the camera for each mode. */
const MODE_HINT: Record<ScanMode, string> = {
  auto: 'Hold steady: pages are captured by themselves',
  single: 'Point at the page and tap to capture',
  batch: 'Take each page, then tap Done',
  id: 'Point at the front of the card',
  passport: 'Point at the photo page',
  card: 'Point at the business card',
  qr: 'Point at a QR code, barcode or serial number',
  receipt: 'Point at the whole receipt',
  book: 'Both pages in view, spine in the middle',
  whiteboard: 'Point at the whole board',
  slides: 'Point at the screen',
  timestamp: 'Date and time go on each page',
  idphoto: 'Head inside the outline, shoulders in view',
};

/** Modes that show a live page outline, so Auto capture can take the photo by itself. */
const AUTO_CAPTURE_MODES: ScanMode[] = ['single', 'batch', 'id', 'passport', 'card', 'receipt', 'book', 'whiteboard', 'slides', 'timestamp'];

/** Auto capture on / off, the way Google's scanner offers it. */
function AutoCaptureSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <Pressable
      onPress={() => onChange(!on)}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel="Auto capture"
      accessibilityHint={on ? 'The photo is taken by itself when the page holds still' : 'Tap the shutter to take the photo'}
      className="active:opacity-80"
      style={{
        height: 42,
        paddingHorizontal: 14,
        borderRadius: 999,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: on ? '#FFFFFF' : 'rgba(255,255,255,0.14)',
      }}
    >
      <Icon name={on ? 'auto-awesome' : 'touch-app'} size={15} dim={false} color={on ? '#1F84CB' : '#FFFFFF'} />
      <Text className="font-inter-semibold text-[13px]" style={{ color: on ? '#10233A' : 'rgba(255,255,255,0.9)' }}>
        {on ? 'Auto capture' : 'Manual'}
      </Text>
    </Pressable>
  );
}

/** Connected options with a white pill that slides to the selected one. */
function SegmentedSwitch({
  options,
  value,
  onChange,
}: {
  options: { mode: ScanMode; label: string; icon: IconName }[];
  value: ScanMode;
  onChange: (m: ScanMode) => void;
}) {
  const SEG = options.length === 2 ? 108 : 112;
  const index = Math.max(0, options.findIndex((o) => o.mode === value));
  const x = useSharedValue(index * SEG);
  useEffect(() => {
    x.set(withTiming(index * SEG, { duration: 220, easing: EASE_OUT }));
  }, [index, SEG, x]);
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return (
    <View style={{ flexDirection: 'row', padding: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)' }}>
      <Animated.View style={[{ position: 'absolute', left: 4, top: 4, bottom: 4, width: SEG, borderRadius: 999, backgroundColor: '#FFFFFF' }, pill]} />
      {options.map((o) => {
        const on = o.mode === value;
        return (
          <Pressable
            key={o.mode}
            onPress={() => onChange(o.mode)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={{ width: SEG, height: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}
          >
            <Icon name={o.icon} size={15} dim={!on} color={on ? '#10233A' : '#FFFFFF'} />
            <Text className="font-inter-semibold text-[13px]" numberOfLines={1} style={{ color: on ? '#10233A' : 'rgba(255,255,255,0.85)' }}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Darkens everything outside the frame (a rounded window). */
function FrameMask({ W, H, frame, radius }: { W: number; H: number; frame: { x: number; y: number; w: number; h: number }; radius: number }) {
  const { x, y, w, h } = frame;
  const r = Math.min(radius, w / 2, h / 2);
  const hole = `M${x + r} ${y} H${x + w - r} A${r} ${r} 0 0 1 ${x + w} ${y + r} V${y + h - r} A${r} ${r} 0 0 1 ${x + w - r} ${y + h} H${x + r} A${r} ${r} 0 0 1 ${x} ${y + h - r} V${y + r} A${r} ${r} 0 0 1 ${x + r} ${y} Z`;
  return (
    <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
      <Path d={`M0 0 H${W} V${H} H0 Z ${hole}`} fill="rgba(5,9,13,0.58)" fillRule="evenodd" />
      <Path d={hole} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth={1} />
    </Svg>
  );
}

/** Four corner brackets filling their parent. */
function Corners({ size, thick, animatedStyle }: { size: number; thick: number; animatedStyle?: object }) {
  const base = { position: 'absolute' as const, width: size, height: size, borderColor: '#FFFFFF' };
  return (
    <>
      {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
        <Animated.View
          key={c}
          style={[
            base,
            c.includes('t') ? { top: 0, borderTopWidth: thick } : { bottom: 0, borderBottomWidth: thick },
            c.includes('l') ? { left: 0, borderLeftWidth: thick } : { right: 0, borderRightWidth: thick },
            {
              borderTopLeftRadius: c === 'tl' ? 14 : 0,
              borderTopRightRadius: c === 'tr' ? 14 : 0,
              borderBottomLeftRadius: c === 'bl' ? 14 : 0,
              borderBottomRightRadius: c === 'br' ? 14 : 0,
            },
            animatedStyle,
          ]}
        />
      ))}
    </>
  );
}

/**
 * Head-and-shoulders outline for ID photos. Drawn at fixed proportions and scaled evenly
 * (never stretched), standing on the bottom of the frame, so the head stays a natural
 * shape whatever photo size (aspect) is chosen. Head height is ~70% of the frame height,
 * as passport rules ask, or less when the frame is narrow.
 */
function PersonOutline({ w, h }: { w: number; h: number }) {
  // Design box: 35 x 45 (the passport photo the outline was drawn for).
  const BW = 35;
  const BH = 45;
  const k = Math.min(w / BW, h / BH);
  const dw = BW * k;
  const dh = BH * k;
  const ox = (w - dw) / 2;
  const oy = h - dh;
  const P = (x: number, y: number) => `${ox + x * dw} ${oy + y * dh}`;
  const d = [
    `M${P(0.03, 1)}`,
    `C${P(0.06, 0.88)} ${P(0.2, 0.83)} ${P(0.37, 0.79)}`,
    `C${P(0.4, 0.78)} ${P(0.41, 0.75)} ${P(0.41, 0.7)}`,
    `C${P(0.33, 0.66)} ${P(0.27, 0.58)} ${P(0.26, 0.48)}`,
    `C${P(0.22, 0.47)} ${P(0.21, 0.4)} ${P(0.25, 0.38)}`,
    `C${P(0.24, 0.18)} ${P(0.34, 0.08)} ${P(0.5, 0.08)}`,
    `C${P(0.66, 0.08)} ${P(0.76, 0.18)} ${P(0.75, 0.38)}`,
    `C${P(0.79, 0.4)} ${P(0.78, 0.47)} ${P(0.74, 0.48)}`,
    `C${P(0.73, 0.58)} ${P(0.67, 0.66)} ${P(0.59, 0.7)}`,
    `C${P(0.59, 0.75)} ${P(0.6, 0.78)} ${P(0.63, 0.79)}`,
    `C${P(0.8, 0.83)} ${P(0.94, 0.88)} ${P(0.97, 1)}`,
  ].join(' ');
  return (
    <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
      <Path d={d} fill="none" stroke="#FFFFFF" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  topBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 22 },
  sideButton: { backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' },
  shutterRing: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 4,
    borderColor: '#62C0F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cta: {
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1F84CB',
    shadowColor: '#1F84CB',
    shadowOpacity: 0.4,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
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

// ---------------------------------------------------------------------------
// Feature intros
// ---------------------------------------------------------------------------

/** Modes that first explain what you get, with an example, before the camera. */
const INTRO: Partial<Record<ScanMode, { title: string; text: string; cta: string }>> = {
  id: {
    title: 'ID card copy',
    text: 'Scan the front, then the back. Both sides go on one A4 page, ready to print or share.',
    cta: 'Make it now',
  },
  passport: {
    title: 'Passport copy',
    text: 'Scan the photo page. It is straightened and saved as a clean A4 copy.',
    cta: 'Make it now',
  },
  card: {
    title: 'Business card',
    text: 'Scan a card and save the name, phone, email and company as a contact.',
    cta: 'Make it now',
  },
  timestamp: {
    title: 'Add timestamps to photos',
    text: "Today's date and time are stamped on every page you capture.",
    cta: 'Capture',
  },
};

const PAPER = '#FFFFFF';
const INK_SOFT = '#C9D9E8';

function MiniLines({ widths, h = 4, gap = 5, color = INK_SOFT }: { widths: number[]; h?: number; gap?: number; color?: string }) {
  return (
    <View style={{ gap }}>
      {widths.map((w, i) => (
        <View key={i} style={{ height: h, width: `${w * 100}%`, borderRadius: h / 2, backgroundColor: color }} />
      ))}
    </View>
  );
}

/** A small card drawing: photo box and text lines (front), or stripes (back). */
function MiniCard({ back, w }: { back?: boolean; w: number }) {
  const h = w * 0.63;
  return (
    <View style={{ width: w, height: h, borderRadius: 8, backgroundColor: '#EAF4FC', borderWidth: 1, borderColor: '#D6E6F4', padding: 8, overflow: 'hidden' }}>
      {back ? (
        <>
          <View style={{ height: h * 0.18, marginHorizontal: -8, backgroundColor: '#2C3E50', opacity: 0.75 }} />
          <View style={{ marginTop: 8 }}>
            <MiniLines widths={[0.9, 0.7, 0.8]} h={3} gap={4} />
          </View>
        </>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8, flex: 1 }}>
          <View style={{ width: w * 0.24, borderRadius: 4, backgroundColor: '#B9D7EE', alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden' }}>
            <View style={{ width: '60%', aspectRatio: 1, borderRadius: 99, backgroundColor: '#8DBBE0', marginBottom: '-10%' }} />
          </View>
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <View style={{ height: 5, width: '70%', borderRadius: 3, backgroundColor: '#135C9B', opacity: 0.7, marginBottom: 6 }} />
            <MiniLines widths={[0.9, 0.6, 0.8]} h={3} gap={4} />
          </View>
        </View>
      )}
    </View>
  );
}

/** Live date and time in the timestamp example, like a digital clock badge. */
function ClockBadge() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const two = (n: number) => String(n).padStart(2, '0');
  const day = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][now.getDay()];
  return (
    <View style={{ borderRadius: 12, borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: 'rgba(235,242,248,0.92)', paddingHorizontal: 14, paddingVertical: 8 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 24 }}>
        <Text style={{ fontFamily: 'monospace', fontSize: 12, color: '#10233A' }}>
          {now.getFullYear()}/{two(now.getMonth() + 1)}/{two(now.getDate())}
        </Text>
        <Text style={{ fontFamily: 'monospace', fontSize: 12, color: '#10233A' }}>{day}</Text>
      </View>
      <Text style={{ fontFamily: 'monospace', fontSize: 30, fontWeight: '700', color: '#10233A', letterSpacing: 2 }}>
        {two(now.getHours())}:{two(now.getMinutes())}:{two(now.getSeconds())}
      </Text>
    </View>
  );
}

/** The example picture for a feature intro. */
function IntroArt({ mode }: { mode: ScanMode }) {
  const pageW = 200;
  const pageH = pageW * 1.41;
  const label = (
    <View style={{ position: 'absolute', left: 10, top: 10, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3, backgroundColor: 'rgba(16,35,58,0.55)' }}>
      <Text className="font-inter-semibold text-[10.5px] text-[#ffffff]">A4 page example</Text>
    </View>
  );
  if (mode === 'id') {
    return (
      <View style={[introStyles.page, { width: pageW, height: pageH }]}>
        {label}
        <View style={{ gap: 14, alignItems: 'center' }}>
          <MiniCard w={pageW * 0.68} />
          <MiniCard w={pageW * 0.68} back />
        </View>
      </View>
    );
  }
  if (mode === 'passport') {
    const w = pageW * 0.78;
    return (
      <View style={[introStyles.page, { width: pageW, height: pageH }]}>
        {label}
        <View style={{ width: w, height: w * 0.7, borderRadius: 8, backgroundColor: '#EEF3F9', borderWidth: 1, borderColor: '#D6E6F4', padding: 9, justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', gap: 9 }}>
            <View style={{ width: w * 0.26, height: w * 0.32, borderRadius: 4, backgroundColor: '#B9D7EE' }} />
            <View style={{ flex: 1, paddingTop: 4 }}>
              <MiniLines widths={[0.8, 0.6, 0.9, 0.5]} h={3} gap={5} />
            </View>
          </View>
          <View style={{ gap: 3 }}>
            {[0, 1].map((i) => (
              <Text key={i} numberOfLines={1} style={{ fontFamily: 'monospace', fontSize: 7, color: '#7B8A99', letterSpacing: 1 }}>
                {'P<PAK<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<'}
              </Text>
            ))}
          </View>
        </View>
      </View>
    );
  }
  if (mode === 'card') {
    return (
      <View style={{ alignItems: 'center', gap: 12 }}>
        <View style={{ width: 230, height: 132, borderRadius: 12, backgroundColor: PAPER, padding: 14, justifyContent: 'space-between' }}>
          <View>
            <View style={{ height: 8, width: '55%', borderRadius: 4, backgroundColor: '#135C9B', opacity: 0.75 }} />
            <View style={{ marginTop: 6, height: 5, width: '35%', borderRadius: 3, backgroundColor: INK_SOFT }} />
          </View>
          <MiniLines widths={[0.55, 0.62, 0.45]} h={4} gap={5} />
        </View>
        <View style={{ width: 230, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.92)', paddingVertical: 8, paddingHorizontal: 12, gap: 7 }}>
          {(['person', 'phone', 'mail'] as const).map((i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Icon name={i} size={14} color="#135C9B" />
              <View style={{ height: 4, flex: 1, borderRadius: 2, backgroundColor: INK_SOFT }} />
            </View>
          ))}
        </View>
      </View>
    );
  }
  // Timestamp
  return (
    <View style={{ width: 250, height: 220, borderRadius: 14, overflow: 'hidden', justifyContent: 'center', alignItems: 'center' }}>
      <LinearGradient colors={['#5F7A92', '#2E4256']} style={StyleSheet.absoluteFill} />
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 70, backgroundColor: 'rgba(0,0,0,0.18)' }} />
      <ClockBadge />
      <View style={{ position: 'absolute', left: 14, bottom: 12, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Icon name="schedule" size={14} dim={false} color="#FFFFFF" />
        <Text className="font-inter-semibold text-[12px] text-[#ffffff]">Stamped on each page</Text>
      </View>
    </View>
  );
}

const introStyles = StyleSheet.create({
  page: {
    borderRadius: 6,
    backgroundColor: PAPER,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
});
