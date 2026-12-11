/**
 * Opens any document: files sent from other apps ("Open with DoItAll" on Android) and
 * files picked from the phone. PDFs go to the PDF viewer; Word, Excel, PowerPoint,
 * OpenDocument, CSV, text and RTF files are drawn here from their own contents, on the
 * device. Older binary Office files (.doc/.xls/.ppt) and unknown types get a card with
 * "Open in another app" and Share.
 */
import { Directory, File, Paths } from 'expo-file-system';
import * as LegacyFS from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { memo, useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Platform, Pressable, ScrollView, Text, TextStyle, useWindowDimensions, View } from 'react-native';

import { Spinner as ActivityIndicator } from '../components/Loaders';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../components/Icon';
import { ScreenHeader } from '../components/ScreenHeader';
import { shadows } from '../components/ui';
import { useTheme } from '../constants/theme';
import {
  Block,
  buildPreview,
  columnName,
  Deck,
  detectKind,
  FileKind,
  fileNameFor,
  Preview,
  Run,
  Sheet,
} from '../utils/fileOpen';
import { goBackOr } from '../utils/navigation';
import { formatBytes } from '../utils/pdf';

const KIND_LABEL: Record<FileKind, string> = {
  pdf: 'PDF',
  image: 'Picture',
  docx: 'Word document',
  xlsx: 'Excel sheet',
  pptx: 'PowerPoint',
  odt: 'Text document',
  ods: 'Spreadsheet',
  odp: 'Presentation',
  csv: 'Table (CSV)',
  text: 'Text',
  rtf: 'Rich text',
  legacyOffice: 'Office file',
  other: 'File',
};

const MIME: Partial<Record<FileKind, string>> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  csv: 'text/csv',
  text: 'text/plain',
  rtf: 'application/rtf',
};

const LEGACY_MIME: Record<string, string> = {
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
  pps: 'application/vnd.ms-powerpoint',
};

/** Paper colours stay light in both themes: documents are drawn as they print. */
const PAPER = '#FFFFFF';
const INK = '#1B2733';
const GRID_LINE = '#DCE3EA';
const GRID_HEAD = '#F2F5F8';

type Loaded = {
  name: string;
  size: number;
  kind: FileKind;
  /** Local copy in the cache (content links from other apps can expire). */
  localUri: string;
  mime: string;
  preview?: Preview;
  error?: string;
};

/** Copies the incoming file into the cache and reads what it is. */
async function loadFile(uri: string, nameHint?: string, mimeHint?: string): Promise<Loaded> {
  const source = new File(uri);
  let mime = mimeHint ?? '';
  let rawName = nameHint ?? '';
  try {
    mime ||= source.type ?? '';
  } catch {
    // Some providers don't report a type.
  }
  try {
    rawName ||= source.name;
  } catch {
    // Name stays empty; fileNameFor picks one.
  }
  let bytes: Uint8Array;
  try {
    bytes = await source.bytes();
  } catch {
    // Some providers only allow a stream copy: copy into the cache, then read that.
    const tmp = new File(Paths.cache, `incoming-${Date.now()}`);
    await LegacyFS.copyAsync({ from: uri, to: tmp.uri });
    bytes = await tmp.bytes();
    tmp.delete();
  }
  const name = fileNameFor(rawName, mime);
  const kind = detectKind(bytes, name, mime);

  const dir = new Directory(Paths.cache, 'opened');
  if (!dir.exists) dir.create({ intermediates: true });
  const safe = name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Document';
  const local = new File(dir, `${Date.now()}-${safe}`);
  local.create();
  local.write(bytes);

  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  const type = MIME[kind] ?? LEGACY_MIME[ext] ?? (mime || 'application/octet-stream');
  const loaded: Loaded = { name, size: bytes.length, kind, localUri: local.uri, mime: type };
  if (kind === 'pdf' || kind === 'image' || kind === 'legacyOffice' || kind === 'other') return loaded;
  // Let the loader paint before the (synchronous) parse.
  await new Promise((r) => setTimeout(r, 16));
  try {
    loaded.preview = buildPreview(kind, bytes);
  } catch (e) {
    loaded.error = e instanceof Error ? e.message : 'This file could not be read.';
  }
  return loaded;
}

export default function FileViewerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ uri: string; name?: string; mime?: string; keptId?: string }>();
  const [file, setFile] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!params.uri) return;
    let cancelled = false;
    setFile(null);
    setFailed(null);
    loadFile(params.uri, params.name, params.mime)
      .then((loaded) => {
        if (cancelled) return;
        if (loaded.kind === 'pdf') {
          router.replace({ pathname: '/pdf-viewer', params: { uri: loaded.localUri, name: loaded.name, keptId: params.keptId ?? '' } });
          return;
        }
        setFile(loaded);
      })
      .catch((e) => {
        if (!cancelled) setFailed(e instanceof Error ? e.message : 'This file could not be opened.');
      });
    return () => {
      cancelled = true;
    };
  }, [params.uri, params.name, params.mime, router]);

  const share = async () => {
    if (!file) return;
    if (!(await Sharing.isAvailableAsync())) return;
    await Sharing.shareAsync(file.localUri, { mimeType: file.mime, dialogTitle: file.name });
  };

  const openElsewhere = async () => {
    if (!file) return;
    if (Platform.OS !== 'android') return share();
    try {
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
        data: new File(file.localUri).contentUri,
        type: file.mime,
        flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
      });
    } catch {
      // No app for this type on the phone: the share sheet still lets them send or save it.
      await share();
    }
  };

  const title = file?.name.replace(/\.[a-z0-9]{1,5}$/i, '') ?? params.name ?? 'Opening…';
  const subtitle = file ? `${KIND_LABEL[file.kind]} · ${formatBytes(file.size)}` : failed ? undefined : 'Opening…';

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
      <ScreenHeader
        title={title}
        subtitle={subtitle}
        onBack={() => goBackOr(router, '/(tabs)')}
        right={
          file ? (
            <Pressable
              onPress={() => void share()}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Share file"
              className="h-11 w-11 items-center justify-center rounded-full active:bg-surface-container"
            >
              <Icon name="ios-share" size={22} className="text-on-surface" />
            </Pressable>
          ) : undefined
        }
      />

      {failed ? (
        <Message icon="error-outline" title="Couldn't open this file" body={failed} />
      ) : !file ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={colors.primary} />
          <Text className="mt-3 font-inter text-[13px] text-on-surface-variant">Reading the file…</Text>
        </View>
      ) : (
        <View className="flex-1">
          <Body file={file} />
          <View className="px-5" style={{ paddingBottom: Math.max(insets.bottom, 12) + 4, paddingTop: 8 }}>
            <Pressable
              onPress={() => void openElsewhere()}
              accessibilityRole="button"
              className="flex-row items-center justify-center gap-2 rounded-full bg-surface-container-lowest py-3.5 active:opacity-80"
              style={shadows.soft}
            >
              <Icon name="open-in-new" size={19} className="text-primary" />
              <Text numberOfLines={1} className="font-inter-semibold text-[15px] text-primary">
                Open in another app
              </Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

function Body({ file }: { file: Loaded }) {
  if (file.kind === 'image') return <PictureView uri={file.localUri} />;
  if (file.error)
    return <Message icon="error-outline" title="This file looks damaged" body={`${file.error} Try opening it in another app.`} />;
  const p = file.preview;
  if (!p) {
    return (
      <Message
        icon="insert-drive-file"
        title={file.kind === 'legacyOffice' ? 'Older Office format' : 'No preview for this file'}
        body={
          file.kind === 'legacyOffice'
            ? 'Files saved in the old .doc, .xls or .ppt format can’t be shown here. Open it in another app, or save it as .docx, .xlsx or .pptx.'
            : 'DoItAll can’t show this kind of file. You can open it in another app or share it.'
        }
      />
    );
  }
  if (p.kind === 'document') return <DocumentView blocks={p.blocks} />;
  if (p.kind === 'sheets') return <SheetsView sheets={p.sheets} />;
  if (p.kind === 'slides') return <SlidesView deck={p.deck} />;
  return <TextView text={p.text} />;
}

function Message({ icon, title, body }: { icon: 'error-outline' | 'insert-drive-file'; title: string; body: string }) {
  return (
    <View className="flex-1 items-center justify-center px-10">
      <View className="mb-4 h-16 w-16 items-center justify-center rounded-2xl bg-surface-container-lowest" style={shadows.soft}>
        <Icon name={icon} size={30} className={icon === 'error-outline' ? 'text-error' : 'text-primary'} />
      </View>
      <Text className="text-center font-inter-semibold text-[17px] text-on-surface">{title}</Text>
      <Text className="mt-2 text-center font-inter text-[14px] leading-5 text-on-surface-variant">{body}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Picture
// ---------------------------------------------------------------------------

function PictureView({ uri }: { uri: string }) {
  return (
    <View className="flex-1 px-4 pb-2">
      <Image source={{ uri }} style={{ flex: 1 }} resizeMode="contain" accessibilityLabel="Picture" />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Documents (Word, OpenDocument text)
// ---------------------------------------------------------------------------

const HEADING_SIZE = [0, 24, 20, 17.5, 16, 15, 15];

function runStyle(r: Run, base: number): TextStyle {
  return {
    fontFamily: r.bold && r.italic ? 'InterTight_700Bold' : r.bold ? 'InterTight_700Bold' : 'InterTight_400Regular',
    fontStyle: r.italic ? 'italic' : 'normal',
    textDecorationLine: r.underline ? 'underline' : 'none',
    color: r.color && r.color.toUpperCase() !== '#FFFFFF' ? r.color : INK,
    fontSize: r.size ? Math.min(Math.max(r.size * 1.05, 11), 30) : base,
  };
}

const DocumentBlock = memo(function DocumentBlock({ block, width }: { block: Block; width: number }) {
  if (block.type === 'image') {
    const w = Math.min(width, block.width ?? width);
    const h = block.width && block.height ? (w * block.height) / block.width : w * 0.6;
    return <Image source={{ uri: block.uri }} style={{ width: w, height: h, alignSelf: 'center', marginVertical: 6 }} resizeMode="contain" />;
  }
  if (block.type === 'table') {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 8 }}>
        <View style={{ borderWidth: 1, borderColor: GRID_LINE, borderRadius: 6, overflow: 'hidden' }}>
          {block.rows.map((row, ri) => (
            <View key={ri} style={{ flexDirection: 'row', backgroundColor: ri === 0 ? GRID_HEAD : PAPER }}>
              {row.map((cell, ci) => (
                <Text
                  key={ci}
                  selectable
                  style={{
                    minWidth: 72,
                    maxWidth: Math.max(140, width * 0.6),
                    paddingHorizontal: 8,
                    paddingVertical: 6,
                    borderRightWidth: ci < row.length - 1 ? 1 : 0,
                    borderTopWidth: ri > 0 ? 1 : 0,
                    borderColor: GRID_LINE,
                    fontFamily: ri === 0 ? 'InterTight_600SemiBold' : 'InterTight_400Regular',
                    fontSize: 13,
                    color: INK,
                  }}
                >
                  {cell}
                </Text>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    );
  }
  const base = block.heading ? HEADING_SIZE[Math.min(block.heading, 6)] : 14.5;
  const empty = block.runs.every((r) => !r.text.trim());
  if (empty) return <View style={{ height: 10 }} />;
  return (
    <View style={{ flexDirection: 'row', marginTop: block.heading ? 12 : 3, marginBottom: block.heading ? 4 : 3 }}>
      {block.list ? <Text style={{ width: 16, fontSize: base, color: INK, lineHeight: base * 1.5 }}>{'•'}</Text> : null}
      <Text
        selectable
        style={{
          flex: 1,
          lineHeight: base * 1.5,
          textAlign: block.align ?? 'left',
          fontFamily: block.heading ? 'InterTight_700Bold' : 'InterTight_400Regular',
          fontSize: base,
          color: INK,
        }}
      >
        {block.runs.map((r, i) => (
          <Text key={i} style={{ ...runStyle(r, base), ...(block.heading ? { fontFamily: 'InterTight_700Bold', fontSize: base } : null) }}>
            {r.text}
          </Text>
        ))}
      </Text>
    </View>
  );
});

function DocumentView({ blocks }: { blocks: Block[] }) {
  const { width } = useWindowDimensions();
  const inner = width - 32 - 40;
  if (!blocks.length) return <Message icon="insert-drive-file" title="This document is empty" body="There is no text or picture in it." />;
  return (
    <FlatList
      data={blocks}
      keyExtractor={(_, i) => String(i)}
      initialNumToRender={30}
      contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16 }}
      renderItem={({ item, index }) => (
        <View
          style={{
            backgroundColor: PAPER,
            paddingHorizontal: 20,
            paddingTop: index === 0 ? 22 : 0,
            paddingBottom: index === blocks.length - 1 ? 26 : 0,
            borderTopLeftRadius: index === 0 ? 16 : 0,
            borderTopRightRadius: index === 0 ? 16 : 0,
            borderBottomLeftRadius: index === blocks.length - 1 ? 16 : 0,
            borderBottomRightRadius: index === blocks.length - 1 ? 16 : 0,
          }}
        >
          <DocumentBlock block={item} width={inner} />
        </View>
      )}
    />
  );
}

// ---------------------------------------------------------------------------
// Spreadsheets (Excel, OpenDocument, CSV)
// ---------------------------------------------------------------------------

const ROW_HEAD = 44;
const CELL_H = 34;

function columnWidths(sheet: Sheet): number[] {
  const width = sheet.rows[0]?.length ?? 0;
  const out: number[] = [];
  for (let c = 0; c < width; c++) {
    let longest = 0;
    for (let r = 0; r < Math.min(sheet.rows.length, 200); r++) longest = Math.max(longest, (sheet.rows[r][c] ?? '').length);
    out.push(Math.min(260, Math.max(64, longest * 7.4 + 18)));
  }
  return out;
}

const SheetRow = memo(function SheetRow({ row, index, widths }: { row: string[]; index: number; widths: number[] }) {
  return (
    <View style={{ flexDirection: 'row', height: CELL_H, backgroundColor: PAPER }}>
      <Text style={[styles.rowHead, { width: ROW_HEAD }]}>{index + 1}</Text>
      {row.map((cell, c) => (
        <Text
          key={c}
          numberOfLines={1}
          style={[styles.cell, { width: widths[c], textAlign: /^-?[\d.,]+%?$/.test(cell) ? 'right' : 'left' }]}
        >
          {cell}
        </Text>
      ))}
    </View>
  );
});

function SheetsView({ sheets }: { sheets: Sheet[] }) {
  const [active, setActive] = useState(0);
  const sheet = sheets[active];
  const widths = useMemo(() => (sheet ? columnWidths(sheet) : []), [sheet]);
  if (!sheet || !sheet.rows.length)
    return <Message icon="insert-drive-file" title="This sheet is empty" body={sheets.length > 1 ? 'Try another sheet below.' : 'There are no cells with data in it.'} />;
  const total = ROW_HEAD + widths.reduce((a, b) => a + b, 0);
  return (
    <View className="flex-1">
      {sheets.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingBottom: 10 }} style={{ flexGrow: 0 }}>
          {sheets.map((s, i) => (
            <Pressable
              key={`${s.name}-${i}`}
              onPress={() => setActive(i)}
              accessibilityRole="tab"
              accessibilityState={{ selected: i === active }}
              className={`h-9 justify-center rounded-full px-4 ${i === active ? 'bg-primary' : 'bg-surface-container-lowest'}`}
            >
              <Text numberOfLines={1} className={`font-inter-semibold text-[13px] ${i === active ? 'text-on-primary' : 'text-on-surface'}`}>
                {s.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      <View className="mx-4 flex-1 overflow-hidden rounded-2xl" style={{ backgroundColor: PAPER, borderWidth: 1, borderColor: GRID_LINE }}>
        <ScrollView horizontal bounces={false}>
          <View style={{ width: total }}>
            <View style={{ flexDirection: 'row', height: CELL_H, backgroundColor: GRID_HEAD }}>
              <View style={[styles.corner, { width: ROW_HEAD }]} />
              {widths.map((w, c) => (
                <Text key={c} style={[styles.colHead, { width: w }]}>
                  {columnName(c)}
                </Text>
              ))}
            </View>
            <FlatList
              data={sheet.rows}
              keyExtractor={(_, i) => String(i)}
              initialNumToRender={30}
              windowSize={9}
              getItemLayout={(_, i) => ({ length: CELL_H, offset: CELL_H * i, index: i })}
              renderItem={({ item, index }) => <SheetRow row={item} index={index} widths={widths} />}
              ListFooterComponent={
                sheet.truncated ? (
                  <Text style={{ padding: 12, fontFamily: 'InterTight_400Regular', fontSize: 12.5, color: '#5B6B7A' }}>
                    Showing the first 1,000 rows and 60 columns. Open in another app to see everything.
                  </Text>
                ) : null
              }
            />
          </View>
        </ScrollView>
      </View>
      <View style={{ height: 4 }} />
    </View>
  );
}

const styles = {
  cell: {
    height: CELL_H,
    paddingHorizontal: 8,
    lineHeight: CELL_H,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: GRID_LINE,
    fontFamily: 'InterTight_400Regular',
    fontSize: 13,
    color: INK,
  } as TextStyle,
  rowHead: {
    height: CELL_H,
    lineHeight: CELL_H,
    textAlign: 'center',
    backgroundColor: GRID_HEAD,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: GRID_LINE,
    fontFamily: 'InterTight_500Medium',
    fontSize: 11.5,
    color: '#5B6B7A',
  } as TextStyle,
  colHead: {
    height: CELL_H,
    lineHeight: CELL_H,
    textAlign: 'center',
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: GRID_LINE,
    fontFamily: 'InterTight_500Medium',
    fontSize: 11.5,
    color: '#5B6B7A',
  } as TextStyle,
  corner: { height: CELL_H, borderRightWidth: 1, borderBottomWidth: 1, borderColor: GRID_LINE },
};

// ---------------------------------------------------------------------------
// Slides (PowerPoint, OpenDocument presentation)
// ---------------------------------------------------------------------------

function SlidesView({ deck }: { deck: Deck }) {
  const { width } = useWindowDimensions();
  const slideW = width - 32;
  const scale = slideW / deck.width;
  const slideH = deck.height * scale;
  if (!deck.slides.length) return <Message icon="insert-drive-file" title="No slides" body="This presentation has no slides in it." />;
  return (
    <FlatList
      data={deck.slides}
      keyExtractor={(_, i) => String(i)}
      initialNumToRender={3}
      windowSize={5}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16, gap: 14 }}
      renderItem={({ item, index }) => (
        <View>
          <View
            style={{ width: slideW, height: slideH, backgroundColor: item.background ?? PAPER, borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: GRID_LINE }}
          >
            {item.items.map((it, k) =>
              it.type === 'image' ? (
                <Image
                  key={k}
                  source={{ uri: it.uri }}
                  resizeMode="contain"
                  style={{ position: 'absolute', left: it.x * scale, top: it.y * scale, width: it.w * scale, height: it.h * scale }}
                />
              ) : (
                <View
                  key={k}
                  style={{ position: 'absolute', left: it.x * scale, top: it.y * scale, width: it.w * scale, maxHeight: Math.max(it.h * scale, slideH - it.y * scale), overflow: 'hidden' }}
                >
                  {it.paragraphs.map((p, pi) => {
                    const size = Math.max(6, (p.runs[0]?.size ?? 18) * scale);
                    return (
                      <Text key={pi} style={{ fontSize: size, lineHeight: size * 1.25, color: INK, fontFamily: 'InterTight_400Regular' }}>
                        {p.bullet ? '• ' : ''}
                        {p.runs.map((r, ri) => (
                          <Text key={ri} style={{ ...runStyle(r, size), fontSize: Math.max(6, (r.size ?? 18) * scale) }}>
                            {r.text}
                          </Text>
                        ))}
                      </Text>
                    );
                  })}
                </View>
              ),
            )}
          </View>
          <Text className="mt-1.5 text-center font-inter text-[12px] text-on-surface-variant">
            {index + 1} / {deck.slides.length}
          </Text>
        </View>
      )}
    />
  );
}

// ---------------------------------------------------------------------------
// Plain text
// ---------------------------------------------------------------------------

function TextView({ text }: { text: string }) {
  // Chunks of lines keep very long files scrolling smoothly.
  const chunks = useMemo(() => {
    const lines = text.split(/\r?\n/);
    const out: string[] = [];
    for (let i = 0; i < lines.length; i += 80) out.push(lines.slice(i, i + 80).join('\n'));
    return out;
  }, [text]);
  if (!text.trim()) return <Message icon="insert-drive-file" title="This file is empty" body="There is no text in it." />;
  return (
    <FlatList
      data={chunks}
      keyExtractor={(_, i) => String(i)}
      contentContainerStyle={{ marginHorizontal: 16, padding: 18, backgroundColor: PAPER, borderRadius: 16 }}
      renderItem={({ item }) => (
        <Text selectable style={{ fontFamily: 'InterTight_400Regular', fontSize: 14, lineHeight: 21, color: INK }}>
          {item}
        </Text>
      )}
    />
  );
}
