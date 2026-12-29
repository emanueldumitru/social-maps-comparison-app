// The live half: what the small server next to the page knows. Nothing on the page
// waits for it, and everything says so when it can't be reached.
import { places } from './places.js';
import { byId } from '../../shared/metrics.js';

const at = (path) => new URL(`api/${path}`, document.baseURI).href;
export const earthUrl = () => at('earth.jpg');

async function get(path, tries = 2) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(at(path), { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      return await res.json();
    } catch (error) { if (i >= tries) throw error; await new Promise((r) => { setTimeout(r, 900); }); }
  }
}

const kept = new Map();
/** One request per answer while it is fresh; a failed one may be asked again. */
function once(path, fresh = Infinity) {
  const old = kept.get(path);
  if (old && Date.now() - old.t < fresh) return old.job;
  const job = get(path);
  kept.set(path, { job, t: Date.now() });
  job.catch(() => { if (kept.get(path)?.job === job) kept.delete(path); });
  return job;
}

const pair = (codes) => [...codes].sort().join(',');
export const live = { metrics: null, leaders: null, pay: null, corporate: null, rates: null, ages: null };
export const loadWorld = () => once('world', 10 * 60e3).then((d) => Object.assign(live, d));
export const loadNow = (codes) => once(`now?c=${pair(codes)}`, 4 * 60e3);
export const loadBrief = (codes) => once(`brief?c=${pair(codes)}`);
export const loadSeries = (metric, codes) => once(`series?m=${metric}&c=${pair(codes)}`);
export const loadQuakes = () => once('quakes', 5 * 60e3);
export const loadStatus = () => once('status', 60e3);

/** The latest figure of a place: { v, year, from } or null. */
export function figure(id, code) {
  if (id === 'area') return { v: places[code].area };
  if (id === 'high') return places[code].high ? { v: places[code].high[1] } : null;
  const m = live.metrics?.[id], x = m?.values[code];
  if (x === undefined || x === null) return null;
  return Array.isArray(x) ? { v: x[0], year: x[1], from: x[2] === 1 ? 'IMF' : x[2] === 2 ? 'Wikidata' : null } : { v: x, year: m.year };
}

/** [code, value] of every country with a figure, smallest first. */
const orders = new Map();
export function ranked(id) {
  const metrics = live.metrics, hit = orders.get(id);
  if (hit && hit.metrics === metrics) return hit.list;
  const list = Object.entries(places).filter(([, p]) => p.kind === 'country').map(([c]) => [c, figure(id, c)?.v]).filter(([, v]) => v !== undefined).sort((a, b) => a[1] - b[1]);
  orders.set(id, { metrics, list });
  return list;
}
/** Where a value stands: { place: 12, of: 193 }, 1 = the largest. */
export function standing(id, code) {
  const list = ranked(id), i = list.findIndex(([c]) => c === code);
  return i < 0 ? null : { place: list.length - i, of: list.length };
}
export { byId };
