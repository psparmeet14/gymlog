// Copies the shipped files into a folder for GitHub Pages and stamps the service worker's version. No bundling: files are copied as they are.
// Usage: node tools/build.mjs [out-dir]   (default: _site)
import { mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { ROOT, shippedFiles, stampedSw, version } from './shell.mjs';

const out = resolve(process.argv[2] || join(ROOT, '_site'));
rmSync(out, { recursive: true, force: true });
for (const f of shippedFiles()) {
  mkdirSync(dirname(join(out, f)), { recursive: true });
  if (f === 'sw.js') writeFileSync(join(out, f), stampedSw());
  else copyFileSync(join(ROOT, f), join(out, f));
}
console.log(`Built version ${version()} into ${out} (${shippedFiles().length} files)`);
