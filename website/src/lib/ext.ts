// True when the site runs as a browser extension page (the DoItAll extension bundles this site).
export const IN_EXTENSION = /^(chrome|moz|edge)-extension:$/.test(location.protocol);
/** Address of a file packaged inside the extension, next to the page. */
export const extUrl = (path: string) => new URL(path, location.href).href;
