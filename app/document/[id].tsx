import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as MediaLibrary from 'expo-media-library';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Spinner as ActivityIndicator } from '../../components/Loaders';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemeColors, useTheme } from '../../constants/theme';

import { CreateFolderSheet, MoveFolderSheet } from '../../components/CreateFolderSheet';
import { DocumentPages, type DocumentPagesRef } from '../../components/document/DocumentPages';
import { DocumentViewerToolbar } from '../../components/document/DocumentViewerToolbar';
import { MoreSheet, type MoreAction, type MoreSection } from '../../components/document/MoreSheet';
import { ShareSheet } from '../../components/document/ShareSheet';
import { useToast } from '../../components/Toast';
import { EditableTitle } from '../../components/EditableTitle';
import { Appear } from '../../components/motion';
import { Icon } from '../../components/Icon';
import { GlassBackground } from '../../components/Glass';
import { DocumentDetailsSheet } from '../../components/DocumentDetailsSheet';
import { PasswordSheet } from '../../components/PasswordSheet';
import { printPages } from '../../utils/print';
import { pageSizeFor } from '../../utils/pageShape';
import { daysUntil, expiryLabel } from '../../utils/reminders';
import { LoadingOverlay } from '../../components/LoadingOverlay';
import { useApp } from '../../context/AppProvider';
import { useDeleteWithUndo } from '../../hooks/useDeleteWithUndo';
import { useScan } from '../../context/ScanProvider';
import { getDocumentById } from '../../services';
import { DocumentItem } from '../../types';
import { goBackOr } from '../../utils/navigation';
import { shareDocx } from '../../utils/docx';
import { shareLongImage } from '../../utils/longImage';
import { OCR_LANGUAGES, recognizePages } from '../../utils/ocr';
import { shareAsExcel, shareAsPptx } from '../../utils/office';
import { imagesToPdf, protectPdf, sharePdf } from '../../utils/pdf';
import { PDF_MIME, saveFilesToDevice } from '../../utils/saveToDevice';


export default function DocumentViewerScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id, saved } = useLocalSearchParams<{ id: string; saved?: 'new' | 'updated' }>();
  const { folders, moveDocumentToFolder, toggleFavorite, renameDocument, refreshDocuments, createFolder } =
    useApp();
  const { setDocumentId, setTitle, setFolderId, reset, addPage } = useScan();

  const [document, setDocument] = useState<DocumentItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [activePage, setActivePage] = useState(0);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  /** Progress message while a slow job (PDF, Word, gallery…) runs. */
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const toast = useToast();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const deleteWithUndo = useDeleteWithUndo();
  const [lockOpen, setLockOpen] = useState(false);
  const [view, setView] = useState<'list' | 'grid'>('list');
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const pagesRef = useRef<DocumentPagesRef>(null);
  // Arriving straight from a scan: the document is already saved; a short note says so.
  const [savedNote, setSavedNote] = useState<string | null>(null);
  useEffect(() => {
    if (!saved) return;
    setSavedNote(saved === 'updated' ? 'Pages saved' : 'Saved');
    const t = setTimeout(() => setSavedNote(null), 2600);
    return () => clearTimeout(t);
  }, [saved]);

  const reload = async () => {
    if (!id) return;
    const doc = await getDocumentById(id);
    setDocument(doc);
  };

  // Pick up changes made elsewhere (Manage pages, Add page) when returning here.
  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      void getDocumentById(id).then((doc) => {
        setDocument(doc);
        setActivePage((p) => Math.min(p, Math.max(0, (doc?.pages ?? 1) - 1)));
      });
    }, [id]),
  );

  useEffect(() => {
    let cancelled = false;

    (async () => {
      if (!id) {
        setLoading(false);
        return;
      }

      setLoading(true);
      const doc = await getDocumentById(id);
      if (!cancelled) {
        setDocument(doc);
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color="#8e8e93" />
      </View>
    );
  }

  if (!document) {
    return (
      <View style={styles.loading}>
        <Text style={styles.emptyText}>Document not found</Text>
        <Pressable onPress={() => goBackOr(router, '/(tabs)')} style={styles.emptyBtn}>
          <Text style={styles.emptyBtnText}>Go Home</Text>
        </Pressable>
      </View>
    );
  }

  const pages = document.pageUrls?.length
    ? document.pageUrls
    : document.image
      ? [document.image]
      : [];

  const handleOcr = () => {
    router.push({
      pathname: '/ocr',
      params: {
        documentId: document.id,
        publicId: document.firstPagePublicId ?? document.pagePublicIds?.[activePage] ?? '',
      },
    });
  };

  const handleShare = () => {
    if (pages.length > 0) setShareOpen(true);
  };

  /** Runs a slow job behind the progress overlay; errors are shown with their reason. */
  const withBusy = async (message: string, job: () => Promise<unknown>, failTitle = 'Could not finish') => {
    setBusyMsg(message);
    try {
      await job();
    } catch (error) {
      Alert.alert(failTitle, error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusyMsg(null);
    }
  };

  /** Shares the document as a password-protected PDF. */
  const shareLocked = (password: string) => {
    setLockOpen(false);
    void withBusy(
      'Locking PDF…',
      async () => {
        const pdf = await imagesToPdf(pages, { title: document.title, pageSize: await pageSizeFor(pages), searchable: true });
        await sharePdf(await protectPdf(pdf.uri, password, document.title));
      },
      'Could not share',
    );
  };

  const printAs = (perSheet: 1 | 2 | 4) =>
    void withBusy('Preparing to print…', () => printPages(pages, document.title, perSheet), 'Could not print');

  const toWord = () =>
    void withBusy(
      'Reading text…',
      async () => {
        const text = document.ocrText?.trim() || (await recognizePages(pages, OCR_LANGUAGES[0]));
        if (!text.trim()) throw new Error('No text was found in this document.');
        await shareDocx(text, document.title);
      },
      'Could not make the Word file',
    );

  const savePdfToDevice = () =>
    void withBusy(
      'Creating PDF…',
      async () => {
        const pdf = await imagesToPdf(pages, { title: document.title, pageSize: await pageSizeFor(pages), searchable: true });
        const saved = await saveFilesToDevice([{ uri: pdf.uri, name: pdf.name, mimeType: PDF_MIME }]);
        if (saved) toast.show(`Saved ${pdf.name}`);
      },
      'Could not save',
    );

  const saveToGallery = () =>
    void withBusy(
      'Saving to gallery…',
      async () => {
        const permission = await MediaLibrary.requestPermissionsAsync(true);
        if (!permission.granted) throw new Error('Allow OmniKit to save photos in Settings, then try again.');
        for (const uri of pages) await MediaLibrary.saveToLibraryAsync(uri);
        toast.show(pages.length === 1 ? 'Saved to gallery' : `${pages.length} pages saved to gallery`);
      },
      'Could not save',
    );

  /** Opens one page in Enhance (filters, crop, rotate, fingers); Done saves it back over the page. */
  const editPage = (index: number) => {
    const uri = pages[index];
    if (!uri) return;
    reset();
    addPage(uri);
    router.push({ pathname: '/enhance', params: { editDoc: document.id, editPage: String(index) } });
  };

  /** Erase pen marks: a cleaned copy is saved next to this document. */
  const cleanCopy = () => {
    reset();
    pages.forEach((uri) => addPage(uri));
    setTitle(`${document.title} (clean)`);
    if (document.folderId) setFolderId(document.folderId);
    router.push({ pathname: '/enhance', params: { filter: 'noMarks' } });
  };

  const handlePrint = () => {
    if (pages.length <= 1) {
      void printAs(1);
      return;
    }
    // Tap outside to cancel (Android shows at most three buttons).
    Alert.alert(
      'Print',
      'How many pages on each sheet of paper?',
      [
        { text: '1 per sheet', onPress: () => void printAs(1) },
        { text: '2 per sheet', onPress: () => void printAs(2) },
        { text: '4 per sheet', onPress: () => void printAs(4) },
      ],
      { cancelable: true },
    );
  };

  const handleMove = async (folderId: string | null) => {
    setMoveOpen(false);
    await moveDocumentToFolder(document.id, folderId);
    await reload();
  };

  const handleDelete = () => {
    // Undoable: the banner on the previous screen offers Undo.
    goBackOr(router, '/(tabs)');
    void deleteWithUndo([document.id]);
  };

  const handleAddPage = () => {
    reset();
    setDocumentId(document.id);
    setTitle(document.title);
    if (document.folderId) setFolderId(document.folderId);
    router.push('/scan');
  };

  const annotate = (tool?: 'sign' | 'erase') =>
    router.push({ pathname: '/annotate/[id]', params: { id: document.id, page: String(activePage), ...(tool ? { tool } : {}) } });

  // The most used actions, always in reach. Everything else is under More (⋮).
  const toolbarActions = [
    { icon: 'add-a-photo' as const, label: 'Add', onPress: handleAddPage },
    { icon: 'auto-fix-high' as const, label: 'Edit', onPress: () => editPage(activePage) },
    { icon: 'draw' as const, label: 'Sign', onPress: () => annotate() },
    { icon: 'description' as const, label: 'To Word', onPress: toWord },
    { icon: 'auto-awesome-motion' as const, label: 'Pages', onPress: () => router.push(`/manage-pages/${document.id}`) },
  ];

  const tagsLabel = document.tags.length ? document.tags.slice(0, 2).join(', ') : 'Tags +';

  const moreQuick: MoreAction[] = [
    { icon: 'auto-fix-high', label: 'Edit page', onPress: () => editPage(activePage) },
    { icon: 'picture-as-pdf', label: 'Save PDF', onPress: savePdfToDevice },
    { icon: 'photo-library', label: 'Save to Gallery', onPress: saveToGallery },
    { icon: 'print', label: 'Print', onPress: handlePrint },
  ];

  const moreSections: MoreSection[] = [
    {
      title: 'Convert',
      items: [
        { icon: 'description', label: 'To Word', onPress: toWord },
        {
          icon: 'table-chart',
          label: 'To Excel',
          onPress: () => void withBusy('Finding tables…', () => shareAsExcel(pages, document.title), 'Could not make the Excel file'),
        },
        {
          icon: 'slideshow',
          label: 'To PPT',
          onPress: () => void withBusy('Making slides…', () => shareAsPptx(pages, document.title), 'Could not make the slides'),
        },
        {
          icon: 'view-day',
          label: 'Long image',
          onPress: () => void withBusy('Making a long image…', () => shareLongImage(pages, document.title), 'Could not share'),
        },
      ],
    },
    {
      title: 'Smart tools',
      items: [
        { icon: 'text-snippet', label: 'Extract text', onPress: handleOcr },
        { icon: 'g-translate', label: 'Translate', onPress: () => router.push({ pathname: '/translate', params: { documentId: document.id } }) },
        { icon: 'auto-fix-normal', label: 'Smart erase', onPress: () => annotate('erase') },
        { icon: 'format-color-reset', label: 'Erase pen marks', onPress: cleanCopy },
      ],
    },
    {
      title: 'Manage',
      items: [
        { icon: 'auto-awesome-motion', label: 'Manage pages', onPress: () => router.push(`/manage-pages/${document.id}`) },
        { icon: 'drive-file-move', label: 'Move', onPress: () => setMoveOpen(true) },
        { icon: 'lock', label: 'Lock PDF', onPress: () => setLockOpen(true) },
        {
          icon: document.favorite ? 'star' : 'star-border',
          label: document.favorite ? 'Unfavorite' : 'Favorite',
          onPress: () => void toggleFavorite(document.id).then(reload),
        },
      ],
    },
  ];

  const folderName = document.folderId ? (folders.find((f) => f.id === document.folderId)?.title ?? 'Folder') : 'No folder';

  const createAndMove = async (name: string) => {
    setCreatingFolder(true);
    try {
      const folder = await createFolder(name);
      setNewFolderOpen(false);
      await handleMove(folder.id);
    } catch (error) {
      Alert.alert('Could not create the folder', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setCreatingFolder(false);
    }
  };

  const renameInline = async (title: string) => {
    if (title === document.title) return;
    try {
      await renameDocument(document.id, title);
      await reload();
    } catch (error) {
      Alert.alert('Could not rename', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  /** Full-screen page: zoom, swipe, edit. */
  const openPage = (index: number) => {
    setActivePage(index);
    router.push({ pathname: '/page-viewer', params: { id: document.id, page: String(index) } });
  };

  return (
    <View style={styles.root}>
      {/* Header: name (tap to rename), view toggle, Share, more. Below: pages, folder, tags. */}
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <GlassBackground radius={28} />
        <View style={styles.headerRow}>
          <Pressable accessibilityLabel="Back" onPress={() => goBackOr(router, '/(tabs)')} style={styles.headerIconBtn}>
            <Icon name="arrow-back" size={24} className="text-on-surface" />
          </Pressable>
          <View style={styles.headerCenter}>
            <EditableTitle value={document.title} onChange={(t) => void renameInline(t)} />
          </View>
          <Pressable
            accessibilityLabel={view === 'list' ? 'Show all pages as a grid' : 'Show pages one under another'}
            onPress={() => setView((v) => (v === 'list' ? 'grid' : 'list'))}
            style={styles.headerIconBtn}
          >
            <Icon name={view === 'list' ? 'grid-view' : 'view-agenda'} size={22} className="text-on-surface" />
          </Pressable>
          <Pressable accessibilityLabel="Share" onPress={handleShare} style={styles.headerIconBtn}>
            <Icon name="share" size={22} className="text-on-surface" />
          </Pressable>
          <Pressable accessibilityLabel="More options" onPress={() => setMoreOpen(true)} style={styles.headerIconBtn}>
            <Icon name="more-vert" size={22} className="text-on-surface" />
          </Pressable>
        </View>

        <View style={styles.metaRow}>
          <Pressable
            onPress={() => setMoveOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Folder: ${folderName}. Tap to move.`}
            style={styles.chip}
          >
            <Icon name="folder" size={14} className="text-on-surface-variant" />
            <Text style={styles.chipText} numberOfLines={1}>
              {folderName}
            </Text>
            <Icon name="expand-more" size={14} className="text-on-surface-variant" />
          </Pressable>
          <Pressable
            onPress={() => setDetailsOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Tags and expiry date"
            style={styles.chip}
          >
            <Icon name="label" size={14} className={document.tags.length ? 'text-primary' : 'text-on-surface-variant'} />
            <Text style={styles.chipText} numberOfLines={1}>
              {tagsLabel}
            </Text>
          </Pressable>
          {document.expiresAt ? (
            <Text
              style={[styles.headerSub, daysUntil(document.expiresAt) <= 30 && styles.expiringSoon]}
              numberOfLines={1}
            >
              {expiryLabel(document.expiresAt)}
            </Text>
          ) : null}
        </View>
      </View>

      {/* Pages, as the PDF will look */}
      {pages.length ? (
        <DocumentPages
          ref={pagesRef}
          pages={pages}
          mode={view}
          bottomInset={Math.max(insets.bottom, 12) + 100}
          onPageInView={setActivePage}
          onOpenPage={openPage}
          onAdd={handleAddPage}
        />
      ) : (
        <View style={styles.previewEmpty}>
          <Text style={styles.emptyPreview}>No preview available</Text>
        </View>
      )}

      {/* Saved by itself after scanning: say so once, briefly. */}
      {savedNote ? (
        <Appear from="fade" duration={200} style={styles.savedWrap} pointerEvents="none">
          <View style={styles.savedPill}>
            <Icon name="check-circle" size={16} dim={false} color="#34C759" />
            <Text style={styles.savedText} numberOfLines={1}>
              {savedNote}
            </Text>
          </View>
        </Appear>
      ) : null}

      <DocumentViewerToolbar actions={toolbarActions} />

      <MoveFolderSheet
        visible={moveOpen}
        folders={folders}
        selectedId={document.folderId}
        onClose={() => setMoveOpen(false)}
        onSelect={handleMove}
        onNewFolder={() => {
          setMoveOpen(false);
          setNewFolderOpen(true);
        }}
      />

      <CreateFolderSheet
        visible={newFolderOpen}
        loading={creatingFolder}
        onClose={() => setNewFolderOpen(false)}
        onCreate={(name) => void createAndMove(name)}
      />

      <LoadingOverlay visible={!!busyMsg} message={busyMsg ?? ''} />

      <ShareSheet visible={shareOpen} pages={pages} title={document.title} onClose={() => setShareOpen(false)} />

      <MoreSheet
        visible={moreOpen}
        onClose={() => setMoreOpen(false)}
        thumbUri={pages[0]}
        title={document.title}
        onRename={(t) => void renameInline(t)}
        tagsLabel={tagsLabel}
        hasTags={document.tags.length > 0}
        onTags={() => setDetailsOpen(true)}
        quick={moreQuick}
        sections={moreSections}
        onDelete={() =>
          Alert.alert('Delete this document?', 'You can undo this right after.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: handleDelete },
          ])
        }
      />

      <DocumentDetailsSheet
        document={document}
        visible={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        onSaved={() => {
          void reload();
          void refreshDocuments();
        }}
      />

      <PasswordSheet
        visible={lockOpen}
        title="Share with password"
        subtitle={document.title}
        actionLabel="Lock and share"
        onCancel={() => setLockOpen(false)}
        onSubmit={(pw) => void shareLocked(pw)}
      />

    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: c.background,
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.background,
  },
  emptyText: {
    color: c['on-surface-variant'],
    fontFamily: 'InterTight_400Regular',
    fontSize: 16,
    marginBottom: 16,
  },
  emptyBtn: {
    backgroundColor: c.primary,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
  },
  emptyBtnText: {
    color: c['on-primary'],
    fontFamily: 'InterTight_600SemiBold',
    fontSize: 15,
  },
  header: {
    paddingHorizontal: 6,
    paddingBottom: 10,
    // Glass header: rounded bottom corners, glass background added in the view.
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerIconBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingLeft: 48,
    paddingRight: 8,
    marginTop: 2,
  },
  headerSub: {
    color: c['on-surface-variant'],
    fontFamily: 'InterTight_400Regular',
    fontSize: 12,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(127,127,127,0.14)',
    paddingHorizontal: 10,
    height: 28,
    borderRadius: 14,
    maxWidth: 150,
  },
  chipText: {
    flexShrink: 1,
    color: c['on-surface-variant'],
    fontFamily: 'InterTight_500Medium',
    fontSize: 12,
  },
  expiringSoon: {
    color: '#c81e1e',
    fontFamily: 'InterTight_600SemiBold',
  },
  previewEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savedWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 120,
    alignItems: 'center',
  },
  savedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(11,20,29,0.86)',
  },
  savedText: {
    color: '#ffffff',
    fontFamily: 'InterTight_600SemiBold',
    fontSize: 13,
  },
  emptyPreview: {
    color: c['on-surface-variant'],
    fontFamily: 'InterTight_400Regular',
    fontSize: 15,
  },
});
