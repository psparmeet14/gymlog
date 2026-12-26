// Minimal static server for the browser tests and for trying the app (npm run serve). Serves the repository root; no dependencies.
// sw.js is served with its version filled in from the files' contents, as the deploy does, so a changed file shows "Update ready".
// The update tests pretend a new version was deployed with a cookie, which keeps it to their own browser context.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { iso, weekStart } from '../src/core/dates.js';
import { allCalendarFiles } from '../src/core/calendar.js';
import { stampedSw } from '../tools/shell.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = Number(process.env.PORT) || 4173;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8',
};
// The build writes these files; here they are made on the way out.
const CALENDAR = new Map(
  allCalendarFiles(weekStart(iso(new Date())), Date.now()).map(f => [join(ROOT, f.path), f.text]),
);

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = normalize(join(ROOT, path.endsWith('/') ? path + 'index.html' : path));
  if (!file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) {
    res.writeHead(403).end();
    return;
  }
  if (CALENDAR.has(file)) {
    res.writeHead(200, { 'Content-Type': 'text/calendar' }).end(CALENDAR.get(file)); // as GitHub Pages serves them
    return;
  }
  try {
    const shipped = /(?:^|;\s*)test-sw-version=([\w-]+)/.exec(req.headers.cookie || '');
    const body =
      file === join(ROOT, 'sw.js') ? stampedSw(ROOT, shipped ? shipped[1] : undefined) : await readFile(file);
    res
      .writeHead(200, {
        'Content-Type': TYPES[extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      })
      .end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Serving ${ROOT} on http://localhost:${PORT}`));
