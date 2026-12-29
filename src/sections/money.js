// Money: what a person produces, what is left of a wage, what one currency buys.
import { h, rich } from '../ui/dom.js';
import { places, named, isWater } from '../data/places.js';
import { loadWorld, figure, live } from '../data/live.js';
import { num, words, pct, day } from '../data/format.js';
import { state } from '../state.js';
import { own, fold } from './words.js';
import { times } from '../data/format.js';

const PERSON = 'M5 4.300a2.300 2.300 0 1 0-.01 0zM1.400 12.200C1.400 8 2.300 5.500 5 5.500s3.600 2.500 3.600 6.700l-1.500.2-.4 5.600H3.300l-.4-5.600z';

/** Money in a currency: '9,968 lei' stays '9,968 RON', so that nobody has to guess the symbol. */
const cash = (v, code) => `${num(v)}\u00a0${code}`;

/** The year of a figure, where it is old enough to matter. */
const since = (id, code) => { const y = figure(id, code)?.year; return y < live.metrics[id].year - 2 ? ` (${y})` : ''; };

export function createMoney() {
  const title = h('h2', { id: 'money-h' }), lead = h('p', { class: 'lead' }), worth = h('figure', { class: 'worth' }), wages = h('figure', { class: 'wages' }), rate = h('div', { class: 'rate' });
  const el = h('section', { class: 'sheet money', id: 'money', 'aria-labelledby': 'money-h' }, h('div', { class: 'wrap' }, title, lead, worth, h('div', { class: 'split' }, wages, rate)));
  let turn = 0;

  function people(codes, v) {
    const rich_ = v[0] >= v[1] ? 0 : 1, r = v[rich_] / v[1 - rich_], n = Math.min(120, r), size = n > 60 ? 16 : n > 24 ? 22 : n > 9 ? 32 : 46;
    const figures = (count, side) => h('svg', { class: side, viewBox: `0 0 ${Math.ceil(count) * 10} 19`, style: { height: `${size * 1.9}px` }, 'aria-hidden': 'true' },
      Array.from({ length: Math.ceil(count) }, (_, i) => { const part = Math.min(1, count - i), id = `cut-${side}-${i}`; return h('g', { transform: `translate(${i * 10} 0)` }, part < 0.985 ? h('path', { d: PERSON, class: 'faint' }) : null, part < 0.985 ? h('clipPath', { id }, h('rect', { x: 0, y: -1, width: 1.4 + 7.2 * part, height: 21 })) : null, h('path', { d: PERSON, 'clip-path': part < 0.985 ? `url(#${id})` : null })); }));
    // Long rows break into lines of ten.
    const rows = (count, side) => { const per = n > 60 ? 30 : n > 24 ? 15 : 10, out = []; for (let left = count; left > 0.001; left -= per) out.push(figures(Math.min(per, left), side)); return h('div', { class: 'row' }, out); };
    const S = ['a', 'b'];
    worth.replaceChildren(
      h('div', { class: 'scales' }, rows(1, S[rich_]), h('span', { class: 'equals' }, '='), rows(n, S[1 - rich_])),
      h('figcaption', {}, ...rich(`Economic output per person: **$${num(v[rich_])}** in ${named(codes[rich_])}${since('NY.GDP.PCAP.CD', codes[rich_])}, **$${num(v[1 - rich_])}** in ${named(codes[1 - rich_])}${since('NY.GDP.PCAP.CD', codes[1 - rich_])}.${r > 120 ? ' Only 120 of them fit here.' : ''}`)));
    return { rich_, r };
  }

  function slips(codes) {
    const list = codes.map((c) => live.pay?.[c]);
    if (!list.some(Boolean)) { wages.hidden = true; return; }
    wages.hidden = false;
    const one = (code, i) => {
      const w = list[i], side = i ? 'b' : 'a', c = places[code].currencies?.[0]?.code ?? '';
      if (!w) return h('div', { class: `slip ${side} none` }, h('h4', {}, places[code].name), h('p', {}, Object.values(live.pay ?? {}).some((x) => x.from === 'OECD') ? 'Neither the OECD nor Eurostat follows wages here.' : 'The OECD’s table of wages can’t be reached right now.'));
      const net = (w.net / w.gross) * 100, social = w.social ?? 0, tax = Math.max(0, 100 - net - social), usd = live.rates?.usd[c] ? w.net / 12 / live.rates.usd[c] : null;
      const part = (k, v, text) => (v < 0.05 ? null : h('span', { class: k, style: { width: `${v}%` }, title: `${text}: ${pct(v)}` }, v > 9 ? h('b', {}, pct(v, 0)) : null));
      return h('div', { class: `slip ${side}` }, h('h4', {}, places[code].name),
        h('div', { class: 'bar_' }, part('net', net, 'Paid out'), part('tax', tax, 'Income tax'), part('social', social, 'Social security')),
        h('p', {}, ...rich(w.net >= w.gross ? `Paid **${cash(Math.round(w.gross / 12), c)}** a month${usd && c !== 'USD' ? `, about $${num(Math.round(usd / 10) * 10)}` : ''}. The OECD counts no income tax and no social security on a wage of this size.` : `Paid **${cash(Math.round(w.gross / 12), c)}** a month before tax, of which **${cash(Math.round(w.net / 12), c)}** arrive${usd && c !== 'USD' ? `, about $${num(Math.round(usd / 10) * 10)}` : ''}. ${pct(tax, 0)} goes to income tax, ${pct(social, 0)} to social security.`)));
    };
    wages.replaceChildren(h('h3', {}, 'What is left of an average wage'), h('p', { class: 'keys tints' }, h('span', { class: 'net' }, h('i'), 'Paid out'), h('span', { class: 'tax' }, h('i'), 'Income tax'), h('span', { class: 'social' }, h('i'), 'Social security')), ...codes.map(one),
      h('figcaption', { class: 'caption' }, `A single person without children on the average full-time wage, ${[...new Set(list.filter(Boolean).map((w) => w.year))].join(' and ')}. What the employer pays on top is not included, nor are compulsory payments into private pension or health funds.`));
  }

  function exchange(codes) {
    const [x, y] = codes.map((c) => places[c].currencies?.[0]), usd = live.rates?.usd, bits = [];
    if (x && y && usd?.[x.code] && usd?.[y.code]) {
      if (x.code === y.code) bits.push(h('div', {}, h('h3', {}, 'One currency'), h('p', {}, `Both pay with the ${x.name.replace(/^[A-Z](?=[a-z]+$)/, (s) => s.toLowerCase())}.`)));
      else {
        const r = usd[y.code] / usd[x.code], base = r >= 0.1 ? 1 : 10 ** Math.ceil(-Math.log10(r)), v = r * base;
        const nice = (n) => num(n, n >= 1000 ? 0 : n >= 100 ? 1 : n >= 1 ? 2 : 3);
        bits.push(h('div', {}, h('h3', {}, 'Exchange rate today'), h('p', { class: 'big' }, h('span', { class: 'a' }, `${num(base)} ${x.code}`), ' buys ', h('span', { class: 'b' }, `${nice(v)} ${y.code}`)), h('p', { class: 'quiet' }, `${x.name} to ${y.name}, ${day(live.rates.day)}`)));
      }
    }
    const tax = codes.map((c) => live.corporate?.[c]);
    if (tax.some(Boolean)) bits.push(h('div', {}, h('h3', {}, 'Tax on company profits'), h('dl', { class: 'two' }, codes.map((c, i) => h('div', { class: i ? 'b' : 'a' }, h('dt', {}, places[c].name), h('dd', { class: tax[i] ? null : 'none' }, tax[i] ? pct(tax[i].rate, tax[i].rate % 1 ? 1 : 0) : 'not listed'))))));
    const pace = [['imf:NGDP_RPCH', 'Growth in'], ['imf:PCPIPCH', 'Inflation in'], ['imf:GGXWDG_NGDP', 'Public debt, share of GDP in']].map(([id, name]) => { const f = codes.map((c) => figure(id, c)), year = Math.max(...f.map((x) => x?.year ?? 0)); return f.some(Boolean) ? h('div', {}, h('h3', {}, `${name} ${year}`), h('dl', { class: 'two' }, codes.map((c, i) => h('div', { class: i ? 'b' : 'a' }, h('dt', {}, places[c].name), h('dd', { class: f[i] ? null : 'none' }, f[i] ? [pct(f[i].v, id.endsWith('GDP') ? 0 : 1), f[i].year < year ? h('small', {}, ` in ${f[i].year}`) : null] : 'not listed'))))) : null; });
    rate.replaceChildren(...bits, ...pace.filter(Boolean));
  }

  async function draw() {
    const mine = ++turn, codes = [state.a, state.b];
    el.hidden = codes.some((c) => isWater(c) || c === 'ATA'); if (el.hidden) return;
    try { await loadWorld(); } catch { title.textContent = 'Money'; lead.textContent = 'The live figures can’t be reached right now. Try again in a minute.'; for (const x of [worth, wages, rate]) x.replaceChildren(); return; }
    if (mine !== turn) return;
    const v = codes.map((c) => figure('NY.GDP.PCAP.CD', c)?.v);
    if (v.every(Boolean)) {
      worth.hidden = false;
      const { rich_, r } = people(codes, v), R = codes[rich_], P = codes[1 - rich_];
      if (r < 1.08) title.replaceChildren('People in ', own(codes[0], codes), ' and ', own(codes[1], codes), ' produce about the same');
      else if (r < 9.5 && Math.abs(r - Math.round(r)) / r > 0.06) title.replaceChildren(
        // Whole people only where the figure is close to a whole number.
        'One person in ', own(R, codes), r < 1.45 ? ` produces ${num((r - 1) * 100)}% more than one in ` : ` produces ${fold(r)} much as one in `, own(P, codes));
      else title.replaceChildren('One person in ', own(R, codes), ` produces as much as ${times(Math.round(r))} in `, own(P, codes));
      const l = codes.map((c) => figure('NY.GDP.PCAP.PP.CD', c)?.v), k = l.every(Boolean) ? l[rich_] / l[1 - rich_] : null, g = codes.map((c) => figure('NY.GDP.MKTP.CD', c)?.v);
      const home = 'ounted in what money buys at home, ', to = (x) => `**${num(x, 1)}\u00a0to\u00a01**`;
      const even = r < 1.08, ahead = (c, x) => `Prices differ, though: c${home}it is ${named(c)} that is ahead, ${to(x)}. `;
      const prices = !k ? '' : k < 0.95 ? ahead(P, 1 / k) : even ? (k > 1.08 ? ahead(R, k) : '') : k <= 1.05 ? `Prices differ, though: c${home}there is **hardly any gap**. `
        : Math.abs(k / r - 1) < 0.08 ? `C${home}the gap is about the same. ` : k > r ? `C${home}the gap is even wider: ${to(k)}. ` : `Prices differ, though: c${home}the gap is ${to(k)}. `;
      lead.replaceChildren(...rich(`${prices}${g.every(Boolean) ? `The whole economy: **$${words(g[0])}**${since('NY.GDP.MKTP.CD', codes[0])} and **$${words(g[1])}**${since('NY.GDP.MKTP.CD', codes[1])} a year.` : ''}`));
    } else { worth.hidden = true; const gone = codes.filter((_, i) => !v[i]); title.replaceChildren(gone[1] ? 'There are no figures for the economies of ' : 'There’s no figure for the economy of ', own(gone[0], codes), ...(gone[1] ? [' and ', own(gone[1], codes)] : [])); lead.textContent = `Neither the World Bank nor the IMF publishes ${gone[1] ? 'any' : 'one'}.`; }
    slips(codes); exchange(codes);
  }
  return { el, draw, name: 'Money' };
}
