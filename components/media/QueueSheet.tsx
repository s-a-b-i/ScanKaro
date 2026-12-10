/**
 * The player's queue: what plays next. Tap a file to jump to it, × to take it out of the queue
 * (the file itself is untouched).
 */
import { FlatList, Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackground } from '../Glass';
import { Icon } from '../Icon';
import { MediaThumb } from './MediaRow';
import type { MediaRef } from '../../utils/playbackStore';

export function QueueSheet({
  visible,
  queue,
  index,
  onJump,
  onRemove,
  onClose,
}: {
  visible: boolean;
  queue: MediaRef[];
  index: number;
  onJump: (i: number) => void;
  onRemove: (i: number) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/40">
        <Pressable className="flex-1" onPress={onClose} accessibilityLabel="Close queue" />
        <View className="max-h-[75%] overflow-hidden rounded-t-[28px] px-3 pt-3" style={{ paddingBottom: insets.bottom + 8 }}>
          <GlassBackground radius={28} variant="sheet" topOnly />
          <View className="mb-3 h-1 w-10 self-center rounded-full bg-outline-variant" />
          <View className="mb-2 flex-row items-center px-2">
            <Text accessibilityRole="header" className="flex-1 font-inter-bold text-[17px] text-on-surface">
              Queue
            </Text>
            <Text className="font-inter text-[13px] text-on-surface-variant">
              {index + 1} of {queue.length}
            </Text>
          </View>
          <FlatList
            data={queue}
            keyExtractor={(r, i) => `${i}:${r.uri}`}
            initialScrollIndex={visible && index > 3 ? index - 2 : undefined}
            getItemLayout={(_, i) => ({ length: 64, offset: 64 * i, index: i })}
            renderItem={({ item: r, index: i }) => {
              const current = i === index;
              return (
                <Pressable
                  onPress={() => onJump(i)}
                  accessibilityRole="button"
                  accessibilityLabel={`${r.title}${current ? ', now playing' : ''}`}
                  accessibilityState={{ selected: current }}
                  className={`h-16 flex-row items-center rounded-2xl px-2 active:bg-surface-container ${current ? 'bg-primary-container' : ''}`}
                >
                  <MediaThumb uri={r.uri} kind={r.kind} size={44} radius={10} />
                  <Text
                    className={`ml-3 flex-1 font-inter-semibold text-[14.5px] ${current ? 'text-on-primary-container' : 'text-on-surface'}`}
                    numberOfLines={1}
                  >
                    {r.title}
                  </Text>
                  {current ? <Icon name="equalizer" size={20} className="mr-1 text-on-primary-container" /> : null}
                  {queue.length > 1 ? (
                    <Pressable
                      onPress={() => onRemove(i)}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${r.title} from the queue`}
                      className="h-11 w-11 items-center justify-center rounded-full active:bg-surface-container-high"
                    >
                      <Icon name="close" size={20} className="text-on-surface-variant" />
                    </Pressable>
                  ) : null}
                </Pressable>
              );
            }}
          />
        </View>
      </View>
    </Modal>
  );
}
