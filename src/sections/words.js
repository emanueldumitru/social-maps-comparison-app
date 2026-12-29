// How two numbers relate, in plain words.
import { h } from '../ui/dom.js';
import { named, owned } from '../data/places.js';
import { num, times, pct } from '../data/format.js';

export const A = (text) => h('span', { class: 'a' }, text), B = (text) => h('span', { class: 'b' }, text);
/** A name in the colour of its place. */
export const own = (code, codes, start = false, possessive = false) => (code === codes[0] ? A : B)(possessive ? owned(code, start) : named(code, start));
/** '2.4%', '0.03%' — or '4.5 times' when it is more. */
export function share(r) {
  if (r >= 1.95) return `${times(r)} times`;
  if (r >= 1.05) return `${num(r, 1)} times`;
  const p = r * 100;
  return pct(p, p >= 9.95 ? 0 : p >= 0.995 ? 1 : p >= 0.0995 ? 2 : Math.min(6, 1 - Math.floor(Math.log10(p))));
}
/** 'twice', '3.5 times', 'as': how many times as much. */
export const fold = (r) => (r < 1.05 ? 'about as' : r > 1.93 && r < 2.07 ? 'twice as' : `${times(r)} times as`);
