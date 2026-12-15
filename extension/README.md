# DoItAll browser extension

Manifest V3 extension for Chrome, Edge and other Chromium browsers. It bundles the whole website, so every tool runs inside the browser and works offline (PDF, scan, photo, document, video and audio tools). Search, streaming and saving from video sites use the DoItAll download service.

## What you get

The popup has three tabs.

- **This page**: tools that work on the tab you are looking at.
  - **Images**: every picture on the page (img, srcset, backgrounds, posters, icons), filter by size, select, download all into `Downloads/DoItAll/<site>`, or as one ZIP.
  - **Video & audio**: media found on the page with one-click save; supported sites (YouTube, Instagram, TikTok and more) open the built-in downloader.
  - **Screenshot**: visible area (save or copy) or the full page, stitched.
  - **Page text**: copy or save as .txt, selection only, word count.
  - **Links**: filter, copy, export CSV.
  - **Colors**: the page's palette and an eyedropper.
  - **Save as PDF** and **Save page** (one .mhtml file that works offline).
- **Tools**: all 73 tools by category tabs, or search. A tool opens in the workbench.
- **Find**: search songs and videos, or paste a link to save.

The **workbench** (`Alt+Shift+D`, or the Workbench button) is the extension's own full page: category tabs, the tools of a tab as a grid, the open tool under the tabs. It is bundled in the extension and has no website header, footer or links out.

Also: address-bar search (`doitall merge pdf`, `doitall songs tum hi ho`), a right-click menu (save a link or video, find songs for selected text), and a settings page for the download service address. ffmpeg (video and audio tools) and tesseract (text recognition) are packaged in, because extension pages can't load scripts from the web.

## Build and load

```
cd website && npm ci          # once
cd ../extension && npm run build
```

Then in Chrome or Edge: `chrome://extensions` → Developer mode → **Load unpacked** → pick `extension/dist`.

`npm run zip` builds and writes `doitall-extension-<version>.zip` for the Chrome Web Store.

The first build downloads the ffmpeg core (about 31 MB) into `extension/.cache/`. Set `VITE_DOWNLOADER_URL` to build against a different download service (default `https://scankaro.onrender.com`).

## Layout

```
src/manifest.json     permissions, shortcut, omnibox keyword, CSP (wasm allowed, no remote scripts)
src/background.js     service worker: workbench, right-click menu, address bar, full-page screenshot
src/popup/            toolbar popup: page tools (page.js), tools, find
src/options/          settings page
scripts/build.mjs     builds dist/: tool list, website as app/, engines, icons
scripts/zip.mjs       store zip
```

The website source stays in `../website`. The extension build runs `vite build` there with the output sent to `extension/dist/app`. Code that differs inside an extension (`website/src/lib/ext.ts`) only switches on `chrome-extension:` pages.

## Known limits

- The first video or audio tool run still has to start the ffmpeg engine (a few seconds), then works offline.
- Song and video search, streaming and downloads need the download service online. YouTube sometimes blocks the free Render server's IP; run the server on your own PC and set its address in Settings if that happens.
- Not yet published to a store; it loads unpacked.
