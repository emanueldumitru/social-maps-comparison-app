// Sentences and numbers, for every kind of pair.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { METRICS } from '../shared/metrics.js';

// The page's modules look at the browser when they load.
globalThis.location = { search: '', origin: 'https://example.org', pathname: '/' };
globalThis.document = { documentElement: { dataset: { theme: 'day' } }, createElement: () => ({ kids: [], setAttribute() {}, append(...k) { this.kids.push(...k); }, style: {} }) };
const { places, named, search, searchTable, nearTable } = await import('../src/data/places.js');
const { relation, sentence, fact } = await import('../src/ui/headline.js');
const { state } = await import('../src/state.js');
const { show } = await import('../src/data/figures.js');
const { num, words, times, areaWords } = await import('../src/data/format.js');
const { share, fold } = await import('../src/sections/words.js');
const { opening } = await import('../src/sections/facts.js');

test('the headline reads well whichever way round', () => {
  assert.equal(sentence('ROU', 'USA'), 'Romania fits 41 times inside the United States');
  assert.equal(sentence('USA', 'ROU'), 'The United States is 41 times the size of Romania');
  assert.equal(sentence('ROU', 'MEDS'), 'Romania fits 12 times into the Mediterranean Sea');
  assert.equal(sentence('POL', 'ITA'), 'Poland is a little larger than Italy');
  assert.equal(sentence('CHE', 'AUT'), 'Switzerland fits twice inside Austria');
  assert.equal(sentence('VAT', 'RUS').includes('million times'), true);
  const some = ['ROU', 'USA', 'VAT', 'EUU', 'PACO', 'ATA', 'VCT'];
  for (const a of Object.keys(places)) for (const b of some) if (a !== b) for (const s of [sentence(a, b), sentence(b, a)]) assert.doesNotMatch(s, /undefined|NaN|null|Infinity| {2}|\b(\d+) times\b.*\b\1 times\b/, s);
  assert.ok(relation('ROU', 'USA').length === 3); assert.equal(named('USA', true), 'The United States');
});

test('fill says which islands are left out, so its number can differ from the headline', () => {
  const read = (x) => [x].flat(9).map((n) => (typeof n === 'string' ? n : read(n.kids))).join(''), say = (a, b, fit) => { Object.assign(state, { a, b, mode: 'fill' }); return read(fact({ fit })); };
  assert.equal(say('NOR', 'NGA', { count: 0, ratio: 2.86, far: false, farSmall: false }), 'Nigeria has no room for Norway without Svalbard in one piece. By area it would fit 2.9 times.');
  assert.equal(say('ROU', 'USA', { count: 24, ratio: 33.9, far: false, farSmall: false }), 'Without Alaska and Hawaii, the United States has room for 24 whole copies, none bent, cut or overlapping. Cut into pieces, it would be 34.');
  assert.equal(say('PRT', 'ESP', { count: 3, ratio: 5.5, far: true, farSmall: false }), 'Spain has room for 3 whole copies of Portugal without Madeira and the Azores, none bent, cut or overlapping. Cut into pieces, it would be 5.5.');
  Object.assign(state, { a: 'ROU', b: 'USA', mode: 'globe' });
});

test('numbers are written as people read them', () => {
  assert.equal(num(-1234.5, 1), '−1,234.5'); assert.equal(words(19036031), '19.0\u00a0million'); assert.equal(words(4700), '4,700'); assert.equal(times(41.25), '41'); assert.equal(times(2.04), '2');
  assert.equal(areaWords(9833517, 'km'), '9.83\u00a0million\u00a0km²'); assert.equal(areaWords(238397, 'mi'), '92,046\u00a0mi²');
  assert.equal(share(0.0243), '2.4%'); assert.equal(share(3.52), '3.5 times'); assert.equal(fold(2), 'twice as'); assert.equal(fold(1.01), 'about as');
});

test('every figure can be written, large or small, in both kinds of units', () => {
  for (const m of METRICS) for (const v of [0, 0.4, 7.3, 98.6, 1543, 2.5e6, 3.1e13]) for (const u of ['km', 'mi']) for (const o of [{}, { bare: true }, { brief: true }]) { const s = show(m, v, u, o); assert.ok(typeof s === 'string' && s && !/undefined|NaN/.test(s), `${m.id} ${v}: ${s}`); }
  const by = (k) => METRICS.find((m) => m.key === k);
  assert.equal(show(by('gdp'), 3.077e13, 'km'), '$30.77\u00a0trillion'); assert.equal(show(by('gdp'), 3.077e13, 'km', { brief: true }), '$30.8T'); assert.equal(show(by('area'), 9833517, 'km', { brief: true }), '9.83M km²'); assert.equal(show(by('migration'), -29041, 'km'), '−29,041'); assert.equal(show(by('migration'), 1.2e6, 'km', { brief: true }), '+1.2M');
});

test('an article is cut after a whole sentence', () => {
  const usa = 'The United States of America (USA), also known as the United States (U.S.) or America, is a country. It has 50 states and a capital, Washington, D.C. The 48 states border Canada. ' + 'More words follow here. '.repeat(40);
  const s = opening(usa, 170); assert.ok(s.startsWith('The United States of America (USA), also')); assert.ok(s.endsWith('.')); assert.ok(s.length <= 175 && s.length > 90, s);
  assert.equal(opening('No full stop at all'), 'No full stop at all'); assert.equal(opening('One. Two.'), 'One. Two.');
});

test('a place is found in its own language, without accents, and by its old name', async () => {
  const table = await searchTable(), first = (q) => search(table, q)?.[0];
  for (const [q, code] of [['romania', 'ROU'], ['România', 'ROU'], ['deutschland', 'DEU'], ['cote d ivoire', 'CIV'], ['ivory coast', 'CIV'], ['日本', 'JPN'], ['россия', 'RUS'], ['holland', 'NLD'], ['england', 'GBR'], ['pacific', 'PACO'], ['eu', 'EUU'], ['burma', 'MMR']]) assert.equal(first(q), code, q);
  assert.deepEqual(search(table, 'zzzzz'), []);
  // Before the other languages have arrived.
  assert.equal(search(nearTable(), 'germ')[0], 'DEU'); assert.equal(search(nearTable(), 'deutsch')[0], 'DEU'); assert.equal(search(nearTable(), 'româ')[0], 'ROU');
});
