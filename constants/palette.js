// Single source of truth for theme colors.
// Used by tailwind.config.js (as CSS variables) and by app code (constants/theme.tsx).
// CommonJS so the Tailwind config can require it.

const light = {
  // Azure Silk: deep cerulean accent on icy white, satin blue hero surfaces.
  primary: '#135c9b',
  'on-primary': '#ffffff',
  'primary-container': '#ddeefa',
  'on-primary-container': '#0e4f7e',
  'primary-fixed': '#eef7fd',
  'on-primary-fixed': '#0e4f7e',
  secondary: '#4f6b85',
  'on-secondary': '#ffffff',
  'secondary-container': '#e3edf6',
  'on-secondary-container': '#3d5670',
  tertiary: '#0b7f9c',
  'on-tertiary': '#ffffff',
  'tertiary-container': '#d6f1f7',
  'on-tertiary-container': '#08566a',
  background: '#eef4f9',
  'on-background': '#16212c',
  surface: '#eef4f9',
  'on-surface': '#16212c',
  'on-surface-variant': '#5a6b7d',
  'surface-container-lowest': '#ffffff',
  'surface-container-low': '#f5f9fc',
  'surface-container': '#e9f0f6',
  'surface-container-high': '#e1eaf2',
  'surface-container-highest': '#d8e3ed',
  'inverse-surface': '#1d2a36',
  'inverse-on-surface': '#eef4f9',
  outline: '#7b8a99',
  'outline-variant': '#d3dee8',
  error: '#ba1a1a',
  'error-container': '#ffdad6',
  'on-error-container': '#93000a',
};

const dark = {
  primary: '#62c0f2',
  'on-primary': '#03263d',
  'primary-container': '#123a56',
  'on-primary-container': '#cfeafb',
  'primary-fixed': '#eef7fd',
  'on-primary-fixed': '#0e4f7e',
  secondary: '#a9c3db',
  'on-secondary': '#1a3045',
  'secondary-container': '#24384b',
  'on-secondary-container': '#d3e4f3',
  tertiary: '#6fd3ea',
  'on-tertiary': '#00363f',
  'tertiary-container': '#0d4a58',
  'on-tertiary-container': '#c9f1fa',
  background: '#0b141d',
  'on-background': '#e6eef5',
  surface: '#0b141d',
  'on-surface': '#e6eef5',
  'on-surface-variant': '#9db0c2',
  'surface-container-lowest': '#132029',
  'surface-container-low': '#172631',
  'surface-container': '#1c2d3a',
  'surface-container-high': '#233645',
  'surface-container-highest': '#2b4051',
  'inverse-surface': '#e6eef5',
  'inverse-on-surface': '#16212c',
  outline: '#7f93a6',
  'outline-variant': '#2a3d4d',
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
