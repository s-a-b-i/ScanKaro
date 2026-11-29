import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Image, LayoutChangeEvent, Modal, StyleSheet, Text, View } from 'react-native';
import { getImageSizeFromUri } from '../../utils/documentScan';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

type ScanningOverlayProps = {
  visible: boolean;
  /** Page shown under the moving scan line. */
  imageUri?: string | null;
  message?: string;
};

/** Full-screen "processing" state: the page with a glowing line sweeping over it. */
export function ScanningOverlay({ visible, imageUri, message = 'Processing…' }: ScanningOverlayProps) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [img, setImg] = useState<{ width: number; height: number } | null>(null);
  const progress = useSharedValue(0);

  useEffect(() => {
    if (!visible || !imageUri) return;
    let off = false;
    void getImageSizeFromUri(imageUri).then((d) => !off && setImg(d)).catch(() => undefined);
    return () => {
      off = true;
    };
  }, [visible, imageUri]);

  // The page's own rectangle inside the box ("contain"): the line sweeps only the page.
  const area = (() => {
    if (!img || !box.width) return { x: 0, y: 0, w: box.width, h: box.height };
    const k = Math.min(box.width / img.width, box.height / img.height);
    const w = img.width * k;
    const h = img.height * k;
    return { x: (box.width - w) / 2, y: (box.height - h) / 2, w, h };
  })();

  useEffect(() => {
    if (!visible) return;
    progress.value = 0;
    progress.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.quad) }), -1, true);
    return () => cancelAnimation(progress);
  }, [visible, progress]);

  const lineStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: area.y + progress.value * Math.max(0, area.h - 48) }],
  }));

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setBox({ width, height });
  };

  if (!visible) return null;

  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.page} onLayout={onLayout}>
          {imageUri ? <Image source={{ uri: imageUri }} style={StyleSheet.absoluteFill} resizeMode="contain" /> : null}
          {box.height > 0 ? (
            <Animated.View style={[styles.line, { left: area.x, width: area.w }, lineStyle]}>
              <LinearGradient
                colors={['rgba(98,192,242,0)', 'rgba(98,192,242,0.45)', 'rgba(98,192,242,0)']}
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.lineCore} />
            </Animated.View>
          ) : null}
        </View>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{message}</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(11,20,29,0.96)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  page: {
    width: '100%',
    flex: 1,
    maxHeight: 560,
    overflow: 'hidden',
  },
  line: {
    position: 'absolute',
    top: 0,
    height: 48,
    justifyContent: 'center',
  },
  lineCore: {
    height: 2,
    backgroundColor: '#ffffff',
  },
  badge: {
    marginTop: 24,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(98,192,242,0.16)',
  },
  badgeText: {
    color: '#ffffff',
    fontFamily: 'InterTight_600SemiBold',
    fontSize: 14,
  },
});
