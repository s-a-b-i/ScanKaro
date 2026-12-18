import { lazy } from 'react';
import type { ToolMap } from '../types';
import { EXT_BUILD } from '../../lib/build';

const Convert = lazy(() => import('./Convert'));

// key (Tool.key in src/data.ts) -> lazy component.
const tools: ToolMap = {
  enhance: lazy(() => import('./Enhance')),
  restorePhoto: lazy(() => import('./Restore')),
  crop: lazy(() => import('./Crop')),
  rotateAndFlip: lazy(() => import('./RotateFlip')),
  resize: lazy(() => import('./Resize')),
  compressImage: lazy(() => import('./Compress')),
  optimize: lazy(() => import('./Optimize')),
  watermarkImage: lazy(() => import('./Watermark')),
  addText: lazy(() => import('./AddText')),
  colorPicker: lazy(() => import('./ColorPicker')),
  cardMaker: lazy(() => import('./CardMaker')),
  toJpg: Convert,
  toPng: Convert,
  toWebp: Convert,
  pngToJpg: Convert,
  jpgToPng: Convert,
};

// Website only: they need the background-removal engine, which the extension build leaves out.
if (!EXT_BUILD) {
  tools.removeBackground = lazy(() => import('./RemoveBg'));
  tools.idPhotoMaker = lazy(() => import('./IdPhoto'));
}

export default tools;
