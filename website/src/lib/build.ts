// Compile-time switch. The extension build sets VITE_EXTENSION=1, which removes everything that downloads from
// video sites, streams songs and videos, or keeps a "My files" library, so that code is not even in the package.
export const EXT_BUILD = import.meta.env.VITE_EXTENSION === '1';
