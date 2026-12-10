import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarcodeScanningResult, CameraView, scanFromURLAsync, useCameraPermissions } from 'expo-camera';
import { LinearGradient } from 'expo-linear-gradient';
import { Alert, AppState, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Spinner as ActivityIndicator } from '../components/Loaders';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import AsyncStorage from '@react-native-async-storage/async-storage';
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
import { cropDocumentFromUri, getImageSizeFromUri, liveToPhoto } from '../utils/documentScan';
import { importFromGallery, prepareGalleryImage, type PreparedImport } from '../utils/galleryImport';
import { composeIdCard } from '../utils/idCard';
import { splitSpread } from '../utils/imageFiles';
import { pickImages, pickScanImage } from '../utils/scanPicker';
import { ID_PHOTO_SIZES } from '../utils/idPhoto';
import { addQrHistory, formatName } from '../utils/qr';
import { parseCode, type Parsed } from '../utils/qrParse';
import { formatStamp, stampImage } from '../utils/timestamp';
import { goBackOr } from '../utils/navigation';
import { QuadStabilizer } from '../utils/quadStabilizer';
import type { DetectProfile } from '../utils/pageDetector';
import { useViewSize } from '../utils/useViewSize';


/** Which shapes the live detector looks for in each scan mode. */
function detectProfile(mode: string): DetectProfile {
  if (mode === 'id' || mode === 'passport' || mode === 'card') return 'card';
  if (mode === 'receipt') return 'receipt';
  if (mode === 'whiteboard' || mode === 'slides') return 'board';
  if (mode === 'book') return 'book';
  return 'page';
}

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
      : modeParam === 'passport'
        ? 'id'
        : modeParam && (SCAN_MODES as readonly string[]).includes(modeParam)
        ? (modeParam as ScanMode)
        : 'single',
  );
  /** Keeps shooting: each page is cropped to its found edges and counted; Done opens Enhance. */
  const batchMode = mode === 'batch';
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

    // Receipts keep their Gray filter; other pages open with Enhance (the default).
    const filterParams = mode === 'receipt' ? { filter: 'gray' } : undefined;
    if (page.corners) {
      // Like a scanner app: straight to the finished page (cropped, straightened, filtered).
      // The photo and corners stay with the page, so Crop (in Enhance) can still adjust them.
      const uri = await cropDocumentFromUri(page.uri, page.corners);
      if (source === 'camera') {
        // The cut-out page appears on the camera screen while a scan line sweeps down it.
        const size = await getImageSizeFromUri(uri);
        sweep.set(0);
        setShot((cur) => (cur ? { ...cur, page: { uri, w: size.width, h: size.height }, phase: 'scanning' } : cur));
        sweep.set(withTiming(1, { duration: reduced ? 0 : 850, easing: Easing.inOut(Easing.quad) }));
        await pause(950);
      }
      addPage(uri, null, { uri: page.uri, corners: page.corners });
      router.push({ pathname: '/enhance', params: filterParams });
      return;
    }
    // No page found: let the user place the corners.
    addPage(page.uri, null);
    router.push(filterParams ? { pathname: '/crop', params: filterParams } : '/crop');
  };

  const handleImportFromGallery = async () => {
    if (importing) return;
    if (idTwoSided) {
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
          const prepared = await prepareGalleryImage(photo, { profile: scanProfile });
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
      const page = await importFromGallery(() => setImporting(true), { profile: scanProfile });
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
  // Size of the view the camera fills (not the window: see utils/useViewSize.ts).
  const { width: W, height: H, onLayout: onRootLayout } = useViewSize();

  // Live page outline (every mode except QR and ID photo), in screen points.
  const [livePoints, setLivePoints] = useState<{ x: number; y: number }[] | null>(null);
  const lastLive = useRef<LiveQuad | null>(null);
  /** The outline as last drawn (screen points), for smoothing the next one. */
  const stabilizer = useRef<QuadStabilizer | null>(null);
  const smoothed = useRef<{ x: number; y: number }[] | null>(null);
  /** Outline tint progress (kept at 0: photos are taken with the shutter only). */
  const autoProgress = useSharedValue(0);
  /** Frames in a row without a page: the outline hides only after a few. */
  const misses = useRef(0);

  /** Modes whose intro was dismissed in this visit. */
  const [introDone, setIntroDone] = useState<Partial<Record<ScanMode, boolean>>>({});
  /**
   * Everyday tabs (Document, Batch) explain themselves only the first time ever; that is kept
   * on the phone. Null while it is being read, so the card does not flash up and away.
   */
  const [seenOnce, setSeenOnce] = useState<Partial<Record<ScanMode, boolean>> | null>(null);
  useEffect(() => {
    let alive = true;
    AsyncStorage.multiGet(ONCE_INTROS.map((m) => INTRO_SEEN_KEY + m))
      .then((rows) => {
        if (!alive) return;
        const seen: Partial<Record<ScanMode, boolean>> = {};
        rows.forEach(([k, v]) => {
          if (v) seen[k.slice(INTRO_SEEN_KEY.length) as ScanMode] = true;
        });
        setSeenOnce(seen);
      })
      .catch(() => alive && setSeenOnce({}));
    return () => {
      alive = false;
    };
  }, []);
  const onceMode = ONCE_INTROS.includes(mode);
  const showIntro = !!INTRO[mode] && !introDone[mode] && !shot && (!onceMode || (seenOnce !== null && !seenOnce[mode]));
  const dismissIntro = () => {
    setIntroDone((d) => ({ ...d, [mode]: true }));
    if (onceMode) {
      setSeenOnce((s) => ({ ...(s ?? {}), [mode]: true }));
      AsyncStorage.setItem(INTRO_SEEN_KEY + mode, '1').catch(() => {});
    }
  };
  /** ID card tab: which kind of card the example and the copy are for. */
  const [idKind, setIdKind] = useState<IdKind>(() => (modeParam === 'passport' ? 'passport' : 'id'));
  /** ID tab: front and back (cards), or one side (General, Certificate). */
  const idTwoSided = mode === 'id' && (ID_KINDS.find((k) => k.kind === idKind)?.sides ?? 2) === 2;
  /** A certificate is a page, not a card: look for a page and frame it as A4. */
  const idTall = mode === 'id' && (idKind === 'certificate' || idKind === 'passport');
  const scanProfile: DetectProfile = idTall ? 'page' : detectProfile(mode);
  /** The new tab's icon and name, shown briefly over the camera when switching tabs. */
  const [modeFlash, setModeFlash] = useState<{ mode: ScanMode; n: number } | null>(null);
  useEffect(() => {
    if (!modeFlash) return;
    const t = setTimeout(() => setModeFlash(null), 650);
    return () => clearTimeout(t);
  }, [modeFlash]);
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
    const ratio = mode === 'idphoto' ? idSize.heightMm / idSize.widthMm : idTall ? 1.414 : FRAME_RATIO[mode];
    const maxW = W * (mode === 'qr' ? 0.66 : mode === 'receipt' ? 0.62 : 0.84);
    const w = Math.min(maxW, (availH * 0.86) / ratio, mode === 'qr' ? 270 : 9999);
    const h = w * ratio;
    return { x: (W - w) / 2, y: topSpace + (availH - h) / 2, w, h };
  }, [H, W, bottomSpace, mode, topSpace, idSize, idTall]);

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
  // Scan-line sweep over the finished page (0 = top, 1 = bottom).
  const sweep = useSharedValue(0);
  const sweepFillStyle = useAnimatedStyle(() => ({ height: `${sweep.get() * 100}%` }));
  const sweepLineStyle = useAnimatedStyle(() => ({ top: `${sweep.get() * 100}%`, opacity: sweep.get() < 0.98 ? 1 : 0 }));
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

      // The outline seen at the shutter, on the photo: the photo's page is searched from it
      // (same page, its corners then pinned on the sharp photo) with this tab's page type.
      const live = liveAtShot
        ? liveToPhoto(liveAtShot.points, { w: liveAtShot.frameW, h: liveAtShot.frameH }, photo, { W, H })
        : null;
      let page: PreparedImport;
      try {
        page = await prepareGalleryImage(photo.uri, { profile: scanProfile, live });
      } catch {
        page = { uri: photo.uri, corners: null };
      }
      if (!page.corners && live) {
        const size = await getImageSizeFromUri(page.uri);
        const [tl, tr, br, bl] = live.map((p) => ({ x: p.x * size.width, y: p.y * size.height }));
        page = { ...page, corners: { topLeft: tl, topRight: tr, bottomRight: br, bottomLeft: bl } };
      }
      if (!page.corners && mode === 'id') {
        // A card whose edges cannot be seen (a pale card on white paper): it was lined up in the
        // guide frame, so the frame is the crop. The preview fills the screen ("cover").
        const size = await getImageSizeFromUri(page.uri);
        const s = Math.max(W / size.width, H / size.height);
        const ox = (size.width * s - W) / 2;
        const oy = (size.height * s - H) / 2;
        const at = (x: number, y: number) => ({ x: (x + ox) / s, y: (y + oy) / s });
        page = {
          ...page,
          corners: {
            topLeft: at(frame.x, frame.y),
            topRight: at(frame.x + frame.w, frame.y),
            bottomRight: at(frame.x + frame.w, frame.y + frame.h),
            bottomLeft: at(frame.x, frame.y + frame.h),
          },
        };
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

      if (idTwoSided) {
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

  /** Each live detection: moves the steadied outline onto the page. */
  const onLiveQuad = useCallback(
    (quad: LiveQuad | null) => {
      if (!quad) {
        // One missed frame is normal (motion blur); only a run of misses means the page left.
        misses.current++;
        // ~20 detections a second: hold through a few blurry frames (~0.3 s) before hiding.
        if (misses.current < 6) return;
        lastLive.current = null;
        smoothed.current = null;
        stabilizer.current?.reset();
        setLivePoints(null);
        return;
      }
      misses.current = 0;
      lastLive.current = quad;
      const s = Math.max(W / quad.frameW, H / quad.frameH);
      const ox = (W - quad.frameW * s) / 2;
      const oy = (H - quad.frameH * s) / 2;
      // The frame fills the preview ("cover"): same scale, centred.
      const raw = quad.points.map((p) => ({ x: p.x * quad.frameW * s + ox, y: p.y * quad.frameH * s + oy }));
      // Steady but responsive: one-frame shape flickers are dropped, jitter is filtered
      // strongly when still and barely when moving (utils/quadStabilizer.ts).
      if (!stabilizer.current) stabilizer.current = new QuadStabilizer(W);
      const pts = stabilizer.current.push(raw, Date.now());
      if (!pts) return;
      smoothed.current = pts;
      setLivePoints(pts);
    },
    [H, W],
  );

  // Selected mode stays centred in the strip.
  const stripRef = useRef<ScrollView>(null);
  const itemX = useRef<Record<string, { x: number; w: number }>>({});
  useEffect(() => {
    const it = itemX.current[mode];
    if (it) stripRef.current?.scrollTo({ x: Math.max(0, it.x + it.w / 2 - W / 2), animated: !reduced });
  }, [mode, reduced, W]);

  const selectMode = (next: ScanMode) => {
    if (next === mode) return;
    const apply = () => {
      setLivePoints(null);
      lastLive.current = null;
      smoothed.current = null;
      stabilizer.current?.reset();
      setFacing(next === 'idphoto' ? 'front' : 'back');
      setIdFront(null);
      setQrResult(null);
      qrLocked.current = false;
      setMode(next);
      setModeFlash((f) => ({ mode: next, n: (f?.n ?? 0) + 1 }));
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

  const hint =
    mode !== 'id'
      ? MODE_HINT[mode]
      : idKind === 'certificate'
        ? 'Rotate your device and fit the document into the borders'
        : !idTwoSided
          ? 'Fit it into the borders'
          : idFront
            ? 'Turn the card over: now the back'
            : 'Fit the front of the card into the borders';
  const idKindLabel = ID_KINDS.find((k) => k.kind === idKind)?.label ?? 'ID Card';
  const canUseCamera = !!permission?.granted;
  const batchCount = batchMode ? pageCount : 0;
  const flashInfo = FLASH[flash];

  return (
    <View style={{ flex: 1, backgroundColor: '#05090D' }} onLayout={onRootLayout}>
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
              onBarcodeScanned={!qrResult && !showIntro ? onBarcode : undefined}
            />
          ) : (
            <DocCamera
              ref={docCamRef}
              active={cameraOn}
              facing={facing}
              flash={flash}
              detect={mode !== 'idphoto' && !shot && !showIntro && !capturing}
              profile={scanProfile}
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

      {/* ID tab: where the card goes, which side, and what kind (CamScanner-style) */}
      {canUseCamera && mode === 'id' && !shot && !showIntro ? (
        <Appear key={`idframe-${idKind}-${idFront ? 'b' : 'f'}`} from="zoom" duration={260} style={StyleSheet.absoluteFill} pointerEvents="none">
          <View style={{ position: 'absolute', left: frame.x, top: frame.y, width: frame.w, height: frame.h, alignItems: 'center', justifyContent: 'center' }}>
            <Corners size={34} thick={4} />
            {idKind === 'passport' ? <PassportGuide w={frame.w} h={frame.h} /> : null}
            {idTwoSided ? (
              <Text className="font-inter-bold text-[30px] text-[#ffffff]" style={{ opacity: 0.85, textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 8 }}>
                {idFront ? 'Back' : 'Front'}
              </Text>
            ) : null}
          </View>
          <View style={{ position: 'absolute', left: 0, right: 0, top: frame.y + frame.h + 14, alignItems: 'center' }}>
            <View className="flex-row items-center gap-1.5 overflow-hidden rounded-full px-3.5 py-1.5">
              <GlassBackground radius={16} variant="media" />
              <Icon name={idKind === 'certificate' ? 'description' : idKind === 'passport' ? 'book' : 'badge'} size={15} dim={false} className="text-[#ffffff]" />
              <Text className="font-inter-semibold text-[13px] text-[#ffffff]">
                {idKindLabel}
                {idTwoSided ? (idFront ? '  ·  2 of 2' : '  ·  1 of 2') : ''}
              </Text>
            </View>
          </View>
        </Appear>
      ) : null}

      {!canUseCamera ? (
        <Appear from="fade" duration={260} style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingBottom: 150 }]}>
          <View className="mb-5 h-20 w-20 items-center justify-center rounded-3xl" style={{ backgroundColor: 'rgba(98,192,242,0.16)' }}>
            <Icon name="photo-camera" size={36} className="text-[#ffffff]" />
          </View>
          <Text className="text-center font-inter-bold text-[22px] text-[#ffffff]">Allow the camera</Text>
          <Text className="mt-2 text-center font-inter text-[15px] leading-[21px]" style={{ color: 'rgba(255,255,255,0.72)' }}>
            OmniKit needs the camera to scan pages and codes. You can also import a photo below.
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
          {shot.page ? (
            <ScannedPage page={shot.page} width={W} height={H} fillStyle={sweepFillStyle} lineStyle={sweepLineStyle} />
          ) : shot.points ? (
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
                <Icon name={shot.phase === 'found' || shot.phase === 'scanning' ? 'check-circle' : 'crop-free'} size={18} dim={false} className="text-[#ffffff]" />
              )}
              <Text className="font-inter-semibold text-[14px] text-[#ffffff]">
                {shot.phase === 'finding' ? 'Finding the page…' : shot.phase === 'found' ? 'Page found' : shot.phase === 'scanning' ? 'Scanning…' : 'Adjust the edges next'}
              </Text>
            </View>
          </View>
        </Animated.View>
      ) : null}

      {/* Feature intro for every tab: an example, what you get, then the camera (CamScanner-style) */}
      {showIntro && canUseCamera ? (
        <Appear key={`intro-${mode}`} from="fade" duration={260} style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,9,13,0.62)' }]}>
          <ScrollView
            style={{ flex: 1, marginTop: topSpace, marginBottom: bottomSpace }}
            contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingVertical: 8, alignItems: 'center', justifyContent: 'center' }}
            showsVerticalScrollIndicator={false}
          >
            <Appear key={`art-${mode}-${mode === 'id' ? idKind : ''}`} from="zoom" duration={320}>
              <IntroArt mode={mode} idKind={idKind} maxH={Math.min(290, (H - topSpace - bottomSpace) * 0.48)} />
            </Appear>
            <Text className="mt-5 text-center font-inter-bold text-[19px] text-[#ffffff]">
              {mode === 'id' ? ID_KINDS.find((k) => k.kind === idKind)?.title : INTRO[mode]?.title}
            </Text>
            <Text className="mt-1.5 text-center font-inter text-[14px] leading-[20px]" style={{ color: 'rgba(255,255,255,0.78)' }}>
              {mode === 'id' ? ID_KINDS.find((k) => k.kind === idKind)?.text : INTRO[mode]?.text}
            </Text>
            {mode === 'id' ? (
              // Which card: the example and the copy follow; Passport opens its own tab.
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 14, flexGrow: 0, alignSelf: 'stretch' }} contentContainerStyle={{ gap: 8, paddingHorizontal: 2 }}>
                {ID_KINDS.map((k) => {
                  const on = k.kind === idKind;
                  return (
                    <Pressable
                      key={k.kind}
                      onPress={() => {
                        setIdKind(k.kind);
                        setIdFront(null);
                      }}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: on }}
                      className="h-10 justify-center rounded-xl px-3.5"
                      style={{ backgroundColor: on ? '#FFFFFF' : 'rgba(255,255,255,0.14)' }}
                    >
                      <Text className="font-inter-semibold text-[13px]" style={{ color: on ? '#135C9B' : '#FFFFFF' }}>
                        {k.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
            <PressScale
              onPress={dismissIntro}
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
          </ScrollView>
        </Appear>
      ) : null}

      {/* Switching tabs: the new tab's icon and name over the camera for a moment */}
      {modeFlash && !showIntro && canUseCamera && !shot ? (
        <Appear key={`flash-${modeFlash.n}`} from="fade" duration={160} pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', paddingBottom: bottomSpace - topSpace }]}>
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5,9,13,0.5)' }]} />
          <View className="items-center">
            <View className="h-14 w-14 items-center justify-center rounded-2xl" style={{ backgroundColor: 'rgba(98,192,242,0.2)' }}>
              <Icon name={TAB_ICON[modeFlash.mode]} size={30} dim={false} className="text-[#ffffff]" />
            </View>
            <Text className="mt-2 font-inter-semibold text-[16px] text-[#ffffff]">{TABS.find((t) => t.mode === modeFlash.mode)?.label}</Text>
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

        {/* ID photo only: the photo size. Every other mode is a single tab below. */}
        {mode === 'idphoto' ? (
          <View style={{ height: 50, alignItems: 'center', justifyContent: 'center' }}>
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
          </View>
        ) : null}

        {/* Modes: one row of tabs, the active one in sky blue with a small bar above */}
        <ScrollView
          ref={stripRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginTop: 8 }}
          contentContainerStyle={{ paddingHorizontal: W / 2 - 40, alignItems: 'center', gap: 4 }}
        >
          {TABS.map((g) => {
            const on = g.mode === mode;
            return (
              <Pressable
                key={g.mode}
                onLayout={(e) => {
                  const { x, width: w } = e.nativeEvent.layout;
                  itemX.current[g.mode] = { x, w };
                  if (on) stripRef.current?.scrollTo({ x: Math.max(0, x + w / 2 - W / 2), animated: false });
                }}
                onPress={() => selectMode(g.mode)}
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
              accessibilityLabel={idTwoSided && idFront ? 'Take the back side' : 'Take photo'}
              scale={0.9}
              style={[styles.shutterRing, !canUseCamera && { opacity: 0.4 }]}
            >
              <View style={styles.shutterInner}>{capturing ? <ActivityIndicator color="#1F84CB" /> : null}</View>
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

/**
 * The finished page on the camera screen right after a shot: centred over a dimmed view, with
 * a cyan scan line sweeping down it (CamScanner-style) before Enhance opens.
 */
function ScannedPage({
  page,
  width,
  height,
  fillStyle,
  lineStyle,
}: {
  page: { uri: string; w: number; h: number };
  width: number;
  height: number;
  fillStyle: ReturnType<typeof useAnimatedStyle>;
  lineStyle: ReturnType<typeof useAnimatedStyle>;
}) {
  const s = Math.min((width * 0.84) / page.w, (height * 0.62) / page.h);
  const pw = page.w * s;
  const ph = page.h * s;
  return (
    <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(5,9,13,0.6)' }]}>
      <View style={{ width: pw, height: ph, marginTop: -height * 0.06, borderRadius: 4, overflow: 'hidden', backgroundColor: '#FFFFFF' }}>
        <Image source={{ uri: page.uri }} style={{ width: pw, height: ph }} resizeMode="stretch" />
        <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: 0, backgroundColor: 'rgba(98,192,242,0.16)' }, fillStyle]} />
        <Animated.View
          style={[
            {
              position: 'absolute',
              left: 0,
              right: 0,
              height: 3,
              marginTop: -1.5,
              backgroundColor: '#62C0F2',
              shadowColor: '#62C0F2',
              shadowOpacity: 0.9,
              shadowRadius: 8,
              elevation: 6,
            },
            lineStyle,
          ]}
        />
      </View>
    </View>
  );
}

type Shot = {
  uri: string;
  w: number;
  h: number;
  /** Found page corners in screen points (TL, TR, BR, BL), or null while finding. */
  points: { x: number; y: number }[] | null;
  /** The cut-out, straightened page, shown while it is "scanned". */
  page?: { uri: string; w: number; h: number };
  phase: 'finding' | 'found' | 'scanning' | 'none';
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
/**
 * Scan modes, one row of tabs along the bottom (no second row). Each sets the shape the live
 * outline looks for (utils/pageDetector.ts profiles), so cards, receipts and boards are found
 * edge to edge like pages.
 */
const TABS: { mode: ScanMode; label: string }[] = [
  { mode: 'single', label: 'Document' },
  { mode: 'batch', label: 'Batch' },
  { mode: 'id', label: 'ID & cards' },
  { mode: 'card', label: 'Business card' },
  { mode: 'receipt', label: 'Receipt' },
  { mode: 'qr', label: 'QR code' },
  { mode: 'book', label: 'Book' },
  { mode: 'whiteboard', label: 'Whiteboard' },
  { mode: 'slides', label: 'Slides' },
  { mode: 'timestamp', label: 'Timestamp' },
  { mode: 'idphoto', label: 'ID photo' },
];

/** Icon per tab, shown when switching to it. */
const TAB_ICON: Record<ScanMode, IconName> = {
  auto: 'document-scanner',
  single: 'description',
  batch: 'collections',
  id: 'badge',
  card: 'contact-page',
  passport: 'book',
  receipt: 'receipt-long',
  qr: 'qr-code-scanner',
  book: 'menu-book',
  whiteboard: 'draw',
  slides: 'slideshow',
  timestamp: 'schedule',
  idphoto: 'portrait',
};

/** Modes that still show a frame: the QR target and the ID photo's head-and-shoulders area. */
const MASKED: ScanMode[] = ['qr', 'idphoto'];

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

/** An open passport in the frame: the fold across the middle, the photo page below it. */
function PassportGuide({ w, h }: { w: number; h: number }) {
  const lower = h / 2;
  const pad = w * 0.07;
  const face = Math.min(w * 0.3, lower * 0.5);
  const line = { position: 'absolute' as const, height: 12, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.55)' };
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {/* The fold: drawn dash by dash (a dashed one-sided border shows solid on Android). */}
      <View style={{ position: 'absolute', left: 0, right: 0, top: h / 2 - 1.5, height: 3, flexDirection: 'row', justifyContent: 'space-between' }}>
        {Array.from({ length: Math.floor(w / 12) }, (_, i) => (
          <View key={i} style={{ width: 6, height: 3, borderRadius: 1.5, backgroundColor: 'rgba(255,255,255,0.9)' }} />
        ))}
      </View>
      <View style={{ position: 'absolute', left: pad, top: h / 2 + lower * 0.18, width: face, height: face * 1.15 }}>
        <Svg width={face} height={face * 1.15} viewBox="0 0 100 115">
          <Path
            d="M50 6 C30 6 22 22 24 40 C25 52 30 60 36 64 L36 72 C20 76 6 84 4 100 C3 108 8 112 14 112 L86 112 C92 112 97 108 96 100 C94 84 80 76 64 72 L64 64 C70 60 75 52 76 40 C78 22 70 6 50 6 Z"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth={4}
            strokeLinejoin="round"
          />
        </Svg>
      </View>
      <View style={[line, { left: pad * 2 + face, top: h / 2 + lower * 0.24, width: w * 0.2 }]} />
      <View style={[line, { left: pad * 2 + face, top: h / 2 + lower * 0.38, width: w * 0.4 }]} />
      <View style={[line, { left: pad * 2 + face, top: h / 2 + lower * 0.52, width: w * 0.4 }]} />
      <View style={[line, { left: pad, right: pad, top: h / 2 + lower * 0.76 }]} />
    </View>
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

/** Tabs whose intro shows only the first time ever (the everyday ones); the rest once a visit. */
const ONCE_INTROS: ScanMode[] = ['single', 'batch'];
const INTRO_SEEN_KEY = 'scan.introSeen.';

type IdKind = 'general' | 'id' | 'licence' | 'passport' | 'bank' | 'certificate' | 'other';
/**
 * Kinds of card on the ID card tab. Cards are two-sided (front, then back, on one A4 page);
 * General and Certificate are one side, saved like a page. Passport opens its own tab.
 */
const ID_KINDS: { kind: IdKind; label: string; title: string; text: string; sides: 1 | 2 }[] = [
  { kind: 'general', label: 'General', title: 'Any card or document', text: 'Fit it into the borders. It is cropped, straightened and cleaned up.', sides: 1 },
  { kind: 'id', label: 'ID Card', title: 'ID card copy', text: 'Scan the front, then the back. Both sides go on one A4 page, ready to print or share.', sides: 2 },
  { kind: 'licence', label: 'Driver Licence', title: 'Driver licence copy', text: 'Front and back of your licence on one A4 page, straight and sharp.', sides: 2 },
  { kind: 'passport', label: 'Passport', title: 'Passport copy', text: 'Open it at the photo page and fit both pages into the borders: the photo page goes below the fold.', sides: 1 },
  { kind: 'bank', label: 'Bank Card', title: 'Bank card copy', text: 'Both sides of the card on one page. Cover the numbers you do not want to share.', sides: 2 },
  { kind: 'certificate', label: 'Certificate', title: 'Certificate copy', text: 'Rotate your device and fit the certificate into the borders. Saved as a clean A4 page.', sides: 1 },
  { kind: 'other', label: 'Other Card', title: 'Card copy', text: 'Student, staff or membership card: front and back on one A4 page.', sides: 2 },
];

/** Example pictures (rendered specimens, see assets/intro/README.txt). */
const ID_IMAGE: Record<IdKind, number> = {
  general: require('../assets/intro/id-card.jpg'),
  id: require('../assets/intro/id-card.jpg'),
  licence: require('../assets/intro/licence.jpg'),
  passport: require('../assets/intro/passport.jpg'),
  bank: require('../assets/intro/bank-card.jpg'),
  certificate: require('../assets/intro/certificate.jpg'),
  other: require('../assets/intro/other-card.jpg'),
};
const MODE_IMAGE: Partial<Record<ScanMode, number>> = {
  single: require('../assets/intro/document.jpg'),
  receipt: require('../assets/intro/receipt.jpg'),
  book: require('../assets/intro/book.jpg'),
  whiteboard: require('../assets/intro/whiteboard.jpg'),
  slides: require('../assets/intro/slides.jpg'),
  passport: require('../assets/intro/passport.jpg'),
  card: require('../assets/intro/business-card.jpg'),
};

/** Every tab first explains what you get, with an example, before the camera. */
const INTRO: Partial<Record<ScanMode, { title: string; text: string; cta: string }>> = {
  single: {
    title: 'Scan documents',
    text: 'The page edges are found as you point, then the page is cropped, straightened and cleaned up.',
    cta: 'Capture',
  },
  batch: {
    title: 'Scan many pages',
    text: 'Take each page one after another, then tap Done. They are saved together as one document.',
    cta: 'Capture',
  },
  receipt: {
    title: 'Scan receipts',
    text: 'Long receipts are found end to end and saved sharp and readable, for expenses and returns.',
    cta: 'Capture',
  },
  qr: {
    title: 'Scan QR codes',
    text: 'Read QR codes and barcodes: links, Wi-Fi, contacts and more. Nothing to tap, just point.',
    cta: 'Start scanning',
  },
  book: {
    title: 'Book scan',
    text: 'Scan two pages at once with the spine in the middle. They are split into two straight pages.',
    cta: 'Capture',
  },
  whiteboard: {
    title: 'Capture whiteboards',
    text: 'Cut glare and reflections and keep notes, sketches and drawings from class or work.',
    cta: 'Capture',
  },
  slides: {
    title: 'Scan slides',
    text: 'Scan slides and screens for clear, straight images without the ripple lines.',
    cta: 'Capture',
  },
  idphoto: {
    title: 'Make ID photos',
    text: 'Passport and visa photo sizes. Put your head inside the outline and take the photo.',
    cta: 'Capture',
  },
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

/** Four blue corner marks around an example, like the live outline. */
function FoundCorners({ inset = -8 }: { inset?: number }) {
  const c = { position: 'absolute' as const, width: 22, height: 22, borderColor: '#62C0F2' };
  return (
    <>
      <View style={[c, { left: inset, top: inset, borderLeftWidth: 3, borderTopWidth: 3, borderTopLeftRadius: 6 }]} />
      <View style={[c, { right: inset, top: inset, borderRightWidth: 3, borderTopWidth: 3, borderTopRightRadius: 6 }]} />
      <View style={[c, { left: inset, bottom: inset, borderLeftWidth: 3, borderBottomWidth: 3, borderBottomLeftRadius: 6 }]} />
      <View style={[c, { right: inset, bottom: inset, borderRightWidth: 3, borderBottomWidth: 3, borderBottomRightRadius: 6 }]} />
    </>
  );
}

/** A small page with text lines. */
function MiniPage({ w, title = true }: { w: number; title?: boolean }) {
  return (
    <View style={[introStyles.page, { width: w, height: w * 1.41, justifyContent: 'flex-start', alignItems: 'stretch', padding: w * 0.1 }]}>
      {title ? <View style={{ height: 7, width: '55%', borderRadius: 4, backgroundColor: '#135C9B', opacity: 0.75, marginBottom: 10 }} /> : null}
      <MiniLines widths={[1, 0.92, 0.97, 0.7, 1, 0.88, 0.95, 0.6, 0.9, 0.8]} h={4} gap={6} />
    </View>
  );
}

/** A QR-like pattern (fixed, not a real code). */
function MiniQr({ size }: { size: number }) {
  const n = 21;
  const cell = size / n;
  const finder = (x: number, y: number) => x < 7 && y < 7 ? true : x >= n - 7 && y < 7 ? true : x < 7 && y >= n - 7;
  const rects: string[] = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let on: boolean;
      if (finder(x, y)) {
        const fx = x < 7 ? x : x - (n - 7);
        const fy = y < 7 ? y : y - (n - 7);
        on = fx === 0 || fy === 0 || fx === 6 || fy === 6 || (fx >= 2 && fx <= 4 && fy >= 2 && fy <= 4);
      } else {
        on = ((x * 7 + y * 13 + x * y) % 5) < 2;
      }
      if (on) rects.push(`M${x * cell} ${y * cell}h${cell}v${cell}h${-cell}z`);
    }
  return (
    <Svg width={size} height={size}>
      <Path d={rects.join('')} fill="#10233A" />
    </Svg>
  );
}

/** A sample picture for a feature intro, sized to fit and with a soft shadow. */
function IntroPhoto({ source, ratio, width, maxH = 290 }: { source: number; ratio: number; width: number; maxH?: number }) {
  let w = width;
  let h = w * ratio;
  if (h > maxH) {
    h = maxH;
    w = h / ratio;
  }
  return (
    <View style={{ width: w, height: h, borderRadius: 10, backgroundColor: '#FFFFFF', shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 10 }}>
      <Image source={source} style={{ width: w, height: h, borderRadius: 10 }} resizeMode="cover" accessibilityIgnoresInvertColors />
    </View>
  );
}

/** The example picture for a feature intro. */
function IntroArt({ mode, idKind = 'id', maxH = 290 }: { mode: ScanMode; idKind?: IdKind; maxH?: number }) {
  if (mode === 'id') {
    const r = Image.resolveAssetSource(ID_IMAGE[idKind]);
    return <IntroPhoto source={ID_IMAGE[idKind]} ratio={r.height / r.width} width={idKind === 'passport' ? 200 : 186} maxH={maxH} />;
  }
  if (MODE_IMAGE[mode]) {
    const src = MODE_IMAGE[mode]!;
    const r = Image.resolveAssetSource(src);
    return <IntroPhoto source={src} ratio={r.height / r.width} width={mode === 'receipt' ? 170 : 250} maxH={maxH} />;
  }
  if (mode === 'batch') {
    return (
      <View style={{ width: 230, height: 250, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ position: 'absolute', transform: [{ rotate: '-10deg' }, { translateX: -34 }] }}>
          <MiniPage w={140} title={false} />
        </View>
        <View style={{ position: 'absolute', transform: [{ rotate: '8deg' }, { translateX: 34 }] }}>
          <MiniPage w={140} title={false} />
        </View>
        <MiniPage w={150} />
        <View style={{ position: 'absolute', right: 14, bottom: 6, height: 34, minWidth: 34, borderRadius: 17, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1F84CB', borderWidth: 2, borderColor: '#FFFFFF' }}>
          <Text className="font-inter-bold text-[15px] text-[#ffffff]">3</Text>
        </View>
      </View>
    );
  }
  if (mode === 'qr') {
    return (
      <View style={{ padding: 18 }}>
        <View style={{ padding: 14, borderRadius: 14, backgroundColor: PAPER }}>
          <MiniQr size={150} />
        </View>
        <FoundCorners inset={2} />
      </View>
    );
  }
  if (mode === 'idphoto') {
    const tile = (w: number) => (
      <View style={{ width: w, height: w * (45 / 35), borderRadius: 4, overflow: 'hidden', backgroundColor: '#DCEBF7' }}>
        <PersonOutline w={w} h={w * (45 / 35)} />
      </View>
    );
    return (
      <View style={[introStyles.page, { width: 250, height: 190, flexDirection: 'row', gap: 14, padding: 14 }]}>
        <View style={{ alignItems: 'center' }}>
          {tile(96)}
          <Text className="mt-1.5 font-inter-semibold text-[10.5px]" style={{ color: '#4A5E73' }}>
            35 × 45 mm
          </Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: 104, gap: 6 }}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <View key={i}>{tile(30)}</View>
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
