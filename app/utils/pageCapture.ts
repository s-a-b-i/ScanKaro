/**
 * Lets a screen ask for one page from our own camera and await it, like a picker:
 * `captureOnePage()` opens /capture-page and resolves with the page once the user taps
 * Use (or null if they leave). Replaces Google's scanner for "Add page", so the app keeps
 * its own camera, outline and crop/rotate review.
 */
import { router } from 'expo-router';

import type { PreparedImport } from './galleryImport';

let pending: ((page: PreparedImport | null) => void) | null = null;

export function captureOnePage(): Promise<PreparedImport | null> {
  // A request left open (should not happen) is closed as cancelled first.
  pending?.(null);
  return new Promise((resolve) => {
    pending = resolve;
    router.push('/capture-page');
  });
}

/** Called by /capture-page: the finished page, or null when the user backs out. */
export function finishPageCapture(page: PreparedImport | null) {
  const done = pending;
  pending = null;
  done?.(page);
}
