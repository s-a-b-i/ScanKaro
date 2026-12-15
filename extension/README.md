# DoItAll browser extension

Manifest V3 extension for Chrome, Edge and other Chromium browsers. It bundles the whole website, so every tool runs inside the browser and works offline (PDF, scan, photo, document, video and audio tools). Search, streaming and saving from video sites use the DoItAll download service.

## What you get

- **Popup**: search all tools, filter by category, recent tools, paste a link to save it, or type a song or video to search. Arrow keys and Enter work.
- **Full page**: the "Full page" button, `Alt+Shift+D`, or the right-click menu on the toolbar icon opens the whole site in a tab (it reuses an open tab).
- **Address bar**: type `doitall`, press Tab, then `merge pdf`, `songs tum hi ho`, `videos cricket`, or paste a video link.
- **Right-click menu**: save a link, video or page with the downloader; select text to find songs or videos for it.
- **Settings** (options page): point the site at another download service, shortcuts and privacy notes.
- **Offline engines packaged in**: ffmpeg (video and audio tools) and tesseract (text recognition). Extension pages can't run scripts from the web, so they ship inside the extension.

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
src/background.js     service worker: full page, right-click menu, address bar
src/popup/            toolbar popup
src/options/          settings page
scripts/build.mjs     builds dist/: tool list, website as app/, engines, icons
scripts/zip.mjs       store zip
```

The website source stays in `../website`. The extension build runs `vite build` there with the output sent to `extension/dist/app`. Code that differs inside an extension (`website/src/lib/ext.ts`) only switches on `chrome-extension:` pages.

## Known limits

- The first video or audio tool run still has to start the ffmpeg engine (a few seconds), then works offline.
- Song and video search, streaming and downloads need the download service online. YouTube sometimes blocks the free Render server's IP; run the server on your own PC and set its address in Settings if that happens.
- Not yet published to a store; it loads unpacked.
