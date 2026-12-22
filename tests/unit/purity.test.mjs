/* src/core must stay pure: no page, no storage, no clock, and nothing outside src/core. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../../src/core/', import.meta.url);
const files = readdirSync(dir).filter(f => f.endsWith('.js'));

test('src/core has modules', () => assert.ok(files.length >= 7));

// Loading every module makes the coverage check (npm run test:unit) count all of src/core, including a module no test imports.
test('every src/core module loads in Node', async () => {
  for (const f of files) await import(new URL(f, dir).href);
});

for (const f of files) {
  test(`src/core/${f} doesn't touch the page, storage or the clock`, () => {
    const code = readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''); // comments may mention them
    for (const word of [
      'document',
      'window',
      'navigator',
      'localStorage',
      'sessionStorage',
      'indexedDB',
      'Date.now',
      'new Date()',
      'performance',
      'fetch(',
    ]) {
      assert.ok(!code.includes(word), `${f} uses ${word}`);
    }
    for (const [, from] of code.matchAll(/\bfrom\s+'([^']+)'/g))
      assert.match(from, /^\.\/[a-z]+\.js$/, `${f} imports ${from}`);
  });
}
