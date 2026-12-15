// Builds the unpacked extension into extension/dist: the website (as the full page), the popup, the service
// worker, the options page, icons, and the engines the tools need offline (ffmpeg for video and audio, tesseract for OCR).
//
//   cd extension && npm run build      then in Chrome: chrome://extensions > Developer mode > Load unpacked > extension/dist
//
// VITE_EXTENSION=1 removes the site-only code (video downloader, song and video search, players, My files) from the bundle.
// The website must have its dependencies installed (cd ../website && npm ci). Nothing here needs its own npm install.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = resolve(ROOT, '..', 'website');
const DIST = join(ROOT, 'dist');
const CACHE = join(ROOT, '.cache');
const FFMPEG_CORE = '0.12.10';
const req = createRequire(join(WEB, 'package.json'));
const step = (m) => console.log(`\n> ${m}`);

if (!existsSync(join(WEB, 'node_modules'))) throw new Error('Install the website first: cd website && npm ci');
rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

// 1. The tool list for the popup, address bar and right-click menu, taken from the website's own data.ts.
step('Tool list');
const esbuild = req('esbuild');
const bundled = await esbuild.build({ entryPoints: [join(WEB, 'src', 'data.ts')], bundle: true, format: 'esm', write: false, logLevel: 'silent', define: { 'import.meta.env.VITE_EXTENSION': '"1"' } });
const mod = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const tools = mod.TOOLS.map(({ key, label, desc, icon, section, isNew }) => ({ key, label, desc, icon, section, ...(isNew ? { isNew: true } : {}) }));
writeFileSync(join(DIST, 'tools.json'), JSON.stringify(tools));
console.log(`  ${tools.length} tools`);

// 2. The website, built to run from the extension's own files.
step('Website');
const vite = spawnSync('npx', ['vite', 'build', '--outDir', join(DIST, 'app'), '--emptyOutDir'], {
  cwd: WEB,
  env: { ...process.env, VITE_EXTENSION: '1' },
  stdio: 'inherit',
  shell: true,
});
if (vite.status !== 0) throw new Error('The website build failed.');

// Extension pages may not run inline scripts: move the one in index.html (theme flash guard) to a file.
const indexPath = join(DIST, 'app', 'index.html');
let html = readFileSync(indexPath, 'utf8');
let n = 0;
html = html.replace(/<script>([\s\S]*?)<\/script>/g, (_, code) => {
  const name = `inline-${++n}.js`;
  // The site's guard would pick a dark theme from the system; the extension is light only.
  writeFileSync(join(DIST, 'app', name), "document.documentElement.dataset.theme = 'light';\n");
  return `<script src="./${name}"></script>`;
});
writeFileSync(indexPath, html);
rmSync(join(DIST, 'app', 'manifest.webmanifest'), { force: true });
html = readFileSync(indexPath, 'utf8').replace(/<link rel="manifest"[^>]*>\s*/, '');
writeFileSync(indexPath, html);

// 3. Engines packaged so video, audio and OCR tools work without loading code from the web.
step('Video and audio engine (ffmpeg)');
mkdirSync(join(CACHE, 'ffmpeg'), { recursive: true });
mkdirSync(join(DIST, 'app', 'ffmpeg'), { recursive: true });
for (const f of ['ffmpeg-core.js', 'ffmpeg-core.wasm']) {
  const cached = join(CACHE, 'ffmpeg', f);
  if (!existsSync(cached)) {
    console.log(`  downloading ${f}`);
    const res = await fetch(`https://unpkg.com/@ffmpeg/core@${FFMPEG_CORE}/dist/esm/${f}`);
    if (!res.ok) throw new Error(`Could not download ${f} (${res.status}). Connect to the internet for the first build.`);
    writeFileSync(cached, Buffer.from(await res.arrayBuffer()));
  }
  cpSync(cached, join(DIST, 'app', 'ffmpeg', f));
}

step('Text reader engine (tesseract)');
const ocrDir = join(DIST, 'app', 'ocr');
mkdirSync(ocrDir, { recursive: true });
cpSync(join(WEB, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js'), join(ocrDir, 'worker.min.js'));
const coreDir = join(WEB, 'node_modules', 'tesseract.js-core');
for (const f of readdirSync(coreDir)) if (/^tesseract-core.*\.(js|wasm)$/.test(f) && !f.endsWith('.wasm.js')) cpSync(join(coreDir, f), join(ocrDir, f));

// 4. The extension's own files.
step('Extension files');
for (const f of ['manifest.json', 'background.js', 'popup', 'options']) cpSync(join(ROOT, 'src', f), join(DIST, f), { recursive: true });

// Icons: box-filter downscale of the app icon, so small sizes stay sharp.
const { PNG } = req('pngjs');
const src = PNG.sync.read(readFileSync(join(WEB, 'public', 'icon.png')));
mkdirSync(join(DIST, 'icons'), { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const out = new PNG({ width: size, height: size });
  const k = src.width / size;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0, c = 0;
      for (let yy = Math.floor(y * k); yy < Math.floor((y + 1) * k); yy++)
        for (let xx = Math.floor(x * k); xx < Math.floor((x + 1) * k); xx++) {
          const i = (yy * src.width + xx) * 4;
          const w = src.data[i + 3];
          r += src.data[i] * w; g += src.data[i + 1] * w; b += src.data[i + 2] * w; a += w; c++;
        }
      const o = (y * size + x) * 4;
      out.data[o] = a ? r / a : 0; out.data[o + 1] = a ? g / a : 0; out.data[o + 2] = a ? b / a : 0; out.data[o + 3] = c ? a / c : 0;
    }
  writeFileSync(join(DIST, 'icons', `icon-${size}.png`), PNG.sync.write(out));
}

const size = (d) => readdirSync(d, { withFileTypes: true }).reduce((s, e) => s + (e.isDirectory() ? size(join(d, e.name)) : statSync(join(d, e.name)).size), 0);
console.log(`\nDone: ${DIST}  (${Math.round(size(DIST) / 1048576)} MB)\nLoad it: chrome://extensions > Developer mode > Load unpacked > pick the dist folder.`);
