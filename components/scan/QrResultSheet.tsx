/**
 * The result of a QR / barcode scan: what was read, the matching action (open link, join
 * Wi-Fi, call…), copy and share. Shared by the QR screen and the camera's QR mode.
 */
import * as Clipboard from 'expo-clipboard';
import type { BarcodeType } from 'expo-camera';
import { Modal, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackground } from '../Glass';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import type { Parsed } from '../../utils/qrParse';

export const BARCODE_TYPES: BarcodeType[] = [
  'qr',
  'ean13',
  'ean8',
  'upc_a',
  'upc_e',
  'code128',
  'code39',
  'code93',
  'codabar',
  'itf14',
  'pdf417',
  'datamatrix',
  'aztec',
];

export function QrResultSheet({ result, onClose }: { result: Parsed | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const toast = useToast();

  const copy = async () => {
    if (!result) return;
    await Clipboard.setStringAsync(result.copy);
    toast.show(result.kind === 'wifi' ? 'Password copied' : 'Copied');
  };

  return (
    <Modal visible={!!result} transparent animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/40">
        <Pressable className="flex-1" onPress={onClose} />
        <View className="max-h-[70%] overflow-hidden rounded-t-[32px] px-5 pt-3" style={{ paddingBottom: insets.bottom + 20 }}>
          <GlassBackground radius={32} variant="sheet" topOnly />
          <View className="mb-4 h-1 w-10 self-center rounded-full bg-outline-variant" />
          <View className="mb-4 flex-row items-center gap-3">
            <View className="h-11 w-11 items-center justify-center rounded-2xl bg-primary-container">
              <Icon name={result?.icon ?? 'notes'} size={22} className="text-primary" />
            </View>
            <Text className="font-inter-semibold text-[22px] tracking-[-0.4px] text-on-surface">{result?.title}</Text>
          </View>

          <ScrollView className="mb-4" showsVerticalScrollIndicator={false}>
            {result?.fields.map((f) => (
              <View key={f.label} className="mb-2 rounded-2xl bg-surface-container px-4 py-3">
                <Text className="font-inter text-[12px] text-on-surface-variant">{f.label}</Text>
                <Text selectable className="mt-0.5 font-inter text-[16px] leading-[22px] text-on-surface">
                  {f.value}
                </Text>
              </View>
            ))}
          </ScrollView>

          {result?.action ? (
            <Pressable
              onPress={result.action.run}
              className="mb-3 h-14 flex-row items-center justify-center gap-2 rounded-full bg-primary active:opacity-85"
            >
              <Icon name={result.action.icon} size={20} className="text-on-primary" />
              <Text className="font-inter-semibold text-[17px] text-on-primary">{result.action.label}</Text>
            </Pressable>
          ) : null}
          <View className="flex-row gap-3">
            <Pressable
              onPress={() => void copy()}
              className="h-14 flex-1 flex-row items-center justify-center gap-2 rounded-full border border-outline-variant active:bg-surface-container"
            >
              <Icon name="content-copy" size={18} className="text-on-surface" />
              <Text className="font-inter-semibold text-[16px] text-on-surface">
                {result?.kind === 'wifi' ? 'Copy password' : 'Copy'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => result && void Share.share({ message: result.copy })}
              className="h-14 flex-1 flex-row items-center justify-center gap-2 rounded-full border border-outline-variant active:bg-surface-container"
            >
              <Icon name="share" size={18} className="text-on-surface" />
              <Text className="font-inter-semibold text-[16px] text-on-surface">Share</Text>
            </Pressable>
          </View>
          <Pressable onPress={onClose} className="mt-3 h-12 items-center justify-center">
            <Text className="font-inter-semibold text-[15px] text-on-surface-variant">Scan another</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
