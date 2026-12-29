// The headline is the interface: two names you can change, and what they are to
// each other.
import { h, icon, rich } from './dom.js';
import { places, named, farParts, isWater } from '../data/places.js';
import { areaWords, times, num, pct } from '../data/format.js';
import { mercatorArea, RAD } from '../stage/projection.js';
import { index } from '../data/places.js';
import { state } from '../state.js';

/** The words between the two names. */
export function relation(a, b) {
  const x = places[a].area, y = places[b].area, r = y / x;
  if (r >= 1.95) return ['fits ', `${times(r)} times`, isWater(b) ? ' into' : ' inside'];
  if (r >= 1.08) return ['covers ', pct((x / y) * 100, 0), ' of'];
  if (r > 0.97 && r < 1.03) return ['is as large as', '', ''];
  if (r >= 0.92) return ['is almost as large as', '', ''].map((s, i) => (i === 0 && r < 1 ? 'is a little larger than' : s));
  return ['is ', `${times(x / y)} times`, ' the size of'];
}
export const sentence = (a, b) => `${named(a, true)} ${relation(a, b).join('')} ${named(b)}`.replace(/\s+/g, ' ');

export function drawHeadline(h1) {
  const { a, b } = state, [lead, strong, tail] = relation(a, b);
  const longest = Math.max(...[named(a), named(b)].map((n) => Math.max(...n.split(' ').map((w) => w.length), n.length * 0.62)));
  h1.style.setProperty('--fit', longest > 17 ? 0.6 : longest > 14 ? 0.7 : longest > 11.5 ? 0.84 : 1);
  // On a phone long names take two lines: only a long word, or two long names, make the letters smaller.
  const word = Math.max(...[a, b].flatMap((c) => named(c).split(' ').map((w) => w.length))), lines = [a, b].filter((c) => named(c).length > 17).length;
  h1.style.setProperty('--fit-s', Math.min(word > 13 ? 0.86 : 1, lines > 1 ? 0.76 : lines ? 0.86 : 1));
  const pick = (slot, code, start) => h('button', { type: 'button', class: `pick ${slot}`, 'data-pick': slot, 'aria-haspopup': 'dialog', title: `Change ${named(code)}` }, named(code, start), icon('down'));
  h1.replaceChildren(pick('a', a, true), h('span', { class: 'link' }, lead, strong ? h('b', {}, strong) : null, tail), pick('b', b, false));
}

const factor = (code) => mercatorArea(index[code].centre[1] * RAD);
const large = (code) => { const f = factor(code); return f < 1.05 ? 'at almost its true size' : `**${times(f)}×** too large`; };

/** One short paragraph per view. */
export function fact({ fit, metric } = {}) {
  const { a, b, units, mode, equal } = state, A = places[a], B = places[b];
  const small = A.area <= B.area ? a : b, big = small === a ? b : a;
  if (mode === 'map') {
    if (equal) return rich(`Equal Earth bends the shapes but keeps every area true: here ${named(small)} and ${named(big)} have the sizes they have in reality.`);
    return rich(`Mercator, the map in most apps, draws ${named(a)} ${large(a)} and ${named(b)} ${large(b)}. Drag one to the equator and watch it shrink.`);
  }
  if (mode === 'table') return rich(`Both at one scale, side by side: **${areaWords(A.area, units)}** and **${areaWords(B.area, units)}**. Pick them up, turn them, lay one on the other.`);
  if (mode === 'fill') {
    if (!fit) return rich(`Looking for the best way to pack ${named(big)} with whole copies of ${named(small)} …`);
    const without = farParts(big) && !fit.far ? `Without ${farParts(big)}, ` : '', host = named(big, !without);
    // The copies may leave out distant islands too: then the numbers differ from the headline, so say why.
    const lean = farParts(small) && !fit.farSmall ? `${named(small)} without ${farParts(small)}` : null;
    if (fit.count === 0) return rich(`${without}${host} has no room for ${lean ?? named(small)} in one piece. By area it would fit **${times(fit.ratio)}** times.`);
    return rich(`${without}${host} has room for **${num(fit.count)}** whole ${fit.count === 1 ? 'copy' : 'copies'}${lean ? ` of ${lean}` : ''}, ${fit.count === 1 ? 'not' : 'none'} bent, cut or overlapping. Cut into pieces, it would be **${times(fit.ratio)}**.`);
  }
  if (mode === 'rise') return metric ?? [];
  return rich(`**${areaWords(A.area, units)}** next to **${areaWords(B.area, units)}**, both at true size. Drag either one across the globe, or tap any other country to compare.`);
}
