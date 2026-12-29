// Every figure of both places, drawn against every country of the world.
import { h, icon, rich } from '../ui/dom.js';
import { METRICS, isBank } from '../../shared/metrics.js';
import { places, named, isWater, isCountry } from '../data/places.js';
import { loadWorld, loadSeries, figure, ranked, standing, live } from '../data/live.js';
import { show, label } from '../data/figures.js';
import { num, ago } from '../data/format.js';
import { state } from '../state.js';
import { own } from './words.js';
import { linear, ticks, onWidth, legend, tip, scrub } from '../ui/chart.js';

const far = (m) => m.log || ['people', 'area', '$'].includes(m.unit);
/** Where a value goes on a strip from 0 to 1: evenly, or by how many times larger when countries lie far apart. */
function stripScale(m, values) {
  const lo = Math.min(...values), hi = Math.max(...values);
  if (m.signed) { const s = [...values].map(Math.abs).sort((a, b) => a - b)[Math.floor(values.length / 2)] || 1, f = (v) => Math.asinh(v / s); const g = linear(f(lo), f(hi), 0, 1); return (v) => g(f(v)); }
  if (far(m) && hi > 0) { const least = Math.min(...values.filter((v) => v > 0)), f = (v) => Math.log(Math.max(v, least)); const g = linear(f(least), f(hi), 0, 1); return (v) => g(f(v)); }
  return linear(lo, hi, 0, 1);
}

export function createEverything() {
  const title = h('h2', { id: 'figures-h' }), lead = h('p', { class: 'lead' }), table = h('table', { class: 'figures' }), save = h('button', { type: 'button', class: 'button plain', onclick: download }, icon('download'), 'Save as a spreadsheet (CSV)');
  const el = h('section', { class: 'sheet everything', id: 'figures', 'aria-labelledby': 'figures-h' }, h('div', { class: 'wrap' }, title, lead, table, h('p', { class: 'after' }, save)));
  const slim = matchMedia('(max-width: 860px)');
  let turn = 0, rows = [], open = new Set();
  slim.addEventListener('change', () => { if (rows.length) draw(); });

  /** The one thing they share most and the one that sets them apart most, by their places among all countries. */
  /** What they share most and least, by where they stand among all countries. Totals are left out: two giants can be neighbours in the ranking and still be worlds apart. */
  function extremes(codes) {
    const gaps = METRICS.filter((m) => m.sum !== 'sum' && m.sum !== 'max').map((m) => { const s = codes.map((c) => standing(m.id, c)); return s.every(Boolean) && s[0].of > 60 ? [Math.abs(s[0].place - s[1].place) / s[0].of, m] : null; }).filter(Boolean).sort((a, b) => a[0] - b[0]);
    return gaps.length > 5 ? [gaps[0][1], gaps.at(-1)[1]] : null;
  }

  function strip(m, codes, found) {
    const all = ranked(m.id), values = [...all.map(([, v]) => v), ...found.filter(Boolean).map((f) => f.v)];
    if (all.length < 5) return null;
    const x = stripScale(m, values), W = 1000;
    const svg = h('svg', { viewBox: `0 0 ${W} 30`, preserveAspectRatio: 'none', 'aria-hidden': 'true' }, h('path', { d: all.map(([, v]) => `M${(x(v) * W).toFixed(1)} 9V21`).join('') }));
    const marks = found.map((f, i) => (f ? h('i', { class: i ? 'b' : 'a', style: { left: `${(x(f.v) * 100).toFixed(2)}%` } }) : null));
    const box = h('div', { class: 'strip' }, svg, marks);
    // The country nearest to the pointer, by name.
    scrub(box, (at, e) => {
      let best = null, d = Infinity; for (const [c, v] of all) { const k = Math.abs(x(v) - at); if (k < d) { d = k; best = [c, v]; } }
      const side = best[0] === codes[0] ? 'a' : best[0] === codes[1] ? 'b' : null, s = standing(m.id, best[0]);
      tip.show(e.clientX, e.clientY, `${num(s.place)} of ${num(s.of)}`, [{ side, value: show(m, best[1], state.units), name: places[best[0]].name }]);
    }, tip.hide);
    return box;
  }

  const source = (m) => (m.still ? 'Wikidata and national statistics' : isBank(m.id) ? 'World Bank' : m.id === 'owid:hdi' ? 'UNDP, via Our World in Data' : 'International Monetary Fund');

  /** What opens under a row: how it changed, and who leads. */
  function more(m, codes) {
    const plot = h('div', { class: 'plot' }), all = ranked(m.id), name = ([c, v]) => `${places[c].name} (${show(m, v, state.units, { bare: true })})`;
    const world = live.metrics?.[m.id]?.world, fetched = live.metrics?.[m.id]?.fetched, u = state.units;
    const say = codes.map((c) => { const s = standing(m.id, c), year = figure(m.id, c)?.year; return s ? `**${places[c].name}** is number ${num(s.place)} of ${num(s.of)}${year && !m.still ? ` (${year})` : ''}` : isCountry(c) ? `**${places[c].name}** has no figure` : `**${places[c].name}** is put together from its countries`; });
    const text = h('div', { class: 'told' },
      h('p', {}, ...rich(`${say.join('. ')}.`)),
      all.length > 8 ? h('p', {}, ...rich(`**Highest:** ${all.slice(-3).reverse().map(name).join(', ')}. **Lowest:** ${all.slice(0, 3).map(name).join(', ')}.`)) : null,
      Number.isFinite(world) ? h('p', {}, ...rich(`**World:** ${show(m, world, u)}`)) : null,
      h('p', { class: 'quiet' }, `${source(m)}${fetched ? `, last checked ${ago(fetched)}` : ''}.${far(m) || m.signed ? ' On the strip above, equal steps mean equal multiples.' : ''}`));
    if (m.still) return h('div', { class: 'more' }, text);
    const keys = h('div'), chart = h('div', { class: 'past' }, keys, plot);
    loadSeries(m.id, codes).then((s) => { let w0 = 0; const draw = (w) => { w0 = w; history(plot, keys, m, codes, s, w0); }; onWidth(plot, draw); }, () => plot.replaceChildren(h('p', { class: 'missing' }, 'The history can’t be reached right now.')));
    return h('div', { class: 'more' }, chart, text);
  }

  function history(box, keys, m, codes, s, w) {
    const lines = codes.map((c) => s[c] ?? []), all = lines.flat();
    if (all.length < 2) { box.replaceChildren(h('p', { class: 'missing' }, 'There are too few years to draw a line.')); return; }
    const y0 = Math.min(...all.map((p) => p[0])), y1 = Math.max(...all.map((p) => p[0])), lo = Math.min(...all.map((p) => p[1])), hi = Math.max(...all.map((p) => p[1])), tall = 250, pad = { l: 78, r: 14, t: 12, b: 26 };
    const log = lo > 0 && hi / lo > 14 && far(m), x = linear(y0, y1, pad.l, w - pad.r);
    let marks, y;
    if (log) { const L = Math.log10(lo), H = Math.log10(hi); marks = []; for (let e = Math.floor(L); e <= Math.ceil(H); e++) for (const k of H - L > 2.2 ? [1] : [1, 3]) { const v = k * 10 ** e; if (v >= lo * 0.95 && v <= hi * 1.05) marks.push(v); } const f = linear(L, H, tall - pad.b, pad.t); y = (v) => f(Math.log10(v)); }
    else { const from = m.signed || lo < 0 ? lo : lo > hi * 0.55 && m.unit !== 'people' ? lo : 0; marks = ticks(from, hi, 4); y = linear(Math.min(from, marks[0] ?? from), Math.max(hi, marks.at(-1) ?? hi), tall - pad.b, pad.t); }
    const path = (l) => l.map(([a, v], i) => `${i ? 'L' : 'M'}${x(a).toFixed(1)} ${y(log ? Math.max(v, lo) : v).toFixed(1)}`).join('');
    const cross = h('g', { class: 'cross' }, h('line', { y1: pad.t, y2: tall - pad.b }), h('circle', { class: 'a', r: 4.5 }), h('circle', { class: 'b', r: 4.5 }));
    const svg = h('svg', { viewBox: `0 0 ${w} ${tall}`, width: w, height: tall, role: 'img', 'aria-label': `${label(m, state.units)} from ${y0} to ${y1}. ${codes.map((c, i) => (lines[i].length ? `${places[c].name}: ${show(m, lines[i][0][1], state.units)} to ${show(m, lines[i].at(-1)[1], state.units)}` : `${places[c].name}: no record`)).join('. ')}.` },
      marks.map((v) => h('g', { class: 'grid' }, h('line', { x1: pad.l, x2: w - pad.r, y1: y(v), y2: y(v) }), h('text', { class: 'tick', x: pad.l - 9, y: y(v) + 4.5, 'text-anchor': 'end' }, show(m, v, state.units, { bare: true })))),
      ticks(y0, y1, w < 500 ? 3 : 6).filter(Number.isInteger).map((v) => h('text', { class: 'tick', x: x(v), y: tall - 5, 'text-anchor': v === y0 ? 'start' : 'middle' }, String(v))),
      lines.map((l, i) => (l.length > 1 ? h('path', { class: `line ${i ? 'b' : 'a'}`, d: path(l) }) : null)),
      lines.map((l, i) => (l.length ? h('circle', { class: `end ${i ? 'b' : 'a'}`, cx: x(l.at(-1)[0]), cy: y(l.at(-1)[1]), r: 4.5 }) : null)), cross);
    scrub(svg, (f, e) => {
      const year = Math.max(y0, Math.min(y1, Math.round(y0 + ((f * w - pad.l) / (w - pad.l - pad.r)) * (y1 - y0)))), px = x(year);
      cross.style.opacity = 1; cross.children[0].setAttribute('x1', px); cross.children[0].setAttribute('x2', px);
      const at = lines.map((l, i) => { const p = l.find(([a]) => a === year), dot = cross.children[i + 1]; dot.style.display = p ? '' : 'none'; if (p) { dot.setAttribute('cx', px); dot.setAttribute('cy', y(p[1])); } return { side: i ? 'b' : 'a', value: p ? show(m, p[1], state.units) : '–', name: places[codes[i]].name }; });
      tip.show(e.clientX, e.clientY, String(year), at);
    }, () => { tip.hide(); cross.style.opacity = 0; });
    box.replaceChildren(svg);
    keys.replaceChildren(legend(codes));
  }

  function toggle(m, button, row, codes) {
    const was = button.getAttribute('aria-expanded') === 'true';
    button.setAttribute('aria-expanded', String(!was)); row.classList.toggle('open', !was);
    if (was) { open.delete(m.id); row.nextElementSibling?.remove(); return; }
    open.add(m.id);
    row.after(h('tr', { class: 'under' }, h('td', { colspan: 5, id: `more-${m.key}` }, more(m, codes))));
  }

  async function draw(changed) {
    const mine = ++turn, codes = [state.a, state.b], u = state.units;
    el.hidden = codes.some(isWater); if (el.hidden) return;
    try { await loadWorld(); } catch { title.textContent = 'Every figure'; lead.textContent = 'The live figures can’t be reached right now. Try again in a minute.'; table.replaceChildren(); save.hidden = true; return; }
    if (mine !== turn) return;
    if (changed?.has('a') || changed?.has('b')) open = new Set();
    save.hidden = false;
    rows = METRICS.map((m) => ({ m, found: codes.map((c) => figure(m.id, c)) })).filter((r) => r.found.some(Boolean));
    const both = rows.filter((r) => r.found.every(Boolean)).length, e = extremes(codes);
    if (e) title.replaceChildren(own(codes[0], codes, true), ' and ', own(codes[1], codes), ` are most alike in ${e[0].said} and furthest apart in ${e[1].said}`);
    else title.replaceChildren(`${both} figures for `, own(codes[0], codes), ' and ', own(codes[1], codes), ', side by side');
    lead.textContent = `${slim.matches ? '' : `Each thin line on a strip is a country, from the lowest on the left to the highest on the right. The two marks are ${named(codes[0])} and ${named(codes[1])}. `}Select a figure to see how it changed and who leads.`;
    const groups = [...new Set(rows.map((r) => r.m.group))];
    table.replaceChildren(
      h('caption', { class: 'hush' }, `${rows.length} figures for ${named(codes[0])} and ${named(codes[1])}`),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Figure'), ['a', 'b'].map((side, i) => h('th', { scope: 'col', class: `v ${side}` }, h('span', {}, h('i'), places[codes[i]].name))), h('th', { scope: 'col', class: 's' }, 'Among all countries'), h('th', { scope: 'col', class: 'y' }, 'Year'))),
      ...groups.map((g) => h('tbody', {}, h('tr', { class: 'group' }, h('th', { colspan: 5, scope: 'rowgroup' }, g)), rows.filter((r) => r.m.group === g).map(({ m, found }) => {
        const years = [...new Set(found.filter(Boolean).map((f) => f.year).filter(Boolean))], apart = !m.still && years.length > 1;
        const button = h('button', { type: 'button', 'aria-expanded': 'false', 'aria-controls': `more-${m.key}` }, h('span', {}, label(m, u)), icon('down'));
        const row = h('tr', {}, h('th', { scope: 'row' }, button), found.map((f, i) => h('td', { class: `v ${i ? 'b' : 'a'}` }, f ? [show(m, f.v, u, { brief: slim.matches }), slim.matches && apart ? h('small', {}, `in ${f.year}`) : null] : h('span', { class: 'quiet' }, slim.matches ? '–' : 'no figure'))), h('td', { class: 's' }, strip(m, codes, found)), h('td', { class: 'y' }, m.still ? '' : apart ? `${found[0].year}, ${found[1].year}` : String(years[0] ?? '')));
        button.addEventListener('click', () => toggle(m, button, row, codes));
        return row;
      }))));
    for (const id of open) { const r = rows.find((x) => x.m.id === id), b = r && table.querySelector(`[aria-controls="more-${r.m.key}"]`); if (b) { const row = b.closest('tr'); b.setAttribute('aria-expanded', 'true'); row.classList.add('open'); row.after(h('tr', { class: 'under' }, h('td', { colspan: 5, id: `more-${r.m.key}` }, more(r.m, codes)))); } }
  }

  function download() {
    const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v)), [a, b] = [state.a, state.b].map((c) => places[c].name);
    const unit = { people: 'people', density: 'people per km²', '%': '%', '%/yr': '% a year', each: '', 'people/yr': 'people', years: 'years', index: '', $: 'US dollars', area: 'km²', height: 'm', rain: 'mm', t: 'tonnes' };
    const lines = [['Figure', 'Unit', a, `Year (${a})`, b, `Year (${b})`, 'Source'], ...rows.map(({ m, found }) => [m.name, unit[m.unit] ?? '', found[0]?.v ?? '', found[0]?.year ?? '', found[1]?.v ?? '', found[1]?.year ?? '', source(m)])];
    const link = h('a', { href: URL.createObjectURL(new Blob(['\ufeff', lines.map((l) => l.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })), download: `${a} and ${b}.csv`.toLowerCase().replaceAll(' ', '-') });
    link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  }
  return { el, draw, name: 'Figures' };
}
