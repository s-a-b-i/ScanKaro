import type { ComponentType, LazyExoticComponent } from 'react';
import type { Tool } from '../data';

/** Props every tool screen gets. The host already shows the back button, title and description. */
export type ToolProps = { tool: Tool };

/** Each group's index.ts exports one of these, keyed by Tool.key from data.ts. */
export type ToolMap = Record<string, LazyExoticComponent<ComponentType<ToolProps>>>;
