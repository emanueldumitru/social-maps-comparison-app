// Turns stored rows into what the page shows: the latest value of every figure for
// every place, gaps and old figures filled from the IMF, and continents added up from
// their members.
import { METRICS, isBank } from '../shared/metrics.js';

const FALLBACK = { LP: 'imf:LP', NGDPD: 'imf:NGDPD', NGDPDPC: 'imf:NGDPDPC', PPPPC: 'imf:PPPPC' };

/** Latest value of a metric per place: { ROU: [value, year, fromImf?] } */
export function latest(store, metric, places) {
  const out = {};
  for (const r of store.latest(metric.id)) out[r.place] = [r.value, r.year];
  if (!metric.imf) return out;
  // Where the World Bank has nothing, or is more than two years behind, the IMF fills in. It also looks
  // ahead: take its figure for the year that the others have, not its newest forecast.
  const usual = usualYear(out) || Infinity;
  for (const { place } of store.latest(FALLBACK[metric.imf])) {
    const own = out[place]; if (!places[place] || (own && own[1] >= usual - 2)) continue;
    const all = store.series(FALLBACK[metric.imf], place), r = all.findLast((x) => x.year <= usual) ?? (own ? null : all[0]);
    if (r && r.year > (own?.[1] ?? 0)) out[place] = [r.value, r.year, 1];
  }
  return out;
}
/** The year that most places have. */
function usualYear(of) { const n = {}; for (const [, y] of Object.values(of)) n[y] = (n[y] ?? 0) + 1; return Number(Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0); }

/**
 * One number for a group of places, or null when too little of the group is covered
 * for the number to mean anything. `of`: metric id → { place: [value, year] }.
 */
export function together(metric, members, of, places) {
  const people = of['SP.POP.TOTL'], weight = (c) => (metric.sum === 'land' ? places[c].area : people[c]?.[0] ?? 0);
  if (!metric.sum || metric.sum === 'max') return null;
  const own = of[metric.id];
  if (Array.isArray(metric.sum)) {
    const [top, bottom] = metric.sum, low = (c) => (bottom === 'area' ? places[c].area : of[bottom][c]?.[0]);
    let a = 0, b = 0, year = 0;
    for (const c of members) { const x = of[top][c], y = low(c); if (x && y) { a += x[0]; b += y; year = Math.max(year, x[1]); } }
    return b && covered(members, (c) => of[top][c] && low(c), weightOf(people)) >= 0.75 ? [a / b, year] : null;
  }
  let sum = 0, all = 0, year = 0;
  for (const c of members) { const x = own[c]; if (!x) continue; const w = metric.sum === 'sum' ? 1 : weight(c); sum += x[0] * w; all += w; year = Math.max(year, x[1]); }
  if (!all || covered(members, (c) => own[c], metric.sum === 'land' ? (c) => places[c].area : weightOf(people)) < 0.75) return null;
  return [metric.sum === 'sum' ? sum : sum / all, year];
}
const weightOf = (people) => (c) => people[c]?.[0] ?? 0;
function covered(members, has, weight) { let a = 0, b = 0; for (const c of members) { const w = weight(c); b += w; if (has(c)) a += w; } return b ? a / b : 0; }

const six = (v) => Number(v.toPrecision(6));

/** Everything the page needs to compare any two places. */
export function world(store, places) {
  const of = {}, metrics = {};
  const live = METRICS.filter((m) => !m.still);
  for (const m of live) of[m.id] = latest(store, m, places);
  // Places nobody publishes a figure for: the last known estimate, kept with the places.
  for (const [c, p] of Object.entries(places)) if (p.people && !of['SP.POP.TOTL'][c]) of['SP.POP.TOTL'][c] = [p.people[0], p.people[1], 2];
  for (const [c, x] of Object.entries(of['SP.POP.TOTL'])) if (!of['EN.POP.DNST'][c] && places[c]?.area) of['EN.POP.DNST'][c] = [x[0] / places[c].area, x[1], x[2]];
  for (const m of live) {
    for (const [c, p] of Object.entries(places)) if (p.members) { delete of[m.id][c]; }
    const groups = Object.entries(places).filter(([, p]) => p.members).map(([c, p]) => [c, together(m, p.members, of, places)]);
    const usual = usualYear(of[m.id]);
    const s = store.source(m.id), values = {};
    for (const [c, [v, y, how]] of Object.entries(of[m.id])) if (places[c]) values[c] = how ? [six(v), y, how] : y === usual ? six(v) : [six(v), y];
    for (const [c, g] of groups) if (g) values[c] = [six(g[0]), g[1]];
    metrics[m.id] = { updated: s?.updated ?? null, fetched: s?.fetched ?? null, year: usual, world: of[m.id].WLD?.[0] ?? null, values };
  }
  const doc = (id) => store.doc(id)?.body ?? null, ages = doc('ages');
  if (ages) for (const [c, p] of Object.entries(places)) if (p.members) {
    const with_ = p.members.filter((k) => ages.share[k]), all = with_.reduce((s, k) => s + of['SP.POP.TOTL'][k][0], 0);
    if (all) ages.share[c] = ages.share.WLD.map((_, i) => Math.round((with_.reduce((s, k) => s + ages.share[k][i] * of['SP.POP.TOTL'][k][0], 0) / all) * 100) / 100);
  }
  return { ages, metrics, leaders: doc('leaders'), pay: { ...doc('earnings'), ...doc('wages') }, corporate: doc('corporate'), rates: doc('rates') };
}

/** The history of one figure for some places: { ROU: [[1960, 18406905], …] } */
export function history(store, metric, codes, places) {
  const line = (id, c) => store.series(id, c).map((r) => [r.year, r.value]);
  const out = {}, now = metric.imf ? latest(store, metric, places) : {};
  for (const c of codes) {
    if (!places[c].members) {
      const own = line(metric.id, c), last = own.at(-1)?.[0] ?? 0;
      out[c] = now[c]?.[2] === 1 ? [...own, ...line(FALLBACK[metric.imf], c).filter(([y]) => y > last && y <= now[c][1])] : own; continue;
    }
    const need = Array.isArray(metric.sum) ? metric.sum.filter((x) => x !== 'area') : [metric.id];
    if (!metric.sum || metric.still) { out[c] = []; continue; }
    const byYear = {};
    for (const id of new Set([...need, 'SP.POP.TOTL'])) for (const k of places[c].members) for (const [y, v] of line(id, k)) (((byYear[y] ??= {})[id] ??= {})[k] = [v, y]);
    out[c] = Object.entries(byYear).map(([y, of]) => { for (const id of [...need, 'SP.POP.TOTL', metric.id]) of[id] ??= {}; const g = together(metric, places[c].members, of, places); return g ? [Number(y), six(g[0])] : null; }).filter(Boolean);
  }
  return out;
}

export { isBank };
