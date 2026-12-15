// Zips extension/dist for the Chrome Web Store (run after the build: npm run zip does both).
import { createWriteStream, existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(ROOT, 'dist');
if (!existsSync(dist)) throw new Error('Build first: npm run build');
const archiver = createRequire(join(ROOT, '..', 'website', 'package.json'))('archiver');
const version = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8')).version;
const out = join(ROOT, `doitall-extension-${version}.zip`);
const zip = archiver('zip', { zlib: { level: 9 } });
zip.pipe(createWriteStream(out));
zip.directory(dist, false);
await zip.finalize();
console.log('Wrote', out);
