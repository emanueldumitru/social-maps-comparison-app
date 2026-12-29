// Builds the page and puts it, with its live half, into the artifactory's checkout.
//
//   npm run release                        → ../emi-applications-artifactory
//   npm run release -- /path/to/artifactory
//
// The page's files go to applications/<ID>/. The server goes to the hidden folder
// .server/ next to them: the artifactory runs it but never serves names that start
// with a dot. Nothing is committed or deployed here.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ID = '4d711452-dbb5-45f5-8d64-da58aacdf363';
const SITE = `https://artifactory.saikobit.com/applications/${ID}/`;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), DIST = path.join(ROOT, 'dist');
const hub = path.resolve(process.argv[2] ?? path.join(ROOT, '..', 'emi-applications-artifactory')), apps = path.join(hub, 'applications');
if (!fs.existsSync(apps)) { console.error(`There is no applications folder in ${hub}.`); process.exit(1); }

execFileSync(process.execPath, [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'], { cwd: ROOT, stdio: 'inherit' });

// Links that other sites read have to be whole.
const page = path.join(DIST, 'index.html');
let html = fs.readFileSync(page, 'utf8');
const swap = (from, to) => { if (!html.includes(from)) throw new Error(`index.html has no ${from}`); html = html.replace(from, to); };
swap('<meta property="og:image" content="./share.jpg">', `<meta property="og:image" content="${SITE}share.jpg">\n  <meta property="og:image:width" content="1200">\n  <meta property="og:image:height" content="630">\n  <meta property="og:url" content="${SITE}">\n  <link rel="canonical" href="${SITE}">`);
fs.writeFileSync(page, html);

const to = path.join(apps, ID), next = path.join(apps, `.${ID}.next`);
fs.rmSync(next, { recursive: true, force: true });
fs.cpSync(DIST, next, { recursive: true, filter: (from) => path.basename(from) !== '.DS_Store' });

const server = path.join(next, '.server');
const copy = (from, name = from) => { fs.mkdirSync(path.dirname(path.join(server, name)), { recursive: true }); fs.copyFileSync(path.join(ROOT, from), path.join(server, name)); };
for (const file of fs.readdirSync(path.join(ROOT, 'server'))) if (file !== 'dev.mjs' && !file.startsWith('.')) copy(`server/${file}`);
for (const file of ['shared/metrics.js', 'data/places.json', 'data/geo-index.json']) copy(file);
fs.writeFileSync(path.join(server, 'package.json'), '{ "type": "module", "private": true }\n');

fs.writeFileSync(path.join(next, '.artifactory.json'), `${JSON.stringify({
  visibility: 'public',
  name: 'Terra Scale',
  cover: 'cover.webp',
  color: '#1f49bd',
  server: '.server/server/index.mjs',
  // Their addresses change with their contents, so browsers may keep them. (A new font gets a new name.)
  immutable: ['assets/', 'fonts/', 'geo/', 'flags.webp']
}, null, 2)}\n`);

fs.rmSync(to, { recursive: true, force: true });
fs.renameSync(next, to);

let files = 0, bytes = 0;
for (const f of fs.readdirSync(to, { recursive: true, withFileTypes: true })) if (f.isFile()) { files++; bytes += fs.statSync(path.join(f.parentPath, f.name)).size; }
console.log(`${files} files, ${(bytes / 1e6).toFixed(1)} MB in ${to}\n${SITE}`);
