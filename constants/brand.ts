/**
 * Accent gradients and glows for the sky-blue theme. Flat colours live in palette.js;
 * these are the few multi-stop fills (hero card, scan button) that classes cannot express.
 * White text on every gradient here keeps at least 3:1 (large/bold text, WCAG AA).
 */
export const ACCENT = {
  light: {
    /** Hero cards (Azure Silk): bright sky at the top-left settling into deep cerulean. */
    hero: ['#6CC6F3', '#2A8FD6', '#135C9B'] as const,
    /** Primary buttons and the scan rhombus. */
    button: ['#4FB3EC', '#135C9B'] as const,
    /** Soft ring around the scan button. */
    halo: 'rgba(80,170,228,0.20)',
    haloRim: 'rgba(255,255,255,0.9)',
    /** Coloured shadow under blue surfaces. */
    glow: '#135C9B',
    /** Wash at the top of tab screens. */
    wash: ['#dcedfa', '#eef4f9'] as const,
    /** Tab bar: solid white with a fine blue edge; quiet grey-blue for idle tabs. */
    bar: '#FFFFFF',
    barEdge: '#E3EEF8',
    tabIdle: '#93A6BA',
  },
  dark: {
    hero: ['#1F75AE', '#165E91', '#0F4670'] as const,
    button: ['#5CBDF0', '#237FC0'] as const,
    halo: 'rgba(98,192,242,0.16)',
    haloRim: 'rgba(255,255,255,0.14)',
    glow: '#000000',
    wash: ['#10263a', '#0b141d'] as const,
    bar: '#132029',
    barEdge: 'rgba(255,255,255,0.08)',
    tabIdle: '#6F86A0',
  },
};

export function accent(isDark: boolean) {
  return isDark ? ACCENT.dark : ACCENT.light;
}
