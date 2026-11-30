/**
 * Glossy "liquid glass" file and folder icons: a coloured gradient body, light caught on
 * the top half, and a bright rim. The file icon's colour and label follow the file type.
 */
import { memo } from 'react';
import { Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

type FileKind = { label: string; from: string; to: string };

const KINDS: Record<string, FileKind> = {
  pdf: { label: 'PDF', from: '#ff7a85', to: '#d63a4a' },
  doc: { label: 'DOC', from: '#6fa3ff', to: '#2f5bd3' },
  xls: { label: 'XLS', from: '#5fd39a', to: '#1f8a5b' },
  ppt: { label: 'PPT', from: '#ffb067', to: '#e0702a' },
  img: { label: 'IMG', from: '#62d6e8', to: '#0b7f9c' },
  txt: { label: 'TXT', from: '#a9b8c8', to: '#5a6b7d' },
  zip: { label: 'ZIP', from: '#ffcf5c', to: '#d99a10' },
  scan: { label: 'SCAN', from: '#7fd0f7', to: '#135c9b' },
};

/** Picks the kind from a format or file name, e.g. "PDF", "docx", "Report.xlsx". */
export function fileKind(format?: string): FileKind {
  const f = (format ?? '').toLowerCase();
  if (/pdf/.test(f)) return KINDS.pdf;
  if (/docx?|word|odt|rtf/.test(f)) return KINDS.doc;
  if (/xlsx?|excel|csv|ods/.test(f)) return KINDS.xls;
  if (/pptx?|powerpoint|odp/.test(f)) return KINDS.ppt;
  if (/jpe?g|png|webp|heic|image|photo/.test(f)) return KINDS.img;
  if (/txt|text/.test(f)) return KINDS.txt;
  if (/zip|rar|7z/.test(f)) return KINDS.zip;
  return KINDS.scan;
}

/** A page with a folded corner in the file type's colour, with the type written on it. */
export const FileIcon = memo(function FileIcon({ format, size = 44 }: { format?: string; size?: number }) {
  const k = fileKind(format);
  const id = `f-${k.label}`;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} viewBox="0 0 48 48">
        <Defs>
          <LinearGradient id={`${id}-body`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={k.from} />
            <Stop offset="1" stopColor={k.to} />
          </LinearGradient>
          <LinearGradient id={`${id}-shine`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#ffffff" stopOpacity={0.55} />
            <Stop offset="0.55" stopColor="#ffffff" stopOpacity={0} />
          </LinearGradient>
        </Defs>
        {/* Soft shadow */}
        <Path d="M12 7h17l10 10v24a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4V11a4 4 0 0 1 4-4z" fill={k.to} opacity={0.18} transform="translate(1.5 2)" />
        {/* Body, gloss and rim */}
        <Path d="M12 5h17l10 10v24a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4z" fill={`url(#${id}-body)`} />
        <Path d="M12 5h17l10 10v24a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4z" fill={`url(#${id}-shine)`} />
        <Path d="M12 5h17l10 10v24a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4z" fill="none" stroke="#ffffff" strokeOpacity={0.6} strokeWidth={1} />
        {/* Folded corner */}
        <Path d="M29 5v7a3 3 0 0 0 3 3h7z" fill="#ffffff" opacity={0.55} />
        {/* A few lines of text */}
        <Rect x={13} y={14} width={11} height={2.4} rx={1.2} fill="#ffffff" opacity={0.85} />
        <Rect x={13} y={19} width={16} height={2.4} rx={1.2} fill="#ffffff" opacity={0.65} />
      </Svg>
      <View style={{ position: 'absolute', bottom: size * 0.17, left: 0, right: size * 0.08, alignItems: 'center' }}>
        <Text style={{ fontFamily: 'InterTight_800ExtraBold', fontSize: size * (k.label.length > 3 ? 0.17 : 0.2), color: '#ffffff', letterSpacing: 0.3, includeFontPadding: false }}>
          {k.label}
        </Text>
      </View>
    </View>
  );
});

/** Folder colours, picked by a stable index (e.g. the folder's position). */
const FOLDER_COLORS = [
  { back: '#3a8fd6', from: '#7fd0f7', to: '#2a8fd6' },
  { back: '#0b7f9c', from: '#6fd3ea', to: '#12a0bd' },
  { back: '#5a49c9', from: '#a99cf5', to: '#6f5fe0' },
  { back: '#d99a10', from: '#ffd772', to: '#f0b429' },
  { back: '#1f8a5b', from: '#7fe0b0', to: '#2fae74' },
  { back: '#d63a4a', from: '#ff9aa3', to: '#ec5a68' },
];

/** A glossy two-part folder: darker back flap, bright front with light on top. */
export const FolderIcon = memo(function FolderIcon({ index = 0, size = 46 }: { index?: number; size?: number }) {
  const c = FOLDER_COLORS[Math.abs(index) % FOLDER_COLORS.length];
  const id = `fd-${index % FOLDER_COLORS.length}`;
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Defs>
        <LinearGradient id={`${id}-front`} x1="0" y1="0" x2="0.4" y2="1">
          <Stop offset="0" stopColor={c.from} />
          <Stop offset="1" stopColor={c.to} />
        </LinearGradient>
        <LinearGradient id={`${id}-shine`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#ffffff" stopOpacity={0.5} />
          <Stop offset="0.6" stopColor="#ffffff" stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path d="M5 13a4 4 0 0 1 4-4h10l4 4h16a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" fill={c.back} opacity={0.18} transform="translate(1.5 2)" />
      {/* Back flap with its tab */}
      <Path d="M5 13a4 4 0 0 1 4-4h10l4 4h16a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" fill={c.back} />
      {/* A sheet of paper peeking out */}
      <Rect x={10} y={15} width={28} height={14} rx={2} fill="#ffffff" opacity={0.9} />
      {/* Front */}
      <Path d="M5 21a4 4 0 0 1 4-4h30a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" fill={`url(#${id}-front)`} />
      <Path d="M5 21a4 4 0 0 1 4-4h30a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" fill={`url(#${id}-shine)`} />
      <Path d="M5 21a4 4 0 0 1 4-4h30a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" fill="none" stroke="#ffffff" strokeOpacity={0.55} strokeWidth={1} />
    </Svg>
  );
});
