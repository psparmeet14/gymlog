/* The service worker's SHELL list must name every file the app loads, or the app breaks offline. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { ROOT, shellList, version, stampedSw } from '../../tools/shell.mjs';

const read = f => readFileSync(join(ROOT, f), 'utf8');
const resolveFrom = (from, ref) =>
  relative(ROOT, normalize(join(ROOT, dirname(from), ref)))
    .split('\\')
    .join('/');

/** Every file reachable from index.html and the pages it fetches: their scripts, styles, icons and manifest, the manifest's icons, and each module's static and dynamic imports. */
function loadedFiles() {
  const found = new Set(['index.html']),
    queue = [];
  const addPage = page => {
    found.add(page);
    for (const [, ref] of read(page).matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)="([^"]+)"/g)) {
      if (/^[a-z]+:|^\/\//i.test(ref)) continue; // other sites (none today)
      const f = resolveFrom(page, ref);
      found.add(f);
      if (f.endsWith('.js')) queue.push(f);
      if (f.endsWith('.webmanifest'))
        for (const icon of JSON.parse(read(f)).icons || []) found.add(resolveFrom(f, icon.src));
    }
  };
  addPage('index.html');
  while (queue.length) {
    const file = queue.shift();
    const code = read(file).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''); // JSDoc `import('…')` types aren't loads
    for (const [, page] of code.matchAll(/\bfetch\('([^']+\.html)'\)/g)) addPage(page); // relative to the app's page, not the module
    // import … from '…', import '…', export … from '…' and import('…')
    for (const [, a, b] of code.matchAll(
      /\b(?:import|export)\s+(?:[^'";]*?\bfrom\s*)?'([^']+)'|\bimport\s*\(\s*'([^']+)'/g,
    )) {
      const f = resolveFrom(file, a || b);
      if (!found.has(f)) {
        found.add(f);
        queue.push(f);
      }
    }
  }
  return found;
}

test('every file the app loads is in the cache list', () => {
  const shell = new Set(shellList()),
    missing = [...loadedFiles()].filter(f => !shell.has(f));
  assert.deepEqual(missing, [], `add to SHELL in sw.js: ${missing.join(', ')}`);
});

test('the start page is cached under ./ as well', () => assert.ok(shellList().includes('./')));

test('every file in the cache list exists, with no repeats', () => {
  const list = shellList().filter(f => f !== './');
  for (const f of list) assert.ok(existsSync(join(ROOT, f)), `${f} is in SHELL but doesn't exist`);
  assert.equal(new Set(list).size, list.length);
});

test('the module graph is found (guards the check above against a broken parser)', () => {
  const files = loadedFiles();
  for (const f of [
    'src/main.js',
    'src/ui/app.js',
    'src/core/progression.js',
    'manifest.webmanifest',
    'icon-512.png',
    'learn.html',
  ])
    assert.ok(files.has(f), f);
});

test('the version is a hash of the shipped files, filled into sw.js', () => {
  assert.match(version(), /^[0-9a-f]{12}$/);
  assert.match(stampedSw(), new RegExp(`const VERSION = '${version()}';`));
  assert.match(read('sw.js'), /const VERSION = 'dev';/); // the source keeps the placeholder
});
