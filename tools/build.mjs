// Copies the shipped files into a folder for GitHub Pages, stamps the service worker's version and writes the calendar files
// (src/core/calendar.js). No bundling: files are copied as they are.
// Usage: node tools/build.mjs [out-dir]   (default: _site)
import { mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { iso, weekStart } from '../src/core/dates.js';
import { allCalendarFiles } from '../src/core/calendar.js';
import { ROOT, shippedFiles, stampedSw, version } from './shell.mjs';

const out = resolve(process.argv[2] || join(ROOT, '_site'));
rmSync(out, { recursive: true, force: true });
for (const f of shippedFiles()) {
  mkdirSync(dirname(join(out, f)), { recursive: true });
  if (f === 'sw.js') writeFileSync(join(out, f), stampedSw());
  else copyFileSync(join(ROOT, f), join(out, f));
}
const calendar = allCalendarFiles(weekStart(iso(new Date())), Date.now());
mkdirSync(join(out, 'calendar'));
for (const f of calendar) writeFileSync(join(out, f.path), f.text);
console.log(
  `Built version ${version()} into ${out} (${shippedFiles().length} files and ${calendar.length} calendar files)`,
);
