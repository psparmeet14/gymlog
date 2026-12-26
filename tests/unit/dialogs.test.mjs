/* Questions and messages are drawn by the app (src/ui/ask.js, src/ui/toast.js), never by the browser's own boxes. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, shippedFiles } from '../../tools/shell.mjs';

test('no native alert, confirm or prompt calls', () => {
  // A bare call or one on window. `e.prompt()` is the browser's install prompt, a different thing.
  const native = /(?<![\w.$])(?:(?:window|globalThis|self)\s*\.\s*)?(?:alert|confirm|prompt)\s*\(/g;
  assert.match('if (confirm("x"))', native);
  for (const f of shippedFiles().filter(f => f.endsWith('.js') || f.endsWith('.html')))
    assert.deepEqual(readFileSync(join(ROOT, f), 'utf8').match(native), null, f);
});
