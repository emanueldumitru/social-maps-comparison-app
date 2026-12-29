// People: how close together they live, how old they are, how many there have been.
import { h, rich } from '../ui/dom.js';
import { places, named, isWater } from '../data/places.js';
import { loadWorld, loadSeries, figure, live } from '../data/live.js';
import { num, words, plain } from '../data/format.js';
import { state } from '../state.js';
import { own, fold } from './words.js';
import { linear, ticks, onWidth, legend, tip, scrub } from '../ui/chart.js';

const AGES = ['0–4', '5–9', '10–14', '15–19', '20–24', '25–29', '30–34', '35–39', '40–44', '45–49', '50–54', '55–59', '60–64', '65–69', '70–74', '75–79', '80+'];
const MI2 = 0.38610215854;

/** Spreads n dots over a square so that they keep their distance, the same way every time. */
function spread(n, seed) {
  let s = seed; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const out = [], tries = n > 500 ? 5 : 12;
  for (let i = 0; i < n; i++) { let best = null, far = -1; for (let k = 0; k < tries; k++) { const p = [rnd(), rnd()]; let d = 9; for (const q of out) { const e = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (e < d) { d = e; if (d < far) break; } } if (d > far) { far = d; best = p; } } out.push(best); }
  return out;
}

export function createPeople() {
  const title = h('h2', { id: 'people-h' }), lead = h('p', { class: 'lead' });
  const squares = h('div', { class: 'squares' }), agesBox = h('div', { class: 'plot' }), pastBox = h('div', { class: 'plot' });
  const crowdNote = h('p', { class: 'caption' }), ageKeys = h('div'), pastKeys = h('div'), ageNote = h('p', { class: 'caption' }), pastNote = h('p', { class: 'caption' });
  const el = h('section', { class: 'sheet people', id: 'people', 'aria-labelledby': 'people-h' }, h('div', { class: 'wrap' }, title, lead,
    h('div', { class: 'trio' },
      h('figure', { class: 'crowd' }, h('h3', {}), squares, crowdNote),
      h('figure', {}, h('h3', {}, 'How old they are'), ageKeys, agesBox, ageNote),
      h('figure', { class: 'wide' }, h('h3', {}, 'How their number has changed since 1960'), pastKeys, pastBox, pastNote))));
  let turn = 0, past = null, width = { ages: 0, past: 0 };
  onWidth(agesBox, (w) => { width.ages = w; drawAges(); });
  onWidth(pastBox, (w) => { width.past = w; drawPast(); });

  function drawSquares() {
    const codes = [state.a, state.b], mi = state.units === 'mi', d = codes.map((c) => figure('EN.POP.DNST', c)?.v ?? 0).map((v) => (mi ? v / MI2 : v));
    // A piece of land small enough to count the dots, large enough to have some.
    const unit = [0.01, 0.1, 1, 10, 100, 1000, 10000].findLast((u) => Math.max(...d) * u <= 700) ?? 0.01;
    const names = mi ? { 0.01: '6 acres', 0.1: '64 acres', 1: 'square mile', 10: '10 square miles' } : { 0.01: 'hectare', 0.1: '10 hectares', 1: 'square kilometre', 10: '10 square kilometres' };
    const name = names[unit] ?? `${num(unit)} ${mi ? 'square miles' : 'square kilometres'}`;
    el.querySelector('.crowd h3').textContent = `On an average ${name}`;
    squares.replaceChildren(...codes.map((c, i) => {
      const n = Math.round(d[i] * unit), side = 100, r = Math.max(0.42, Math.min(1.7, 13 / Math.sqrt(Math.max(1, Math.max(...d) * unit)) ));
      const value = d[i] * unit;
      return h('div', { class: i ? 'b' : 'a' }, h('svg', { viewBox: `0 0 ${side} ${side}`, 'aria-hidden': 'true' }, h('path', { d: spread(n, 7 + i * 991).map(([x, y]) => `M${(3 + x * 94).toFixed(1)} ${(3 + y * 94).toFixed(1)}h0`).join(''), 'stroke-width': (r * 2).toFixed(2), 'stroke-linecap': 'round' })), h('p', {}, h('b', {}, value >= 10 ? num(n) : value > 0 ? plain(value) : '0'), ` ${n === 1 ? 'person' : 'people'} in ${named(c)}`));
    }));
    crowdNote.textContent = 'Each dot is one person. In real life they gather in towns, of course.';
  }

  function drawAges() {
    const codes = [state.a, state.b], share = codes.map((c) => live.ages?.share[c]), w = width.ages;
    const ok = share.every(Boolean);
    ageKeys.replaceChildren(ok ? legend(codes) : '');
    if (!ok || !w) { agesBox.replaceChildren(h('p', { class: 'missing' }, 'The World Bank has no ages for at least one of these places.')); ageNote.textContent = ''; return; }
    const row = 17, gap = 2, mid = 52, tall = AGES.length * (row + gap), side = (w - mid) / 2, max = Math.max(...share.flat()), k = linear(0, max, 0, side - 34);
    const parts = AGES.flatMap((age, i) => {
      const y = (AGES.length - 1 - i) * (row + gap), v = share.map((s) => s[i]), len = v.map(k), rr = 4;
      return [
        h('path', { class: 'a', d: `M${side} ${y}h${-(len[0] - rr)}a${rr} ${rr} 0 0 0 ${-rr} ${rr}v${row - 2 * rr}a${rr} ${rr} 0 0 0 ${rr} ${rr}h${len[0] - rr}z` }),
        h('path', { class: 'b', d: `M${side + mid} ${y}h${len[1] - rr}a${rr} ${rr} 0 0 1 ${rr} ${rr}v${row - 2 * rr}a${rr} ${rr} 0 0 1 ${-rr} ${rr}h${-(len[1] - rr)}z` }),
        h('text', { x: side + mid / 2, y: y + row / 2 + 4.5, 'text-anchor': 'middle', class: 'tick' }, age)
      ];
    });
    // Only the longest bar of each side gets its number; the rest is a pointer away.
    share.forEach((s, side_) => { const i = s.indexOf(Math.max(...s)), y = (AGES.length - 1 - i) * (row + gap) + row / 2 + 4.5; parts.push(h('text', { class: 'value', x: side_ ? side + mid + k(s[i]) + 6 : side - k(s[i]) - 6, y, 'text-anchor': side_ ? 'start' : 'end' }, `${num(s[i], 1)}%`)); });
    const svg = h('svg', { viewBox: `0 0 ${w} ${tall}`, width: w, height: tall, role: 'img', 'aria-label': `Share of people by age. ${codes.map((c, i) => `${places[c].name}: ${num(share[i].slice(0, 3).reduce((a, b) => a + b))}% younger than 15, ${num(share[i].slice(13).reduce((a, b) => a + b))}% 65 or older`).join('. ')}.` }, parts);
    svg.addEventListener('pointermove', (e) => { const i = AGES.length - 1 - Math.floor(((e.clientY - svg.getBoundingClientRect().top) / svg.getBoundingClientRect().height) * AGES.length); if (AGES[i]) tip.show(e.clientX, e.clientY, `Aged ${AGES[i]}`, codes.map((c, s) => ({ side: s ? 'b' : 'a', value: `${num(share[s][i], 1)}%`, name: places[c].name }))); });
    svg.addEventListener('pointerleave', tip.hide);
    agesBox.replaceChildren(svg);
    const old = share.map((s) => s.slice(13).reduce((a, b) => a + b)), young = share.map((s) => s.slice(0, 3).reduce((a, b) => a + b)), o = old[0] >= old[1] ? 0 : 1;
    ageNote.textContent = Math.abs(old[0] - old[1]) < 1.5 ? `In both, about ${num((old[0] + old[1]) / 2)} in 100 people are 65 or older.` : `65 or older: ${num(old[o])} in 100 people in ${named(codes[o])}, ${num(old[1 - o])} in ${named(codes[1 - o])}. Children under 15: ${num(young[o])} and ${num(young[1 - o])}.`;
  }

  function drawPast() {
    const codes = [state.a, state.b], w = width.past;
    if (!w || !past) return;
    const lines = codes.map((c) => (past[c] ?? []).map(([y, v]) => [y, v]));
    if (lines.some((l) => l.length < 10)) { pastBox.replaceChildren(h('p', { class: 'missing' }, 'There is no long record for both of these places.')); pastKeys.replaceChildren(); pastNote.textContent = ''; return; }
    const y0 = Math.max(lines[0][0][0], lines[1][0][0]), base = lines.map((l) => l.find(([y]) => y === y0)[1]), rel = lines.map((l, i) => l.filter(([y]) => y >= y0).map(([y, v]) => [y, (v / base[i]) * 100, v]));
    const last = Math.max(...rel.map((l) => l.at(-1)[0])), all = rel.flat().map((p) => p[1]), m = { l: 46, r: 14, t: 14, b: 26 }, tall = w < 560 ? 240 : 300;
    const lo = Math.min(...all), hi = Math.max(...all), t = ticks(Math.min(lo, 100), hi, 5), x = linear(y0, last, m.l, w - m.r - (w < 560 ? 0 : 120)), y = linear(Math.min(t[0], lo), Math.max(hi, t.at(-1)), tall - m.b, m.t);
    const x1 = x(last), path = (l) => l.map(([a, b], i) => `${i ? 'L' : 'M'}${x(a).toFixed(1)} ${y(b).toFixed(1)}`).join('');
    const ends = rel.map((l) => y(l.at(-1)[1])), push = Math.abs(ends[0] - ends[1]) < 20 ? (20 - Math.abs(ends[0] - ends[1])) / 2 : 0;
    const cross = h('g', { class: 'cross' }, h('line', { y1: m.t, y2: tall - m.b }), h('circle', { class: 'a', r: 4.5 }), h('circle', { class: 'b', r: 4.5 }));
    const svg = h('svg', { viewBox: `0 0 ${w} ${tall}`, width: w, height: tall, role: 'img', tabindex: '0', 'aria-label': `Population since ${y0}, with ${y0} as 100. ${codes.map((c, i) => `${places[c].name}: ${num(rel[i].at(-1)[1])} in ${last}`).join(', ')}.` },
      t.map((v) => h('g', { class: v === 100 ? 'grid base' : 'grid' }, h('line', { x1: m.l, x2: x1, y1: y(v), y2: y(v) }), h('text', { class: 'tick', x: m.l - 8, y: y(v) + 4.5, 'text-anchor': 'end' }, num(v)))),
      ticks(y0, last, w < 560 ? 3 : 7).filter((v) => Number.isInteger(v)).map((v) => h('text', { class: 'tick', x: x(v), y: tall - 6, 'text-anchor': 'middle' }, String(v))),
      rel.map((l, i) => h('path', { class: `line ${i ? 'b' : 'a'}`, d: path(l) })),
      rel.map((l, i) => h('circle', { class: `end ${i ? 'b' : 'a'}`, cx: x(l.at(-1)[0]), cy: ends[i], r: 4.5 })),
      w < 560 ? null : rel.map((l, i) => h('text', { class: 'value', x: x1 + 12, y: ends[i] + 4.5 + (ends[i] >= ends[1 - i] ? push : -push) }, `${places[codes[i]].name.length > 13 ? '' : `${places[codes[i]].name} `}${num(l.at(-1)[1])}`)), cross);
    const at = (year) => { const px = x(year); cross.style.opacity = 1; cross.children[0].setAttribute('x1', px); cross.children[0].setAttribute('x2', px); return rel.map((l, i) => { const p = l.reduce((q, r) => (Math.abs(r[0] - year) < Math.abs(q[0] - year) ? r : q)); cross.children[i + 1].setAttribute('cx', px); cross.children[i + 1].setAttribute('cy', y(p[1])); return { side: i ? 'b' : 'a', value: words(p[2]), name: places[codes[i]].name }; }); };
    let here = last;
    const reveal = (year, cx, cy) => { here = Math.max(y0, Math.min(last, year)); tip.show(cx, cy, String(here), at(here)); };
    scrub(svg, (f, e) => reveal(Math.round(y0 + ((f * w - m.l) / (x1 - m.l)) * (last - y0)), e.clientX, e.clientY), () => { tip.hide(); cross.style.opacity = 0; });
    svg.addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1, Home: -99, End: 99 }[e.key]; if (!d) return; e.preventDefault(); const r = svg.getBoundingClientRect(); reveal(here + d, r.left + x(Math.max(y0, Math.min(last, here + d))) * (r.width / w), r.top + r.height / 2); });
    pastBox.replaceChildren(svg);
    pastKeys.replaceChildren(legend(codes));
    pastNote.textContent = `The number of people in ${y0} counts as 100 for both, so the lines show growth, not size.`;
  }

  const pace = (code) => {
    const p = figure('SP.POP.TOTL', code)?.v, g = figure('SP.POP.GROW', code)?.v; if (!p || g === undefined || Math.abs(g) < 0.01) return null;
    const s = 31557600 / Math.abs((p * g) / 100), n = Math.max(1, Math.round(s < 90 ? s : s < 5400 ? s / 60 : s < 129600 ? s / 3600 : s / 86400)), w = s < 90 ? 'second' : s < 5400 ? 'minute' : s < 129600 ? 'hour' : 'day';
    return `${g > 0 ? 'gains' : 'loses'} ${s < 1.5 ? (s < 0.67 ? `${Math.round(1 / s)} people a second` : 'about one person a second') : `one person every ${n === 1 ? '' : `${n} `}${w}${n === 1 ? '' : 's'}`}`;
  };

  async function draw(changed) {
    const mine = ++turn, codes = [state.a, state.b];
    el.hidden = codes.some((c) => isWater(c) || c === 'ATA'); if (el.hidden) return;
    try { await loadWorld(); } catch { title.textContent = 'People'; lead.textContent = 'The live figures can’t be reached right now. Try again in a minute.'; el.querySelector('.trio').hidden = true; return; }
    if (mine !== turn) return;
    el.querySelector('.trio').hidden = false;
    const p = codes.map((c) => figure('SP.POP.TOTL', c)?.v ?? 0), d = codes.map((c, i) => figure('EN.POP.DNST', c)?.v ?? p[i] / places[c].area), more = p[0] >= p[1] ? 0 : 1, dense = d[0] >= d[1] ? 0 : 1, rp = p[more] / p[1 - more], rd = d[dense] / d[1 - dense];
    title.replaceChildren(own(codes[more], codes, true), rp < 1.05 ? ' has about as many people as ' : ` has ${fold(rp)} many people as `, own(codes[1 - more], codes), ...(rd < 1.08 ? [' and is just as crowded'] : more === dense ? [` and is ${fold(rd)} crowded`] : [', which is ', `${fold(rd)} crowded`]));
    const speeds = codes.map(pace), said = codes.map((c, i) => (speeds[i] ? `${named(c, true)} ${speeds[i]}.` : '')).filter(Boolean).join(' ');
    lead.replaceChildren(...rich(`**${words(p[0])}** people live in ${named(codes[0])}, **${words(p[1])}** in ${named(codes[1])}. ${said}`));
    drawSquares(); drawAges();
    if (!changed || changed.has('a') || changed.has('b') || changed.has('all')) { pastBox.classList.add('old'); const s = await loadSeries('SP.POP.TOTL', codes).catch(() => null); if (mine !== turn) return; past = s ?? {}; pastBox.classList.remove('old'); }
    drawPast();
  }
  return { el, draw, name: 'People' };
}
