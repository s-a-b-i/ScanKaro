/**
 * Share a document, as a bottom sheet: pick the pages (all are ticked), then the format:
 * PDF (optionally smaller), Word (text read from the pages), one long image, or images.
 * The lock next to Close puts a password on the PDF.
 */
import { useEffect, useMemo, useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Spinner as ActivityIndicator } from '../Loaders';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemeColors, useTheme } from '../../constants/theme';
import { shareDocx } from '../../utils/docx';
import { shareLongImage } from '../../utils/longImage';
import { OCR_LANGUAGES, recognizePages } from '../../utils/ocr';
import { pageSizeFor } from '../../utils/pageShape';
import { imagesToPdf, protectPdf, sharePdf } from '../../utils/pdf';
import { imagesShareFile, shareImagesResult } from '../../utils/pdfToImages';
import { GlassBackground } from '../Glass';
import { Icon } from '../Icon';
import { PasswordSheet } from '../PasswordSheet';

type Props = {
  visible: boolean;
  pages: string[];
  title: string;
  onClose: () => void;
};

type Kind = 'pdf' | 'word' | 'long' | 'images';

export function ShareSheet({ visible, pages, title, onClose }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState<boolean[]>([]);
  const [smaller, setSmaller] = useState(false);
  const [password, setPassword] = useState<string | null>(null);
  const [askPassword, setAskPassword] = useState(false);
  const [busy, setBusy] = useState<Kind | null>(null);

  // Every opening starts with all pages ticked and no password.
  useEffect(() => {
    if (visible) {
      setPicked(pages.map(() => true));
      setPassword(null);
      setBusy(null);
    }
  }, [visible, pages]);

  const chosen = pages.filter((_, i) => picked[i]);
  const count = chosen.length;

  const toggle = (i: number) =>
    setPicked((p) => {
      // At least one page stays ticked.
      if (p[i] && p.filter(Boolean).length === 1) return p;
      return p.map((v, j) => (j === i ? !v : v));
    });

  const run = async (kind: Kind) => {
    if (busy || count === 0) return;
    setBusy(kind);
    try {
      if (kind === 'pdf') {
        let pdf = await imagesToPdf(chosen, {
          title,
          pageSize: await pageSizeFor(chosen),
          size: smaller ? 'smaller' : 'standard',
          searchable: true,
        });
        if (password) pdf = await protectPdf(pdf.uri, password, title);
        await sharePdf(pdf);
      } else if (kind === 'word') {
        const text = await recognizePages(chosen, OCR_LANGUAGES[0]);
        if (!text) {
          Alert.alert('No text found', 'These pages have no text that can be read. Share them as PDF or images instead.');
          return;
        }
        await shareDocx(text, title);
      } else if (kind === 'long') {
        await shareLongImage(chosen, title);
      } else {
        await shareImagesResult(await imagesShareFile(chosen, title));
      }
      onClose();
    } catch (error) {
      Alert.alert('Could not share', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const lockOn = !!password;
  const options: { kind: Kind; icon: 'picture-as-pdf' | 'description' | 'view-day' | 'image'; label: string; sub: string; locked?: boolean }[] = [
    { kind: 'pdf', icon: 'picture-as-pdf', label: 'PDF', sub: lockOn ? 'Opens only with your password' : 'Best for sending and printing' },
    { kind: 'word', icon: 'description', label: 'Word', sub: 'Editable text read from the pages', locked: lockOn },
    { kind: 'long', icon: 'view-day', label: 'Long image', sub: 'All pages in one tall picture', locked: lockOn },
    { kind: 'images', icon: 'image', label: count > 1 ? 'Images' : 'Image', sub: count > 1 ? 'JPG pages in a .zip' : 'JPG', locked: lockOn },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={busy ? undefined : onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <GlassBackground radius={28} variant="sheet" topOnly />
          <View style={styles.handle} />

          {/* Title, then lock and close side by side */}
          <View style={styles.head}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title}>Share</Text>
              <Text style={styles.sub} numberOfLines={1}>
                {count === pages.length ? `${count} page${count === 1 ? '' : 's'}` : `${count} of ${pages.length} pages`}
                {lockOn ? '  ·  Password on' : ''}
              </Text>
            </View>
            <Pressable
              onPress={() => (lockOn ? setPassword(null) : setAskPassword(true))}
              accessibilityRole="button"
              accessibilityLabel={lockOn ? 'Remove the password' : 'Add a password to the PDF'}
              style={[styles.roundBtn, lockOn && styles.roundBtnOn]}
            >
              <Icon name={lockOn ? 'lock' : 'lock-open'} size={20} dim={false} color={lockOn ? '#ffffff' : colors['on-surface']} />
            </Pressable>
            <Pressable
              onPress={onClose}
              disabled={!!busy}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={styles.roundBtn}
            >
              <Icon name="close" size={20} dim={false} color={colors['on-surface']} />
            </Pressable>
          </View>

          {/* Pages to share */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
            {pages.map((uri, i) => (
              <Pressable
                key={`${uri}-${i}`}
                onPress={() => toggle(i)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: !!picked[i] }}
                accessibilityLabel={`Page ${i + 1}`}
                style={[styles.thumb, !picked[i] && styles.thumbOff]}
              >
                <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                <View style={[styles.check, picked[i] ? styles.checkOn : styles.checkOff]}>
                  {picked[i] ? <Icon name="check" size={14} dim={false} color="#ffffff" /> : null}
                </View>
                <Text style={styles.thumbNum}>{i + 1}</Text>
              </Pressable>
            ))}
          </ScrollView>

          {/* Formats */}
          <View style={styles.list}>
            {options.map((o) => {
              const off = !!o.locked || (!!busy && busy !== o.kind);
              return (
                <Pressable
                  key={o.kind}
                  onPress={() => void run(o.kind)}
                  disabled={off || !!busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Share as ${o.label}`}
                  accessibilityHint={o.locked ? 'Remove the password to share in this format' : undefined}
                  style={[styles.row, off && styles.rowOff]}
                  className="active:opacity-70"
                >
                  <View style={styles.rowIcon}>
                    <Icon name={o.icon} size={22} dim={false} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.rowLabel}>{o.label}</Text>
                    <Text style={styles.rowSub} numberOfLines={1}>
                      {o.locked ? 'PDF only while the password is on' : o.sub}
                    </Text>
                  </View>
                  {o.kind === 'pdf' && busy !== 'pdf' ? (
                    <Pressable
                      onPress={() => setSmaller((s) => !s)}
                      accessibilityRole="switch"
                      accessibilityState={{ checked: smaller }}
                      accessibilityLabel="Smaller file"
                      hitSlop={6}
                      style={[styles.chip, smaller && styles.chipOn]}
                    >
                      <Icon name="compress" size={14} dim={false} color={smaller ? '#ffffff' : colors['on-surface-variant']} />
                      <Text style={[styles.chipText, smaller && { color: '#ffffff' }]}>Smaller</Text>
                    </Pressable>
                  ) : null}
                  {busy === o.kind ? (
                    <ActivityIndicator color={colors.primary} />
                  ) : (
                    <Icon name="chevron-right" size={20} color={colors['on-surface-variant']} />
                  )}
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      <PasswordSheet
        visible={askPassword}
        title="Password for the PDF"
        subtitle="Anyone opening the PDF will need it."
        actionLabel="Use password"
        onCancel={() => setAskPassword(false)}
        onSubmit={(pw) => {
          setAskPassword(false);
          setPassword(pw);
        }}
      />
    </Modal>
  );
}

const THUMB_W = 64;

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
    sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden', paddingTop: 8 },
    handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c['outline-variant'], marginBottom: 10 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, marginBottom: 14 },
    title: { color: c['on-surface'], fontFamily: 'InterTight_600SemiBold', fontSize: 22, letterSpacing: -0.4 },
    sub: { color: c['on-surface-variant'], fontFamily: 'InterTight_400Regular', fontSize: 13, marginTop: 2 },
    roundBtn: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(127,127,127,0.14)',
    },
    roundBtnOn: { backgroundColor: c.primary },
    strip: { paddingHorizontal: 20, gap: 10, paddingBottom: 14 },
    thumb: {
      width: THUMB_W,
      height: THUMB_W * 1.35,
      borderRadius: 8,
      overflow: 'hidden',
      backgroundColor: '#ffffff',
      borderWidth: 1,
      borderColor: c['outline-variant'],
    },
    thumbOff: { opacity: 0.45 },
    check: {
      position: 'absolute',
      top: 4,
      right: 4,
      width: 20,
      height: 20,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkOn: { backgroundColor: c.primary },
    checkOff: { borderWidth: 1.5, borderColor: '#ffffff', backgroundColor: 'rgba(0,0,0,0.25)' },
    thumbNum: {
      position: 'absolute',
      left: 4,
      bottom: 4,
      paddingHorizontal: 5,
      borderRadius: 6,
      overflow: 'hidden',
      backgroundColor: 'rgba(11,20,29,0.62)',
      color: '#ffffff',
      fontFamily: 'InterTight_600SemiBold',
      fontSize: 10,
    },
    list: { paddingHorizontal: 12, gap: 4 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 10, borderRadius: 18 },
    rowPressed: { backgroundColor: 'rgba(127,127,127,0.12)' },
    rowOff: { opacity: 0.4 },
    rowIcon: {
      width: 42,
      height: 42,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c['primary-container'] ?? 'rgba(31,132,203,0.12)',
    },
    rowLabel: { color: c['on-surface'], fontFamily: 'InterTight_600SemiBold', fontSize: 16 },
    rowSub: { color: c['on-surface-variant'], fontFamily: 'InterTight_400Regular', fontSize: 12.5, marginTop: 1 },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      height: 30,
      paddingHorizontal: 10,
      borderRadius: 15,
      backgroundColor: 'rgba(127,127,127,0.14)',
    },
    chipOn: { backgroundColor: c.primary },
    chipText: { color: c['on-surface-variant'], fontFamily: 'InterTight_600SemiBold', fontSize: 12 },
  });
