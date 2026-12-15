# DoItAll (ScanKaro)

One project, four products. Each lives in its own folder with its own dependencies.

| Folder | Product | Run it |
|---|---|---|
| [`app/`](app) | Android app (Expo / React Native) | `cd app && npm install && npx expo start` |
| [`website/`](website) | Website on Vercel, plus the download / search / streaming server in `website/server` | `cd website && npm ci && npm run dev` (and `npm run server` for the download service) |
| `C:\Extensions\doitall` | Chrome and Edge extension (Manifest V3). Lives outside this repo, with the other extensions; it builds from this repo's `website/` code | `cd C:\Extensions\doitall && npm run build`, then load its `dist` unpacked |
| [`backend/`](backend) | NestJS backend | see `backend/` |

Release notes for the Android build (signing, JDK, versionCode) are in [`app/PROJECT_ARCHITECTURE.md`](app/PROJECT_ARCHITECTURE.md) and `app/CLAUDE.md`.

`docker-compose.yml` and `push.ps1` at the top level belong to the whole repo.
