/**
 * A document's pages the way a PDF reads: full-width pages stacked top to bottom, each at
 * its own shape, with a "2/5" counter for the page in view. Grid mode shows all pages as
 * thumbnails; tapping one opens it in the stack. `onPageInView` reports the page the user
 * is looking at (Edit and Sign act on it).
 */
import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, useWindowDimensions, View, type ViewToken } from 'react-native';

import { ThemeColors, useTheme } from '../../constants/theme';

/** A4 height / width, used until a page's real size is known. */
const A4 = 1.414;
const GAP = 14;
const SIDE = 16;

type Props = {
  pages: string[];
  mode: 'list' | 'grid';
  /** Space under the last page (for the floating toolbar). */
  bottomInset: number;
  onPageInView: (index: number) => void;
  /** Grid: a thumbnail was tapped. */
  onOpenPage: (index: number) => void;
};

export type DocumentPagesRef = { scrollToPage: (index: number) => void };

export const DocumentPages = forwardRef<DocumentPagesRef, Props>(function DocumentPages(
  { pages, mode, bottomInset, onPageInView, onOpenPage },
  ref,
) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const list = useRef<FlatList<string>>(null);
  const [inView, setInView] = useState(0);
  /** height / width of each page, once its image has loaded. */
  const [ratios, setRatios] = useState<Record<string, number>>({});

  const pageW = width - SIDE * 2;
  const heightOf = useCallback((uri: string) => pageW * (ratios[uri] ?? A4), [pageW, ratios]);

  useImperativeHandle(ref, () => ({
    scrollToPage: (index: number) => {
      // Pages above may not be measured yet: scroll by offset from the known heights.
      let y = 0;
      for (let i = 0; i < index && i < pages.length; i++) y += heightOf(pages[i]) + GAP;
      list.current?.scrollToOffset({ offset: y, animated: false });
    },
  }));

  const onPageInViewRef = useRef(onPageInView);
  onPageInViewRef.current = onPageInView;
  // FlatList needs the same handler for its whole life: it reads the callback through a ref.
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const first = viewableItems.find((v) => v.isViewable && v.index != null);
    if (first?.index != null) {
      setInView(first.index);
      onPageInViewRef.current(first.index);
    }
  }).current;

  if (mode === 'grid') {
    const cell = (width - SIDE * 2 - GAP) / 2;
    return (
      <FlatList
        key="grid"
        data={pages}
        numColumns={2}
        keyExtractor={(uri, i) => `${uri}-${i}`}
        columnWrapperStyle={{ gap: GAP }}
        contentContainerStyle={{ padding: SIDE, gap: GAP + 4, paddingBottom: bottomInset }}
        renderItem={({ item, index }) => (
          <Pressable
            onPress={() => onOpenPage(index)}
            accessibilityRole="button"
            accessibilityLabel={`Page ${index + 1}`}
            style={{ width: cell }}
            className="active:opacity-80"
          >
            <View style={[styles.sheet, { width: cell, height: cell * A4 }]}>
              <Image source={{ uri: item }} style={StyleSheet.absoluteFill} resizeMode="contain" />
            </View>
            <Text style={styles.gridNum}>{index + 1}</Text>
          </Pressable>
        )}
      />
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        key="list"
        ref={list}
        data={pages}
        keyExtractor={(uri, i) => `${uri}-${i}`}
        contentContainerStyle={{ paddingHorizontal: SIDE, paddingTop: SIDE, paddingBottom: bottomInset, gap: GAP }}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 45 }}
        initialNumToRender={3}
        windowSize={5}
        renderItem={({ item, index }) => (
          <View
            style={[styles.sheet, { width: pageW, height: heightOf(item) }]}
            accessible
            accessibilityLabel={`Page ${index + 1} of ${pages.length}`}
          >
            <Image
              source={{ uri: item }}
              style={StyleSheet.absoluteFill}
              resizeMode="contain"
              onLoad={(e) => {
                const { width: w, height: h } = e.nativeEvent.source;
                if (w > 0 && h > 0 && ratios[item] !== h / w) setRatios((r) => ({ ...r, [item]: h / w }));
              }}
            />
          </View>
        )}
      />
      {pages.length > 1 ? (
        <View pointerEvents="none" style={styles.counter}>
          <Text style={styles.counterText}>
            {inView + 1}/{pages.length}
          </Text>
        </View>
      ) : null}
    </View>
  );
});

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    sheet: {
      backgroundColor: '#ffffff',
      borderRadius: 3,
      overflow: 'hidden',
      shadowColor: '#0B141D',
      shadowOpacity: 0.12,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
      elevation: 3,
    },
    counter: {
      position: 'absolute',
      top: SIDE + 8,
      left: SIDE + 8,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 8,
      backgroundColor: 'rgba(11,20,29,0.62)',
    },
    counterText: {
      color: '#ffffff',
      fontFamily: 'InterTight_600SemiBold',
      fontSize: 12,
      fontVariant: ['tabular-nums'],
    },
    gridNum: {
      marginTop: 6,
      textAlign: 'center',
      color: c['on-surface-variant'],
      fontFamily: 'InterTight_500Medium',
      fontSize: 12,
    },
  });
