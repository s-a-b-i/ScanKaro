import { lazy } from 'react';
import type { ToolMap } from '../types';
import { EXT_BUILD } from '../../lib/build';

const tools: ToolMap = {};
if (!EXT_BUILD) tools.duplicates = lazy(() => import('./Duplicates'));

export default tools;
