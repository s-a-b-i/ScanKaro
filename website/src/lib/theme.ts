import { useEffect, useState } from 'react';
import { EXT_BUILD } from './build';

export type ThemePref = 'system' | 'light' | 'dark';
const KEY = 'theme';
const listeners = new Set<() => void>();

export function getThemePref(): ThemePref {
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

export function resolvedTheme(pref = getThemePref()): 'light' | 'dark' {
  if (EXT_BUILD) return 'light'; // the extension is light only
  if (pref !== 'system') return pref;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme() {
  document.documentElement.dataset.theme = resolvedTheme();
}

export function setThemePref(p: ThemePref) {
  if (p === 'system') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, p);
  applyTheme();
  listeners.forEach((f) => f());
}

/** [pref, resolved light/dark, setter] and keeps <html data-theme> current. */
export function useTheme(): [ThemePref, 'light' | 'dark', (p: ThemePref) => void] {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    listeners.add(f);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSys = () => {
      applyTheme();
      f();
    };
    mq.addEventListener('change', onSys);
    return () => {
      listeners.delete(f);
      mq.removeEventListener('change', onSys);
    };
  }, []);
  const pref = getThemePref();
  return [pref, resolvedTheme(pref), setThemePref];
}
