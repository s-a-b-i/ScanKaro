import { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Icon } from '../Icon';
import { ViewTransform } from './InkCanvas';

type DraggableMarkProps = {
  /** Top-left in page-image pixels. */
  x: number;
  y: number;
  transform: ViewTransform;
  selected: boolean;
  onSelect: () => void;
  /** New top-left in page-image pixels. */
  onMove: (x: number, y: number) => void;
  /** Shown on the selected mark as a small × badge. */
  onDelete?: () => void;
  children: ReactNode;
};

/** Room around the mark for its selection frame, so selecting it does not shift it. */
const PAD = 6;
const BLUE = '#1F84CB';

/**
 * A text or signature placed on the page: tap to select, drag to move. The selected one is
 * framed in blue (visible on white paper and on dark photos alike) with an × to delete it.
 */
export function DraggableMark({ x, y, transform, selected, onSelect, onMove, onDelete, children }: DraggableMarkProps) {
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  const { scale, offsetX, offsetY } = transform;

  const pan = Gesture.Pan()
    .onBegin(() => {
      scheduleOnRN(onSelect);
    })
    .onUpdate((e) => {
      dx.value = e.translationX;
      dy.value = e.translationY;
    })
    .onEnd((e) => {
      scheduleOnRN(onMove, x + e.translationX / scale, y + e.translationY / scale);
    })
    .onFinalize(() => {
      dx.value = 0;
      dy.value = 0;
    });

  const style = useAnimatedStyle(() => ({
    position: 'absolute',
    left: offsetX + x * scale - PAD,
    top: offsetY + y * scale - PAD,
    transform: [{ translateX: dx.value }, { translateY: dy.value }],
  }));

  return (
    <Animated.View style={style}>
      <GestureDetector gesture={pan}>
        <View
          style={{
            padding: PAD - 2,
            borderWidth: 2,
            borderRadius: 8,
            borderColor: selected ? BLUE : 'transparent',
            backgroundColor: selected ? 'rgba(31,132,203,0.08)' : 'transparent',
          }}
        >
          {children}
        </View>
      </GestureDetector>
      {selected ? (
        <>
          {[
            { left: -4, top: -4 },
            { right: -4, top: -4 },
            { left: -4, bottom: -4 },
            { right: -4, bottom: -4 },
          ].map((pos, i) =>
            // The top-right corner carries the delete badge instead of a dot.
            onDelete && i === 1 ? null : (
              <View
                key={i}
                pointerEvents="none"
                style={{ position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: '#fff', borderWidth: 2, borderColor: BLUE, ...pos }}
              />
            ),
          )}
          {onDelete ? (
            <Pressable
              onPress={onDelete}
              hitSlop={10}
              accessibilityLabel="Delete"
              style={{
                position: 'absolute',
                right: -13,
                top: -13,
                width: 26,
                height: 26,
                borderRadius: 13,
                backgroundColor: '#D93025',
                borderWidth: 2,
                borderColor: '#fff',
                alignItems: 'center',
                justifyContent: 'center',
                elevation: 3,
              }}
            >
              <Icon name="close" size={15} color="#fff" />
            </Pressable>
          ) : null}
        </>
      ) : null}
    </Animated.View>
  );
}
