# DoItAll website

The product site for the DoItAll app, Version 1.0.0. React + TypeScript, built with Vite.
It lives in the app's repo but is its own project with its own `node_modules`; Metro and the app's
TypeScript check ignore this folder.

```bash
cd website
npm install
npm run dev      # local preview at http://localhost:5173
npm run build    # static site in website/dist
```


## Updating for a new release

- Text, tool list, release notes, FAQ, store and privacy links: `src/data.ts`.
  The tool list mirrors the app's All tools screen (`app/pdf-tools.tsx`).
- Screenshots: `public/shots/` (copied from `assets/welcome/` and `assets/intro/`).

## Production

One Node process (`server/server.mjs`, no packages) serves the built site and the download API at `/api/dl`.
The API runs **yt-dlp** and **ffmpeg** so visitors can paste a YouTube, Instagram, TikTok, Facebook, X or Vimeo
link and the video goes straight to their Downloads folder. Visitors install nothing.

**With Docker (recommended; yt-dlp and ffmpeg included):**

```bash
docker build -t doitall .
docker run -d -p 8787:8787 --restart unless-stopped doitall
```

Put it behind HTTPS (a reverse proxy such as Caddy or Nginx, or your host's load balancer). Any host that runs
containers works: a VPS, Fly.io, Railway, Render, Google Cloud Run (allow long requests) and so on.

**Without Docker:**

```bash
npm ci && npm run build
YTDLP_AUTO_INSTALL=1 npm start   # needs ffmpeg on PATH; downloads the official yt-dlp binary once into server/bin
```

Settings (environment variables): `PORT` (8787), `MAX_JOBS` (3), `MAX_FILESIZE` (2G), `MAX_DURATION_SECONDS` (14400),
`HSTS=1` once served over HTTPS, `YTDLP` / `FFMPEG` to point at specific binaries, and `ALLOW_ORIGIN` if the
API is called from another domain (then build the site with `VITE_DOWNLOADER_URL=https://api.example`).

Download limits, on purpose: public posts only (no logins or cookies), no playlists, no DRM, and links to private
network addresses are refused. Self-installed yt-dlp updates itself daily; in Docker, rebuild the image now and then
to pick up new yt-dlp releases, because sites change often. YouTube sometimes asks data-centre servers to prove
they aren't bots; the tool then tells the visitor to try again later.

**Local development with downloads:** `pip install yt-dlp imageio-ffmpeg`, then run `npm start` (API on 8787) and
`npm run dev` (site on 5173, which forwards `/api/dl` to 8787).
