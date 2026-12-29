import { flags, places } from '../data/places.js';
import { icons } from './icons.js';

/** h('p', { class: 'x', onclick }, 'text', child …). Strings become text, never markup. */
export function h(tag, props = {}, ...children) {
  const el = tag === 'svg' || SVG.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v; // only for the icons in this repository
    else if (k === 'style' && typeof v === 'object') for (const [n, s] of Object.entries(v)) el.style.setProperty(n, s);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
const SVG = new Set(['g', 'path', 'line', 'rect', 'circle', 'text', 'polyline', 'polygon', 'defs', 'clipPath', 'linearGradient', 'stop', 'tspan', 'use']);

export const icon = (name) => { const t = document.createElement('template'); t.innerHTML = icons[name]; return t.content.firstChild; };

export function flag(code) {
  const at = flags.at[code];
  if (at === undefined) { const el = h('span', { class: 'flag whole', 'aria-hidden': 'true' }, icon(places[code].kind === 'ocean' ? 'water' : 'land')); return el; }
  return h('span', { class: 'flag', 'aria-hidden': 'true', style: { 'background-position': `${-(at % flags.cols) * 28}px ${-Math.floor(at / flags.cols) * 21}px` } });
}

/** 'a **bold** word' → text nodes and <b>. */
export function rich(text) { return text.split('**').map((part, i) => (i % 2 ? h('b', {}, part) : part)); }
