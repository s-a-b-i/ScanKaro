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
  background: '#f3f6fa',
  'on-background': '#0f172a',
  surface: '#f3f6fa',
  'on-surface': '#0f172a',
  'on-surface-variant': '#475569',
  'surface-container-lowest': '#ffffff',
  'surface-container-low': '#f7f9fc',
  'surface-container': '#edf1f6',
  'surface-container-high': '#e4e9f0',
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
  primary: '#7aa7ff',
  'on-primary': '#04245e',
  'primary-container': '#173d82',
  'on-primary-container': '#dce7fd',
  'primary-fixed': '#eef4ff',
  'on-primary-fixed': '#0b3a8f',
  secondary: '#a8b4c7',
  'on-secondary': '#1e293b',
  'secondary-container': '#263244',
  'on-secondary-container': '#dbe3ee',
  tertiary: '#67d3e8',
  'on-tertiary': '#00363f',
  'tertiary-container': '#0d4a58',
  'on-tertiary-container': '#c9f1fa',
  background: '#0a1020',
  'on-background': '#e8eef7',
  surface: '#0a1020',
  'on-surface': '#e8eef7',
  'on-surface-variant': '#a9b6c9',
  'surface-container-lowest': '#111a2c',
  'surface-container-low': '#152035',
  'surface-container': '#1a263d',
  'surface-container-high': '#213049',
  'surface-container-highest': '#293a57',
  'inverse-surface': '#e8eef7',
  'inverse-on-surface': '#0f172a',
  outline: '#7d8ba1',
  'outline-variant': '#2a3850',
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
