// Heights: both places from the side, at one scale.
import { h, rich } from '../ui/dom.js';
import { places, index, named, isWater, farParts } from '../data/places.js';
import { skyline } from '../data/shape.js';
import { num, height, distance, times } from '../data/format.js';
import { unitVector, placement, RAD, EARTH_KM } from '../stage/projection.js';
import { state } from '../state.js';
import { A, B, own } from './words.js';
import { linear, ticks, onWidth, legend, tip, scrub } from '../ui/chart.js';

/** Where a point lies from west to east in the drawing of a place, in km from its left edge; null if it is outside. */
function across(code, lon, lat) {
  const { centre, box } = index[code], m = placement(centre[0] * RAD, centre[1] * RAD), g = unitVector(lon * RAD, lat * RAD);
  const x = m[0] * g[0] + m[1] * g[1] + m[2] * g[2], y = m[3] * g[0] + m[4] * g[1] + m[5] * g[2], z = m[6] * g[0] + m[7] * g[1] + m[8] * g[2], k = Math.sqrt(2 / Math.max(1e-6, 1 + z)) * EARTH_KM;
  return x * k < box[0] - 5 || x * k > box[2] + 5 || y * k < box[1] - 5 || y * k > box[3] + 5 ? null : x * k - box[0];
}
/** The highest (or deepest) point: its name, height and place in the drawing. */
function peak(code) {
  const p = places[code];
  if (p.kind === 'ocean') return { name: p.deep[0], m: -p.deep[1], x: null };
  const best = p.mainHigh ?? p.high; if (!best) return null;
  return { name: best[0], m: best[1], x: best.length === 4 ? across(code, best[2], best[3]) : null, beyond: p.mainHigh ? p.high : null };
}

export function createHeights() {
  const title = h('h2', { id: 'heights-h' }), lead = h('p', { class: 'lead' }), keys = h('div'), box = h('div', { class: 'plot skyline' }), note = h('p', { class: 'caption' });
  const el = h('section', { class: 'sheet heights', id: 'heights', 'aria-labelledby': 'heights-h' }, h('div', { class: 'wrap' }, title, lead, h('figure', {}, keys, box, note)));
  let turn = 0, data = null, width = 0;
  onWidth(box, (w) => { width = w; chart(); });

  function chart() {
    if (!data || !width) return;
    const { codes, lines, tops } = data, u = state.units, w = width, narrow = w < 640, m = { l: narrow ? 54 : 70, r: narrow ? 6 : 24, t: 46, b: 30 }, high = Math.max(...tops.map((t) => Math.max(0, t?.m ?? 0)), 50), deep = Math.min(...tops.map((t) => Math.min(0, t?.m ?? 0)));
    const tall = (narrow ? 330 : 460) + (deep < 0 && high > 60 ? 80 : 0), km = Math.max(...lines.map((l) => l.km)), f = u === 'mi' ? 3.28084 : 1, d = u === 'mi' ? 0.621371 : 1;
    const x = linear(0, km, m.l, w - m.r), y = linear(deep, high > 60 || deep === 0 ? high : 0, tall - m.b, m.t), order = lines[0].km >= lines[1].km ? [0, 1] : [1, 0];
    const cap = (i, v) => (tops[i] ? (tops[i].m < 0 ? Math.max(v, tops[i].m) : Math.min(v, tops[i].m)) : v);
    // The map averages over a few kilometres; the summit itself is put back in.
    const drawn = lines.map((l, i) => { const t = tops[i]; if (!t || t.x === null) return l.heights; const k = Math.max(0, Math.min(l.heights.length - 1, Math.round(t.x / l.step))), v = [...l.heights]; v[k] = t.m; for (const s of [-1, 1]) if (v[k + s] !== undefined && v[k + s] !== null) v[k + s] = Math.max(v[k + s], v[k + s] + (t.m - v[k + s]) * 0.4); return v; });
    const shape = (l, i) => { let s = ''; let open = false, x0 = 0; drawn[i].forEach((v, k) => { const px = x(k * l.step).toFixed(1); if (v === null) { if (open) { s += `L${px} ${y(0).toFixed(1)}Z`; open = false; } return; } if (!open) { s += `M${px} ${y(0).toFixed(1)}`; open = true; x0 = px; } s += `L${px} ${y(cap(i, v)).toFixed(1)}`; }); if (open) s += `L${x(l.km).toFixed(1)} ${y(0).toFixed(1)}Z`; return s || `M${x0} ${y(0)}Z`; };
    const marks = tops.map((t, i) => { if (!t) return null; const px = x(t.x ?? lines[i].top.x), py = y(t.m), under = t.m < 0; return { i, px, py, under, text: `${t.name}, ${height(Math.abs(t.m), u)}${under ? ' deep' : ''}` }; }).filter(Boolean);
    const cross = h('g', { class: 'cross' }, h('line', { y1: m.t - 12, y2: tall - m.b })), gridY = ticks(deep * f, (high > 60 || deep === 0 ? high : 0) * f, 5), svg = h('svg', { viewBox: `0 0 ${w} ${tall}`, width: w, height: tall, role: 'img', 'aria-label': `Skylines seen from the south. ${marks.map((k) => `${places[codes[k.i]].name}: ${k.text}`).join('. ')}.` },
      gridY.map((v) => h('g', { class: 'grid' }, h('line', { x1: m.l, x2: w - m.r, y1: y(v / f), y2: y(v / f) }), h('text', { class: 'tick', x: m.l - 10, y: y(v / f) + 4.5, 'text-anchor': 'end' }, `${num(v)}${narrow ? '' : u === 'mi' ? ' ft' : ' m'}`))),
      order.map((i) => h('path', { class: i ? 'b' : 'a', d: shape(lines[i], i) })),
      ticks(0, km * d, narrow ? 3 : 6).map((v) => h('text', { class: 'tick', x: x(v / d), y: tall - 6, 'text-anchor': v === 0 ? 'start' : 'middle' }, `${num(v)}${v === 0 ? '' : u === 'mi' ? ' mi' : ' km'}`)), cross);
    scrub(svg, (q, e) => { const at = ((q * w - m.l) / (w - m.r - m.l)) * km; if (at < 0 || at > km) { tip.hide(); return; } cross.style.opacity = 1; cross.firstChild.setAttribute('x1', x(at)); cross.firstChild.setAttribute('x2', x(at)); tip.show(e.clientX, e.clientY, `${distance(at, u)} from the west`, codes.map((c, i) => { const l = lines[i], v = at <= l.km ? l.heights[Math.round(at / l.step)] : undefined; return { side: i ? 'b' : 'a', value: v === undefined || v === null ? '–' : height(Math.abs(cap(i, v)), u), name: v === undefined ? `${places[c].name} ends before` : v === null ? `${places[c].name}: open water` : places[c].name }; })); }, () => { tip.hide(); cross.style.opacity = 0; });
    const names = marks.map((k) => h('span', { class: `peak ${k.i ? 'b' : 'a'}` }, k.text, h('i')));
    box.replaceChildren(svg, ...names);
    // Names above their summits, below their deeps, and never on top of each other.
    const spots = [];
    for (const [n, k] of marks.map((q, j) => [names[j], q]).sort((p, q) => p[1].py - q[1].py)) {
      const nw = n.offsetWidth, nh = n.offsetHeight, s = box.clientWidth / w; let px = Math.max(narrow ? 0 : m.l * s + 4, Math.min(w * s - nw, k.px * s - nw / 2)), py = k.under ? k.py * s + 10 : k.py * s - nh - 12;
      for (const o of spots) if (px < o.x + o.w + 8 && px + nw + 8 > o.x && py < o.y + o.h + 6 && py + nh + 6 > o.y) { if (k.px * s >= o.k) px = Math.min(w * s - nw, o.x + o.w + 10); else py = o.y + o.h + 6; }
      spots.push({ x: px, y: py, w: nw, h: nh, k: k.px * s });
      n.style.left = `${px}px`; n.style.top = `${py}px`;
      n.lastChild.style.left = `${Math.max(6, Math.min(nw - 8, k.px * s - px))}px`; n.lastChild.style.height = `${Math.max(0, k.under ? py - k.py * s : k.py * s - py - nh)}px`; n.classList.toggle('under', k.under);
    }
    const stretch = ((tall - m.t - m.b) / (Math.max(1, high - deep) / 1000)) / ((w - m.l - m.r) / km);
    note.textContent = `Each skyline is the highest ground at every step from west to east, as if you stood far to the south. ${stretch >= 2 ? `Heights are drawn ${num(Number(stretch.toPrecision(2)))} times taller than they are: at one scale for both, the mountains would be thinner than a line.` : 'Heights and distances have about the same scale.'}`;
  }

  async function draw(changed) {
    const mine = ++turn, codes = [state.a, state.b];
    if (changed && !['a', 'b', 'units', 'all'].some((k) => changed.has(k))) return;
    box.classList.add('old');
    const lines = await Promise.all(codes.map(skyline));
    if (mine !== turn) return;
    box.classList.remove('old');
    data = { codes, lines, tops: codes.map(peak) };
    const wet = codes.map(isWater), u = state.units, hi = codes.map((c) => (isWater(c) ? places[c].deep : places[c].high));
    const name = (i) => (i ? B : A)(hi[i][0]);
    if (!hi.every(Boolean)) title.replaceChildren('How high ', own(codes[0], codes), ' and ', own(codes[1], codes), ' rise');
    else if (wet[0] !== wet[1]) { const s = wet[0] ? 0 : 1, r = hi[s][1] / hi[1 - s][1]; title.replaceChildren(name(1 - s), r > 1.03 ? ' would disappear in ' : ' would still stick out of ', own(codes[s], codes), ' at its deepest'); } else {
      const top = hi[0][1] >= hi[1][1] ? 0 : 1, r = hi[top][1] / hi[1 - top][1], w = wet[0] ? 'deep' : 'high';
      if (hi[0][0] === hi[1][0]) title.replaceChildren('Both reach their highest point on ', name(0));
      else title.replaceChildren(name(top), r < 1.03 ? ` is about as ${w} as ` : r < 1.95 ? ` is ${num((r - 1) * 100)}% ${w === 'deep' ? 'deeper' : 'higher'} than ` : ` is ${times(r)} times as ${w} as `, name(1 - top));
    }
    const say = codes.map((c, i) => (hi[i] ? `**${hi[i][0]}** in ${named(c)}: ${height(hi[i][1], u)}${wet[i] ? ' below the surface' : ''}` : null)).filter(Boolean).join('. ');
    const away = codes.map((c, i) => (data.tops[i]?.beyond ? ` ${data.tops[i].beyond[0]} lies in the part that is left out here (${farParts(c)}), so the drawing shows ${data.tops[i].name}.` : '')).join('');
    lead.replaceChildren(...rich(`${say}.${away}`));
    keys.replaceChildren(legend(codes));
    chart();
  }
  return { el, draw, name: 'Heights' };
}
