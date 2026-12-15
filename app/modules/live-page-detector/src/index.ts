import { NitroModules } from 'react-native-nitro-modules';
import type { PageDetector } from './specs/PageDetector.nitro';

export type { PageDetector };

/** Creates the native detector (null if the native library isn't available). */
export function createPageDetector(): PageDetector | null {
  try {
    return NitroModules.createHybridObject<PageDetector>('PageDetector');
  } catch {
    return null;
  }
}
