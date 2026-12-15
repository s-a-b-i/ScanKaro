/**
 * "More" for an open document, as a bottom sheet: the document (thumbnail, name to rename,
 * tags), four quick actions, then the app's tools that work on this document, grouped
 * (Convert, Smart tools, Manage), and Delete at the end. Tapping a tool closes the sheet
 * and runs it.
 */
import { ComponentProps, useMemo } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { pastel } from '../../constants/pastel';
import { ThemeColors, useTheme } from '../../constants/theme';
import { EditableTitle } from '../EditableTitle';
import { GlassBackground } from '../Glass';
import { Icon } from '../Icon';

type IconName = ComponentProps<typeof Icon>['name'];

export type MoreAction = { icon: IconName; label: string; onPress: () => void };
export type MoreSection = { title: string; items: MoreAction[] };

type Props = {
  visible: boolean;
  onClose: () => void;
  thumbUri?: string;
  title: string;
  onRename: (title: string) => void;
  tagsLabel: string;
  hasTags: boolean;
  onTags: () => void;
  quick: MoreAction[];
  sections: MoreSection[];
  onDelete: () => void;
};

export function MoreSheet({ visible, onClose, thumbUri, title, onRename, tagsLabel, hasTags, onTags, quick, sections, onDelete }: Props) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const tint = pastel('blue', isDark);

  // Close first, then act: a tool that opens a screen or the share sheet shouldn't sit under this one.
  const act = (fn: () => void) => () => {
    onClose();
    fn();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 8, maxHeight: '88%' }]}>
          <GlassBackground radius={28} variant="sheet" topOnly />
          <View style={styles.handle} />

          <View style={styles.titleRow}>
            <Text style={styles.sheetTitle}>More</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={styles.roundBtn}>
              <Icon name="close" size={20} dim={false} color={colors['on-surface']} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 8 }}>
            {/* The document */}
            <View style={styles.docRow}>
              <View style={styles.thumb}>
                {thumbUri ? <Image source={{ uri: thumbUri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                <EditableTitle value={title} onChange={onRename} />
                <Pressable onPress={act(onTags)} accessibilityRole="button" accessibilityLabel="Tags and expiry date" style={styles.chip}>
                  <Icon name="label" size={14} className={hasTags ? 'text-primary' : 'text-on-surface-variant'} />
                  <Text style={styles.chipText} numberOfLines={1}>
                    {tagsLabel}
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* Quick actions */}
            <View style={styles.quickRow}>
              {quick.map((a) => (
                <Pressable
                  key={a.label}
                  onPress={act(a.onPress)}
                  accessibilityRole="button"
                  accessibilityLabel={a.label}
                  style={styles.quickItem}
                  className="active:opacity-60"
                >
                  <View style={[styles.quickIcon, { backgroundColor: colors.primary }]}>
                    <Icon name={a.icon} size={24} dim={false} color="#ffffff" />
                  </View>
                  <Text style={styles.quickLabel} numberOfLines={2}>
                    {a.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.divider} />

            {sections.map((s) => (
              <View key={s.title} style={styles.section}>
                <Text style={styles.sectionTitle}>{s.title}</Text>
                <View style={styles.grid}>
                  {s.items.map((a) => (
                    <Pressable
                      key={a.label}
                      onPress={act(a.onPress)}
                      accessibilityRole="button"
                      accessibilityLabel={a.label}
                      style={styles.gridItem}
                      className="active:opacity-60"
                    >
                      <View style={[styles.gridIcon, { backgroundColor: tint }]}>
                        <Icon name={a.icon} size={22} dim={false} color={colors.primary} />
                      </View>
                      <Text style={styles.gridLabel} numberOfLines={2}>
                        {a.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ))}

            <Pressable
              onPress={act(onDelete)}
              accessibilityRole="button"
              accessibilityLabel="Delete document"
              style={styles.delete}
              className="active:opacity-60"
            >
              <Icon name="delete-outline" size={20} dim={false} color={colors.error} />
              <Text style={[styles.deleteText, { color: colors.error }]}>Delete document</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
    sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden', paddingTop: 8 },
    handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c['outline-variant'], marginBottom: 6 },
    titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, marginBottom: 8 },
    sheetTitle: { color: c['on-surface'], fontFamily: 'InterTight_600SemiBold', fontSize: 22, letterSpacing: -0.4 },
    roundBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(127,127,127,0.14)',
    },
    docRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 8 },
    thumb: {
      width: 48,
      height: 64,
      borderRadius: 6,
      overflow: 'hidden',
      backgroundColor: '#ffffff',
      borderWidth: 1,
      borderColor: c['outline-variant'],
    },
    chip: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      height: 28,
      paddingHorizontal: 10,
      borderRadius: 14,
      backgroundColor: 'rgba(127,127,127,0.14)',
      maxWidth: 220,
    },
    chipText: { flexShrink: 1, color: c['on-surface-variant'], fontFamily: 'InterTight_500Medium', fontSize: 12 },
    quickRow: { flexDirection: 'row', paddingHorizontal: 12, paddingTop: 14, paddingBottom: 6 },
    quickItem: { flex: 1, alignItems: 'center', gap: 8 },
    quickIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
    quickLabel: { color: c['on-surface'], fontFamily: 'InterTight_500Medium', fontSize: 12.5, textAlign: 'center' },
    divider: { height: 6, backgroundColor: 'rgba(127,127,127,0.10)', marginVertical: 12 },
    section: { paddingHorizontal: 12, marginBottom: 8 },
    sectionTitle: { color: c['on-surface'], fontFamily: 'InterTight_600SemiBold', fontSize: 15, paddingHorizontal: 8, marginBottom: 10 },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    gridItem: { width: '25%', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 2 },
    gridIcon: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
    gridLabel: { color: c['on-surface-variant'], fontFamily: 'InterTight_500Medium', fontSize: 12, textAlign: 'center' },
    delete: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 52, marginTop: 6 },
    deleteText: { fontFamily: 'InterTight_600SemiBold', fontSize: 15 },
  });
