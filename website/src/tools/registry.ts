import type { ToolMap } from './types';
import pdf from './pdf';
import scan from './scan';
import image from './image';
import media from './media';
import utils from './utils';
import kit from './kit';

export const TOOL_COMPONENTS: ToolMap = { ...pdf, ...scan, ...image, ...media, ...utils, ...kit };
