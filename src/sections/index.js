// The page below the globe: a pile of paper sheets, each cut along the hills of the
// places being compared. What is in view is drawn first, the rest when there is time,
// so that a jump to a later sheet lands where it should.
import { h } from '../ui/dom.js';
import { skyline } from '../data/shape.js';
import { state, watch } from '../state.js';
import { createNow } from './now.js';
import { createSizes } from './sizes.js';
import { createPeople } from './people.js';
import { createMoney } from './money.js';
import { createHeights } from './heights.js';
import { createEverything } from './everything.js';
import { createFacts } from './facts.js';
import { createSources } from './sources.js';

/** The upper edge of a sheet: a skyline, softened until it reads as a cut. */
export async function cut(section, code, { soft = 0.05, flip = false } = {}) {
  let s; try { s = await skyline(code); } catch { return; }
  const n = 90, v = Array.from({ length: n }, (_, i) => { const from = Math.floor((i / n) * s.heights.length), to = Math.max(from + 1, Math.floor(((i + 1) / n) * s.heights.length)); return Math.max(...s.heights.slice(from, to).map((x) => Math.abs(x ?? 0))); });
  const r = Math.max(1, Math.round(n * soft)), smooth = v.map((_, i) => { let a = 0, b = 0; for (let k = -r * 2; k <= r * 2; k++) { const w = Math.exp(-(k * k) / (r * r)), x = v[Math.max(0, Math.min(n - 1, i + k))]; a += w * x; b += w; } return a / b; });
  if (flip) smooth.reverse();
  const low = Math.min(...smooth), high = Math.max(...smooth, low + 1), y = smooth.map((x) => 96 - ((x - low) / (high - low)) * 90), at = (i) => y[Math.max(0, Math.min(n - 1, i))], step = 1000 / (n - 1);
  // Each point's slope is that of its neighbours, so a hillside runs through instead of climbing in steps.
  let d = `M0 ${y[0].toFixed(1)}`;
  for (let i = 1; i < n; i++) d += `C${[(i - 2 / 3) * step, at(i - 1) + (at(i) - at(i - 2)) / 6, (i - 1 / 3) * step, at(i) - (at(i + 1) - at(i - 1)) / 6, i * step, at(i)].map((v) => v.toFixed(1)).join(' ')}`;
  let edge = section.querySelector(':scope > .edge');
  if (!edge) { edge = h('svg', { class: 'edge', viewBox: '0 0 1000 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, h('path')); section.prepend(edge); }
  edge.firstChild.setAttribute('d', `${d}V101H0Z`);
}

export function mountSections(root, nav, context) {
  const sections = [createNow, createSizes, createPeople, createMoney, createHeights, createEverything, createFacts, createSources].map((create) => ({ ...create(context), stale: new Set(['all']), near: false }));
  root.append(...sections.map((s) => s.el));
  for (const s of sections) s.link = nav.appendChild(h('a', { href: `#${s.el.id}` }, s.name));

  const run = (s) => { if (!s.stale.size) return; const why = s.stale; s.stale = new Set(); return Promise.resolve(s.draw(why)).catch((error) => console.error(error)).then(() => { s.link.hidden = s.el.hidden; }); };
  const idle = window.requestIdleCallback ?? ((f) => setTimeout(f, 60));
  let waiting = false;
  /** The sheets nobody sees yet, one after the other. */
  function later() { if (waiting) return; waiting = true; idle(async () => { waiting = false; const s = sections.find((x) => x.stale.size); if (s) { await run(s); later(); } }); }
  const near = new IntersectionObserver((list) => { for (const e of list) { const s = sections.find((x) => x.el === e.target); s.near = e.isIntersecting; if (s.near) run(s); } }, { rootMargin: '70% 0px' });
  const here = new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) for (const a of nav.children) { if (a.hash === `#${e.target.id}`) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); } }, { rootMargin: '-45% 0px -50%' });
  for (const s of sections) { near.observe(s.el); here.observe(s.el); }

  const edges = () => sections.forEach((s, i) => cut(s.el, i % 2 ? state.b : state.a, { flip: i % 4 > 1 }));
  edges();
  watch((_, changed) => {
    if (changed.has('a') || changed.has('b')) edges();
    if (![...changed].some((k) => ['a', 'b', 'units', 'theme'].includes(k))) return;
    for (const s of sections) { for (const k of changed) s.stale.add(k); if (s.near) run(s); }
    later();
  });
  later();
}
