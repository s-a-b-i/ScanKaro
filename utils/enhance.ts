/** Scan filters offered on the Enhance screen. Rendering lives in utils/scanFilter.ts (GPU). */
export type EnhanceFilter =
  | 'original'
  | 'enhance'
  | 'magicColor'
  | 'lighten'
  | 'noShadow'
  | 'gray'
  | 'bw'
  | 'receipt'
  | 'inkSaver'
  | 'whiteboard'
  | 'chalkboard'
  | 'slides'
  | 'noMarks';

export const ENHANCE_FILTERS: { key: EnhanceFilter; label: string }[] = [
  { key: 'original', label: 'Original' },
  { key: 'enhance', label: 'Enhance' },
  { key: 'magicColor', label: 'Magic Color' },
  { key: 'lighten', label: 'Lighten' },
  { key: 'noShadow', label: 'No Shadow' },
  { key: 'gray', label: 'Gray' },
  { key: 'bw', label: 'B&W' },
  { key: 'receipt', label: 'Receipt' },
  { key: 'inkSaver', label: 'Ink Saver' },
  { key: 'whiteboard', label: 'Whiteboard' },
  { key: 'chalkboard', label: 'Chalkboard' },
  { key: 'slides', label: 'Slides' },
  { key: 'noMarks', label: 'No Pen Marks' },
];

export const DEFAULT_ENHANCE_FILTER: EnhanceFilter = 'enhance';
