import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const LIMIT_BYTES = 153600;
const distDir = fileURLToPath(new URL('../dist', import.meta.url));
const latinFonts = ['plus-jakarta-sans-latin-wght-normal.woff2', 'baloo-2-latin-800-normal.woff2'];

function filesUnder(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

let total = 0;
console.log('file\traw bytes\tgzipped bytes');

for (const path of filesUnder(distDir).sort()) {
  if (!path.endsWith('.js') && !path.endsWith('.css')) {
    continue;
  }
  const raw = readFileSync(path);
  const gzipped = gzipSync(raw);
  total += gzipped.length;
  console.log(`${relative(distDir, path)}\t${raw.length}\t${gzipped.length}`);
}

for (const font of latinFonts) {
  const bytes = statSync(fileURLToPath(new URL(`../../../packages/shared/assets/fonts/${font}`, import.meta.url))).size;
  total += bytes;
  console.log(`${font} (raw)\t${bytes}\t${bytes}`);
}
console.log(`Total\t${total} bytes`);

if (total > LIMIT_BYTES) {
  console.error(`Over budget: ${total} bytes is more than ${LIMIT_BYTES} bytes.`);
  process.exit(1);
}
