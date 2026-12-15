# DoItAll browser extension

Manifest V3 extension for Chrome, Edge and other Chromium browsers. It bundles the website's tools, so every tool runs inside the browser and works offline (PDF, scan, photo, document, video and audio tools).

## What you get

The popup has two tabs.

- **This page**: tools that work on the tab you are looking at.
  - **Images**: every picture on the page (img, srcset, backgrounds, posters, icons), filter by size, select, download all into `Downloads/DoItAll/<site>`, or as one ZIP.
  - **Screenshot**: visible area (save or copy) or the full page, stitched.
  - **Page text**: copy or save as .txt, selection only, word count.
  - **Links**: filter, copy, export CSV.
  - **Colors**: the page's palette and an eyedropper.
  - **Save as PDF** and **Save page** (one .mhtml file that works offline).
- **Tools**: 67 tools by category tabs, or search. A tool opens in the workbench.

The **workbench** (`Alt+Shift+D`, or the Workbench button) is the extension's own full page: category tabs, the tools of a tab as a grid, the open tool under the tabs. Finished files go straight to your Downloads folder. It has no website header, footer, My files library or links out.

Also: address-bar search (`doitall merge pdf`), a right-click menu on the toolbar icon, and a settings page. ffmpeg (video and audio tools) and tesseract (text recognition) are packaged in, because extension pages can't load scripts from the web.

## Left out on purpose

No video, audio or song downloading from video sites, no song or video search or streaming, no download server, and no "My files" library. The extension build sets `VITE_EXTENSION=1`, which removes that code from the package (it is not just hidden): the video downloader, song and video players, search, and the Files library never reach `dist`. The extension talks to no server of ours.

## Build and load

```
cd website && npm ci          # once
cd ../extension && npm run build
```

Then in Chrome or Edge: `chrome://extensions` → Developer mode → **Load unpacked** → pick `extension/dist`.

`npm run zip` builds and writes `doitall-extension-<version>.zip` for the Chrome Web Store.

The first build downloads the ffmpeg core (about 31 MB) into `extension/.cache/`.

## Layout

```
src/manifest.json     permissions, shortcut, omnibox keyword, CSP (wasm allowed, no remote scripts)
src/background.js     service worker: workbench, right-click menu, address bar, full-page screenshot
src/popup/            toolbar popup: page tools (page.js) and the tools list
src/options/          settings page (shortcuts, privacy)
scripts/build.mjs     builds dist/: tool list, website as app/, engines, icons
scripts/zip.mjs       store zip
```

The website source stays in `../website`. The extension build runs `vite build` there with the output sent to `extension/dist/app`. Code that differs inside an extension (`website/src/lib/ext.ts`) only switches on `chrome-extension:` pages.

## Known limits

- The first video or audio tool run still has to start the ffmpeg engine (a few seconds), then works offline.
