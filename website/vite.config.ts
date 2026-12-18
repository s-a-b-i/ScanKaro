import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The download service (server/downloader.mjs) runs separately; in dev and preview its API is proxied so
// the site can call /api/dl on its own origin. In production, serve both behind one domain, or set
// VITE_DOWNLOADER_URL to the service's address when building.
const proxy = { '/api/dl': { target: process.env.DOWNLOADER_TARGET || 'http://localhost:8787', changeOrigin: true } };

// The Chrome extension build (VITE_EXTENSION=1) must contain readable code: the Chrome Web Store rejects packages with
// obfuscated code. So that build does not minify our own code, and it uses the readable versions of the libraries that
// ship a pre-minified bundle (exceljs, jszip, the PDF worker) instead of their *.min files.
const ext = process.env.VITE_EXTENSION === '1';

// base: './' lets the built site work from any folder or sub-path.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
  build: ext ? { minify: false } : undefined,
  resolve: ext
    ? {
        alias: [
          { find: /^@imgly\/background-removal$/, replacement: new URL('./src/lib/imgly-stub.ts', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1') },
          { find: /^exceljs$/, replacement: 'exceljs/dist/exceljs.js' },
          { find: /^jszip(\/dist\/jszip\.min\.js)?$/, replacement: 'jszip/dist/jszip.js' },
          { find: /^pdfjs-dist\/build\/pdf\.worker\.min\.mjs/, replacement: 'pdfjs-dist/build/pdf.worker.mjs' },
        ],
      }
    : undefined,
});
