import { Modal, Pressable, Text, View } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';

import { useTheme } from '../constants/theme';
import { BrandLoader } from './Loaders';

type LoadingOverlayProps = {
  visible: boolean;
  message?: string;
  /** 0..1 for a determinate bar; leave out for the loader only. */
  progress?: number | null;
  /** Shows a Cancel button when given. */
  onCancel?: () => void;
};

/** A wait the user must sit through: OmniKit's loader on a card, with progress and Cancel. */
export function LoadingOverlay({ visible, message = 'Please wait…', progress, onCancel }: LoadingOverlayProps) {
  const { isDark } = useTheme();
  if (!visible) return null;
  const pct = progress == null ? null : Math.max(0, Math.min(1, progress));

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={onCancel ?? (() => {})}>
      <Animated.View entering={FadeIn.duration(160)} className="flex-1 items-center justify-center px-10" style={{ backgroundColor: isDark ? 'rgba(0,0,0,0.55)' : 'rgba(15,23,42,0.32)' }}>
        <Animated.View
          entering={ZoomIn.duration(220)}
          className="w-full max-w-[290px] items-center rounded-[28px] bg-surface-container-lowest px-6 pb-6 pt-8"
          style={{ elevation: 12, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 10 } }}
        >
          <BrandLoader size={46} />
          <Text className="mt-5 text-center font-inter-semibold text-[16px] leading-[22px] text-on-surface">{message}</Text>
          {pct != null ? (
            <View className="mt-4 w-full" accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }}>
              <View className="h-2 w-full overflow-hidden rounded-full bg-surface-container-high">
                <View className="h-full rounded-full" style={{ width: `${Math.max(2, pct * 100)}%`, backgroundColor: '#2563eb' }} />
              </View>
              <Text className="mt-2 text-center font-inter-medium text-[13px] text-on-surface-variant">{Math.round(pct * 100)}%</Text>
            </View>
          ) : (
            <Text className="mt-1 text-center font-inter text-[13px] text-on-surface-variant">This only takes a moment</Text>
          )}
          {onCancel ? (
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              className="mt-5 h-11 w-full items-center justify-center rounded-full bg-surface-container active:opacity-80"
            >
              <Text className="font-inter-semibold text-[15px] text-on-surface">Cancel</Text>
            </Pressable>
          ) : null}
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}
