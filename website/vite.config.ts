import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The download service (server/downloader.mjs) runs separately; in dev and preview its API is proxied so
// the site can call /api/dl on its own origin. In production, serve both behind one domain, or set
// VITE_DOWNLOADER_URL to the service's address when building.
const proxy = { '/api/dl': { target: process.env.DOWNLOADER_TARGET || 'http://localhost:8787', changeOrigin: true } };

// base: './' lets the built site work from any folder or sub-path.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
});
