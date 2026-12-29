// The two places themselves: names, neighbours, languages, who leads them.
import { h, flag, rich } from '../ui/dom.js';
import { places, index, named, isWater, isCountry } from '../data/places.js';
import { loadWorld, loadBrief, live } from '../data/live.js';
import { words, num, over, areaWords, height, distance, day } from '../data/format.js';
import { state, set } from '../state.js';
import { own } from './words.js';

const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const small = (s) => s.replace(/^[A-Z](?=[a-z])/, (c) => c); // currencies keep the capital of their country

/** Neighbours only through a part that lies elsewhere. */
const VIA = { 'BRA,FRA': 'in French Guiana', 'FRA,SUR': 'in French Guiana', 'ESP,MAR': 'at Ceuta and Melilla', 'POL,RUS': 'at Kaliningrad', 'LTU,RUS': 'at Kaliningrad', 'AZE,TUR': 'at Nakhchivan', 'EGY,PSE': 'at Gaza' };

/** What they have in common, in one line. */
function common(codes) {
  const [a, b] = codes.map((c) => places[c]), A_ = own(codes[0], codes, true), B_ = own(codes[1], codes);
  // Seas: how much water that is. Continents: who belongs to them.
  const wet = codes.map(isWater), sea = wet.indexOf(true), big = codes.findIndex((c) => places[c].kind === 'continent');
  if (wet[0] && wet[1]) { const more = a.volume >= b.volume ? 0 : 1, r = places[codes[more]].volume / places[codes[1 - more]].volume; return [own(codes[more], codes, true), r < 1.1 ? ' holds about as much water as ' : ` holds ${over(r)} as much water as `, own(codes[1 - more], codes)]; }
  if (sea >= 0) { const km = places[codes[sea]].volume / places[codes[1 - sea]].area; return [own(codes[sea], codes, true), ' could cover ', own(codes[1 - sea], codes), ` with ${km >= 9.95 ? distance(Math.round(km), state.units) : height(km * 1000 >= 100 ? Math.round(km * 100) * 10 : Math.round(km * 1000), state.units)} of water`]; }
  if (big >= 0) {
    const n = (c) => places[c].members?.length ?? 0, union = (c) => c === 'EUU';
    if (n(codes[0]) && n(codes[1])) { const more = n(codes[0]) >= n(codes[1]) ? 0 : 1; return [own(codes[more], codes, true), ` has ${n(codes[more])} ${union(codes[more]) ? 'member countries' : 'countries and territories'}, `, own(codes[1 - more], codes), ` ${n(codes[1 - more])}`]; }
    const one = codes[1 - big], all = codes[big];
    if (n(all)) return places[all].members.includes(one) ? [own(one, codes, true), ` is one of ${n(all)} ${union(all) ? 'countries' : 'countries and territories'} in `, own(all, codes)] : [own(all, codes, true), ` has ${n(all)} ${union(all) ? 'member countries' : 'countries and territories'}, and `, own(one, codes), ' is not among them'];
    return ['A little about ', own(codes[0], codes), ' and ', own(codes[1], codes)];
  }
  const touch = a.borders?.includes(codes[1]), tongue = (a.languages ?? []).filter((l) => b.languages?.includes(l));
  const pair = [...codes].sort().join(), where = VIA[pair];
  if (pair === 'CAN,GRL') return [A_, ' and ', B_, ' agreed on a border across Hans Island in 2022']; // signed; whether it is in force yet is not published
  const border = ` share a border${where ? ` ${where}` : ''}`;
  // Two places speak a language when it is the only official one of both. Otherwise it is one they have in common.
  const speak = a.languages?.length === 1 && b.languages?.length === 1, shared = tongue.length > 2 ? `${num(tongue.length)} official languages` : `${tongue.length > 1 ? 'two official languages' : 'an official language'}, ${list(tongue)}`;
  if (touch && tongue.length) return [A_, ' and ', B_, speak ? `${border} and speak ${tongue[0]}` : `${border} and ${shared}`];
  if (touch) return [A_, ' and ', B_, `${border}, but no official language`];
  if (tongue.length) return [A_, ' and ', B_, speak ? ` both speak ${tongue[0]}, without sharing a border` : ` share ${shared}, but no border`];
  return [A_, ' and ', B_, ' share neither a border nor an official language'];
}

const row = (name, value) => (value === null || value === undefined || value === '' || value === false ? null : h('div', {}, h('dt', {}, name), h('dd', {}, value)));

/** A small line of how often an article was read each day. */
function reads(b) {
  const v = b.reads; if (!v || v.length < 10) return null;
  const hi = Math.max(...v), w = 220, t = 34, x = (i) => (i / (v.length - 1)) * w, y = (n) => t - 2 - (n / hi) * (t - 6), mean = v.reduce((s, n) => s + n, 0) / v.length;
  return h('p', { class: 'reads' }, h('svg', { viewBox: `0 0 ${w} ${t}`, 'aria-hidden': 'true' }, h('path', { d: v.map((n, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(n).toFixed(1)}`).join('') })), h('span', {}, `Read ${num(Math.round(mean / 10) * 10)} times a day over the last month`));
}

/** The first sentences, about 430 characters. A full stop inside brackets or after a single letter (U.S.) ends nothing. */
export function opening(text, most = 430) {
  let depth = 0, end = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(') depth++; else if (c === ')') depth = Math.max(0, depth - 1);
    if (!'.!?'.includes(c) || depth || !/^\s+[\p{Lu}\d"“]|^$/u.test(text.slice(i + 1, i + 4)) || /(^|[\s.(])\p{Lu}$/u.test(text.slice(Math.max(0, i - 2), i))) continue;
    if (end && i + 1 > most) break;
    end = i + 1;
  }
  return end ? text.slice(0, end) : text;
}

export function createFacts() {
  const title = h('h2', { id: 'facts-h' }), both = h('div', { class: 'both' });
  const el = h('section', { class: 'sheet facts', id: 'facts', 'aria-labelledby': 'facts-h' }, h('div', { class: 'wrap' }, title, both));
  let turn = 0;

  function one(code, i, brief) {
    const p = places[code], side = i ? 'b' : 'a', other = i ? 'a' : 'b', u = state.units, lead = live.leaders?.[code], b = brief?.[code];
    const native = (p.native ?? []).filter((n) => n.name !== p.name).slice(0, 3), same = lead?.state?.name && lead?.state?.name === lead?.gov?.name;
    const person = (x) => (x?.name ? `${x.name}${x.since ? `, since ${day(x.since)}` : ''}` : null);
    const near = p.kind === 'continent' ? [...(p.members ?? [])].filter((c) => places[c].un).sort((x, y) => places[y].area - places[x].area).slice(0, 8) : p.borders ?? [];
    const money = (p.currencies ?? []).slice(0, 2).map((c) => `${small(c.name)} (${c.code})`);
    const facts = p.kind === 'country' ? [
      row('Official name', p.official !== p.name ? p.official : null),
      row('Capital', p.city?.name),
      same ? row('Head of state and government', person(lead.state)) : [row('Head of state', person(lead?.state)), row('Head of government', person(lead?.gov))],
      row(p.languages?.length === 1 ? 'Official language' : 'Official languages', p.languages?.length ? (p.languages.length > 5 ? `${p.languages.slice(0, 4).join(', ')} and ${p.languages.length - 4} more` : list(p.languages)) : null),
      row('Currency', money.length ? list(money) : null),
      row('Calling code', p.dial), row('Internet addresses end in', p.tld),
      row('Status', p.un ? (p.eu ? 'Member of the United Nations and the European Union' : 'Member of the United Nations') : p.independent ? 'Not a member of the United Nations' : 'Territory or disputed state')
    ] : p.kind === 'continent' ? [
      row('Area', areaWords(p.area, u)), row('Countries and territories', p.members ? num(p.members.length) : null), row('Highest point', p.high ? `${p.high[0]}, ${height(p.high[1], u)}` : null)
    ] : [
      row('Area', areaWords(p.area, u)), row('Deepest point', `${p.deep[0]}, ${height(p.deep[1], u)}`), row('Average depth', p.mean ? height(p.mean, u) : null), row('Water', p.volume ? (u === 'mi' ? `${words(p.volume * 0.2399)}\u00a0mi³` : `${words(p.volume)}\u00a0km³`) : null)
    ];
    return h('article', { class: side },
      h('header', {}, h('h3', {}, flag(code), p.name), native.length ? h('p', { class: 'native' }, native.map((n) => h('span', { lang: n.lang }, n.name))) : null),
      b?.text ? h('div', { class: 'intro' }, h('p', {}, opening(b.text)), h('p', { class: 'quiet' }, 'From ', h('a', { href: b.url, target: '_blank', rel: 'noopener' }, 'Wikipedia'), `, CC BY-SA${b.edited ? `, edited ${day(b.edited)}` : ''}`), reads(b)) : brief === null ? h('p', { class: 'quiet' }, 'Wikipedia can’t be reached right now.') : null,
      h('dl', {}, facts.flat().filter(Boolean)),
      near.length ? h('div', { class: 'near' }, h('h4', {}, p.kind === 'continent' ? 'Largest countries' : near.length === 1 ? 'Its only neighbour' : `${near.length} neighbours`), h('p', { class: 'quiet' }, `Choose one to compare with ${named(code)}.`), h('ul', {}, near.map((c) => h('li', {}, h('button', { type: 'button', onclick: () => { set({ [other]: c }); document.getElementById('top').scrollIntoView(); }, disabled: c === (i ? state.a : state.b) }, flag(c), places[c].name))))) : p.kind === 'country' ? h('div', { class: 'near' }, h('h4', {}, 'No land neighbours'), h('p', { class: 'quiet' }, index[code]?.kind ? 'Water on every side.' : '')) : null);
  }

  async function draw(changed) {
    const mine = ++turn, codes = [state.a, state.b];
    title.replaceChildren(...common(codes));
    const put = (brief) => both.replaceChildren(...codes.map((c, i) => one(c, i, brief)));
    if (changed && !changed.has('a') && !changed.has('b') && !changed.has('all') && !changed.has('units')) return;
    put(undefined);
    const [brief] = await Promise.all([loadBrief(codes).catch(() => null), loadWorld().catch(() => null)]);
    if (mine === turn) put(brief);
  }
  return { el, draw, name: 'Facts' };
}
