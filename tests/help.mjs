// What several tests need: the places, and their outlines read from disk.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unpack } from '../src/unpack.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', file), 'utf8'));
export const places = json('places.json'), index = json('geo-index.json'), flags = json('flags.json');

const kept = new Map();
/** The mesh of a place: { xy in km, tri, kind }. */
export function opened(code) {
  if (!kept.has(code)) kept.set(code, unpack(new Response(fs.readFileSync(path.join(ROOT, 'public/geo/p', `${code}.bin`)))).then((d) => ({ ...d, xy: Float64Array.from(d.xy, (v) => v * d.header.unit) })));
  return kept.get(code);
}
