// The live half, tried without the outside world: every source is a stand-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { create } from '../server/index.mjs';
import { openStore } from '../server/db.mjs';
import { documents } from '../server/sources.mjs';
import { latest, history } from '../server/figures.mjs';
import { METRICS } from '../shared/metrics.js';
import { places } from './help.mjs';

const down = async () => { throw new Error('the source is down'); };

/** A server of its own, with an empty store. `clock.t` moves its time. */
async function start(t, { figures = [], documents = {}, one = {}, clock = { t: Date.now() }, prepare } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terra-'));
  prepare?.(dir);
  const app = create({ dataDir: dir, log: () => {}, now: () => clock.t, fetchers: { figures, documents, one: { weather: down, brief: down, earth: down, ...one } } });
  const server = http.createServer(async (req, res) => { if (!(await app.handle(req, res, new URL(req.url, 'http://x').pathname.slice(1)))) res.writeHead(404).end(); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const base = `http://127.0.0.1:${server.address().port}/`;
  t.after(() => { server.closeAllConnections(); server.close(); app.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { app, dir, clock, get: (p, init) => fetch(base + p, init), json: async (p) => (await fetch(base + p)).json() };
}
const value = (w, id, code) => { const v = w.metrics[id].values[code]; return Array.isArray(v) ? v[0] : v; };

test('an empty store starts from the figures that travel with the code', async (t) => {
  const s = await start(t), w = await s.json('world'), countries = Object.keys(places).filter((c) => places[c].kind === 'country');
  for (const [id, m] of Object.entries(w.metrics)) assert.ok(countries.filter((c) => m.values[c] !== undefined).length >= 150, `${id} covers too few countries`);
  assert.ok(Math.abs(value(w, 'SP.POP.TOTL', 'ROU') / 19e6 - 1) < 0.05);
  assert.equal(countries.filter((c) => value(w, 'SP.POP.TOTL', c) === undefined && c !== 'ATA').filter((c) => !['HMD', 'ATF', 'IOT', 'SGS', 'UMI', 'BVT'].includes(c)).join(), '', 'everyone who has people has a population');
  assert.ok(Object.keys(w.leaders).length > 180); assert.ok(Object.keys(w.rates.usd).length > 140); assert.ok(Object.keys(w.pay).length >= 25); assert.ok(Object.keys(w.ages.share).length > 200);
});

test('a release brings newer figures along, and leaves newer ones in the store alone', async (t) => {
  const s = await start(t, { prepare: (dir) => {
    const store = openStore(dir);
    store.save('SP.POP.TOTL', [['ROU', 2001, 1]], 'long ago', 1000); store.setDoc('rates', { day: 'long ago', usd: {} }, 1000);
    store.save('NY.GDP.MKTP.CD', [['ROU', 2029, 7]], 'just now', Date.now() + 9e8); store.setDoc('leaders', { ROU: { state: { name: 'Somebody New' } } }, Date.now() + 9e8);
    store.close();
  } });
  const w = await s.json('world');
  assert.ok(value(w, 'SP.POP.TOTL', 'ROU') > 1e7); assert.ok(w.rates.usd.RON > 1);
  assert.equal(value(w, 'NY.GDP.MKTP.CD', 'ROU'), 7); assert.equal(w.leaders.ROU.state.name, 'Somebody New');
});

test('the IMF fills gaps and replaces old figures, for the same year as the others', () => {
  const rows = {
    'SP.POP.TOTL': [['ROU', 2025, 19e6], ['FRA', 2025, 68e6], ['YEM', 2017, 30e6], ['YEM', 2018, 31e6], ['CUB', 2020, 11e6], ['ITA', 2023, 59e6]],
    'imf:LP': [['TWN', 2024, 23.4e6], ['TWN', 2025, 23.3e6], ['TWN', 2027, 23.1e6], ['ROU', 2027, 18e6], ['YEM', 2018, 1], ['YEM', 2025, 41e6], ['YEM', 2026, 42e6], ['ITA', 2025, 58e6]]
  };
  const store = { latest: (id) => Object.values(Object.fromEntries(rows[id].map(([place, year, value]) => [place, { place, year, value }]))), series: (id, place) => rows[id].filter((r) => r[0] === place).map(([, year, value]) => ({ year, value })) };
  const people = METRICS.find((m) => m.id === 'SP.POP.TOTL');
  assert.deepEqual(latest(store, people, places), { ROU: [19e6, 2025], FRA: [68e6, 2025], TWN: [23.3e6, 2025, 1], YEM: [41e6, 2025, 1], CUB: [11e6, 2020], ITA: [59e6, 2023] });
  assert.deepEqual(history(store, people, ['YEM', 'TWN', 'ITA'], places), { YEM: [[2017, 30e6], [2018, 31e6], [2025, 41e6]], TWN: [[2024, 23.4e6], [2025, 23.3e6]], ITA: [[2023, 59e6]] }, 'and the line to it is drawn from the same figures');
});

test('wages come from one year, the last one that is complete', async (t) => {
  const year = new Date().getUTCFullYear(), codes = Object.keys(places).filter((c) => places[c].kind === 'country').slice(0, 30), real = globalThis.fetch;
  const line = (REF_AREA, MEASURE, UNIT_MEASURE, value) => ({ dimensions: { REF_AREA, MEASURE, UNIT_MEASURE }, period: [year - 9, year - 2, year - 1, year].map(String), value });
  const docs = [...codes, 'EU22OECD'].flatMap((c) => [line(c, 'GEBT', 'XDC', [1, 1000, 1100.4, 1200]), line(c, 'NIAT', 'XDC', [1, 700, 800.2, 'NA']), line(c, 'AV_R_EMPEE_SSC', 'PT_WG_EARN_G', [1, 10, 11, 12])]);
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async (url) => { assert.match(String(url), /^https:\/\/api\.db\.nomics\.world\//); return Response.json({ series: { num_found: docs.length, docs } }); };
  const out = await documents(new Set(Object.keys(places)), {}).wages.load();
  assert.equal(Object.keys(out).length, 30); assert.deepEqual(out[codes[0]], { year: year - 1, gross: 1100, net: 800, social: 11, from: 'OECD' });
  docs.length = 3; await assert.rejects(documents(new Set(Object.keys(places)), {}).wages.load(), /too few/);
});

test('a union is the sum of its members, and an average is weighted by people', async (t) => {
  const s = await start(t), w = await s.json('world'), all = places.EUU.members, sum = (id) => all.reduce((n, c) => n + (value(w, id, c) ?? 0), 0);
  assert.ok(Math.abs(value(w, 'SP.POP.TOTL', 'EUU') / sum('SP.POP.TOTL') - 1) < 1e-4);
  assert.ok(Math.abs(value(w, 'NY.GDP.PCAP.CD', 'EUU') / (sum('NY.GDP.MKTP.CD') / sum('SP.POP.TOTL')) - 1) < 1e-3);
  const life = all.reduce((n, c) => n + value(w, 'SP.DYN.LE00.IN', c) * value(w, 'SP.POP.TOTL', c), 0) / sum('SP.POP.TOTL');
  assert.ok(Math.abs(value(w, 'SP.DYN.LE00.IN', 'EUU') - life) < 0.01);
  assert.equal(w.metrics['SI.POV.GINI'].values.EUU, undefined, 'inequality can’t be averaged');
  const share = w.ages.share.EUU.reduce((a, b) => a + b, 0); assert.ok(Math.abs(share - 100) < 0.3);
});

test('it answers for places and figures it knows, and for nothing else', async (t) => {
  const s = await start(t);
  for (const bad of ['series', 'series?m=SP.POP.TOTL', 'series?m=nonsense&c=ROU', 'series?m=SP.POP.TOTL&c=ROU,USA,FRA', 'now?c=XXX', 'now?c=__proto__', 'brief?c=', 'series?m=__proto__&c=ROU']) assert.equal((await s.get(bad)).status, 400, bad);
  for (const none of ['nothing', '__proto__', 'constructor', 'world/', 'world%2F..']) assert.equal((await s.get(none)).status, 404, none);
  assert.equal((await s.get('world', { method: 'POST' })).status, 405);
  const line = await s.json('series?m=SP.POP.TOTL&c=rou,eur');
  assert.equal(line.ROU[0][0], 1960); assert.ok(line.ROU.length > 60); assert.ok(line.EUR.at(-1)[1] > 6e8);
});

test('a crowd that asks for the big answer costs one packing', async (t) => {
  const s = await start(t), before = process.memoryUsage().external;
  const all = await Promise.all(Array.from({ length: 60 }, () => s.get('world', { headers: { 'accept-encoding': 'br' } }).then((r) => r.arrayBuffer())));
  assert.equal(new Set(all.map((b) => b.byteLength)).size, 1); assert.ok(all[0].byteLength > 20000);
  assert.ok(process.memoryUsage().external - before < 60e6);
});

test('the big answer is packed, and not sent twice', async (t) => {
  const s = await start(t), first = await s.get('world', { headers: { 'accept-encoding': 'br' } });
  assert.equal(first.headers.get('content-encoding'), 'br');
  const again = await s.get('world', { headers: { 'accept-encoding': 'br', 'if-none-match': first.headers.get('etag') } });
  assert.equal(again.status, 304); assert.equal((await again.text()).length, 0);
});

test('a source that is down, or suddenly almost empty, costs nothing but freshness', async (t) => {
  const s = await start(t, { figures: [{ id: 'SP.POP.TOTL', ttl: 1, load: down }, { id: 'NY.GDP.MKTP.CD', ttl: 1, load: async () => ({ updated: 'x', rows: [['ROU', 2025, 1]] }) }], clock: { t: Date.now() + 864e5 } });
  const before = await s.json('world'), done = await s.app.sync.refresh({ force: true }), after = await s.json('world');
  assert.deepEqual(done, { asked: 2, good: 0 });
  assert.equal(value(after, 'SP.POP.TOTL', 'ROU'), value(before, 'SP.POP.TOTL', 'ROU')); assert.equal(value(after, 'NY.GDP.MKTP.CD', 'ROU'), value(before, 'NY.GDP.MKTP.CD', 'ROU'));
  assert.equal((await s.json('status')).sources.find((x) => x.id === 'worldbank').failing, 2);
  assert.deepEqual(await s.app.sync.refresh(), { asked: 0, good: 0 }, 'after a failure it waits');
});

test('new figures replace the old ones in one go', async (t) => {
  const rows = Object.keys(places).filter((c) => places[c].kind === 'country').flatMap((c) => Array.from({ length: 70 }, (_, i) => [c, 1960 + i, 1000 + i]));
  const s = await start(t, { figures: [{ id: 'SP.POP.TOTL', ttl: 1, load: async () => ({ updated: '2030-01-01', rows }) }], clock: { t: Date.now() + 864e5 } });
  await s.app.sync.refresh({ force: true });
  const w = await s.json('world'); assert.equal(value(w, 'SP.POP.TOTL', 'ROU'), 1069); assert.equal(w.metrics['SP.POP.TOTL'].updated, '2030-01-01'); assert.equal(w.metrics['SP.POP.TOTL'].year, 2029);
});

test('a crowd of visitors makes one request', async (t) => {
  let asked = 0;
  const s = await start(t, { one: { weather: async () => { asked++; await new Promise((r) => { setTimeout(r, 60); }); return { temp: 20 }; } } });
  const all = await Promise.all(Array.from({ length: 25 }, () => s.json('now?c=ROU')));
  assert.equal(asked, 1); assert.ok(all.every((x) => x.ROU.temp === 20));
});

test('an old answer is shown when the new one takes too long', async (t) => {
  let turn = 0;
  const s = await start(t, { one: { weather: () => (turn++ ? new Promise(() => {}) : Promise.resolve({ temp: 5 })) } });
  assert.equal((await s.json('now?c=ROU')).ROU.temp, 5);
  s.clock.t += 40 * 60e3;
  const from = Date.now(); assert.equal((await s.json('now?c=ROU')).ROU.temp, 5);
  assert.ok(Date.now() - from < 4000); assert.equal(turn, 2);
});

test('nobody can make it ask the outside world without end', async (t) => {
  let asked = 0;
  const s = await start(t, { one: { brief: async () => { asked++; return { text: 'x' }; } } });
  const codes = Object.keys(places);
  for (let i = 0; i < codes.length; i += 16) await Promise.all(codes.slice(i, i + 16).map((c) => s.json(`brief?c=${c}`)));
  assert.equal(asked, 90);
  s.clock.t += 11 * 60e3; await s.json(`brief?c=${codes.at(-1)}`); assert.equal(asked, 91, 'ten minutes later it may ask again');
});

test('and a whole day of visitors stays well inside what the free services allow', async (t) => {
  let asked = 0;
  const s = await start(t, { one: { weather: async () => { asked++; return { temp: 1 }; } } });
  const codes = Object.keys(places).slice(0, 100);
  for (let i = 0; i < 71; i++) { await Promise.all(codes.map((c) => s.app.sync.weather(c))); s.clock.t += 20 * 60e3; } // almost a day, everyone asking all the time
  assert.equal(asked, 2500, 'three calls each make 7,500 of the 10,000 that Open-Meteo gives away');
  s.clock.t += 60 * 60e3; await s.app.sync.weather(codes[0]); assert.equal(asked, 2501, 'the next day starts afresh');
});

test('a damaged file is put aside and the page still works', async (t) => {
  const s = await start(t, { prepare: (dir) => fs.writeFileSync(path.join(dir, 'terra-scale.db'), 'this is not a database, '.repeat(400)) });
  assert.ok(value(await s.json('world'), 'SP.POP.TOTL', 'ROU') > 1e7);
  assert.ok(fs.readdirSync(s.dir).some((f) => f.includes('.broken-')));
});

test('yesterday’s Earth: a picture with its day, or a plain no', async (t) => {
  assert.equal((await (await start(t)).get('earth.jpg')).status, 503);
  const s = await start(t, { one: { earth: async () => ({ body: Buffer.from([255, 216, 255]), day: '2026-12-01' }) } }), r = await s.get('earth.jpg');
  assert.equal(r.headers.get('content-type'), 'image/jpeg'); assert.equal(r.headers.get('x-day'), '2026-12-01'); assert.equal((await r.arrayBuffer()).byteLength, 3);
});

test('every source is credited, with a licence and a link', async (t) => {
  const { sources } = await (await start(t)).json('status');
  assert.equal(sources.length, 10); for (const s of sources) { assert.match(s.link, /^https:\/\//); assert.ok(s.licence && s.by && s.what && s.every, s.id); }
});
