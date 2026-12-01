/**
 * Save: a simple last step. A large preview, the name, which folder (one row of chips), and
 * two buttons: Save (into the library) and Share (PDF or images, picked when sharing).
 * Page size and quality are chosen for the user: page-shaped for receipts, A4 otherwise, at
 * high quality.
 */
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CreateFolderSheet } from '../components/CreateFolderSheet';
import { Icon } from '../components/Icon';
import { FolderIcon } from '../components/FileIcons';
import { FrostBackdrop } from '../components/FrostBackdrop';
import { GlassBackground, GlassButton } from '../components/Glass';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { appConfig } from '../constants/config';
import { accent } from '../constants/brand';
import { useTheme } from '../constants/theme';
import { useApp } from '../context/AppProvider';
import { useScan } from '../context/ScanProvider';
import { uploadScanPages } from '../services/uploadScan';
import { imagesToPdf, sharePdf } from '../utils/pdf';
import { imagesShareFile, shareImagesResult } from '../utils/pdfToImages';
import { pageSizeFor } from '../utils/pageShape';
import { clearTempFiles } from '../utils/tempFiles';
import { goBackOr } from '../utils/navigation';

export default function ExportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const a = accent(isDark);
  const { folders, createFolder, refreshDocuments, refreshFolders } = useApp();
  const { pages, pageCount, title, folderId, documentId, setTitle, setFolderId, finish } = useScan();

  const [showCreateFolder, setShowCreateFolder] = useState(false);
  const [showFolderPicker, setShowFolderPicker] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [fitPages, setFitPages] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  // Receipts (long, narrow pages) share as a PDF cut to their shape.
  useEffect(() => {
    let alive = true;
    void pageSizeFor(pages).then((size) => alive && setFitPages(size === 'fit'));
    return () => {
      alive = false;
    };
  }, [pages]);

  useEffect(() => {
    if (!title && pages.length > 0) {
      const date = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      setTitle(`Scan ${date}`);
    }
  }, [pages.length, title, setTitle]);

  if (pageCount === 0) {
    return (
      <View className="flex-1 items-center justify-center bg-surface px-8" style={{ paddingTop: insets.top }}>
        <Text className="mb-4 text-center font-inter text-body-lg text-on-surface-variant">
          No pages to save. Scan a document first.
        </Text>
        <Pressable onPress={() => router.replace('/scan')} className="rounded-full bg-primary px-6 py-3">
          <Text className="font-inter-semibold text-title-md text-on-primary">Start scanning</Text>
        </Pressable>
      </View>
    );
  }

  const save = async () => {
    const docTitle = title.trim() || 'Untitled Scan';
    setBusy(appConfig.cloud.enabled ? 'Uploading your scan…' : 'Saving your scan…');
    try {
      const { documentId: savedId } = await uploadScanPages(pages, { title: docTitle, folderId, documentId });
      await Promise.all([refreshDocuments(), refreshFolders()]);
      finish();
      // Pages are now copied into the library; working files are no longer needed.
      clearTempFiles();
      // Close the scan flow (Scan, Crop, Enhance, Save) so Back from the document goes Home.
      router.dismissAll();
      router.push(`/document/${savedId}`);
    } catch (error) {
      Alert.alert(
        appConfig.cloud.enabled ? 'Upload failed' : 'Save failed',
        error instanceof Error ? error.message : 'Could not save your document. Try again.',
      );
    } finally {
      setBusy(null);
    }
  };

  const shareAs = async (kind: 'pdf' | 'images') => {
    const docTitle = title.trim() || 'Scan';
    try {
      if (kind === 'pdf') {
        setBusy('Creating PDF…');
        const pdf = await imagesToPdf(pages, { title: docTitle, pageSize: fitPages ? 'fit' : 'a4', size: 'standard', searchable: true });
        setBusy(null);
        await sharePdf(pdf);
      } else {
        // Every page: one page shares as the .jpg, several as a .zip.
        setBusy('Preparing images…');
        const result = await imagesShareFile(pages, docTitle);
        setBusy(null);
        await shareImagesResult(result);
      }
    } catch (error) {
      setBusy(null);
      Alert.alert('Could not share', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const share = () =>
    Alert.alert('Share as', undefined, [
      { text: 'PDF', onPress: () => void shareAs('pdf') },
      { text: pageCount > 1 ? 'Images (.zip)' : 'Image (JPG)', onPress: () => void shareAs('images') },
      { text: 'Cancel', style: 'cancel' },
    ]);

  const handleCreateFolder = async (name: string) => {
    setCreatingFolder(true);
    try {
      const folder = await createFolder(name);
      setFolderId(folder.id);
      setShowCreateFolder(false);
    } catch (error) {
      Alert.alert('Error', error instanceof Error ? error.message : 'Could not create folder');
    } finally {
      setCreatingFolder(false);
    }
  };

  const folderIndex = folders.findIndex((f) => f.id === folderId);
  const chosen = folderIndex >= 0 ? folders[folderIndex] : null;
  const pickFolder = (id: string | null) => {
    setFolderId(id);
    setShowFolderPicker(false);
  };
  return (
    <View className="flex-1 bg-background">
      <FrostBackdrop />
      <LoadingOverlay visible={!!busy} message={busy ?? ''} />

      {/* Header: glass back button, centred title */}
      <View className="flex-row items-center px-4" style={{ paddingTop: insets.top + 6, height: insets.top + 62 }}>
        <GlassButton onPress={() => goBackOr(router, '/scan')} accessibilityLabel="Go back" size={44} variant="clear" style={styles.lift}>
          <Icon name="arrow-back-ios-new" size={18} dim={false} className="text-on-surface" />
        </GlassButton>
        <Text className="flex-1 text-center font-inter-bold text-[18px] text-on-surface">Save</Text>
        <View className="w-11" />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: insets.bottom + 120 }} showsVerticalScrollIndicator={false}>
        {/* Preview in a frosted frame */}
        <View className="items-center">
          <View className="w-[64%] overflow-hidden rounded-[26px] p-2.5" style={styles.lift}>
            <GlassBackground radius={26} variant="clear" />
            <View className="aspect-[3/4] w-full overflow-hidden rounded-[18px] bg-white">
              <Image source={{ uri: pages[0] }} className="h-full w-full" resizeMode="cover" />
            </View>
          </View>
          <View className="mt-3 overflow-hidden rounded-full px-3 py-1">
            <GlassBackground radius={14} variant="clear" noBlur />
            <Text className="font-inter-semibold text-[12.5px] text-on-surface-variant">
              {pageCount} page{pageCount === 1 ? '' : 's'}
            </Text>
          </View>
        </View>

        {/* Name */}
        <Text className="mb-2 ml-1 mt-6 font-inter-semibold text-[13px] uppercase tracking-wider text-on-surface-variant">Name</Text>
        <View className="h-14 flex-row items-center overflow-hidden rounded-[20px] px-4" style={styles.lift}>
          <GlassBackground radius={20} variant="clear" />
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="Document name"
            placeholderTextColor={`${colors['on-surface-variant']}99`}
            selectTextOnFocus
            accessibilityLabel="Document name"
            className="flex-1 py-0 font-inter-semibold text-[17px] text-on-surface"
          />
          <Icon name="edit" size={19} className="text-primary" />
        </View>

        {/* Folder: one row showing where it goes; tap to choose */}
        <Text className="mb-2 ml-1 mt-6 font-inter-semibold text-[13px] uppercase tracking-wider text-on-surface-variant">Save to</Text>
        <Pressable
          onPress={() => setShowFolderPicker(true)}
          accessibilityRole="button"
          accessibilityLabel={`Folder: ${chosen?.title ?? 'No folder'}. Change`}
          className="h-16 flex-row items-center gap-3 overflow-hidden rounded-[20px] px-3 active:opacity-80"
          style={styles.lift}
        >
          <GlassBackground radius={20} variant="clear" />
          {chosen ? (
            <FolderIcon index={folderIndex} size={40} />
          ) : (
            <View className="h-10 w-10 items-center justify-center rounded-xl bg-surface-container">
              <Icon name="inbox" size={22} dim={false} className="text-on-surface-variant" />
            </View>
          )}
          <View className="min-w-0 flex-1">
            <Text className="font-inter-semibold text-[16px] text-on-surface" numberOfLines={1}>
              {chosen?.title ?? 'No folder'}
            </Text>
            <Text className="font-inter text-[12.5px] text-on-surface-variant" numberOfLines={1}>
              {chosen ? `${chosen.count} file${chosen.count === 1 ? '' : 's'}` : 'Saved in All Documents'}
            </Text>
          </View>
          <Text className="font-inter-semibold text-[14px] text-primary">Change</Text>
        </Pressable>
        {/* All pages (only when there are several) */}
        {pageCount > 1 ? (
          <>
            <Text className="mb-2 ml-1 mt-5 font-inter-semibold text-[13px] uppercase tracking-wider text-on-surface-variant">Pages</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-4" contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 6, gap: 10 }}>
              {pages.map((uri, index) => (
                <View key={`${uri}-${index}`} className="h-[96px] w-[72px] overflow-hidden rounded-xl bg-white" style={styles.lift}>
                  <Image source={{ uri }} className="h-full w-full" resizeMode="cover" />
                  <View className="absolute bottom-1 right-1 rounded-full bg-black/60 px-1.5">
                    <Text className="font-inter-semibold text-[11px] text-white">{index + 1}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>
          </>
        ) : null}
      </ScrollView>

      {/* Floating actions: glossy Save, glass Share */}
      <View className="absolute left-4 right-4 flex-row items-center gap-3" style={{ bottom: insets.bottom + 16 }}>
        <Pressable
          onPress={() => void save()}
          disabled={!!busy}
          accessibilityRole="button"
          accessibilityLabel="Save document"
          className={`h-[58px] flex-1 overflow-hidden rounded-full active:opacity-90 ${busy ? 'opacity-60' : ''}`}
          style={[styles.saveShadow, { shadowColor: a.glow }]}
        >
          <LinearGradient colors={a.button} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <LinearGradient colors={['rgba(255,255,255,0.3)', 'rgba(255,255,255,0)']} locations={[0, 0.55]} style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, styles.saveRim]} />
          <View className="flex-1 flex-row items-center justify-center gap-2">
            <Icon name="check" size={22} dim={false} className="text-[#ffffff]" />
            <Text className="font-inter-semibold text-[17px] text-[#ffffff]">Save</Text>
          </View>
        </Pressable>
        <GlassButton onPress={share} accessibilityLabel="Share" size={58} variant="clear" style={styles.lift}>
          <Icon name="share" size={23} dim={false} className="text-primary" />
        </GlassButton>
      </View>

      {/* Folder picker */}
      <Modal visible={showFolderPicker} transparent animationType="slide" onRequestClose={() => setShowFolderPicker(false)}>
        <View className="flex-1 justify-end bg-black/40">
          <Pressable className="flex-1" onPress={() => setShowFolderPicker(false)} accessibilityLabel="Close" />
          <View className="max-h-[70%] overflow-hidden rounded-t-[32px] pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
            <GlassBackground radius={32} variant="sheet" topOnly />
            <View className="mb-3 h-1 w-10 self-center rounded-full bg-outline-variant" />
            <Text className="mb-2 px-5 font-inter-bold text-[20px] text-on-surface">Save to</Text>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 8 }}>
              {[{ id: null as string | null, title: 'No folder', sub: 'Saved in All Documents' }, ...folders.map((f) => ({ id: f.id as string | null, title: f.title, sub: `${f.count} file${f.count === 1 ? '' : 's'}` }))].map((row, i) => {
                const on = (folderId ?? null) === row.id;
                return (
                  <Pressable
                    key={row.id ?? 'none'}
                    onPress={() => pickFolder(row.id)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    className={`mb-1 h-16 flex-row items-center gap-3 rounded-2xl px-3 ${on ? 'bg-primary/10' : 'active:bg-on-surface/5'}`}
                  >
                    {row.id ? (
                      <FolderIcon index={i - 1} size={40} />
                    ) : (
                      <View className="h-10 w-10 items-center justify-center rounded-xl bg-surface-container">
                        <Icon name="inbox" size={22} dim={false} className="text-on-surface-variant" />
                      </View>
                    )}
                    <View className="min-w-0 flex-1">
                      <Text className="font-inter-semibold text-[16px] text-on-surface" numberOfLines={1}>{row.title}</Text>
                      <Text className="font-inter text-[12.5px] text-on-surface-variant">{row.sub}</Text>
                    </View>
                    {on ? <Icon name="check-circle" size={24} filled dim={false} className="text-primary" /> : null}
                  </Pressable>
                );
              })}
              <Pressable
                onPress={() => {
                  setShowFolderPicker(false);
                  setShowCreateFolder(true);
                }}
                accessibilityRole="button"
                className="h-14 flex-row items-center gap-3 rounded-2xl px-3 active:bg-on-surface/5"
              >
                <View className="h-10 w-10 items-center justify-center rounded-xl bg-primary-container">
                  <Icon name="add" size={22} dim={false} className="text-primary" />
                </View>
                <Text className="font-inter-semibold text-[16px] text-primary">New folder</Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <CreateFolderSheet
        visible={showCreateFolder}
        loading={creatingFolder}
        onClose={() => setShowCreateFolder(false)}
        onCreate={handleCreateFolder}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  /** Soft drop shadow under glass. */
  lift: { shadowColor: '#1a3a7a', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 6 } },
  saveShadow: { shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 7 }, elevation: 6 },
  saveRim: { borderRadius: 29, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' },
});