// The few things a visitor chooses, kept in the address bar and in this browser.
import { isPlace, IDEAS } from './data/places.js';

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window: fine */ } };
const q = new URLSearchParams(location.search);
const wanted = [q.get('a'), q.get('b')].map((c) => c?.toUpperCase());
const given = wanted.every((c) => c && isPlace(c)) && wanted[0] !== wanted[1];

export const MODES = ['globe', 'map', 'table', 'fill', 'rise'];
export const state = {
  a: given ? wanted[0] : 'ROU', b: given ? wanted[1] : 'USA',
  mode: MODES.includes(q.get('view')) ? q.get('view') : 'globe',
  units: read('terra-scale:units') ?? (/^en-(US|LR)|^my/.test(navigator.language) ? 'mi' : 'km'),
  theme: document.documentElement.dataset.theme,
  equal: false, metric: 'SP.POP.TOTL'
};

const listeners = new Set();
export const watch = (f) => { listeners.add(f); return f; };
/** Changes the state and tells everyone what changed. */
export function set(patch) {
  const changed = Object.keys(patch).filter((k) => state[k] !== patch[k]);
  if (!changed.length) return;
  const before = { ...state };
  Object.assign(state, patch);
  if (changed.includes('units')) write('terra-scale:units', state.units);
  if (changed.includes('theme')) { write('terra-scale:theme', state.theme); document.documentElement.dataset.theme = state.theme; }
  if (changed.some((k) => ['a', 'b', 'mode'].includes(k))) history.replaceState(null, '', address());
  for (const f of listeners) f(state, new Set(changed), before);
}
export function address(full = false) {
  const p = new URLSearchParams({ a: state.a, b: state.b });
  if (state.mode !== 'globe') p.set('view', state.mode);
  return `${full ? location.origin : ''}${location.pathname}?${p}`;
}

let last = -1;
/** A pair from the list of good ones, never the same twice in a row. */
export function surprise() {
  let i; do { i = Math.floor(Math.random() * IDEAS.length); } while (i === last || (IDEAS[i][0] === state.a && IDEAS[i][1] === state.b));
  last = i;
  return IDEAS[i];
}
