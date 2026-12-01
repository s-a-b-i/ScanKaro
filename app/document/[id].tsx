import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemeColors, useTheme } from '../../constants/theme';

import { CreateFolderSheet, MoveFolderSheet } from '../../components/CreateFolderSheet';
import { DocumentPages, type DocumentPagesRef } from '../../components/document/DocumentPages';
import { DocumentViewerToolbar } from '../../components/document/DocumentViewerToolbar';
import { EditableTitle } from '../../components/EditableTitle';
import { Appear } from '../../components/motion';
import { Icon } from '../../components/Icon';
import { GlassBackground } from '../../components/Glass';
import { KeyboardAvoid } from '../../components/KeyboardAvoid';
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
import { imagesToPdf, PdfFileSize, protectPdf, sharePdf } from '../../utils/pdf';


export default function DocumentViewerScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id, saved } = useLocalSearchParams<{ id: string; saved?: 'new' | 'updated' }>();
  const { folders, moveDocumentToFolder, toggleFavorite, renameDocument, refreshDocuments, createFolder } =
    useApp();
  const { setDocumentId, setTitle, setFolderId, reset } = useScan();

  const [document, setDocument] = useState<DocumentItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [activePage, setActivePage] = useState(0);
  const [moveOpen, setMoveOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameText, setRenameText] = useState('');
  const [sharing, setSharing] = useState(false);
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
    if (pages.length === 0) return;
    Alert.alert('Share as PDF', 'Choose the file size.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Smaller file', onPress: () => void sharePdfOfSize('smaller') },
      { text: 'Standard quality', onPress: () => void sharePdfOfSize('standard') },
    ]);
  };

  const sharePdfOfSize = async (size: PdfFileSize) => {
    setSharing(true);
    try {
      // Share the whole document as one PDF (save to Files/Drive, send, print).
      const pdf = await imagesToPdf(pages, {
        title: document.title,
        // Receipts get pages cut to their own shape.
        pageSize: await pageSizeFor(pages),
        size,
        searchable: true,
      });
      setSharing(false);
      await sharePdf(pdf);
    } catch (error) {
      setSharing(false);
      Alert.alert('Could not share', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  /** Shares the document as a password-protected PDF. */
  const shareLocked = async (password: string) => {
    setLockOpen(false);
    setSharing(true);
    try {
      const pdf = await imagesToPdf(pages, {
        title: document.title,
        pageSize: await pageSizeFor(pages),
        searchable: true,
      });
      const locked = await protectPdf(pdf.uri, password, document.title);
      setSharing(false);
      await sharePdf(locked);
    } catch (error) {
      setSharing(false);
      Alert.alert('Could not share', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const printAs = async (perSheet: 1 | 2 | 4) => {
    setSharing(true);
    try {
      await printPages(pages, document.title, perSheet);
    } catch (error) {
      Alert.alert('Could not print', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSharing(false);
    }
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

  const openRename = () => {
    setRenameText(document.title);
    setRenameOpen(true);
  };

  const handleRename = async () => {
    const title = renameText.trim();
    setRenameOpen(false);
    if (!title || title === document.title) return;
    await renameDocument(document.id, title);
    await reload();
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

  const toolbarActions = [
    { icon: 'add-a-photo' as const, label: 'Add', onPress: handleAddPage },
    { icon: 'edit-document' as const, label: 'Edit', onPress: () => router.push(`/manage-pages/${document.id}`) },
    { icon: 'description' as const, label: 'To Word', onPress: handleOcr },
    {
      icon: 'draw' as const,
      label: 'Sign',
      onPress: () => router.push({ pathname: '/annotate/[id]', params: { id: document.id, page: String(activePage) } }),
    },
    { icon: 'print' as const, label: 'Print', onPress: handlePrint },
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

  const openPage = (index: number) => {
    setView('list');
    setActivePage(index);
    // The stack mounts on the next frame; then jump to the tapped page.
    requestAnimationFrame(() => pagesRef.current?.scrollToPage(index));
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
          <Pressable accessibilityLabel="More options" onPress={() => setMenuOpen(true)} style={styles.headerIconBtn}>
            <Icon name="more-vert" size={22} className="text-on-surface" />
          </Pressable>
        </View>

        <View style={styles.metaRow}>
          <Text style={styles.headerSub} numberOfLines={1}>
            {document.pages} page{document.pages === 1 ? '' : 's'}
          </Text>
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
              {document.tags.length ? document.tags.slice(0, 2).join(', ') : 'Tags +'}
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

      <LoadingOverlay visible={sharing} message="Creating PDF…" />

      {/* Rename */}
      <Modal visible={renameOpen} transparent animationType="fade" onRequestClose={() => setRenameOpen(false)}>
        <KeyboardAvoid inModal className="flex-1 justify-end bg-black/50">
          <Pressable className="flex-1" onPress={() => setRenameOpen(false)} />
          <View
            className="overflow-hidden rounded-t-[32px] px-5 pt-3"
            style={{ paddingBottom: insets.bottom + 20 }}
          >
              <GlassBackground radius={32} variant="sheet" topOnly />
            <View className="mb-4 h-1 w-10 self-center rounded-full bg-outline-variant" />
            <Text className="mb-4 font-inter-semibold text-[22px] tracking-[-0.4px] text-on-surface">Rename</Text>
            <TextInput
              value={renameText}
              onChangeText={setRenameText}
              autoFocus
              selectTextOnFocus
              onSubmitEditing={() => void handleRename()}
              placeholder="Document name"
              placeholderTextColor={`${colors['on-surface-variant']}99`}
              className="h-14 rounded-2xl bg-surface-container px-4 font-inter text-[17px] text-on-surface"
            />
            <Pressable
              onPress={() => void handleRename()}
              className="mt-4 h-14 items-center justify-center rounded-full bg-primary active:opacity-85"
            >
              <Text className="font-inter-semibold text-[17px] text-on-primary">Save</Text>
            </Pressable>
          </View>
        </KeyboardAvoid>
      </Modal>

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

      {/* Overflow menu */}
      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <Pressable style={styles.menuBackdrop} onPress={() => setMenuOpen(false)}>
          <View style={[styles.menuSheet, { marginTop: insets.top + 52 }]}>
            <Pressable
              style={styles.menuRow}
              onPress={() => {
                setMenuOpen(false);
                setMoveOpen(true);
              }}
            >
              <Icon name="drive-file-move" size={22} className="text-primary" />
              <Text style={styles.menuText}>Move to Folder</Text>
            </Pressable>
            <Pressable
              style={styles.menuRow}
              onPress={() => {
                setMenuOpen(false);
                openRename();
              }}
            >
              <Icon name="drive-file-rename-outline" size={22} className="text-primary" />
              <Text style={styles.menuText}>Rename</Text>
            </Pressable>
            <Pressable
              style={styles.menuRow}
              onPress={() => {
                setMenuOpen(false);
                handleOcr();
              }}
            >
              <Icon name="description" size={22} className="text-primary" />
              <Text style={styles.menuText}>Extract Text</Text>
            </Pressable>
            <Pressable
              style={styles.menuRow}
              onPress={() => {
                setMenuOpen(false);
                setDetailsOpen(true);
              }}
            >
              <Icon name="event" size={22} className="text-primary" />
              <Text style={styles.menuText}>Tags & Expiry</Text>
            </Pressable>
            <Pressable
              style={styles.menuRow}
              onPress={() => {
                setMenuOpen(false);
                handlePrint();
              }}
            >
              <Icon name="print" size={22} className="text-primary" />
              <Text style={styles.menuText}>Print</Text>
            </Pressable>
            <Pressable
              style={styles.menuRow}
              onPress={() => {
                setMenuOpen(false);
                setLockOpen(true);
              }}
            >
              <Icon name="lock" size={22} className="text-primary" />
              <Text style={styles.menuText}>Share with Password</Text>
            </Pressable>
            <Pressable
              style={styles.menuRow}
              onPress={() => {
                setMenuOpen(false);
                void toggleFavorite(document.id).then(reload);
              }}
            >
              <Icon name={document.favorite ? 'star' : 'star-border'} size={22} className="text-primary" />
              <Text style={styles.menuText}>{document.favorite ? 'Remove from Favorites' : 'Add to Favorites'}</Text>
            </Pressable>
            <Pressable
              style={[styles.menuRow, styles.menuRowDanger]}
              onPress={() => {
                setMenuOpen(false);
                handleDelete();
              }}
            >
              <Icon name="delete" size={22} className="text-error" />
              <Text style={[styles.menuText, styles.menuTextDanger]}>Delete Document</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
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
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'flex-end',
    paddingRight: 12,
  },
  menuSheet: {
    backgroundColor: c.background,
    borderRadius: 12,
    minWidth: 220,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 8,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c['outline-variant'],
  },
  menuRowDanger: {
    borderBottomWidth: 0,
  },
  menuText: {
    fontFamily: 'InterTight_400Regular',
    fontSize: 15,
    color: c['on-surface'],
  },
  menuTextDanger: {
    color: c.error,
  },
});
