// The files the app ships, and the version that changes whenever one of them does. Development only (Node).
// The list lives in sw.js (SHELL), so the service worker and the deploy can't disagree about it.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PLACEHOLDER = "const VERSION = 'dev';";

/** The SHELL list from sw.js: every file the app loads, as paths relative to the site root ('./' is the start page). */
export function shellList(root = ROOT) {
  const src = readFileSync(join(root, 'sw.js'), 'utf8');
  const m = src.match(/const SHELL = \[([\s\S]*?)\];/);
  if (!m) throw new Error('sw.js has no SHELL list');
  return [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
}

/** The files to publish: the SHELL list without './', plus sw.js itself. */
export const shippedFiles = (root = ROOT) => [...shellList(root).filter(f => f !== './'), 'sw.js'];

/** A short hash of every shipped file's path and contents. */
export function version(root = ROOT) {
  const h = createHash('sha256');
  for (const f of shippedFiles(root).sort())
    h.update(f + '\0')
      .update(readFileSync(join(root, f)))
      .update('\0');
  return h.digest('hex').slice(0, 12);
}

/** sw.js with its version filled in. */
export function stampedSw(root = ROOT, v = version(root)) {
  const src = readFileSync(join(root, 'sw.js'), 'utf8');
  if (!src.includes(PLACEHOLDER)) throw new Error(`sw.js must contain ${PLACEHOLDER}`);
  return src.replace(PLACEHOLDER, `const VERSION = '${v}';`);
}
