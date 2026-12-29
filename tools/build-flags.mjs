// Flags (flag-icons, MIT): all of them on one small sheet.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const places = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'places.json'), 'utf8'));
const from = path.join(ROOT, 'node_modules', 'flag-icons', 'flags', '4x3');
const W = 48, H = 36, COLS = 16;
const codes = Object.keys(places).filter((c) => places[c].iso2 || c === 'EUU');
const at = {}, tiles = [];
for (const [i, c] of codes.entries()) {
  const file = path.join(from, `${(places[c].iso2 ?? 'eu').toLowerCase()}.svg`);
  if (!fs.existsSync(file)) { console.log('no flag for', c); continue; }
  at[c] = i;
  tiles.push({ input: await sharp(file, { density: 96 }).resize(W, H, { fit: 'fill' }).png().toBuffer(), left: (i % COLS) * W, top: Math.floor(i / COLS) * H });
}
const rows = Math.ceil(codes.length / COLS);
await sharp({ create: { width: COLS * W, height: rows * H, channels: 3, background: '#fff' } }).composite(tiles).webp({ quality: 82, effort: 6 }).toFile(path.join(ROOT, 'public', 'flags.webp'));
fs.writeFileSync(path.join(ROOT, 'data', 'flags.json'), JSON.stringify({ cols: COLS, rows, at }));
console.log(`${tiles.length} flags, sheet ${(fs.statSync(path.join(ROOT, 'public', 'flags.webp')).size / 1024).toFixed(0)} KB`);
