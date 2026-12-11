import { lazy } from 'react';
import type { ToolMap } from '../types';

// Scan, document and QR tools. Each key is a Tool.key from src/data.ts.
const tools: ToolMap = {
  scanToPdf: lazy(() => import('./ScanToPdf')),
  idCards: lazy(() => import('./IdCards')),
  book: lazy(() => import('./Book')),
  whiteboard: lazy(() => import('./Whiteboard')),
  slides: lazy(() => import('./Slides')),
  timestamp: lazy(() => import('./Timestamp')),
  receipt: lazy(() => import('./Receipt')),
  scanCard: lazy(() => import('./ScanCard')),
  qrScanner: lazy(() => import('./QrScanner')),
  translatePhoto: lazy(() => import('./TranslatePhoto')),
  extractText: lazy(() => import('./ExtractText')),
  translateDoc: lazy(() => import('./TranslateDoc')),
  toWord: lazy(() => import('./ToWord')),
  toExcel: lazy(() => import('./ToExcel')),
  toPpt: lazy(() => import('./ToPpt')),
  wordToPdf: lazy(() => import('./WordToPdf')),
  excelToPdf: lazy(() => import('./ExcelToPdf')),
  pptToPdf: lazy(() => import('./PptToPdf')),
  importImages: lazy(() => import('./ImportImages')),
  smartErase: lazy(() => import('./SmartErase')),
  erasePenMarks: lazy(() => import('./ErasePenMarks')),
  print: lazy(() => import('./Print')),
  createQr: lazy(() => import('./CreateQr')),
  qrHistory: lazy(() => import('./QrHistory')),
};

export default tools;
