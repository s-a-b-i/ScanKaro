/**
 * Accent gradients and glows for the Cobalt Pro theme. Flat colours live in palette.js;
 * these are the few multi-stop fills (hero card, scan button) that classes cannot express.
 * White text on every gradient here keeps at least 4.5:1 on its darker half (WCAG AA).
 */
export const ACCENT = {
  light: {
    /** Hero cards: clear cobalt at the top-left settling into deep navy-blue. */
    hero: ['#4f8ef7', '#1a56db', '#123f9e'] as const,
    /** Primary buttons and the scan button. */
    button: ['#3b7cf0', '#1a56db'] as const,
    /** Soft ring around the scan button. */
    halo: 'rgba(26,86,219,0.16)',
    haloRim: 'rgba(255,255,255,0.9)',
    /** Coloured shadow under blue surfaces. */
    glow: '#1a56db',
    /** Wash at the top of tab screens: a hint of cool blue into neutral grey. */
    wash: ['#e4ecfa', '#f3f6fa'] as const,
    /** Tab bar: white with a fine slate edge; slate grey for idle tabs (clearly readable). */
    bar: '#FFFFFF',
    barEdge: '#E2E8F0',
    tabIdle: '#5b6b80',
  },
  dark: {
    hero: ['#3a78e8', '#1d4fb3', '#163a82'] as const,
    button: ['#6ea8ff', '#2f6ee0'] as const,
    halo: 'rgba(122,167,255,0.16)',
    haloRim: 'rgba(255,255,255,0.14)',
    glow: '#000000',
    wash: ['#111d36', '#0a1020'] as const,
    bar: '#111a2c',
    barEdge: 'rgba(255,255,255,0.08)',
    tabIdle: '#9aa8bd',
  },
};

export function accent(isDark: boolean) {
  return isDark ? ACCENT.dark : ACCENT.light;
}
