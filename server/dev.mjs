// Runs Terra Scale by itself, without the artifactory: the built page from dist/ and
// the live figures under /api/.
//
//   npm run build && npm start
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Loaded after this check, because older versions stop at the first import with an unhelpful message.
if (Number(process.versions.node.split('.')[0]) < 24) { console.error(`Terra Scale needs Node 24 or newer for its built-in SQLite. This is ${process.version}. With nvm: nvm install 24`); process.exit(1); }
const { create } = await import('./index.mjs');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), DIST = path.join(ROOT, 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.bin': 'application/octet-stream' };
const port = Number(process.env.PORT ?? 4330), host = process.env.HOST ?? '127.0.0.1';
const app = create({ dataDir: process.env.DATA_DIR ?? path.join(ROOT, 'var') });

const server = http.createServer(async (req, res) => {
  let name;
  try { name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { res.writeHead(400).end(); return; }
  if (name.startsWith('/api/') && await app.handle(req, res, name.slice(5))) return;
  const file = path.join(DIST, name.endsWith('/') ? `${name}index.html` : name);
  if (!file.startsWith(DIST + path.sep)) { res.writeHead(404).end(); return; }
  fs.readFile(file, (error, body) => {
    if (error) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(body);
  });
});
server.listen(port, host, () => console.log(`Terra Scale: http://${host}:${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => { app.close(); process.exit(0); }));
