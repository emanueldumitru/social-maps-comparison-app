// Keeps the store fresh. Nothing runs on a timer: a visit asks for data, gets what
// is stored at once, and whatever is old is fetched behind it, one source at a time.
// So the host can sleep when nobody is there, and a source that is down costs nothing
// but its freshness.
import { figures, documents, weather, brief, earth } from './sources.mjs';

const MINUTE = 60e3, HOUR = 60 * MINUTE;

export function createSync(store, { places, ids, log = () => {}, now = Date.now, fetchers = {} }) {
  const known = new Set(Object.keys(places));
  const sets = fetchers.figures ?? figures(known), docs = fetchers.documents ?? documents(known, ids);
  const one = { weather, brief, earth, ...fetchers.one };
  const running = new Map(); // one fetch per thing, however many visitors ask
  let queue = Promise.resolve(), queued = false;

  /** After a failure wait a while before the next try, longer for the slow sets. */
  const rested = (row, pause) => !row?.error || now() - row.tried > pause;
  const old = (row, ttl) => !row?.fetched || now() - row.fetched > ttl;

  async function loadSet(set) {
    try {
      const { updated, rows } = await set.load();
      const before = store.count(set.id);
      if (!rows.length || rows.length < before * 0.6) throw new Error(`only ${rows.length} figures instead of about ${before}: kept the old ones`);
      store.save(set.id, rows, updated, now());
      return true;
    } catch (error) { store.failed(set.id, error.message, now()); log(`${set.id}: ${error.message}`); return false; }
  }
  async function loadDoc(id, doc) {
    try { store.setDoc(id, await doc.load(), now()); store.save(`doc:${id}`, [], null, now()); return true; } catch (error) { store.failed(`doc:${id}`, error.message, now()); log(`${id}: ${error.message}`); return false; }
  }

  /** Everything that is due, in order. Returns what it fetched. */
  async function refresh({ force = false, parallel = 1 } = {}) {
    const due = [
      ...Object.entries(docs).filter(([id, d]) => { const r = store.source(`doc:${id}`); return force || (old(r, d.ttl) && rested(r, d.ttl > 7 * 24 * HOUR ? 2 * HOUR : 15 * MINUTE)); }).map(([id, d]) => () => loadDoc(id, d)),
      ...sets.filter((s) => { const r = store.source(s.id); return force || (old(r, s.ttl) && rested(r, 2 * HOUR)); }).map((s) => () => loadSet(s))
    ];
    let good = 0; const all = due.length;
    await Promise.all(Array.from({ length: parallel }, async () => { while (due.length) if (await due.shift()()) good++; }));
    return { asked: all, good };
  }
  /** Starts a refresh unless one is waiting or running. */
  function nudge() {
    if (queued) return queue;
    queued = true;
    queue = refresh().catch((error) => log(`sync: ${error.message}`)).finally(() => { queued = false; });
    return queue;
  }

  // Answers that are fetched only when someone looks at a place. However many people (or robots)
  // come, the services behind them, which are free, are asked at most this often.
  const budgets = [{ max: 90, span: 10 * MINUTE }, { max: 2500, span: 24 * HOUR }].map((b) => ({ ...b, start: 0, used: 0 }));
  function spend() {
    for (const b of budgets) if (now() - b.start > b.span) { b.start = now(); b.used = 0; }
    if (budgets.some((b) => b.used >= b.max)) return false;
    for (const b of budgets) b.used++;
    return true;
  }

  /** Stored answer first; fetches when it is older than `ttl`, and waits only if there is none. */
  async function answer(id, ttl, load, { patience = 0 } = {}) {
    const stored = store.doc(id);
    if (stored && now() - stored.fetched < ttl) return stored;
    let job = running.get(id);
    if (!job) {
      const failed = store.source(`doc:${id}`);
      if (failed?.error && now() - failed.tried < MINUTE) return stored;
      if (!spend()) return stored;
      job = load().then((body) => { store.setDoc(id, body, now()); if (failed) store.save(`doc:${id}`, [], null, now()); return store.doc(id); })
        .catch((error) => { store.failed(`doc:${id}`, error.message, now()); log(`${id}: ${error.message}`); return stored; }).finally(() => running.delete(id));
      running.set(id, job);
    }
    // Old but usable: give the fetch a moment, then answer with what is there.
    if (stored && patience) return Promise.race([job, new Promise((r) => { const t = setTimeout(() => r(stored), patience); t.unref?.(); })]);
    return stored && !patience ? stored : job;
  }

  let picture = null;
  /** Yesterday's Earth as { body, day }, or null. */
  async function earthPicture() {
    const stored = store.file('earth'), today = new Date(now() - 24 * HOUR).toISOString().slice(0, 10);
    if (stored && (stored.type === today || now() - stored.fetched < 2 * HOUR)) return stored;
    picture ??= one.earth().then(({ body, day }) => store.setFile('earth', body, day, now())).catch((error) => { log(`earth: ${error.message}`); if (stored) store.setFile('earth', stored.body, stored.type, now()); }).finally(() => { picture = null; });
    if (stored) return stored;
    await picture;
    return store.file('earth');
  }

  return {
    refresh, nudge, earthPicture, sets, docs,
    weather: (code) => answer(`weather:${code}`, 15 * MINUTE, () => one.weather(places[code]), { patience: 2500 }),
    brief: (code) => answer(`brief:${code}`, 24 * HOUR, () => one.brief(places[code]))
  };
}
