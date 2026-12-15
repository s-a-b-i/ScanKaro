import { useState } from 'react';
import { Alert, LayoutChangeEvent, Modal, Pressable, Text, View } from 'react-native';

import { Spinner as ActivityIndicator } from '../Loaders';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { saveSignature, SavedSignature } from '../../services/signatures';
import { renderSignaturePng, Stroke } from '../../utils/ink';
import { pickScanCamera, pickScanImage } from '../../utils/scanPicker';
import { signatureFromPhoto } from '../../utils/signatureFromPhoto';
import { Icon } from '../Icon';
import { InkCanvas } from './InkCanvas';

const PEN = { color: '#10182b', width: 3.2, opacity: 1 };

type SignaturePadProps = {
  visible: boolean;
  onSaved: (signature: SavedSignature) => void;
  onCancel: () => void;
};

/**
 * Draw a signature with a finger, or take it from a photo of one signed on paper; saved as a
 * transparent PNG for reuse.
 */
export function SignaturePad({ visible, onSaved, onCancel }: SignaturePadProps) {
  const insets = useSafeAreaInsets();
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [lifting, setLifting] = useState(false);

  const fromPhoto = async (camera: boolean) => {
    const uri = camera ? await pickScanCamera(true) : await pickScanImage(true);
    if (!uri) return;
    setLifting(true);
    try {
      const saved = await signatureFromPhoto(uri);
      if (!saved) {
        Alert.alert('No signature found', 'Use a photo of the signature on plain paper, in good light, cropped close around it.');
        return;
      }
      setStrokes([]);
      onSaved(saved);
    } catch (e) {
      Alert.alert('Could not read the photo', e instanceof Error ? e.message : 'Try another photo.');
    } finally {
      setLifting(false);
    }
  };

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize({ width, height });
  };

  const save = () => {
    const png = renderSignaturePng(strokes);
    if (!png) {
      Alert.alert('Sign first', 'Draw your signature in the box.');
      return;
    }
    const saved = saveSignature(png);
    setStrokes([]);
    onSaved(saved);
  };

  const cancel = () => {
    setStrokes([]);
    onCancel();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={cancel} statusBarTranslucent>
      {/* Modals render outside the app root on Android: gestures need their own root here. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
      <View className="flex-1 bg-background px-5" style={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }}>
        <View className="mb-4 flex-row items-center justify-between">
          <Pressable accessibilityLabel="Close" onPress={cancel} hitSlop={8} className="h-11 w-11 items-center justify-center rounded-full bg-surface-container">
            <Icon name="close" size={22} className="text-on-surface" />
          </Pressable>
          <Text className="font-inter-semibold text-[17px] text-on-surface">New signature</Text>
          <Pressable
            onPress={() => setStrokes((s) => s.slice(0, -1))}
            disabled={strokes.length === 0}
            hitSlop={8}
            accessibilityLabel="Undo"
            className={`h-11 w-11 items-center justify-center rounded-full bg-surface-container ${strokes.length ? '' : 'opacity-30'}`}
          >
            <Icon name="undo" size={22} className="text-on-surface" />
          </Pressable>
        </View>

        <Text className="mb-3 font-inter text-[14px] text-on-surface-variant">Sign with your finger inside the box.</Text>

        {/* Always white, so the signature looks the same on paper in light and dark mode. */}
        <View className="h-64 overflow-hidden rounded-3xl bg-white" onLayout={onLayout}>
          <View className="absolute bottom-14 left-6 right-6 h-px bg-[#c9ccd3]" />
          <Text className="absolute bottom-6 left-6 font-inter text-[12px] text-[#8a8f99]">Sign above the line</Text>
          {size.width > 0 ? (
            <InkCanvas
              width={size.width}
              height={size.height}
              transform={{ scale: 1, offsetX: 0, offsetY: 0 }}
              strokes={strokes}
              tool={PEN}
              onStrokeEnd={(s) => setStrokes((current) => [...current, s])}
            />
          ) : null}
        </View>

        <Text className="mb-2 mt-6 font-inter-medium text-[14px] text-on-surface-variant">Signed on paper? Use a photo of it</Text>
        <View className="flex-row gap-3">
          <Pressable
            onPress={() => void fromPhoto(true)}
            disabled={lifting}
            accessibilityLabel="Take a photo of a signature"
            className="h-12 flex-1 flex-row items-center justify-center gap-2 rounded-2xl bg-surface-container active:opacity-80"
          >
            <Icon name="photo-camera" size={20} className="text-on-surface" />
            <Text className="font-inter-medium text-[15px] text-on-surface">Camera</Text>
          </Pressable>
          <Pressable
            onPress={() => void fromPhoto(false)}
            disabled={lifting}
            accessibilityLabel="Choose a signature photo from the gallery"
            className="h-12 flex-1 flex-row items-center justify-center gap-2 rounded-2xl bg-surface-container active:opacity-80"
          >
            <Icon name="photo-library" size={20} className="text-on-surface" />
            <Text className="font-inter-medium text-[15px] text-on-surface">Gallery</Text>
          </Pressable>
        </View>
        <Text className="mt-2 font-inter text-[12px] text-on-surface-variant">
          Crop close around the signature. The paper is removed; only the ink is kept.
        </Text>

        <View className="flex-1" />
        <View className="flex-row gap-3">
          <Pressable
            onPress={() => setStrokes([])}
            className="h-14 flex-1 items-center justify-center rounded-full border border-outline-variant active:bg-surface-container"
          >
            <Text className="font-inter-semibold text-[16px] text-on-surface">Clear</Text>
          </Pressable>
          <Pressable
            onPress={save}
            className="h-14 flex-[2] items-center justify-center rounded-full bg-primary active:opacity-85"
          >
            <Text className="font-inter-semibold text-[16px] text-on-primary">Save signature</Text>
          </Pressable>
        </View>
      </View>
      {lifting ? (
        <View className="absolute inset-0 items-center justify-center bg-black/40">
          <View className="items-center rounded-3xl bg-surface px-8 py-6">
            <ActivityIndicator size="large" />
            <Text className="mt-3 font-inter-medium text-[15px] text-on-surface">Lifting the signature…</Text>
          </View>
        </View>
      ) : null}
      </GestureHandlerRootView>
    </Modal>
  );
}
