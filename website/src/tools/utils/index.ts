import { lazy } from 'react';
import type { ToolMap } from '../types';

const tools: ToolMap = {
  duplicates: lazy(() => import('./Duplicates')),
};

export default tools;
