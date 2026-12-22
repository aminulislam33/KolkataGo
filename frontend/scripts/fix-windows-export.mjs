/**
 * On Windows, Next.js writes `__next.a/b.txt` where the browser asks for `__next.a.b.txt`, so
 * pages could not be preloaded in Android builds made there. Does nothing on other systems.
 * Remove once https://github.com/vercel/next.js/issues/85374 is fixed.
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'out';

if (process.platform === 'win32') {
  const entries = fs.readdirSync(OUT, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const parts = file.split(path.sep);
    const start = parts.findIndex((part) => part.startsWith('__next.'));
    if (start === -1 || start === parts.length - 1) continue;
    fs.renameSync(file, path.join(...parts.slice(0, start), parts.slice(start).join('.')));
  }
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name.startsWith('__next.')) {
      fs.rmSync(path.join(entry.parentPath, entry.name), { recursive: true });
    }
  }
}
