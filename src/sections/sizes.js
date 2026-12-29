// The same two outlines, drawn by other measures than land.
import { h, rich } from '../ui/dom.js';
import { named, places, isWater } from '../data/places.js';
import { loadWorld, figure } from '../data/live.js';
import { outline } from '../data/shape.js';
import { areaWords, words } from '../data/format.js';
import { state } from '../state.js';
import { own, share } from './words.js';

const pop = (c) => figure('SP.POP.TOTL', c)?.v;
const part = (id, of) => (c) => { const f = figure(id, c), w = of(c); return f && w ? (f.v / 100) * w : undefined; };
const MEASURES = [
  { name: 'Land', of: (c) => places[c].area, say: (v, u) => areaWords(v, u) },
  { name: 'Forest', of: part('AG.LND.FRST.ZS', (c) => places[c].area), say: (v, u) => areaWords(v, u) },
  { name: 'People', of: pop, say: (v) => words(v) },
  { name: 'Economy', of: (c) => figure('NY.GDP.MKTP.CD', c)?.v, say: (v) => `$${words(v)}` },
  { name: 'CO₂ in a year', of: (c) => { const f = figure('EN.GHG.CO2.PC.CE.AR5', c), p = pop(c); return f && p ? f.v * p : undefined; }, say: (v) => `${words(v)}\u00a0t` }
];
const CELL = [250, 190];

export function createSizes({ reduced }) {
  const title = h('h2', { id: 'sizes-h' }), lead = h('p', { class: 'lead' }), row = h('ul', { class: 'measures' });
  const el = h('section', { class: 'sheet sizes', id: 'sizes', 'aria-labelledby': 'sizes-h' }, h('div', { class: 'wrap' }, title, lead, row));
  let turn = 0, seen = false;
  new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen = true; el.classList.add('grown'); } }, { rootMargin: '0px 0px -22%' }).observe(row);

  async function draw(changed) {
    const mine = ++turn, codes = [state.a, state.b];
    el.hidden = codes.some((c) => isWater(c) || c === 'ATA');
    if (el.hidden) return;
    let shapes;
    try { [shapes] = await Promise.all([Promise.all(codes.map(outline)), loadWorld()]); } catch { shapes = await Promise.all(codes.map(outline)); }
    if (mine !== turn) return;
    const list = MEASURES.map((m) => ({ ...m, v: codes.map(m.of) })).filter((m) => m.v.every((v) => v > 0));
    const small = places[codes[0]].area <= places[codes[1]].area ? 0 : 1, big = 1 - small;
    const r = Object.fromEntries(list.map((m) => [m.name, m.v[small] / m.v[big]])), S = codes[small], L = codes[big];
    const bits = [[`${share(r.Land)} of `, own(L, codes, false, true), ' land']];
    if (r.People) bits.push([`${share(r.People)} ${r.People < 1.05 ? 'of ' : ''}its people`]);
    if (r.Economy) bits.push([`${share(r.Economy)} ${r.Economy < 1.05 ? 'of ' : ''}its economy`]);
    title.replaceChildren(own(S, codes, true), ' has ', ...bits.flatMap((b, i) => [...(i ? [i === bits.length - 1 ? ' and ' : ', '] : []), ...b]));
    lead.replaceChildren(...rich(`These are the same two outlines, resized. In each pair the space a shape covers stands for its share of the measure, so ${named(S)} grows wherever it carries more weight than its land.`));
    if (list.length < 2) { row.replaceChildren(h('li', { class: 'missing' }, 'The live figures can’t be reached right now. Try again in a minute.')); return; }

    // px per km for each place and measure: covered space ∝ value, and both fit side by side.
    const fit = (m) => { const k = shapes.map((s, i) => Math.sqrt(m.v[i] / s.area)), w = shapes.reduce((q, s, i) => q + s.box.w * k[i], 0), t = Math.max(...shapes.map((s, i) => s.box.h * k[i])), f = Math.min((CELL[0] - 14) / w, CELL[1] / t); return k.map((x) => x * f); };
    const land = fit(list[0]), tall = Math.ceil(Math.max(...list.map((m) => { const k = fit(m); return Math.max(...shapes.map((s, i) => s.box.h * k[i])); }))) + 2;
    row.replaceChildren(...list.map((m, n) => {
      const k = fit(m), total = shapes.reduce((q, s, i) => q + s.box.w * k[i], 0) + 14;
      let x = (CELL[0] - total) / 2;
      const marks = shapes.map((s, i) => { const at = [x + (s.box.w * k[i]) / 2, tall - 1 - (s.box.h * k[i]) / 2]; x += s.box.w * k[i] + 14; const speck = Math.max(s.box.w, s.box.h) * k[i] < 7; return h('g', { style: { transform: `translate(${at[0]}px, ${Math.min(at[1], speck ? tall - 11 : tall)}px)` } }, speck ? h('circle', { class: i ? 'b' : 'a', r: 9 }) : null, h('path', { class: i ? 'b' : 'a', d: s.d, 'fill-rule': 'evenodd', style: { '--from': (n ? land[i] : k[i]).toFixed(6), '--to': k[i].toFixed(6), '--x': `${-(s.box.x + s.box.w / 2)}px`, '--y': `${-(s.box.y + s.box.h / 2)}px`, 'transition-delay': `${0.12 * n}s` } })); });
      return h('li', {}, h('svg', { viewBox: `0 0 ${CELL[0]} ${tall}`, 'aria-hidden': 'true' }, marks), h('h3', {}, m.name), h('p', {}, m.v.map((v, i) => h('span', { class: i ? 'b' : 'a' }, h('i'), h('span', { class: 'hush' }, `${places[codes[i]].name}: `), m.say(v, state.units).replaceAll('\u00a0', ' ')))));
    }));
    if (changed?.has('a') || changed?.has('b')) { el.classList.remove('grown'); if (seen && !reduced) requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('grown'))); else if (seen) el.classList.add('grown'); }
  }
  return { el, draw, name: 'Size' };
}
