# DoItAll repository layout

This repo holds several products. Work inside the folder of the one you are changing.

| Folder | What it is |
|---|---|
| `app/` | The Android app (Expo / React Native). Its own `package.json`, `android/`, routes in `app/app/`. Read `app/CLAUDE.md` first. |
| `website/` | The website (Vite + React, deployed on Vercel). The download, search and streaming API is `website/server/`. |
| `C:\Extensions\doitall` | The Chrome / Edge extension (outside this repo). It bundles tools from `website/` (code that differs in the extension is behind `lib/build.ts` `EXT_BUILD`). |
| `backend/` | The NestJS backend. |

Run commands from inside the product's folder (for example `cd app && npx expo start`).

@app/AGENTS.md
