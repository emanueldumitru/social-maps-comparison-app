// The live half of Terra Scale: a few JSON answers from one SQLite file. It is a
// plain function on Node's own request and response, so any server can carry it.
//
//   const app = create({ dataDir });
//   if (!(await app.handle(req, res, 'world'))) …  // not one of ours
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { openStore } from './db.mjs';
import { createSync } from './sync.mjs';
import { plantSeed } from './seed.mjs';
import { world, history } from './figures.mjs';
import { SOURCES } from './credits.mjs';
import { METRICS, byId } from '../shared/metrics.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const brotli = promisify(zlib.brotliCompress), gzip = promisify(zlib.gzip);
const read = (file) => JSON.parse(fs.readFileSync(path.join(HERE, '..', 'data', file), 'utf8'));

export function create({ dataDir, log = (m) => console.log(`terra-scale: ${m}`), fetchers, now } = {}) {
  const places = read('places.json'), geo = read('geo-index.json');
  const ids = Object.fromEntries(Object.entries(geo).filter(([, g]) => g.wikidata).map(([c, g]) => [c, g.wikidata]));
  const store = openStore(dataDir);
  const planted = plantSeed(store, path.join(HERE, 'seed.json.gz'));
  if (planted) log(`filled an empty store with ${planted} sets of figures`);
  const sync = createSync(store, { places, ids, log, fetchers, now });

  let ready = null; // the big answer, packed once per change
  function worldAnswer() {
    const stamp = store.sources().reduce((m, s) => Math.max(m, s.fetched ?? 0), 0);
    if (ready?.stamp !== stamp) { const body = Buffer.from(JSON.stringify(world(store, places))); ready = { stamp, body }; }
    return ready;
  }

  async function send(req, res, body, { cache = 'public, max-age=60', packed = null, status = 200, etag = null } = {}) {
    const raw = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache, Vary: 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff', ...(etag ? { ETag: etag } : {}) };
    if (etag && String(req.headers['if-none-match'] ?? '').includes(etag)) { res.writeHead(304, head).end(); return true; }
    const accepts = String(req.headers['accept-encoding'] ?? ''), want = raw.length < 900 ? null : /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : null;
    let out = raw;
    if (want) {
      const pack = () => (want === 'br' ? brotli(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: packed ? 9 : 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }) : gzip(raw));
      // Everyone who asks while it is being packed waits for that one: each packing takes memory.
      out = await (packed ? (packed[want] ??= pack()) : pack());
      head['Content-Encoding'] = want;
    }
    res.writeHead(status, { ...head, 'Content-Length': out.length }).end(req.method === 'HEAD' ? undefined : out);
    return true;
  }
  const wrong = (req, res, message) => send(req, res, { error: message }, { status: 400, cache: 'no-store' });

  /** Up to two known places from ?c=ROU,USA */
  function asked(url) {
    const codes = [...new Set((url.searchParams.get('c') ?? '').toUpperCase().split(','))].filter(Boolean);
    return codes.length >= 1 && codes.length <= 2 && codes.every((c) => Object.hasOwn(places, c)) ? codes : null;
  }

  const routes = {
    async world(req, res) { sync.nudge(); const w = worldAnswer(); return send(req, res, w.body, { packed: w, etag: `W/"${w.stamp}"`, cache: 'public, max-age=120, stale-while-revalidate=3600' }); },
    async series(req, res, url) {
      const codes = asked(url), id = url.searchParams.get('m') ?? '', metric = Object.hasOwn(byId, id) ? byId[id] : null;
      if (!codes || !metric || metric.still) return wrong(req, res, 'Ask for one figure and one or two places: ?m=SP.POP.TOTL&c=ROU,USA');
      return send(req, res, history(store, metric, codes, places), { cache: 'public, max-age=3600' });
    },
    async now(req, res, url) {
      const codes = asked(url); if (!codes) return wrong(req, res, 'Ask for one or two places: ?c=ROU,USA');
      const all = await Promise.all(codes.filter((c) => places[c].city || places[c].at).map(async (c) => [c, await sync.weather(c)]));
      return send(req, res, Object.fromEntries(all.filter(([, d]) => d).map(([c, d]) => [c, { ...d.body, fetched: d.fetched }])), { cache: 'public, max-age=120' });
    },
    async brief(req, res, url) {
      const codes = asked(url); if (!codes) return wrong(req, res, 'Ask for one or two places: ?c=ROU,USA');
      const all = await Promise.all(codes.map(async (c) => [c, await sync.brief(c)]));
      return send(req, res, Object.fromEntries(all.filter(([, d]) => d).map(([c, d]) => [c, { ...d.body, fetched: d.fetched }])), { cache: 'public, max-age=1800' });
    },
    async quakes(req, res) { sync.nudge(); const d = store.doc('quakes'); return send(req, res, { fetched: d?.fetched ?? null, list: d?.body ?? [] }, { cache: 'public, max-age=120' }); },
    async 'earth.jpg'(req, res) {
      const p = await sync.earthPicture();
      if (!p) { res.writeHead(503, { 'Cache-Control': 'no-store', 'Retry-After': '600' }).end(); return true; }
      const body = Buffer.from(p.body);
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': body.length, 'Cache-Control': 'public, max-age=3600', 'X-Day': p.type, 'X-Content-Type-Options': 'nosniff' }).end(req.method === 'HEAD' ? undefined : body);
      return true;
    },
    async status(req, res) {
      sync.nudge();
      const by = Object.fromEntries(store.sources().map((s) => [s.id, s]));
      const list = SOURCES.map((s) => {
        const rows = s.sets.map((id) => by[id]).filter(Boolean), fetched = rows.map((r) => r.fetched).filter(Boolean);
        return { id: s.id, name: s.name, by: s.by, what: s.what, link: s.link, licence: s.licence, every: s.every, updated: rows.map((r) => r.updated).filter(Boolean).sort().at(-1) ?? null, fetched: fetched.length ? Math.min(...fetched) : null, failing: rows.filter((r) => r.error).length, sets: s.sets.length };
      });
      return send(req, res, { now: Date.now(), sources: list, earth: store.file('earth')?.type ?? null }, { cache: 'no-cache' });
    }
  };

  return {
    /** Answers the request if `path` is one of ours and returns true; else returns false. */
    async handle(req, res, name) {
      const route = Object.hasOwn(routes, name) ? routes[name] : null;
      if (!route) return false;
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return true; }
      const url = new URL(req.url, 'http://localhost');
      try { return await route(req, res, url); } catch (error) {
        log(`${name}: ${error.stack ?? error}`);
        if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: 'Something went wrong on our side.' }));
        return true;
      }
    },
    store, sync, metrics: METRICS,
    close: () => store.close()
  };
}
