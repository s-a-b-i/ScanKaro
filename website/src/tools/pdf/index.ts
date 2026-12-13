import { lazy } from 'react';
import type { ToolMap } from '../types';

// key (Tool.key in src/data.ts) -> lazy component.
const tools: ToolMap = {
  createForm: lazy(() => import('./CreateForm')),
  fillForm: lazy(() => import('./FillForm')),
  editPdf: lazy(() => import('./EditPdf')),
  sign: lazy(() => import('./Sign')),
  imagesToPdf: lazy(() => import('./ImagesToPdf')),
  mergePdfs: lazy(() => import('./MergePdfs')),
  splitPdf: lazy(() => import('./SplitPdf')),
  extractPages: lazy(() => import('./ExtractPages')),
  organizePages: lazy(() => import('./OrganizePages')),
  rotatePdf: lazy(() => import('./RotatePdf')),
  pageNumbers: lazy(() => import('./PageNumbers')),
  pageSize: lazy(() => import('./PageSize')),
  watermarkPdf: lazy(() => import('./WatermarkPdf')),
  pdfToImages: lazy(() => import('./PdfToImages')),
  longImage: lazy(() => import('./LongImage')),
  compressPdf: lazy(() => import('./CompressPdf')),
  lockPdf: lazy(() => import('./LockPdf')),
  unlockPdf: lazy(() => import('./UnlockPdf')),
  searchablePdf: lazy(() => import('./SearchablePdf')),
  openPdf: lazy(() => import('./OpenPdf')),
  importPdf: lazy(() => import('./ImportPdf')),
  editInfo: lazy(() => import('./EditInfo')),
  pdfDetails: lazy(() => import('./PdfDetails')),
};

export default tools;
