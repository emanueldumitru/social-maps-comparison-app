// The places themselves: complete, drawn properly, and where they should be.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import names from '../data/names.js';
import { ROOT, places, index, flags, opened } from './help.mjs';
import { METRICS } from '../shared/metrics.js';
import { EARTH_KM, RAD, placement, unitVector } from '../src/stage/projection.js';

const codes = Object.keys(places), countries = codes.filter((c) => places[c].kind === 'country');

test('every place has a name, a size, an outline, relief and search names', () => {
  assert.equal(countries.length, 233); assert.equal(codes.filter((c) => places[c].kind === 'ocean').length, 8);
  for (const c of codes) {
    const p = places[c]; assert.ok(p.name && p.area > 0 && p.wiki, c); assert.ok(index[c].relief?.layers, `${c} has no relief`); assert.equal(typeof names[c], 'string', `${c} can’t be searched`);
    for (const f of [`p/${c}.bin`, `h/${c}.webp`]) assert.ok(fs.statSync(path.join(ROOT, 'public/geo', f)).size > 60, f);
    if (p.kind === 'country') { assert.ok(flags.at[c] !== undefined, `${c} has no flag`); assert.ok(p.city?.tz && p.city.at.length === 2, `${c} has no clock`); new Intl.DateTimeFormat('en', { timeZone: p.city.tz }); }
    for (const m of p.members ?? []) assert.ok(places[m], `${c} lists ${m}`);
  }
});

test('neighbours agree about each other', () => {
  for (const c of countries) for (const n of places[c].borders ?? []) assert.ok(places[n]?.borders?.includes(c), `${c} borders ${n}, but not the other way round`);
});

/** The top of a mesh, as triangles in km. */
const faces = (d, each) => { for (let i = 0; i < d.tri.length; i += 3) { const [a, b, c] = [d.tri[i], d.tri[i + 1], d.tri[i + 2]]; if ((d.kind[a] & 3) && (d.kind[b] & 3) && (d.kind[c] & 3)) each(d.xy[a * 2], d.xy[a * 2 + 1], d.xy[b * 2], d.xy[b * 2 + 1], d.xy[c * 2], d.xy[c * 2 + 1]); } };

test('every piece is filled once: no holes where land is, nothing drawn twice', async () => {
  const off = [];
  for (const c of codes) {
    let sum = 0, under = 0; faces(await opened(c), (ax, ay, bx, by, cx, cy) => { const s = ((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2; if (s < 0) under -= s; sum += s; });
    if (under > sum * 1e-4) off.push(`${c} has faces upside down`);
    const r = sum / index[c].area; if (Math.abs(r - 1) > (index[c].area < 5000 ? 0.04 : 0.015)) off.push(`${c}: ${(r * 100).toFixed(1)}% of its outline`);
  }
  assert.deepEqual(off, []);
});

test('drawn and official areas agree, but for the places the page names', () => {
  const known = new Set('MDV SXM MAF TCA MNP PYF ARE NFK LBR PHL YEM ATA TUV SUR NLD SAU KIR COK FSM MHL ARCO MEDS UMI IOT TKL PCN CXR CCK BVT HMD ATF SGS'.split(' ')), off = [];
  for (const c of codes) { const r = index[c].area / places[c].area; if (Math.abs(r - 1) > 0.1 && !known.has(c)) off.push(`${c}: ${((r - 1) * 100).toFixed(0)}%`); }
  assert.deepEqual(off, []);
});

test('official languages are the official ones, by one name each', () => {
  const speaks = (c) => places[c].languages;
  assert.deepEqual(speaks('MDA'), ['Romanian'], 'as the law says since 2023'); assert.deepEqual(speaks('ROU'), ['Romanian']);
  assert.deepEqual(speaks('AUT'), ['German']); assert.ok(speaks('CHE').includes('German')); assert.deepEqual(speaks('IND'), ['Hindi', 'English']); assert.deepEqual(speaks('NAM'), ['English']);
  for (const [c, p] of Object.entries(places)) if (p.languages) assert.equal(new Set(p.languages).size, p.languages.length, c);
  for (const [c, p] of Object.entries(places)) if (p.native) assert.equal(new Set(p.native.map((n) => n.name)).size, p.native.length, c);
});

test('the first currency is the one people pay with', () => {
  for (const [c, code] of Object.entries({ PSE: 'ILS', ZWE: 'ZWG', COK: 'NZD', BGR: 'EUR', HRV: 'EUR', CUW: 'XCG', ROU: 'RON' })) assert.equal(places[c].currencies[0].code, code, c);
});

test('no far islet stretches the frame of a country', async () => {
  const off = [];
  for (const c of countries) {
    const [x0, y0, x1, y1] = index[c].box, d = await opened(c), size = (d) => Math.max(d[2] - d[0], d[3] - d[1]), core = [Infinity, Infinity, -Infinity, -Infinity];
    // The part of the box that holds the country's area, by its faces.
    const all = []; faces(d, (ax, ay, bx, by, cx, cy) => all.push([(ax + bx + cx) / 3, (ay + by + cy) / 3, ((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2]));
    for (const k of [0, 1]) { const list = [...all].sort((p, q) => p[k] - q[k]), total = list.reduce((s, f) => s + f[2], 0); let sum = 0; for (const f of list) { if (sum <= total * 0.01) core[k] = f[k]; sum += f[2]; if (sum >= total * 0.99) { core[k + 2] = f[k]; break; } } }
    if (size([x0, y0, x1, y1]) > size(core) * 2.6) off.push(`${c}: ${size([x0, y0, x1, y1]).toFixed(0)} km for land that spans ${size(core).toFixed(0)}`);
  }
  assert.deepEqual(off, []);
});

/** Kilometres between a point and a place; 0 inside. */
async function away(code, lon, lat) {
  const d = await opened(code), m = placement(...index[code].centre.map((v) => v * RAD)), g = unitVector(lon * RAD, lat * RAD);
  const u = [0, 3, 6].map((i) => m[i] * g[0] + m[i + 1] * g[1] + m[i + 2] * g[2]), k = Math.sqrt(2 / Math.max(1e-6, 1 + u[2])) * EARTH_KM, x = u[0] * k, y = u[1] * k;
  let inside = false, near = Infinity;
  faces(d, (ax, ay, bx, by, cx, cy) => { const s = (px, py, qx, qy) => (qx - px) * (y - py) - (x - px) * (qy - py); if (s(ax, ay, bx, by) >= 0 && s(bx, by, cx, cy) >= 0 && s(cx, cy, ax, ay) >= 0) inside = true; });
  if (inside) return 0;
  for (let i = 0; i < d.xy.length; i += 2) near = Math.min(near, Math.hypot(d.xy[i] - x, d.xy[i + 1] - y));
  return near;
}

test('capitals and summits lie in their countries', async () => {
  const off = [];
  for (const c of countries) {
    const far = await away(c, ...places[c].city.at); if (far > 12) off.push(`${places[c].city.name} is ${far.toFixed(0)} km from ${places[c].name}`);
    // The highest atolls of the Marshall Islands and Tuvalu are too small for the map.
    const top = places[c].high; if (top?.length === 4 && !['MHL', 'TUV'].includes(c)) { const f = await away(c, top[2], top[3]); if (f > 15) off.push(`${top[0]} is ${f.toFixed(0)} km from ${places[c].name}`); }
  }
  assert.deepEqual(off, []);
});

test('every figure can be named in a sentence and written with a unit', () => {
  assert.equal(new Set(METRICS.map((m) => m.key)).size, METRICS.length);
  for (const m of METRICS) assert.ok(m.name && m.said && m.unit && m.group, m.id);
});
