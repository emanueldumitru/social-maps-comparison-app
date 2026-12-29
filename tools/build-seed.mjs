// Fetches every set of figures once and writes server/seed.json.gz, so that a new
// installation has data before its first sync, and still has it if a source is down.
//
//   node tools/build-seed.mjs          fetch what is older than its time to live
//   node tools/build-seed.mjs --all    fetch everything again
//   node tools/build-seed.mjs --pack   only write the seed from what is stored
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { openStore } from '../server/db.mjs';
import { createSync } from '../server/sync.mjs';
import { packSeed } from '../server/seed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const places = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'places.json'), 'utf8'));
const geo = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'geo-index.json'), 'utf8'));
const ids = Object.fromEntries(Object.entries(geo).filter(([, g]) => g.wikidata).map(([c, g]) => [c, g.wikidata]));
const store = openStore(path.join(ROOT, 'var'));
const t0 = Date.now();
const sync = createSync(store, { places, ids, log: (m) => console.log('  ', m) });
if (!process.argv.includes('--pack')) { const r = await sync.refresh({ parallel: 5, force: process.argv.includes('--all') }); console.log(`${r.good} of ${r.asked} fetched in ${((Date.now() - t0) / 1000).toFixed(0)} s`); }
const seed = packSeed(store, sync);
const file = path.join(ROOT, 'server', 'seed.json.gz');
fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(seed), { level: 9 }));
console.log(`${path.relative(ROOT, file)} ${(fs.statSync(file).size / 1024).toFixed(0)} KB, ${Object.keys(seed.sets).length} sets, ${Object.keys(seed.docs).length} documents`);
store.close();
