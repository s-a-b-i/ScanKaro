import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ComponentProps, useEffect, useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Enter, PressScale } from '../components/motion';
import { CIRCLE_COLORS, CircleTool, tint } from '../components/CircleTool';
import { Icon } from '../components/Icon';
import { GlassBackground } from '../components/Glass';
import { KeyboardAvoid } from '../components/KeyboardAvoid';
import { SearchField } from '../components/SearchField';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { useTabBarInset } from '../components/ui';
import type { PastelName } from '../constants/pastel';
import { useTheme } from '../constants/theme';
import { goBackOr } from '../utils/navigation';
import {
  baseName,
  extractPages,
  formatBytes,
  getPdfInfo,
  getPdfPageCount,
  PAPER_SIZES,
  PaperSize,
  PdfInfo,
  resizePdf,
  setPdfInfo,
  imagesToPdf,
  mergePdfs,
  numberPdfPages,
  parsePageRanges,
  PDF_PAGE_SIZES,
  PdfFile,
  PdfPageSize,
  pickPdfs,
  protectPdf,
  rotatePdf,
  sharePdf,
  splitPdf,
  watermarkPdf,
} from '../utils/pdf';
import { PDF_PASSWORD_RULE } from '../utils/pdfEncrypt';
import { compressPdf } from '../utils/pdfRender';
import { pdfPageImages, pdfToImages, shareImagesResult } from '../utils/pdfToImages';
import { pickImages } from '../utils/scanPicker';
import { DocumentPickerSheet } from '../components/DocumentPickerSheet';
import { MenuSheet } from '../components/MenuSheet';
import { kindOf } from '../utils/toolFiles';
import { recordToolUse, toggleFavoriteTool, useToolUsage } from '../utils/toolUsage';
import { useToast } from '../components/Toast';
import { useScan } from '../context/ScanProvider';
import { PDF_MIME, saveFilesToDevice } from '../utils/saveToDevice';
import { useStartScan } from '../hooks/useStartScan';
import { localDocumentService } from '../services/local/library';
import type { DocumentItem } from '../types';
import { shareDocx } from '../utils/docx';
import { pdfToLongImage, shareLongImage } from '../utils/longImage';
import { OCR_LANGUAGES, recognizePages } from '../utils/ocr';
import { shareAsExcel, shareAsPptx } from '../utils/office';
import { printPages } from '../utils/print';

type IconName = ComponentProps<typeof Icon>['name'];

type EditKind = 'rotate' | 'watermark' | 'protect' | 'info' | 'resize';

/** Tools that start by picking a saved document. */
type DocTool = 'translate' | 'ocr' | 'word' | 'excel' | 'ppt' | 'long' | 'sign' | 'erase' | 'noMarks' | 'reorder' | 'print';

const DOC_TOOL_TITLES: Record<DocTool, string> = {
  translate: 'Translate…',
  ocr: 'Extract text from…',
  word: 'Convert to Word…',
  excel: 'Convert to Excel…',
  ppt: 'Convert to PowerPoint…',
  long: 'Make a long image of…',
  sign: 'Sign…',
  erase: 'Erase parts of…',
  noMarks: 'Remove pen marks from…',
  reorder: 'Reorder pages of…',
  print: 'Print…',
};

const EDIT_TITLES: Record<EditKind, { title: string; action: string }> = {
  rotate: { title: 'Rotate pages', action: 'Rotate' },
  watermark: { title: 'Watermark', action: 'Add watermark' },
  protect: { title: 'Password protect', action: 'Lock PDF' },
  info: { title: 'Document info', action: 'Save info' },
  resize: { title: 'Page size', action: 'Change size' },
};

const today = () => new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** Lets the loading overlay paint before CPU work starts. */
const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 60));

type ToolSection = 'Scan' | 'Document' | 'PDF' | 'Image' | 'Video' | 'Audio' | 'Media' | 'Downloader' | 'Files' | 'Utilities';
const TOOL_SECTIONS: ToolSection[] = ['Scan', 'PDF', 'Document', 'Image', 'Video', 'Audio', 'Downloader', 'Media', 'Files', 'Utilities'];
/** Section headings. */
const SECTION_TITLE: Record<ToolSection, string> = {
  Scan: 'Scan & Camera',
  Document: 'Documents',
  PDF: 'PDF Tools',
  Image: 'Photo Tools',
  Video: 'Video Tools',
  Audio: 'Audio Tools',
  Media: 'Media Player',
  Downloader: 'Downloads',
  Files: 'My Files',
  Utilities: 'Utilities',
};
/** The filter chips' short names. */
const SECTION_CHIP: Record<ToolSection, string> = {
  Scan: 'Scan',
  Document: 'Documents',
  PDF: 'PDF',
  Image: 'Photo',
  Video: 'Video',
  Audio: 'Audio',
  Media: 'Player',
  Downloader: 'Download',
  Files: 'Files',
  Utilities: 'Utilities',
};
const SECTION_LOOK: Record<ToolSection, { icon: IconName; color: string }> = {
  Scan: { icon: 'document-scanner', color: '#2563eb' },
  Document: { icon: 'description', color: '#0891b2' },
  PDF: { icon: 'picture-as-pdf', color: '#e11d48' },
  Image: { icon: 'photo', color: '#7c3aed' },
  Video: { icon: 'movie', color: '#ea580c' },
  Audio: { icon: 'graphic-eq', color: '#16a34a' },
  Media: { icon: 'play-circle-outline', color: '#db2777' },
  Downloader: { icon: 'download', color: '#0284c7' },
  Files: { icon: 'folder-open', color: '#d97706' },
  Utilities: { icon: 'widgets', color: '#475569' },
};
/**
 * Groups inside a section, so a long section reads as a few short lists. Tools not named here
 * come last, under the section itself.
 */
const SECTION_GROUPS: Partial<Record<ToolSection, { title: string; keys: string[] }[]>> = {
  Scan: [
    { title: 'Scan pages', keys: ['scan', 'book', 'receipt', 'board', 'slides', 'time'] },
    { title: 'IDs and photos', keys: ['id', 'passport', 'idphoto', 'card'] },
    { title: 'Codes and text', keys: ['qr', 'translate'] },
  ],
  PDF: [
    { title: 'Convert to and from PDF', keys: ['img2pdf', 'wordToPdf', 'excelToPdf', 'pptToPdf', 'pdf2img', 'long', 'word', 'excel', 'ppt'] },
    { title: 'Edit and organize', keys: ['merge', 'split', 'extract', 'reorder', 'rotate', 'compress', 'numbers', 'resize', 'watermark', 'sign'] },
    { title: 'Protect', keys: ['lock', 'unlock'] },
    { title: 'Open and details', keys: ['openPdf', 'importPdf', 'pdfOcr', 'info', 'pdfMeta'] },
  ],
  Document: [{ title: 'Text and clean-up', keys: ['ocr', 'translateDoc', 'erase', 'noMarks', 'importImg', 'print'] }],
  Image: [
    { title: 'Edit photos', keys: ['imgCrop', 'imgRotate', 'imgResize', 'imgCompress', 'imgOptimize', 'imgEnhance', 'restore', 'bgRemove', 'imgWatermark', 'addText', 'colorPicker'] },
    { title: 'Change format', keys: ['toJpg', 'toPng', 'toWebp', 'jpgToPng', 'pngToJpg'] },
  ],
  Video: [
    { title: 'Edit videos', keys: ['vidTrim', 'vidCut', 'vidMerge', 'vidRotate', 'vidSpeed', 'vidResolution', 'vidCompress'] },
    { title: 'Convert', keys: ['vidToAudio', 'vidExtractAudio', 'vidGif', 'vidThumb', 'vidMeta'] },
  ],
};
/** Shown in Popular until the user's own use says otherwise. */
const DEFAULT_POPULAR = ['scan', 'downloader', 'songs', 'img2pdf', 'compress', 'imgCompress', 'merge', 'vidCompress'];

type Tool = {
  key: string;
  label: string;
  icon: IconName;
  color: PastelName;
  section: ToolSection;
  /** Other sections it is also listed in. */
  also?: ToolSection[];
  /** One line on what it does (search, long-press, the top rows). */
  desc?: string;
  /** Extra words people might search for. */
  keywords?: string;
  onPress: () => void | Promise<void>;
};

const COLS = 4;
const GAP = 10;
/** Horizontal padding of the Tools scroll view (each side). */
const SIDE = 20;

/** Tools as coloured circles, 4 per row; colours change from one to the next. */
function ToolGrid({ items, onLongPress }: { items: Tool[]; onLongPress?: (tool: Tool) => void }) {
  const { width } = useWindowDimensions();
  const cell = Math.floor((width - SIDE * 2) / COLS);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 }}>
      {items.map((tool) => (
        <CircleTool
          key={tool.key}
          label={tool.label}
          icon={tool.icon}
          color={SECTION_LOOK[tool.section].color}
          width={cell}
          size={54}
          onPress={() => void tool.onPress()}
          onLongPress={onLongPress ? () => onLongPress(tool) : undefined}
          hint={tool.desc ? `${tool.desc}. Long-press to add to favorites.` : 'Long-press to add to favorites.'}
        />
      ))}
    </View>
  );
}

/** A section's title and how many tools it has. */
function SectionHeader({ title, count }: { title: string; icon?: IconName; color?: string; count?: number }) {
  return (
    <View className="mb-2 flex-row items-baseline">
      <Text accessibilityRole="header" className="flex-1 font-inter-bold text-[18px] text-on-surface">
        {title}
      </Text>
      {count != null ? <Text className="font-inter text-[13px] text-on-surface-variant">{count} tools</Text> : null}
    </View>
  );
}

/** A titled grid of tools (Favorites, Recently used, Popular, search results). */
function ToolBlock({ title, icon, color, tools, onLongPress }: { title: string; icon: IconName; color: string; tools: Tool[]; onLongPress: (t: Tool) => void }) {
  if (!tools.length) return null;
  return (
    <View style={{ marginBottom: 18 }}>
      <SectionHeader title={title} icon={icon} color={color} />
      <ToolGrid items={tools} onLongPress={onLongPress} />
    </View>
  );
}

/** The PDF tools route (opened from links); the Tools tab shows the same screen. */
export default function PdfToolsRoute() {
  return <PdfToolsScreen />;
}

/** All tools. In the Tools tab: no back button, a Scan & QR section, room for the tab bar. */
export function PdfToolsScreen({ inTab = false }: { inTab?: boolean }) {
  const tabInset = useTabBarInset();
  const router = useRouter();
  const startScan = useStartScan();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const toast = useToast();

  const [pageSize, setPageSize] = useState<PdfPageSize>('a4');
  const [busy, setBusy] = useState<string | null>(null);
  const [docTool, setDocTool] = useState<DocTool | null>(null);
  const [toolQuery, setToolQuery] = useState('');
  const [toolSection, setToolSection] = useState<'All' | ToolSection>('All');
  const usage = useToolUsage();
  // Opened on one category (e.g. Home's "Video tools").
  const { section: sectionParam } = useLocalSearchParams<{ section?: string }>();
  useEffect(() => {
    if (sectionParam && (TOOL_SECTIONS as string[]).includes(sectionParam)) {
      setToolSection(sectionParam as ToolSection);
      setToolQuery('');
    }
  }, [sectionParam]);
  const [toolMenu, setToolMenu] = useState<Tool | null>(null);
  const { addPage, reset: resetScan, setTitle: setScanTitle, setFolderId: setScanFolderId } = useScan();
  const scanMode = (mode: string) => startScan({ mode });
  const [results, setResults] = useState<PdfFile[] | null>(null);
  const [extractSource, setExtractSource] = useState<{ uri: string; name: string; pages: number } | null>(null);
  const [ranges, setRanges] = useState('');
  const [savings, setSavings] = useState<{ before: number; after: number } | null>(null);
  // Images to PDF review: chosen photos (in page order) and the file name.
  const [review, setReview] = useState<string[] | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  // Sign / Smart erase on a multi-page document: which page to open.
  const [pagePick, setPagePick] = useState<{ id: string; title: string; pages: string[]; tool: 'sign' | 'erase' } | null>(
    null,
  );
  // Merge: the chosen PDFs in merge order, and the merged file's name.
  const [mergeList, setMergeList] = useState<{ uri: string; name: string }[] | null>(null);
  const [mergeTitle, setMergeTitle] = useState('');
  const [pdfTitle, setPdfTitle] = useState('');
  // Rotate / Watermark: the chosen PDF and its options.
  const [edit, setEdit] = useState<{
    kind: EditKind;
    uri: string;
    name: string;
    pages: number;
  } | null>(null);
  const [angle, setAngle] = useState<90 | 180 | 270>(90);
  const [editPages, setEditPages] = useState('');
  const [watermark, setWatermark] = useState('CONFIDENTIAL');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [info, setInfo] = useState<PdfInfo>({ title: '', author: '', subject: '', keywords: '' });
  const [paper, setPaper] = useState<PaperSize>('a4');

  /** Copies results into a folder the user picks (they are otherwise temporary). */
  const saveResults = async (files: PdfFile[]) => {
    try {
      const saved = await saveFilesToDevice(files.map((f) => ({ uri: f.uri, name: f.name, mimeType: PDF_MIME })));
      if (saved) toast.show(saved === 1 ? `Saved ${files[0].name}` : `Saved ${saved} files`);
    } catch (error) {
      Alert.alert('Could not save', error instanceof Error ? error.message : 'Pick another folder and try again.');
    }
  };

  /** Runs a tool with a progress overlay and shows its output files. */
  const run = async (message: string, task: () => Promise<PdfFile[]>) => {
    setBusy(message);
    setSavings(null);
    try {
      await nextFrame();
      setResults(await task());
    } catch (error) {
      Alert.alert('Something went wrong', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  /** Step 1: pick photos, then review them (order, remove, name) before creating the PDF. */
  const handleImagesToPdf = async () => {
    // Pick first: Android will not open the gallery while a modal is showing.
    const images = await pickImages();
    if (images.length === 0) return;
    setReview(images);
    setPdfTitle(`Images ${today()}`);
    setReviewOpen(true);
  };

  const addMoreImages = async () => {
    // Close the sheet so Android lets the gallery open, then bring it back.
    setReviewOpen(false);
    await nextFrame();
    const more = await pickImages();
    setReview((current) => [...(current ?? []), ...more]);
    setReviewOpen(true);
  };

  const moveImage = (from: number, to: number) => {
    setReview((current) => {
      if (!current || to < 0 || to >= current.length) return current;
      const next = [...current];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const removeImage = (index: number) => {
    setReview((current) => current?.filter((_, i) => i !== index) ?? null);
  };

  /** Step 2: build the PDF from the reviewed photos. */
  const createPdfFromReview = async () => {
    const images = review ?? [];
    if (images.length === 0) return;
    setReviewOpen(false);
    setReview(null);
    await run(`Creating PDF from ${images.length} image${images.length === 1 ? '' : 's'}…`, async () => [
      await imagesToPdf(images, {
        title: pdfTitle.trim() || `Images ${today()}`,
        pageSize,
        searchable: true,
        onProgress: (done, total) => setBusy(`Adding page ${done} of ${total}…`),
      }),
    ]);
  };

  const handleOpenPdf = async () => {
    const [pdf] = await pickPdfs(false);
    if (!pdf) return;
    router.push({ pathname: '/pdf-viewer', params: { uri: pdf.uri, name: pdf.name } });
  };

  const handleCompress = async () => {
    const [pdf] = await pickPdfs(false);
    if (!pdf) return;
    // Compressing re-draws every page as a picture: say so before typed PDFs lose their text.
    const go = await new Promise<boolean>((resolve) =>
      Alert.alert(
        'Compress this PDF?',
        'Each page is saved as a smaller image. Best for scanned PDFs: text in typed PDFs can no longer be selected or searched. Your original file is not changed.',
        [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Compress', onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      ),
    );
    if (!go) return;
    const before = new File(pdf.uri).size ?? 0;
    setSavings(null);
    setBusy('Compressing…');
    try {
      await nextFrame();
      const pageCount = await getPdfPageCount(pdf.uri);
      const result = await compressPdf(pdf.uri, pdf.name, pageCount, (done, total) =>
        setBusy(`Compressing… ${Math.round((done / total) * 100)}%`),
      );
      if (before > 0 && result.size >= before) {
        // Not smaller: offer nothing bigger. The original stays as it is.
        try {
          new File(result.uri).delete();
        } catch {
          // temp file; cleared on next launch anyway
        }
        setBusy(null);
        Alert.alert('Already compact', `${pdf.name} is already as small as compressing can make it. Nothing was changed.`);
        return;
      }
      setSavings(before > 0 ? { before, after: result.size } : null);
      setResults([result]);
    } catch (error) {
      Alert.alert('Could not compress', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  /** Step 1: pick PDFs, then set their order (and the file name) before merging. */
  const handleMerge = async () => {
    const pdfs = await pickPdfs(true);
    if (pdfs.length === 0) return;
    setMergeList(pdfs.map((p) => ({ uri: p.uri, name: p.name })));
    setMergeTitle(`Merged ${today()}`);
  };

  const addMorePdfs = async () => {
    // Close the sheet so Android lets the file picker open, then bring it back.
    const current = mergeList ?? [];
    setMergeList(null);
    let more: { uri: string; name: string }[] = [];
    try {
      await nextFrame();
      more = await pickPdfs(true);
    } catch (error) {
      Alert.alert('Could not add files', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      // Always bring the list back, so a picker error never loses the files already chosen.
      setMergeList([...current, ...more.map((p) => ({ uri: p.uri, name: p.name }))]);
    }
  };

  const moveMerge = (from: number, to: number) =>
    setMergeList((list) => {
      if (!list || to < 0 || to >= list.length) return list;
      const next = [...list];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });

  /** Step 2: merge in the order shown. */
  const runMerge = async () => {
    const list = mergeList ?? [];
    if (list.length < 2) return;
    setMergeList(null);
    await run(`Merging ${list.length} PDFs…`, async () => [
      await mergePdfs(
        list.map((p) => p.uri),
        mergeTitle.trim() || `Merged ${today()}`,
      ),
    ]);
  };

  const handleSplit = async () => {
    const [pdf] = await pickPdfs(false);
    if (!pdf) return;
    const pageCount = await getPdfPageCount(pdf.uri);
    if (pageCount < 2) {
      Alert.alert('Only one page', `${pdf.name} has a single page, so there is nothing to split.`);
      return;
    }
    await run(`Splitting into ${pageCount} files…`, () => splitPdf(pdf.uri, baseName(pdf.name)));
  };

  const handleExtractPick = async () => {
    const [pdf] = await pickPdfs(false);
    if (!pdf) return;
    try {
      const pages = await getPdfPageCount(pdf.uri);
      setRanges('');
      setExtractSource({ ...pdf, pages });
    } catch (error) {
      Alert.alert('Could not open PDF', error instanceof Error ? error.message : 'This file could not be read.');
    }
  };

  const handleExtract = async () => {
    if (!extractSource) return;
    let indices: number[];
    try {
      indices = parsePageRanges(ranges, extractSource.pages);
    } catch (error) {
      Alert.alert('Check the pages', error instanceof Error ? error.message : 'Invalid page list.');
      return;
    }
    const source = extractSource;
    setExtractSource(null);
    await run('Extracting pages…', async () => [
      await extractPages(source.uri, indices, `${baseName(source.name)} (pages ${ranges.replace(/\s+/g, '')})`),
    ]);
  };

  const handleEditPick = async (kind: EditKind) => {
    const [pdf] = await pickPdfs(false);
    if (!pdf) return;
    try {
      const pages = await getPdfPageCount(pdf.uri);
      if (kind === 'info') {
        const current = await getPdfInfo(pdf.uri);
        setInfo({ title: current.title, author: current.author, subject: current.subject, keywords: current.keywords });
      }
      setEditPages('');
      setPassword('');
      setPassword2('');
      setShowPassword(false);
      setEdit({ kind, ...pdf, pages });
    } catch (error) {
      Alert.alert('Could not open PDF', error instanceof Error ? error.message : 'This file could not be read.');
    }
  };

  const handleEditApply = async () => {
    if (!edit) return;
    const source = edit;
    const title = baseName(source.name);
    if (source.kind === 'rotate') {
      let indices: number[] | null = null;
      if (editPages.trim()) {
        try {
          indices = parsePageRanges(editPages, source.pages);
        } catch (error) {
          Alert.alert('Check the pages', error instanceof Error ? error.message : 'Invalid page list.');
          return;
        }
      }
      setEdit(null);
      await run('Rotating pages…', async () => [await rotatePdf(source.uri, indices, angle, `${title} (rotated)`)]);
    } else if (source.kind === 'info') {
      setEdit(null);
      await run('Saving info…', async () => [await setPdfInfo(source.uri, info, title)]);
    } else if (source.kind === 'resize') {
      setEdit(null);
      const label = PAPER_SIZES.find((p) => p.key === paper)!.label;
      await run('Changing page size…', async () => [await resizePdf(source.uri, paper, `${title} (${label})`)]);
    } else if (source.kind === 'protect') {
      if (!PDF_PASSWORD_RULE.test(password)) {
        Alert.alert('Check the password', 'Use 4–32 characters: English letters, numbers and symbols.');
        return;
      }
      if (password !== password2) {
        Alert.alert('Passwords do not match', 'Type the same password twice.');
        return;
      }
      setEdit(null);
      await run('Adding password…', async () => [await protectPdf(source.uri, password, `${title} (protected)`)]);
    } else {
      if (!watermark.trim()) {
        Alert.alert('Add text', 'Type the watermark text.');
        return;
      }
      // The PDF's built-in font covers Latin letters only (WinAnsi). Check here, with the
      // sheet still open, instead of failing after it closes.
      if (!/^[\x20-\x7E -ÿ]+$/.test(watermark.trim())) {
        Alert.alert('Use English letters', 'Watermark text can use English letters, numbers and symbols only.');
        return;
      }
      setEdit(null);
      await run('Adding watermark…', async () => [await watermarkPdf(source.uri, watermark, `${title} (watermarked)`)]);
    }
  };

  const handleToImages = async () => {
    const [pdf] = await pickPdfs(false);
    if (!pdf) return;
    setBusy('Converting pages…');
    try {
      await nextFrame();
      const result = await pdfToImages(pdf.uri, pdf.name, (done, total) =>
        setBusy(`Converting page ${done} of ${total}…`),
      );
      setBusy(null);
      await shareImagesResult(result);
    } catch (error) {
      setBusy(null);
      Alert.alert('Could not convert', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const handleNumbers = async () => {
    const [pdf] = await pickPdfs(false);
    if (!pdf) return;
    await run('Numbering pages…', async () => [await numberPdfPages(pdf.uri, `${baseName(pdf.name)} (numbered)`)]);
  };

  /** Runs a tool that ends in the share sheet (no result list). */
  const runShare = async (message: string, task: () => Promise<void>) => {
    setBusy(message);
    try {
      await nextFrame();
      await task();
    } catch (error) {
      Alert.alert('Something went wrong', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  /** Starts a new scan from ready-made page images, then opens Enhance. */
  const startScanWith = (uris: string[], filter?: string) => {
    resetScan();
    uris.forEach((uri) => addPage(uri));
    router.push(filter ? { pathname: '/enhance', params: { filter } } : '/enhance');
  };

  const handleImportImages = async () => {
    const images = await pickImages();
    if (images.length > 0) startScanWith(images);
  };

  const handleImportFile = async () => {
    const [pdf] = await pickPdfs(false);
    if (!pdf) return;
    await runShare('Importing PDF…', async () => {
      const pages = await pdfPageImages(pdf.uri, (done, total) => setBusy(`Importing page ${done} of ${total}…`));
      if (pages.length === 0) throw new Error('This PDF has no pages to import.');
      startScanWith(pages, 'original');
      // Keep the PDF's own name instead of "Scan <date>".
      setScanTitle(baseName(pdf.name));
    });
  };

  const handleLongImage = async () => {
    const [pdf] = await pickPdfs(false);
    if (!pdf) return;
    await runShare('Making a long image…', () =>
      pdfToLongImage(pdf.uri, pdf.name, (done, total) => setBusy(`Adding page ${done} of ${total}…`)),
    );
  };

  /** Tools that work on a saved document: pick it first. */
  const pickDoc = (kind: DocTool) => setDocTool(kind);

  const runDocTool = async (picked: DocumentItem) => {
    try {
      await runDocToolUnsafe(picked);
    } catch (error) {
      setBusy(null);
      Alert.alert('Something went wrong', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const runDocToolUnsafe = async (picked: DocumentItem) => {
    const kind = docTool;
    setDocTool(null);
    if (!kind) return;
    const doc = await localDocumentService.getById(picked.id);
    if (!doc) {
      Alert.alert('Document not found', 'It may have been deleted. Pick another document.');
      return;
    }
    const pages = doc.pageUrls ?? [];
    if (pages.length === 0) {
      Alert.alert('No pages', 'This document has no pages to work with.');
      return;
    }
    switch (kind) {
      case 'ocr':
        router.push({ pathname: '/ocr', params: { documentId: doc.id } });
        return;
      case 'translate':
        router.push({ pathname: '/translate', params: { documentId: doc.id } });
        return;
      case 'sign':
      case 'erase':
        // Several pages: choose which one (a contract is signed on its last page).
        if (pages.length > 1) {
          setPagePick({ id: doc.id, title: doc.title, pages, tool: kind });
          return;
        }
        router.push({ pathname: '/annotate/[id]', params: { id: doc.id, page: '0', tool: kind, from: 'tools' } });
        return;
      case 'reorder':
        router.push(`/manage-pages/${doc.id}`);
        return;
      case 'noMarks':
        startScanWith(pages, 'noMarks');
        // Saves as a cleaned copy next to the original, not as an anonymous "Scan <date>".
        setScanTitle(`${doc.title} (clean)`);
        if (doc.folderId) setScanFolderId(doc.folderId);
        return;
      case 'print':
        await runShare('Preparing to print…', () => printPages(pages, doc.title, 1));
        return;
      case 'word':
        await runShare('Reading text…', async () => {
          const text =
            doc.ocrText?.trim() ||
            (await recognizePages(pages, OCR_LANGUAGES[0], (done, total) => setBusy(`Reading page ${done} of ${total}…`)));
          if (!text.trim()) throw new Error('No text was found in this document.');
          await shareDocx(text, doc.title);
        });
        return;
      case 'excel':
        await runShare('Finding tables…', () =>
          shareAsExcel(pages, doc.title, (done, total) => setBusy(`Reading page ${done} of ${total}…`)),
        );
        return;
      case 'ppt':
        await runShare('Making slides…', () => shareAsPptx(pages, doc.title));
        return;
      case 'long':
        await runShare('Making a long image…', () => shareLongImage(pages, doc.title));
        return;
    }
  };

  const share = async (file: PdfFile) => {
    try {
      await sharePdf(file);
    } catch (error) {
      Alert.alert('Could not share', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const handleOpenMedia = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['video/*', 'audio/*'], copyToCacheDirectory: false });
    const a = r.canceled ? undefined : r.assets[0];
    if (!a) return;
    const kind = kindOf(a.mimeType ?? a.name) === 'audio' ? 'audio' : 'video';
    router.push({ pathname: '/media-player', params: { uri: a.uri, kind, title: a.name } });
  };

  const vid = (tool: string) => () => router.push({ pathname: '/video-tools', params: { tool } });
  const aud = (tool: string) => () => router.push({ pathname: '/audio-tools', params: { tool } });
  const img = (tool: string) => () => router.push({ pathname: '/image-tools', params: { tool } });
  const files = (tab: string) => () => router.push({ pathname: '/files', params: { tab } });
  const media = (tab: string) => () => router.push({ pathname: '/media', params: { tab } });

  const tools: Tool[] = [
    // Scan
    { key: 'scan', label: 'Scan to PDF', desc: 'Scan pages with the camera into a PDF', icon: 'document-scanner', color: 'blue', section: 'Scan', keywords: 'camera pdf', onPress: () => startScan() },
    { key: 'id', label: 'ID cards', desc: 'Scan both sides of an ID card onto one page', icon: 'badge', color: 'green', section: 'Scan', also: ['Image'], keywords: 'cnic passport license id card scanner', onPress: () => scanMode('id') },
    { key: 'passport', label: 'Passport photo', desc: 'Take a passport-size photo with the right framing', icon: 'face', color: 'blue', section: 'Scan', also: ['Image'], keywords: 'passport visa id photo camera picture size maker', onPress: () => router.push({ pathname: '/scan', params: { mode: 'idphoto', size: 'passport' } }) },
    { key: 'idphoto', label: 'ID photo', desc: 'Make ID photos and a print sheet', icon: 'portrait', color: 'pink', section: 'Scan', also: ['Image'], keywords: 'passport visa picture print sheet', onPress: () => router.push('/id-photo') },
    { key: 'translate', label: 'Translate photo', desc: 'Read and translate text in a photo', icon: 'translate', color: 'blue', section: 'Scan', keywords: 'urdu language', onPress: () => router.push('/translate') },
    { key: 'book', label: 'Book', desc: 'Scan a book spread into two pages', icon: 'menu-book', color: 'yellow', section: 'Scan', keywords: 'pages spread', onPress: () => scanMode('book') },
    { key: 'board', label: 'Whiteboard', desc: 'Scan a whiteboard, glare and colour fixed', icon: 'developer-board', color: 'pink', section: 'Scan', keywords: 'board class', onPress: () => scanMode('whiteboard') },
    { key: 'slides', label: 'Slides', desc: 'Capture screens and projected slides', icon: 'slideshow', color: 'blue', section: 'Scan', keywords: 'screen projector', onPress: () => scanMode('slides') },
    { key: 'time', label: 'Timestamp', desc: 'Scan with the date and time stamped on', icon: 'schedule', color: 'green', section: 'Scan', keywords: 'date time', onPress: () => scanMode('timestamp') },
    { key: 'receipt', label: 'Receipt', desc: 'Scan long receipts and bills', icon: 'receipt-long', color: 'yellow', section: 'Scan', keywords: 'bill', onPress: () => scanMode('receipt') },
    { key: 'card', label: 'Scan card', desc: 'Scan a business card into a contact', icon: 'contact-page', color: 'pink', section: 'Scan', keywords: 'business contact visiting', onPress: () => scanMode('card') },
    { key: 'qr', label: 'QR scanner', desc: 'Scan QR codes and barcodes', icon: 'qr-code-scanner', color: 'blue', section: 'Scan', keywords: 'barcode wifi', onPress: () => router.push({ pathname: '/scan', params: { mode: 'qr' } }) },
    // Document
    { key: 'ocr', label: 'Extract text', desc: 'Copy the text out of a scanned document', icon: 'text-snippet', color: 'yellow', section: 'Document', also: ['Image'], keywords: 'ocr copy image to text', onPress: () => pickDoc('ocr') },
    { key: 'translateDoc', label: 'Translate doc', desc: 'Translate a scanned document', icon: 'g-translate', color: 'green', section: 'Document', keywords: 'urdu language document', onPress: () => pickDoc('translate') },
    { key: 'word', label: 'To Word', desc: 'Turn a scanned document into a Word file', icon: 'description', color: 'blue', section: 'Document', also: ['PDF'], keywords: 'docx pdf to word', onPress: () => pickDoc('word') },
    { key: 'excel', label: 'To Excel', desc: 'Turn tables in a document into a spreadsheet', icon: 'table-chart', color: 'green', section: 'Document', also: ['PDF'], keywords: 'xlsx sheet table pdf to excel', onPress: () => pickDoc('excel') },
    { key: 'ppt', label: 'To PPT', desc: 'Turn document pages into PowerPoint slides', icon: 'slideshow', color: 'pink', section: 'Document', also: ['PDF'], keywords: 'pptx powerpoint slides pdf to powerpoint', onPress: () => pickDoc('ppt') },
    { key: 'wordToPdf', label: 'Word to PDF', desc: 'Convert a .docx file to PDF', icon: 'description', color: 'blue', section: 'Document', also: ['PDF'], keywords: 'docx convert', onPress: () => router.push({ pathname: '/convert-to-pdf', params: { from: 'word' } }) },
    { key: 'excelToPdf', label: 'Excel to PDF', desc: 'Convert a .xlsx spreadsheet to PDF', icon: 'table-chart', color: 'green', section: 'Document', also: ['PDF'], keywords: 'xlsx sheet convert', onPress: () => router.push({ pathname: '/convert-to-pdf', params: { from: 'excel' } }) },
    { key: 'pptToPdf', label: 'PPT to PDF', desc: 'Convert a .pptx presentation to PDF', icon: 'slideshow', color: 'pink', section: 'Document', also: ['PDF'], keywords: 'pptx powerpoint slides convert', onPress: () => router.push({ pathname: '/convert-to-pdf', params: { from: 'ppt' } }) },
    { key: 'importImg', label: 'Import images', desc: 'Make a document from photos in your gallery', icon: 'photo-library', color: 'green', section: 'Document', keywords: 'gallery photos', onPress: () => handleImportImages() },
    { key: 'erase', label: 'Smart erase', desc: 'Remove marks and objects from a page', icon: 'auto-fix-normal', color: 'yellow', section: 'Document', keywords: 'remove', onPress: () => pickDoc('erase') },
    { key: 'noMarks', label: 'Erase pen marks', desc: 'Remove handwriting from a printed page', icon: 'format-color-reset', color: 'pink', section: 'Document', keywords: 'ink handwriting remove', onPress: () => pickDoc('noMarks') },
    { key: 'print', label: 'Print', desc: 'Print a document', icon: 'print', color: 'green', section: 'Document', keywords: 'printer', onPress: () => pickDoc('print') },
    // PDF
    { key: 'img2pdf', label: 'Images to PDF', desc: 'Put one or many images into a PDF', icon: 'picture-as-pdf', color: 'yellow', section: 'PDF', also: ['Image'], keywords: 'photos jpg image to pdf multiple', onPress: () => handleImagesToPdf() },
    { key: 'importPdf', label: 'Import PDF', desc: 'Add a PDF to your documents', icon: 'upload-file', color: 'blue', section: 'PDF', keywords: 'file', onPress: () => handleImportFile() },
    { key: 'openPdf', label: 'Open PDF', desc: 'Read any PDF on your phone', icon: 'chrome-reader-mode', color: 'pink', section: 'PDF', keywords: 'view read', onPress: () => handleOpenPdf() },
    { key: 'pdf2img', label: 'PDF to images', desc: 'Save each page as an image', icon: 'collections', color: 'yellow', section: 'PDF', keywords: 'jpg', onPress: () => handleToImages() },
    { key: 'long', label: 'Long image', desc: 'Stitch all pages into one tall image', icon: 'view-day', color: 'blue', section: 'PDF', keywords: 'pdf stitch', onPress: () => handleLongImage() },
    { key: 'compress', label: 'Compress PDF', desc: 'Make a PDF smaller to send', icon: 'compress', color: 'green', section: 'PDF', keywords: 'pdf smaller size compressor', onPress: () => handleCompress() },
    { key: 'merge', label: 'Merge PDFs', desc: 'Join several PDFs into one', icon: 'call-merge', color: 'green', section: 'PDF', keywords: 'combine join merger', onPress: () => handleMerge() },
    { key: 'split', label: 'Split PDF', desc: 'Split a PDF into separate files', icon: 'call-split', color: 'yellow', section: 'PDF', keywords: 'separate splitter', onPress: () => handleSplit() },
    { key: 'extract', label: 'Extract pages', desc: 'Save chosen pages as a new PDF', icon: 'content-cut', color: 'pink', section: 'PDF', keywords: 'pdf pages', onPress: () => handleExtractPick() },
    { key: 'reorder', label: 'Organize pages', desc: 'Reorder, move and delete pages', icon: 'swap-vert', color: 'blue', section: 'PDF', keywords: 'move order reorder organizer', onPress: () => pickDoc('reorder') },
    { key: 'rotate', label: 'Rotate PDF', desc: 'Turn the pages of a PDF', icon: 'rotate-right', color: 'blue', section: 'PDF', keywords: 'pdf turn rotator', onPress: () => handleEditPick('rotate') },
    { key: 'resize', label: 'Page size', desc: 'Change pages to A4, Letter and more', icon: 'aspect-ratio', color: 'green', section: 'PDF', keywords: 'a4 letter', onPress: () => handleEditPick('resize') },
    { key: 'numbers', label: 'Page numbers', desc: 'Number the pages of a PDF', icon: 'format-list-numbered', color: 'yellow', section: 'PDF', keywords: 'pdf numbering', onPress: () => handleNumbers() },
    { key: 'watermark', label: 'Watermark PDF', desc: 'Stamp text across every page', icon: 'branding-watermark', color: 'blue', section: 'PDF', keywords: 'pdf stamp', onPress: () => handleEditPick('watermark') },
    { key: 'sign', label: 'Sign', desc: 'Add your signature to a document', icon: 'gesture', color: 'green', section: 'PDF', also: ['Document'], keywords: 'signature pdf sign', onPress: () => pickDoc('sign') },
    { key: 'lock', label: 'Lock PDF', desc: 'Protect a PDF with a password', icon: 'lock', color: 'pink', section: 'PDF', keywords: 'password protect protection', onPress: () => handleEditPick('protect') },
    { key: 'unlock', label: 'Unlock PDF', desc: 'Remove the password from your own PDF', icon: 'lock-open', color: 'yellow', section: 'PDF', keywords: 'password remove decrypt unlocking', onPress: () => router.push('/pdf-unlock') },
    { key: 'pdfOcr', label: 'Searchable PDF', desc: 'Make the text in a scanned PDF searchable', icon: 'manage-search', color: 'blue', section: 'PDF', keywords: 'ocr text layer search pdf ocr', onPress: () => router.push('/pdf-ocr') },
    { key: 'info', label: 'Edit info', desc: 'Change a PDF’s title and author', icon: 'edit-note', color: 'blue', section: 'PDF', keywords: 'title author metadata', onPress: () => handleEditPick('info') },
    { key: 'pdfMeta', label: 'PDF details', desc: 'See pages, sizes, dates and producer', icon: 'info', color: 'green', section: 'PDF', keywords: 'metadata viewer properties', onPress: () => router.push('/pdf-meta') },
    // Image
    { key: 'toJpg', label: 'To JPG', desc: 'Convert images to JPG', icon: 'image', color: 'yellow', section: 'Image', keywords: 'convert jpeg image to jpg', onPress: img('toJpg') },
    { key: 'toPng', label: 'To PNG', desc: 'Convert images to PNG', icon: 'image', color: 'blue', section: 'Image', keywords: 'convert image to png', onPress: img('toPng') },
    { key: 'toWebp', label: 'To WebP', desc: 'Convert images to WebP, small and sharp', icon: 'image', color: 'green', section: 'Image', keywords: 'convert image to webp', onPress: img('toWebp') },
    { key: 'pngToJpg', label: 'PNG to JPG', desc: 'Convert PNG images to JPG', icon: 'swap-horiz', color: 'pink', section: 'Image', keywords: 'convert', onPress: img('pngToJpg') },
    { key: 'jpgToPng', label: 'JPG to PNG', desc: 'Convert JPG images to PNG', icon: 'swap-horiz', color: 'yellow', section: 'Image', keywords: 'convert jpeg', onPress: img('jpgToPng') },
    { key: 'imgCompress', label: 'Compress image', desc: 'Make photos smaller in size', icon: 'compress', color: 'blue', section: 'Image', keywords: 'image compressor smaller size reduce', onPress: img('compress') },
    { key: 'imgOptimize', label: 'Optimize', desc: 'Best size for the quality, automatically', icon: 'auto-awesome', color: 'green', section: 'Image', keywords: 'image quality optimizer', onPress: img('optimize') },
    { key: 'imgResize', label: 'Resize', desc: 'Change image width and height', icon: 'photo-size-select-large', color: 'pink', section: 'Image', keywords: 'image resizer dimensions pixels', onPress: img('resize') },
    { key: 'imgCrop', label: 'Crop', desc: 'Cut an image to a shape or ratio', icon: 'crop', color: 'yellow', section: 'Image', keywords: 'image cropper', onPress: img('crop') },
    { key: 'imgRotate', label: 'Rotate & flip', desc: 'Turn or mirror images', icon: 'rotate-90-degrees-ccw', color: 'blue', section: 'Image', keywords: 'image rotator flip mirror', onPress: img('rotate') },
    { key: 'imgEnhance', label: 'Enhance', desc: 'Brighter, clearer, sharper photos', icon: 'auto-fix-high', color: 'green', section: 'Image', keywords: 'image enhancer improve', onPress: img('enhance') },
    { key: 'restore', label: 'Restore photo', desc: 'Fix old, faded and yellowed photos', icon: 'auto-fix-high', color: 'yellow', section: 'Image', keywords: 'old faded', onPress: () => router.push('/restore-photo') },
    { key: 'bgRemove', label: 'Remove background', desc: 'Cut out the subject of a photo', icon: 'content-cut', color: 'pink', section: 'Image', keywords: 'background remover cutout transparent', onPress: img('bgRemove') },
    { key: 'imgWatermark', label: 'Watermark image', desc: 'Add a text watermark to photos', icon: 'branding-watermark', color: 'yellow', section: 'Image', keywords: 'image watermark stamp', onPress: img('watermark') },
    { key: 'addText', label: 'Add text', desc: 'Write text on an image', icon: 'text-fields', color: 'blue', section: 'Image', keywords: 'caption type text to image', onPress: img('addText') },
    { key: 'colorPicker', label: 'Color picker', desc: 'Get the colour of any point in a photo', icon: 'colorize', color: 'green', section: 'Image', keywords: 'hex rgb eyedropper image color', onPress: img('colorPicker') },
    // Video
    { key: 'vidToAudio', label: 'Video to audio', desc: 'Save a video’s sound as an M4A file', icon: 'audiotrack', color: 'blue', section: 'Video', keywords: 'mp3 m4a music sound convert', onPress: vid('toAudio') },
    { key: 'vidCompress', label: 'Compress video', desc: 'Make videos smaller to share', icon: 'compress', color: 'green', section: 'Video', keywords: 'video compressor smaller size', onPress: vid('compress') },
    { key: 'vidTrim', label: 'Trim video', desc: 'Keep just the part you want', icon: 'content-cut', color: 'yellow', section: 'Video', keywords: 'video trimmer shorten clip', onPress: vid('trim') },
    { key: 'vidCut', label: 'Cut video', desc: 'Remove a part from the middle', icon: 'video-settings', color: 'pink', section: 'Video', keywords: 'video cutter remove section', onPress: vid('cut') },
    { key: 'vidGif', label: 'Video to GIF', desc: 'Turn a short clip into a GIF', icon: 'gif', color: 'blue', section: 'Video', keywords: 'animated gif', onPress: vid('gif') },
    { key: 'vidRotate', label: 'Rotate video', desc: 'Turn a sideways video upright', icon: 'rotate-right', color: 'green', section: 'Video', keywords: 'video rotator', onPress: vid('rotate') },
    { key: 'vidMerge', label: 'Merge videos', desc: 'Join several videos into one', icon: 'video-library', color: 'yellow', section: 'Video', keywords: 'video merger join combine', onPress: vid('merge') },
    { key: 'vidSpeed', label: 'Video speed', desc: 'Speed up or slow down a video', icon: 'speed', color: 'pink', section: 'Video', keywords: 'slow motion fast speed changer', onPress: vid('speed') },
    { key: 'vidResolution', label: 'Change resolution', desc: 'Convert to 1080p, 720p, 480p…', icon: 'high-quality', color: 'blue', section: 'Video', keywords: 'video resolution converter 720p 1080p', onPress: vid('resolution') },
    { key: 'vidExtractAudio', label: 'Extract audio', desc: 'Take the audio track out of a video', icon: 'graphic-eq', color: 'green', section: 'Video', also: ['Audio'], keywords: 'sound track', onPress: vid('extractAudio') },
    { key: 'vidThumb', label: 'Video thumbnail', desc: 'Save any frame as an image', icon: 'photo', color: 'yellow', section: 'Video', keywords: 'frame still snapshot thumbnail generator', onPress: vid('thumbnail') },
    { key: 'vidMeta', label: 'Video details', desc: 'Resolution, codec, frame rate and more', icon: 'info', color: 'pink', section: 'Video', keywords: 'metadata viewer info', onPress: vid('metadata') },
    // Audio
    { key: 'audTrim', label: 'Trim audio', desc: 'Cut a song or recording to length', icon: 'content-cut', color: 'blue', section: 'Audio', keywords: 'audio trimmer cutter ringtone', onPress: aud('trim') },
    { key: 'audSpeed', label: 'Audio speed', desc: 'Play audio faster or slower', icon: 'speed', color: 'green', section: 'Audio', keywords: 'tempo', onPress: aud('speed') },
    { key: 'audMerge', label: 'Join audio', desc: 'Join several audio files into one', icon: 'queue-music', color: 'yellow', section: 'Audio', keywords: 'merge combine audio merger', onPress: aud('merge') },
    { key: 'audExtract', label: 'Audio from video', desc: 'Get the sound of a video as M4A', icon: 'audiotrack', color: 'pink', section: 'Audio', keywords: 'mp3 m4a convert extract', onPress: aud('extract') },
    { key: 'audMeta', label: 'Audio details', desc: 'Duration, bitrate, format and tags', icon: 'info', color: 'blue', section: 'Audio', keywords: 'metadata info', onPress: aud('metadata') },
    // Media player
    { key: 'mediaVideos', label: 'Videos', desc: 'Play the videos on your phone', icon: 'movie', color: 'blue', section: 'Media', keywords: 'video player watch', onPress: media('videos') },
    { key: 'mediaAudio', label: 'Music', desc: 'Play music and audio, with playlists', icon: 'library-music', color: 'green', section: 'Media', keywords: 'audio player songs mp3', onPress: media('audio') },
    { key: 'mediaPlaylists', label: 'Playlists', desc: 'Your playlists', icon: 'playlist-play', color: 'yellow', section: 'Media', keywords: 'queue', onPress: media('playlists') },
    { key: 'mediaRecent', label: 'Recently played', desc: 'Pick up where you left off', icon: 'history', color: 'pink', section: 'Media', keywords: 'resume continue', onPress: media('recent') },
    { key: 'mediaFavs', label: 'Favorite media', desc: 'Videos and songs you starred', icon: 'star', color: 'yellow', section: 'Media', keywords: 'liked', onPress: media('favorites') },
    { key: 'mediaOpen', label: 'Open media file', desc: 'Play any video or audio file', icon: 'play-circle', color: 'blue', section: 'Media', keywords: 'player play file', onPress: () => handleOpenMedia() },
    // Downloader
    { key: 'songs', label: 'Songs', desc: 'Find a song by name or link and save it as MP3', icon: 'library-music', color: 'green', section: 'Downloader', also: ['Audio'], keywords: 'music song mp3 audio download spotify youtube soundcloud naat qawwali', onPress: () => router.push('/songs') },
    { key: 'downloader', label: 'Video download', desc: 'Save videos from YouTube, Instagram, TikTok and more', icon: 'download', color: 'blue', section: 'Downloader', keywords: 'download link url video image save social media youtube instagram tiktok facebook twitter x reels shorts mp3', onPress: () => router.push('/downloader') },
    { key: 'downloads', label: 'Downloads', desc: 'Everything you downloaded', icon: 'download-done', color: 'green', section: 'Downloader', also: ['Files'], keywords: 'downloaded history', onPress: files('downloads') },
    // Files
    { key: 'files', label: 'All files', desc: 'Browse, rename, move and share files', icon: 'folder', color: 'yellow', section: 'Files', keywords: 'file manager browse recent', onPress: files('recent') },
    { key: 'filesDocs', label: 'Documents', desc: 'PDFs and office files', icon: 'description', color: 'blue', section: 'Files', keywords: 'pdf docx', onPress: files('document') },
    { key: 'filesImages', label: 'Images', desc: 'Images you made or kept', icon: 'image', color: 'green', section: 'Files', keywords: 'photos pictures', onPress: files('image') },
    { key: 'filesVideos', label: 'Videos', desc: 'Videos you made or kept', icon: 'movie', color: 'pink', section: 'Files', keywords: 'clips', onPress: files('video') },
    { key: 'filesAudio', label: 'Audio', desc: 'Audio you made or kept', icon: 'music-note', color: 'yellow', section: 'Files', keywords: 'music sound', onPress: files('audio') },
    { key: 'filesFavs', label: 'Favorite files', desc: 'Files you starred', icon: 'star', color: 'blue', section: 'Files', keywords: 'starred', onPress: files('favorites') },
    { key: 'filesPhone', label: 'On this phone', desc: 'Photos, videos and music on the phone', icon: 'smartphone', color: 'green', section: 'Files', keywords: 'gallery device', onPress: files('phone') },
    // Utilities
    { key: 'cardMaker', label: 'Card maker', desc: 'Design a business card', icon: 'badge', color: 'yellow', section: 'Utilities', keywords: 'business card visiting design create make', onPress: () => router.push('/card-maker') },
    { key: 'locker', label: 'Locker', desc: 'Keep private files behind a lock', icon: 'lock', color: 'blue', section: 'Utilities', keywords: 'private hide vault secret photos files', onPress: () => router.push('/locker') },
    { key: 'qrNew', label: 'Create QR', desc: 'Make a QR code for a link, Wi-Fi or text', icon: 'qr-code-2', color: 'yellow', section: 'Utilities', keywords: 'code generator', onPress: () => router.push('/qr-create') },
    { key: 'history', label: 'QR history', desc: 'Codes you scanned before', icon: 'history', color: 'blue', section: 'Utilities', keywords: 'qr codes barcode scan history', onPress: () => router.push('/qr-history') },
    { key: 'dupes', label: 'Duplicates', desc: 'Find documents scanned twice', icon: 'filter-none', color: 'pink', section: 'Utilities', keywords: 'same copy', onPress: () => router.push('/duplicates') },
  ];

  // Every tile goes through one guard: a picker or file read that throws before a tool's
  // own error handling starts now shows a message (and clears the spinner) instead of
  // failing silently.
  const guarded = tools.map((t) => ({
    ...t,
    onPress: async () => {
      void recordToolUse(t.key);
      try {
        await t.onPress();
      } catch (error) {
        setBusy(null);
        Alert.alert('Something went wrong', error instanceof Error ? error.message : 'Please try again.');
      }
    },
  }));

  const q = toolQuery.trim().toLowerCase();
  const inSection = (t: Tool, sec: ToolSection) => t.section === sec || !!t.also?.includes(sec);
  const matches = (t: Tool) =>
    `${t.label} ${t.desc ?? ''} ${t.keywords ?? ''} ${t.section} ${SECTION_TITLE[t.section]} ${(t.also ?? []).join(' ')}`.toLowerCase().includes(q);
  const byKey = new Map(guarded.map((t) => [t.key, t]));
  const pickTools = (keys: string[]) => keys.flatMap((k) => { const t = byKey.get(k); return t ? [t] : []; });
  const favoriteTools = pickTools(usage.favorites);
  const recentTools = pickTools(usage.recent).slice(0, 8);
  const usedMost = Object.entries(usage.counts)
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);
  const popularTools = pickTools([...usedMost, ...DEFAULT_POPULAR.filter((k) => !usedMost.includes(k))]).slice(0, 8);
  const showRows = !q && toolSection === 'All';

  // Sections as groups of tools. "All" lists each tool once (in its own section); a chosen
  // section also lists tools from elsewhere that belong to it.
  const shown = new Set<string>();
  const sectionBlocks = q
    ? []
    : TOOL_SECTIONS.filter((sec) => toolSection === 'All' || sec === toolSection).map((section) => {
        const own = guarded.filter((t) => (toolSection === 'All' ? t.section === section : inSection(t, section)));
        const ownKeys = new Set(own.map((t) => t.key));
        const groups: { title: string; items: Tool[] }[] = [];
        for (const g of SECTION_GROUPS[section] ?? []) {
          const items = g.keys.flatMap((k) => {
            const t = byKey.get(k);
            return t && ownKeys.has(k) && !shown.has(k) ? [t] : [];
          });
          items.forEach((t) => shown.add(t.key));
          if (items.length) groups.push({ title: g.title, items });
        }
        const rest = own.filter((t) => !shown.has(t.key));
        rest.forEach((t) => shown.add(t.key));
        if (rest.length) groups.push({ title: groups.length ? 'More' : '', items: rest });
        return { section, groups, count: groups.reduce((n, g) => n + g.items.length, 0) };
      }).filter((b) => b.count > 0);
  const toolResults = q ? guarded.filter((t) => (toolSection === 'All' || inSection(t, toolSection)) && matches(t)) : [];

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
      <LoadingOverlay visible={!!busy} message={busy ?? ''} />

      {inTab ? (
        <View className="h-4" />
      ) : (
        <View className="h-16 flex-row items-center px-5">
          <Pressable
            onPress={() => goBackOr(router, '/(tabs)')}
            hitSlop={6}
            accessibilityLabel="Back"
            className="h-12 w-12 items-center justify-center overflow-hidden rounded-full active:opacity-70"
          >
            <GlassBackground radius={24} />
            <Icon name="arrow-back" size={22} className="text-on-surface" />
          </Pressable>
        </View>
      )}

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: inTab ? tabInset : insets.bottom + 32 }}
        showsVerticalScrollIndicator={false}
      >
        <Text className="mt-2 font-inter-bold text-[28px] leading-[34px] tracking-[-0.5px] text-on-surface">
          All tools
        </Text>

        <View className="mb-3 mt-4">
          <SearchField value={toolQuery} onChangeText={setToolQuery} placeholder="Search tools" />
        </View>

        {toolSection !== 'All' && !q ? (
          <View className="mb-4 flex-row items-center justify-between rounded-2xl bg-surface-container-low px-4 py-3">
            <Text className="font-inter-semibold text-[15px] text-on-surface">{SECTION_TITLE[toolSection]}</Text>
            <Pressable onPress={() => setToolSection('All')} accessibilityRole="button" hitSlop={8}>
              <Text className="font-inter-semibold text-[14px] text-primary">Show all tools</Text>
            </Pressable>
          </View>
        ) : null}

        {showRows ? (
          <>
            {favoriteTools.length ? <ToolBlock title="Favorites" icon="star" color="#f59e0b" tools={favoriteTools} onLongPress={setToolMenu} /> : null}
          </>
        ) : null}

        {q ? (
          toolResults.length === 0 ? (
            <View className="items-center py-16">
              <Icon name="search-off" size={36} className="text-on-surface-variant" />
              <Text className="mt-3 font-inter-semibold text-[16px] text-on-surface">No tools found</Text>
              <Text className="mt-1 font-inter text-[14px] text-on-surface-variant">Try another word, like "PDF" or "video".</Text>
            </View>
          ) : (
            <ToolBlock title={`${toolResults.length} tool${toolResults.length === 1 ? '' : 's'} found`} icon="search" color="#2563eb" tools={toolResults} onLongPress={setToolMenu} />
          )
        ) : (
          sectionBlocks.map(({ section, groups, count }, i) => (
            <Enter key={section} index={i + 1} style={{ marginBottom: 22 }}>
              <SectionHeader title={SECTION_TITLE[section]} icon={SECTION_LOOK[section].icon} color={SECTION_LOOK[section].color} count={count} />
              {groups.map((g) => (
                <View key={g.title || 'main'} style={{ marginTop: 6 }}>
                  {g.title ? (
                    <Text className="mb-2 mt-1 font-inter-medium text-[13.5px] text-on-surface-variant">{g.title}</Text>
                  ) : null}
                  <ToolGrid items={g.items} onLongPress={setToolMenu} />
                </View>
              ))}
            </Enter>
          ))
        )}
      </ScrollView>

      <MenuSheet
        visible={!!toolMenu}
        title={toolMenu?.label ?? ''}
        subtitle={toolMenu?.desc}
        actions={
          toolMenu
            ? [
                { label: 'Open', icon: 'open-in-new', onPress: () => void toolMenu.onPress() },
                usage.favorites.includes(toolMenu.key)
                  ? { label: 'Remove from favorites', icon: 'star-border', onPress: () => void toggleFavoriteTool(toolMenu.key).then(() => toast.show('Removed from favorites')) }
                  : { label: 'Add to favorites', icon: 'star', onPress: () => void toggleFavoriteTool(toolMenu.key).then(() => toast.show('Added to favorites')) },
              ]
            : []
        }
        onClose={() => setToolMenu(null)}
      />

      <DocumentPickerSheet
        title={docTool ? DOC_TOOL_TITLES[docTool] : null}
        onCancel={() => setDocTool(null)}
        onPick={(doc) => void runDocTool(doc)}
      />

      {/* Extract pages: choose which pages */}
      <Modal visible={!!extractSource} transparent animationType="fade" onRequestClose={() => setExtractSource(null)}>
        <KeyboardAvoid inModal className="flex-1 justify-end bg-black/50">
          <Pressable className="flex-1" onPress={() => setExtractSource(null)} />
          <View className="overflow-hidden rounded-t-[32px] px-5 pt-3" style={{ paddingBottom: insets.bottom + 20 }}>
            <GlassBackground radius={32} variant="sheet" topOnly />
            <View className="mb-4 h-1 w-10 self-center rounded-full bg-outline-variant" />
            <Text className="font-inter-semibold text-[22px] tracking-[-0.4px] text-on-surface">Extract pages</Text>
            <Text className="mb-4 mt-1 font-inter text-[14px] text-on-surface-variant" numberOfLines={1}>
              {extractSource?.name} · {extractSource?.pages} page{extractSource?.pages === 1 ? '' : 's'}
            </Text>
            <TextInput
              value={ranges}
              onChangeText={setRanges}
              placeholder="e.g. 1-3, 5"
              placeholderTextColor={`${colors['on-surface-variant']}99`}
              keyboardType="numbers-and-punctuation"
              autoFocus
              onSubmitEditing={() => void handleExtract()}
              className="h-14 rounded-2xl bg-surface-container px-4 font-inter text-[17px] text-on-surface"
            />
            <Pressable
              onPress={() => void handleExtract()}
              className="mt-4 h-14 items-center justify-center rounded-full bg-primary active:opacity-85"
            >
              <Text className="font-inter-semibold text-[17px] text-on-primary">Extract</Text>
            </Pressable>
          </View>
        </KeyboardAvoid>
      </Modal>

      {/* Rotate / Watermark options */}
      <Modal visible={!!edit} transparent animationType="fade" onRequestClose={() => setEdit(null)}>
        <KeyboardAvoid inModal className="flex-1 justify-end bg-black/50">
          <Pressable className="flex-1" onPress={() => setEdit(null)} />
          <View className="overflow-hidden rounded-t-[32px] px-5 pt-3" style={{ paddingBottom: insets.bottom + 20 }}>
            <GlassBackground radius={32} variant="sheet" topOnly />
            <View className="mb-4 h-1 w-10 self-center rounded-full bg-outline-variant" />
            <Text className="font-inter-semibold text-[22px] tracking-[-0.4px] text-on-surface">
              {edit ? EDIT_TITLES[edit.kind].title : ''}
            </Text>
            <Text className="mb-4 mt-1 font-inter text-[14px] text-on-surface-variant" numberOfLines={1}>
              {edit?.name} · {edit?.pages} page{edit?.pages === 1 ? '' : 's'}
            </Text>

            {edit?.kind === 'rotate' ? (
              <>
                <View className="flex-row rounded-full bg-surface-container p-1">
                  {(
                    [
                      [90, 'Right 90°'],
                      [180, '180°'],
                      [270, 'Left 90°'],
                    ] as const
                  ).map(([value, label]) => (
                    <Pressable
                      key={value}
                      onPress={() => setAngle(value)}
                      className={`h-10 flex-1 items-center justify-center rounded-full ${angle === value ? 'bg-surface-container-lowest' : ''}`}
                    >
                      <Text
                        className={`text-[14px] ${angle === value ? 'font-inter-semibold text-on-surface' : 'font-inter text-on-surface-variant'}`}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Text className="mb-2 mt-4 font-inter-semibold text-[14px] text-on-surface">Pages</Text>
                <TextInput
                  value={editPages}
                  onChangeText={setEditPages}
                  placeholder="All pages (or e.g. 2, 4-5)"
                  placeholderTextColor={`${colors['on-surface-variant']}99`}
                  keyboardType="numbers-and-punctuation"
                  className="h-14 rounded-2xl bg-surface-container px-4 font-inter text-[17px] text-on-surface"
                />
              </>
            ) : edit?.kind === 'info' ? (
              <>
                {(
                  [
                    ['title', 'Title'],
                    ['author', 'Author'],
                    ['subject', 'Subject'],
                    ['keywords', 'Keywords (comma-separated)'],
                  ] as const
                ).map(([key, label]) => (
                  <View key={key} className="mb-2.5 rounded-2xl bg-surface-container px-4 pb-1.5 pt-2">
                    <Text className="font-inter text-[12px] text-on-surface-variant">{label}</Text>
                    <TextInput
                      value={info[key]}
                      onChangeText={(t) => setInfo((cur) => ({ ...cur, [key]: t }))}
                      className="min-h-[30px] py-0.5 font-inter text-[16px] text-on-surface"
                    />
                  </View>
                ))}
              </>
            ) : edit?.kind === 'resize' ? (
              <>
                <View className="flex-row rounded-full bg-surface-container p-1">
                  {PAPER_SIZES.map((p) => (
                    <Pressable
                      key={p.key}
                      onPress={() => setPaper(p.key)}
                      className={`h-10 flex-1 items-center justify-center rounded-full ${paper === p.key ? 'bg-surface-container-lowest' : ''}`}
                    >
                      <Text
                        className={`text-[14px] ${paper === p.key ? 'font-inter-semibold text-on-surface' : 'font-inter text-on-surface-variant'}`}
                      >
                        {p.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Text className="mt-3 font-inter text-[13px] leading-[18px] text-on-surface-variant">
                  Pages are scaled to fit and centred. Landscape pages stay landscape, and text stays sharp.
                </Text>
              </>
            ) : edit?.kind === 'protect' ? (
              <>
                {[
                  { value: password, set: setPassword, placeholder: 'Password' },
                  { value: password2, set: setPassword2, placeholder: 'Type it again' },
                ].map((field) => (
                  <TextInput
                    key={field.placeholder}
                    value={field.value}
                    onChangeText={field.set}
                    placeholder={field.placeholder}
                    placeholderTextColor={`${colors['on-surface-variant']}99`}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    maxLength={32}
                    className="mb-2.5 h-14 rounded-2xl bg-surface-container px-4 font-inter text-[17px] text-on-surface"
                  />
                ))}
                <Pressable onPress={() => setShowPassword((v) => !v)} className="mb-1 flex-row items-center gap-2 py-1">
                  <Icon
                    name={showPassword ? 'visibility-off' : 'visibility'}
                    size={18}
                    className="text-on-surface-variant"
                  />
                  <Text className="font-inter text-[14px] text-on-surface-variant">
                    {showPassword ? 'Hide password' : 'Show password'}
                  </Text>
                </Pressable>
                <Text className="font-inter text-[13px] leading-[18px] text-on-surface-variant">
                  Anyone opening the PDF will need this password. Keep it safe: it cannot be recovered.
                </Text>
              </>
            ) : (
              <TextInput
                value={watermark}
                onChangeText={setWatermark}
                placeholder="e.g. CONFIDENTIAL"
                placeholderTextColor={`${colors['on-surface-variant']}99`}
                autoCapitalize="characters"
                maxLength={40}
                className="h-14 rounded-2xl bg-surface-container px-4 font-inter text-[17px] text-on-surface"
              />
            )}

            <Pressable
              onPress={() => void handleEditApply()}
              className="mt-4 h-14 items-center justify-center rounded-full bg-primary active:opacity-85"
            >
              <Text className="font-inter-semibold text-[17px] text-on-primary">
                {edit ? EDIT_TITLES[edit.kind].action : ''}
              </Text>
            </Pressable>
          </View>
        </KeyboardAvoid>
      </Modal>

      {/* Images to PDF: review pages before creating */}
      <Modal visible={reviewOpen} transparent animationType="slide" onRequestClose={() => setReviewOpen(false)}>
        <KeyboardAvoid inModal className="flex-1 justify-end bg-black/50">
          <Pressable className="flex-1" onPress={() => setReviewOpen(false)} />
          <View
            className="max-h-[88%] overflow-hidden rounded-t-[32px] pt-3"
            style={{ paddingBottom: insets.bottom + 20 }}
          >
            <GlassBackground radius={32} variant="sheet" topOnly />
            <View className="mb-4 h-1 w-10 self-center rounded-full bg-outline-variant" />
            <View className="mb-1 flex-row items-center justify-between px-5">
              <Text className="font-inter-semibold text-[22px] tracking-[-0.4px] text-on-surface">
                {review?.length ?? 0} page{review?.length === 1 ? '' : 's'}
              </Text>
              <Pressable
                onPress={() => void addMoreImages()}
                className="h-9 flex-row items-center gap-1 rounded-full bg-surface-container px-3 active:opacity-70"
              >
                <Icon name="add" size={18} className="text-on-surface" />
                <Text className="font-inter-semibold text-[13px] text-on-surface">Add more</Text>
              </Pressable>
            </View>
            <Text className="mb-3 px-5 font-inter text-[13px] text-on-surface-variant">
              Use the arrows to change the order. Pages appear in the PDF as shown.
            </Text>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3 px-5 pb-2">
              {review?.map((uri, index) => {
                const last = index === (review?.length ?? 0) - 1;
                return (
                  <View key={`${uri}-${index}`} className="w-[112px]">
                    <View className="h-[150px] overflow-hidden rounded-2xl bg-surface-container">
                      <Image source={{ uri }} className="h-full w-full" resizeMode="cover" />
                      <View className="absolute left-2 top-2 h-6 min-w-6 items-center justify-center rounded-full bg-black/65 px-1.5">
                        <Text className="font-inter-semibold text-[12px] text-white">{index + 1}</Text>
                      </View>
                      <Pressable
                        onPress={() => removeImage(index)}
                        hitSlop={6}
                        accessibilityLabel={`Remove page ${index + 1}`}
                        className="absolute right-2 top-2 h-6 w-6 items-center justify-center rounded-full bg-black/65"
                      >
                        <Icon name="close" size={14} className="text-white" />
                      </Pressable>
                    </View>
                    <View className="mt-1.5 flex-row justify-between">
                      <Pressable
                        onPress={() => moveImage(index, index - 1)}
                        disabled={index === 0}
                        hitSlop={6}
                        accessibilityLabel="Move earlier"
                        className={`h-8 w-12 items-center justify-center rounded-full bg-surface-container ${
                          index === 0 ? 'opacity-30' : ''
                        }`}
                      >
                        <Icon name="chevron-left" size={20} className="text-on-surface" />
                      </Pressable>
                      <Pressable
                        onPress={() => moveImage(index, index + 1)}
                        disabled={last}
                        hitSlop={6}
                        accessibilityLabel="Move later"
                        className={`h-8 w-12 items-center justify-center rounded-full bg-surface-container ${
                          last ? 'opacity-30' : ''
                        }`}
                      >
                        <Icon name="chevron-right" size={20} className="text-on-surface" />
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </ScrollView>

            <View className="px-5">
              <Text className="mb-2 mt-4 font-inter-semibold text-[14px] text-on-surface">File name</Text>
              <TextInput
                value={pdfTitle}
                onChangeText={setPdfTitle}
                placeholder="Document name"
                placeholderTextColor={`${colors['on-surface-variant']}99`}
                className="h-12 rounded-2xl bg-surface-container px-4 font-inter text-[16px] text-on-surface"
              />
              <Text className="mb-2 mt-4 font-inter-semibold text-[14px] text-on-surface">Page size</Text>
              <View className="flex-row rounded-full bg-surface-container p-1">
                {PDF_PAGE_SIZES.map(({ key, label }) => {
                  const active = pageSize === key;
                  return (
                    <Pressable
                      key={key}
                      onPress={() => setPageSize(key)}
                      className={`h-9 flex-1 items-center justify-center rounded-full ${
                        active ? 'bg-surface-container-lowest' : ''
                      }`}
                    >
                      <Text
                        className={`text-[13px] ${
                          active ? 'font-inter-semibold text-on-surface' : 'font-inter text-on-surface-variant'
                        }`}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Pressable
                onPress={() => void createPdfFromReview()}
                disabled={!review?.length}
                className={`mt-5 h-14 flex-row items-center justify-center gap-2 rounded-full bg-primary active:opacity-85 ${
                  review?.length ? '' : 'opacity-40'
                }`}
              >
                <Icon name="picture-as-pdf" size={20} className="text-on-primary" />
                <Text className="font-inter-semibold text-[17px] text-on-primary">Create PDF</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoid>
      </Modal>

      {/* Sign / Smart erase: choose the page */}
      <Modal visible={!!pagePick} transparent animationType="slide" onRequestClose={() => setPagePick(null)}>
        <View className="flex-1 justify-end bg-black/50">
          <Pressable className="flex-1" onPress={() => setPagePick(null)} accessibilityLabel="Close" />
          <View className="max-h-[80%] overflow-hidden rounded-t-[32px] pt-3" style={{ paddingBottom: insets.bottom + 16 }}>
            <GlassBackground radius={32} variant="sheet" topOnly />
            <View className="mb-3 h-1 w-10 self-center rounded-full bg-outline-variant" />
            <View className="mb-1 flex-row items-center gap-2 pl-5 pr-3">
              <Text className="flex-1 font-inter-semibold text-[22px] tracking-[-0.4px] text-on-surface" numberOfLines={1}>
                {pagePick?.tool === 'sign' ? 'Which page to sign?' : 'Which page to erase on?'}
              </Text>
              <Pressable
                onPress={() => setPagePick(null)}
                accessibilityLabel="Close"
                className="h-11 w-11 items-center justify-center rounded-full active:bg-surface-container"
              >
                <Icon name="close" size={22} className="text-on-surface-variant" />
              </Pressable>
            </View>
            <Text className="mb-3 px-5 font-inter text-[13px] text-on-surface-variant" numberOfLines={1}>
              {pagePick?.title}
            </Text>
            <ScrollView contentContainerClassName="flex-row flex-wrap gap-3 px-5 pb-2">
              {pagePick?.pages.map((uri, index) => (
                <Pressable
                  key={`${uri}-${index}`}
                  onPress={() => {
                    const pick = pagePick;
                    if (!pick) return;
                    setPagePick(null);
                    router.push({
                      pathname: '/annotate/[id]',
                      params: { id: pick.id, page: String(index), tool: pick.tool, from: 'tools' },
                    });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Page ${index + 1}`}
                  className="w-[30%] active:opacity-70"
                >
                  <View className="aspect-[3/4] overflow-hidden rounded-2xl bg-surface-container">
                    <Image source={{ uri }} className="h-full w-full" resizeMode="cover" />
                  </View>
                  <Text className="mt-1 text-center font-inter-semibold text-[13px] text-on-surface">Page {index + 1}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Merge: set the order before merging */}
      <Modal visible={!!mergeList} transparent animationType="slide" onRequestClose={() => setMergeList(null)}>
        <KeyboardAvoid inModal className="flex-1 justify-end bg-black/50">
          <Pressable className="flex-1" onPress={() => setMergeList(null)} />
          <View className="max-h-[88%] overflow-hidden rounded-t-[32px] pt-3" style={{ paddingBottom: insets.bottom + 20 }}>
            <GlassBackground radius={32} variant="sheet" topOnly />
            <View className="mb-4 h-1 w-10 self-center rounded-full bg-outline-variant" />
            <View className="mb-1 flex-row items-center justify-between px-5">
              <Text className="font-inter-semibold text-[22px] tracking-[-0.4px] text-on-surface">
                Merge {mergeList?.length ?? 0} PDF{mergeList?.length === 1 ? '' : 's'}
              </Text>
              <Pressable
                onPress={() => void addMorePdfs()}
                className="h-9 flex-row items-center gap-1 rounded-full bg-surface-container px-3 active:opacity-70"
              >
                <Icon name="add" size={18} className="text-on-surface" />
                <Text className="font-inter-semibold text-[13px] text-on-surface">Add more</Text>
              </Pressable>
            </View>
            <Text className="mb-3 px-5 font-inter text-[13px] text-on-surface-variant">
              {(mergeList?.length ?? 0) < 2
                ? 'Add at least one more PDF to merge.'
                : 'Files are joined top to bottom. Use the arrows to change the order.'}
            </Text>
            <ScrollView className="max-h-[320px]" contentContainerClassName="px-5 pb-1">
              {mergeList?.map((item, index) => {
                const last = index === mergeList.length - 1;
                return (
                  <View key={`${item.uri}-${index}`} className="mb-2 flex-row items-center gap-2 rounded-2xl bg-surface-container p-2.5">
                    <View className="h-7 min-w-7 items-center justify-center rounded-full bg-primary px-1.5">
                      <Text className="font-inter-semibold text-[12px] text-on-primary">{index + 1}</Text>
                    </View>
                    <Icon name="picture-as-pdf" size={20} className="text-[#e5484d]" />
                    <Text className="min-w-0 flex-1 font-inter-semibold text-[14px] text-on-surface" numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Pressable
                      onPress={() => moveMerge(index, index - 1)}
                      disabled={index === 0}
                      accessibilityLabel={`Move ${item.name} up`}
                      className={`h-10 w-10 items-center justify-center rounded-full ${index === 0 ? 'opacity-30' : 'active:bg-surface-container-high'}`}
                    >
                      <Icon name="keyboard-arrow-up" size={22} className="text-on-surface" />
                    </Pressable>
                    <Pressable
                      onPress={() => moveMerge(index, index + 1)}
                      disabled={last}
                      accessibilityLabel={`Move ${item.name} down`}
                      className={`h-10 w-10 items-center justify-center rounded-full ${last ? 'opacity-30' : 'active:bg-surface-container-high'}`}
                    >
                      <Icon name="keyboard-arrow-down" size={22} className="text-on-surface" />
                    </Pressable>
                    <Pressable
                      onPress={() => setMergeList((list) => list?.filter((_, i) => i !== index) ?? null)}
                      accessibilityLabel={`Remove ${item.name}`}
                      className="h-10 w-10 items-center justify-center rounded-full active:bg-error-container"
                    >
                      <Icon name="close" size={20} className="text-on-surface-variant" />
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
            <View className="px-5">
              <Text className="mb-2 mt-3 font-inter-semibold text-[14px] text-on-surface">File name</Text>
              <TextInput
                value={mergeTitle}
                onChangeText={setMergeTitle}
                placeholder="Merged document"
                placeholderTextColor={`${colors['on-surface-variant']}99`}
                className="h-12 rounded-2xl bg-surface-container px-4 font-inter text-[16px] text-on-surface"
              />
              <Pressable
                onPress={() => void runMerge()}
                disabled={(mergeList?.length ?? 0) < 2}
                className={`mt-5 h-14 flex-row items-center justify-center gap-2 rounded-full bg-primary active:opacity-85 ${
                  (mergeList?.length ?? 0) < 2 ? 'opacity-40' : ''
                }`}
              >
                <Icon name="merge-type" size={20} className="text-on-primary" />
                <Text className="font-inter-semibold text-[17px] text-on-primary">Merge PDFs</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoid>
      </Modal>

      {/* Results */}
      <Modal visible={!!results} transparent animationType="slide" onRequestClose={() => setResults(null)}>
        <View className="flex-1 justify-end bg-black/50">
          <Pressable className="flex-1" onPress={() => setResults(null)} />
          <View
            className="max-h-[75%] overflow-hidden rounded-t-[32px] px-5 pt-3"
            style={{ paddingBottom: insets.bottom + 20 }}
          >
            <GlassBackground radius={32} variant="sheet" topOnly />
            <View className="mb-4 h-1 w-10 self-center rounded-full bg-outline-variant" />
            <View className="mb-4 flex-row items-center gap-3">
              <View className="h-11 w-11 items-center justify-center rounded-full bg-primary">
                <Icon name="check" size={24} className="text-on-primary" />
              </View>
              <Text className="flex-1 font-inter-semibold text-[22px] tracking-[-0.4px] text-on-surface">
                {results && results.length > 1 ? `${results.length} PDFs ready` : 'Your PDF is ready'}
              </Text>
            </View>
            {savings && savings.after < savings.before ? (
              <Text className="mb-3 font-inter text-[14px] text-on-surface-variant">
                {formatBytes(savings.before)} → {formatBytes(savings.after)} (
                {Math.round((1 - savings.after / savings.before) * 100)}% smaller)
              </Text>
            ) : null}
            <ScrollView className="mb-4" showsVerticalScrollIndicator={false}>
              {results?.map((file) => (
                <View key={file.uri} className="mb-2 flex-row items-center gap-3 rounded-2xl bg-surface-container p-3">
                  {file.preview ? (
                    <Image
                      source={{ uri: file.preview }}
                      className="h-14 w-11 rounded-lg bg-white"
                      resizeMode="cover"
                    />
                  ) : (
                    <View className="h-10 w-10 items-center justify-center rounded-xl bg-[#e5484d]/15">
                      <Icon name="picture-as-pdf" size={22} className="text-[#e5484d]" />
                    </View>
                  )}
                  <View className="min-w-0 flex-1">
                    <Text className="font-inter-semibold text-[15px] text-on-surface" numberOfLines={1}>
                      {file.name}
                    </Text>
                    <Text className="font-inter text-[12px] text-on-surface-variant">
                      {file.pages} page{file.pages === 1 ? '' : 's'} · {formatBytes(file.size)}
                    </Text>
                  </View>
                  {file.locked ? (
                    <View className="h-11 w-11 items-center justify-center rounded-full bg-surface-container-high">
                      <Icon name="lock" size={18} className="text-on-surface" />
                    </View>
                  ) : (
                    <Pressable
                      onPress={() => {
                        setResults(null);
                        router.push({ pathname: '/pdf-viewer', params: { uri: file.uri, name: file.name } });
                      }}
                      hitSlop={6}
                      accessibilityLabel={`View ${file.name}`}
                      className="h-11 w-11 items-center justify-center rounded-full bg-surface-container-high active:opacity-80"
                    >
                      <Icon name="visibility" size={18} className="text-on-surface" />
                    </Pressable>
                  )}
                  <Pressable
                    onPress={() => void saveResults([file])}
                    hitSlop={6}
                    accessibilityLabel={`Save ${file.name} to a folder`}
                    className="h-10 flex-row items-center gap-1 rounded-full border border-outline-variant px-3 active:bg-surface-container-high"
                  >
                    <Icon name="download" size={16} className="text-on-surface" />
                    <Text className="font-inter-semibold text-[13px] text-on-surface">Save</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void share(file)}
                    hitSlop={6}
                    className="h-10 flex-row items-center gap-1 rounded-full bg-primary px-3.5 active:opacity-80"
                  >
                    <Icon name="ios-share" size={16} className="text-on-primary" />
                    <Text className="font-inter-semibold text-[13px] text-on-primary">Share</Text>
                  </Pressable>
                </View>
              ))}
            </ScrollView>
            <Text className="mb-3 text-center font-inter text-[12px] text-on-surface-variant">
              Save keeps a copy in a folder you choose, like Downloads. Results you don't save or share are
              cleared the next time OmniKit opens.
            </Text>
            <View className="flex-row gap-3">
              {results && results.length > 1 ? (
                <Pressable
                  onPress={() => void saveResults(results)}
                  className="h-14 flex-1 flex-row items-center justify-center gap-2 rounded-full bg-primary active:opacity-85"
                >
                  <Icon name="download" size={20} className="text-on-primary" />
                  <Text className="font-inter-semibold text-[17px] text-on-primary">Save all</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => setResults(null)}
                className="h-14 flex-1 items-center justify-center rounded-full border border-outline-variant active:bg-surface-container"
              >
                <Text className="font-inter-semibold text-[17px] text-on-surface">Done</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
