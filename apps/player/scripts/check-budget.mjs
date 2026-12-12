import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const LIMIT_BYTES = 153600;
const distDir = fileURLToPath(new URL('../dist', import.meta.url));
const latinFont = fileURLToPath(
  new URL('../../../packages/shared/assets/fonts/plus-jakarta-sans-latin-wght-normal.woff2', import.meta.url),
);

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

const fontBytes = statSync(latinFont).size;
total += fontBytes;
console.log(`plus-jakarta-sans-latin-wght-normal.woff2 (raw)\t${fontBytes}\t${fontBytes}`);
console.log(`Total\t${total} bytes`);

if (total > LIMIT_BYTES) {
  console.error(`Over budget: ${total} bytes is more than ${LIMIT_BYTES} bytes.`);
  process.exit(1);
}
