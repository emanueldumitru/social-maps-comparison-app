// How each kind of figure is written.
import { num, words, short, areaWords, height, pct } from './format.js';

const MI2 = 0.38610215854, IN = 0.0393700787;
const sign = (v, text) => (v > 0 ? `+${text}` : text);

/** A figure with its unit: '19.1 million', '$21,300', '36 per km²' */
export function show(metric, v, units, { bare = false, brief = false } = {}) {
  const d = metric.digits ?? 0;
  // In a narrow column: 9.83M km², $30.8T
  if (brief && Math.abs(v) >= 1e6 && ['people', 'people/yr', '$', 'area'].includes(metric.unit)) {
    const x = metric.unit === 'area' && units === 'mi' ? v * MI2 : v, s = short(Math.abs(x), metric.unit === 'area' && x >= 1e6 ? 2 : 1);
    return `${v < 0 ? '−' : metric.unit === 'people/yr' ? '+' : ''}${metric.unit === '$' ? '$' : ''}${s}${metric.unit === 'area' ? ` ${units === 'mi' ? 'mi²' : 'km²'}` : ''}`;
  }
  if (brief) return show(metric, v, units, { bare: ['years', 'density'].includes(metric.unit) }).replaceAll('\u00a0', ' ');
  switch (metric.unit) {
    case 'people': return words(v, v >= 1e6 ? 1 : 0);
    case 'people/yr': return sign(v, words(v));
    case 'density': { const x = units === 'mi' ? v / MI2 : v; return `${num(x, x < 10 ? 1 : 0)}${bare ? '' : `\u00a0per ${units === 'mi' ? 'mi²' : 'km²'}`}`; }
    case '%': return pct(v, Math.abs(v) >= 99.95 ? 0 : d || (v < 10 ? 1 : 0));
    case '%/yr': return sign(v, pct(v, d || 1));
    case '$': return v < 0 ? `−$${money(-v)}` : `$${money(v)}`;
    case 'years': return bare ? num(v, d) : `${num(v, d)}\u00a0years`;
    case 'area': return areaWords(v, units);
    case 'height': return height(v, units);
    case 'rain': return units === 'mi' ? `${num(v * IN)}\u00a0in` : `${num(v)}\u00a0mm`;
    case 't': return `${num(v, d)}\u00a0t`;
    default: return num(v, d);
  }
}
const money = (v) => (v >= 1e6 ? words(v, v >= 1e12 ? 2 : 1) : num(v));

/** The name of a figure in the visitor's units. */
export const label = (metric, units) => (units === 'mi' ? metric.name.replace('km²', 'mi²') : metric.name);
