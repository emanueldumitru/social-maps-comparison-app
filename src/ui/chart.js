// The parts every chart here is made of.
import { h } from './dom.js';
import { places } from '../data/places.js';

export const linear = (d0, d1, r0, r1) => { const k = (r1 - r0) / ((d1 - d0) || 1); return (v) => r0 + (v - d0) * k; };
/** About n round steps that cover the range. */
export function ticks(lo, hi, n = 5) {
  const raw = (hi - lo) / Math.max(1, n), p = 10 ** Math.floor(Math.log10(raw)), m = raw / p, step = (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p, out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  return out;
}
/** Calls back with the width of an element, now and whenever it changes. */
export function onWidth(el, f) { let last = 0; new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w && w !== last) { last = w; f(w); } }).observe(el); }

/** The two names with their colours. */
export const legend = (codes) => h('p', { class: 'keys' }, codes.map((c, i) => h('span', { class: i ? 'b' : 'a' }, h('i'), places[c].name)));

// ---------------------------------------------------------------- the tooltip
let box = null;
export const tip = {
  /** rows: [{ side: 'a' | 'b' | null, value, name }] */
  show(x, y, title, rows) {
    box ??= document.body.appendChild(h('div', { class: 'tip', role: 'presentation' }));
    box.replaceChildren(...(title ? [h('p', {}, title)] : []), ...rows.map((r) => h('div', { class: r.side ?? '' }, h('i'), h('b', {}, r.value), h('span', {}, r.name))));
    box.classList.add('on');
    const w = box.offsetWidth, t = box.offsetHeight, edge = document.documentElement.clientWidth;
    box.style.transform = `translate(${Math.round(Math.max(8, Math.min(edge - w - 8, x + 18 + w > edge ? x - w - 18 : x + 18)))}px, ${Math.round(Math.max(8, Math.min(innerHeight - t - 8, y - t / 2)))}px)`;
  },
  hide() { box?.classList.remove('on'); }
};

/** A pointer (or the arrow keys) runs along a chart: `at(fraction)` answers with what is there. */
export function scrub(el, move, leave) {
  const go = (e) => { const r = el.getBoundingClientRect(); move((e.clientX - r.left) / r.width, e); };
  el.addEventListener('pointermove', go); el.addEventListener('pointerdown', go);
  el.addEventListener('pointerleave', leave); el.addEventListener('blur', leave);
}
