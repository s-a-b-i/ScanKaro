/** Soft tints of the sky-blue theme for action tiles (names kept for existing callers), with dark-mode versions. */
export const PASTELS = {
  blue: { light: '#dceefa', dark: '#15324a' },
  gray: { light: '#edf3f8', dark: '#1a2733' },
  green: { light: '#dbf1f5', dark: '#123842' },
  yellow: { light: '#e4ecfb', dark: '#1b2c48' },
  pink: { light: '#e2f2fb', dark: '#163447' },
} as const;

export type PastelName = keyof typeof PASTELS;

export function pastel(name: PastelName, isDark: boolean) {
  return isDark ? PASTELS[name].dark : PASTELS[name].light;
}
