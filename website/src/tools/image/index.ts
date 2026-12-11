import { lazy } from 'react';
import type { ToolMap } from '../types';

const Convert = lazy(() => import('./Convert'));

// key (Tool.key in src/data.ts) -> lazy component.
const tools: ToolMap = {
  enhance: lazy(() => import('./Enhance')),
  restorePhoto: lazy(() => import('./Restore')),
  removeBackground: lazy(() => import('./RemoveBg')),
  crop: lazy(() => import('./Crop')),
  rotateAndFlip: lazy(() => import('./RotateFlip')),
  resize: lazy(() => import('./Resize')),
  compressImage: lazy(() => import('./Compress')),
  optimize: lazy(() => import('./Optimize')),
  watermarkImage: lazy(() => import('./Watermark')),
  addText: lazy(() => import('./AddText')),
  colorPicker: lazy(() => import('./ColorPicker')),
  idPhotoMaker: lazy(() => import('./IdPhoto')),
  cardMaker: lazy(() => import('./CardMaker')),
  toJpg: Convert,
  toPng: Convert,
  toWebp: Convert,
  pngToJpg: Convert,
  jpgToPng: Convert,
};

export default tools;
