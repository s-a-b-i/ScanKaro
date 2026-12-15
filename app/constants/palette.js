// Single source of truth for theme colors.
// Used by tailwind.config.js (as CSS variables) and by app code (constants/theme.tsx).
// CommonJS so the Tailwind config can require it.

const light = {
  // Cobalt Pro: confident cobalt on cool neutral greys; dark slate text for strong contrast.
  primary: '#1a56db',
  'on-primary': '#ffffff',
  'primary-container': '#dce7fd',
  'on-primary-container': '#0b3a8f',
  'primary-fixed': '#eef4ff',
  'on-primary-fixed': '#0b3a8f',
  secondary: '#475569',
  'on-secondary': '#ffffff',
  'secondary-container': '#e6ebf2',
  'on-secondary-container': '#334155',
  tertiary: '#0e7490',
  'on-tertiary': '#ffffff',
  'tertiary-container': '#d3f0f6',
  'on-tertiary-container': '#0b4f61',
  background: '#ffffff',
  'on-background': '#0f172a',
  surface: '#ffffff',
  'on-surface': '#0f172a',
  'on-surface-variant': '#475569',
  'surface-container-lowest': '#ffffff',
  'surface-container-low': '#f7f8fa',
  'surface-container': '#f1f3f6',
  'surface-container-high': '#e7eaef',
  'surface-container-highest': '#d9e0ea',
  'inverse-surface': '#1e293b',
  'inverse-on-surface': '#f1f5f9',
  outline: '#64748b',
  'outline-variant': '#d6dde7',
  error: '#ba1a1a',
  'error-container': '#ffdad6',
  'on-error-container': '#93000a',
};

const dark = {
  // Jet black: true black page, neutral grey surfaces (no blue tint), blue only as the accent.
  primary: '#60a5fa',
  'on-primary': '#04122e',
  'primary-container': '#1e3a8a',
  'on-primary-container': '#dbeafe',
  'primary-fixed': '#eff6ff',
  'on-primary-fixed': '#1e40af',
  secondary: '#a3a3a3',
  'on-secondary': '#171717',
  'secondary-container': '#262626',
  'on-secondary-container': '#e5e5e5',
  tertiary: '#67d3e8',
  'on-tertiary': '#00363f',
  'tertiary-container': '#0d4a58',
  'on-tertiary-container': '#c9f1fa',
  background: '#000000',
  'on-background': '#f5f5f5',
  surface: '#000000',
  'on-surface': '#f5f5f5',
  'on-surface-variant': '#a3a3a3',
  'surface-container-lowest': '#0f0f0f',
  'surface-container-low': '#141414',
  'surface-container': '#1c1c1c',
  'surface-container-high': '#262626',
  'surface-container-highest': '#303030',
  'inverse-surface': '#f5f5f5',
  'inverse-on-surface': '#0a0a0a',
  outline: '#737373',
  'outline-variant': '#2a2a2a',
  error: '#ffb4ab',
  'error-container': '#93000a',
  'on-error-container': '#ffdad6',
};
/** "#00685f" -> "0 104 95" (the format Tailwind's <alpha-value> needs). */
function toChannels(hex) {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

/** CSS variable map for one palette, e.g. { '--color-primary': '0 104 95' }. */
function toVars(palette) {
  return Object.fromEntries(Object.entries(palette).map(([k, v]) => [`--color-${k}`, toChannels(v)]));
}

module.exports = { light, dark, toVars };
