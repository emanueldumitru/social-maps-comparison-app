// The places: names, sizes, where they are. Everything that never needs the server.
import places from '../../data/places.json' with { type: 'json' };
import index from '../../data/geo-index.json' with { type: 'json' };
import flags from '../../data/flags.json' with { type: 'json' };

export { places, index, flags };
export const codes = Object.keys(places);
export const isPlace = (code) => Object.hasOwn(places, code);

/** 'the United States', or 'The United States' at the start of a sentence. */
export function named(code, start = false) {
  const p = places[code];
  return p.the ? `${start ? 'The' : 'the'} ${p.name}` : p.name;
}
/** 'Romania's', 'the United States'' */
export const owned = (code, start = false) => { const n = named(code, start); return `${n}’${n.endsWith('s') ? '' : 's'}`; };
export const isCountry = (code) => places[code].kind === 'country';
export const isWater = (code) => places[code].kind === 'ocean';

/** What the outline leaves out when a place is laid on the table. */
const FAR = {
  USA: 'Alaska and Hawaii', FRA: 'the overseas regions', ESP: 'the Canary Islands', PRT: 'Madeira and the Azores', NOR: 'Svalbard', NLD: 'the Caribbean islands', ECU: 'the Galápagos', CHL: 'the Pacific islands',
  AUS: 'Macquarie Island', NZL: 'the outlying islands', ZAF: 'the Prince Edward Islands', BRA: 'the ocean islands', IND: 'the Andaman Islands', COL: 'San Andrés', GNQ: 'Annobón', CRI: 'Cocos Island', JPN: 'the outer islands', RUS: 'the outer islands', CHN: 'the southern islands'
};
export const farParts = (code) => (index[code].main < 0.9995 && isCountry(code) ? FAR[code] ?? 'the outer islands' : null);

/** Pairs worth a look, for people who don't know where to start. */
export const IDEAS = [
  ['ROU', 'USA'], ['GRL', 'AFR'], ['JPN', 'AUS'], ['GBR', 'MDG'], ['UKR', 'EUU'], ['RUS', 'AFR'], ['FRA', 'BRA'], ['CHL', 'EUR'], ['IND', 'EUR'], ['NLD', 'CHN'], ['ITA', 'ARG'], ['EUU', 'USA'], ['MDA', 'KAZ'], ['ISL', 'IRL'], ['MEDS', 'USA'],
  ['CUB', 'PRT'], ['NZL', 'GBR'], ['KOR', 'PRK'], ['TUR', 'SAU'], ['DEU', 'NGA'], ['ESP', 'THA'], ['IRL', 'LKA'], ['SGP', 'LUX'], ['BLKS', 'ROU'], ['ATA', 'CHN'], ['EGY', 'MEX'], ['CHE', 'NOR'], ['HUN', 'JPN'], ['POL', 'PER'], ['ISR', 'DEU']
];

const key = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const rows = (names) => codes.map((code) => ({ code, name: key(places[code].name), all: [key(places[code].name), ...(names?.[code]?.split('|') ?? (places[code].native ?? []).map((n) => n.name)).map(key)].filter(Boolean) }));
/** The names that are on the page already: English and each country's own. */
export const nearTable = () => rows(null);
let table = null;
/** Loads the names in 25 languages the first time someone looks for a place. */
export async function searchTable() {
  table ??= rows((await import('../../data/names.js')).default);
  return table;
}
/** Codes that match, best first. */
export function search(list, query) {
  const q = key(query); if (!q) return null;
  const hits = [];
  for (const row of list) {
    let best = 9;
    for (const [i, n] of row.all.entries()) {
      const own = i === 0 ? 0 : 1;
      if (n === q) best = Math.min(best, own * 0.5); else if (n.startsWith(q)) best = Math.min(best, 1 + own); else if (n.includes(` ${q}`)) best = Math.min(best, 3 + own); else if (q.length > 2 && n.includes(q)) best = Math.min(best, 5 + own);
    }
    if (best < 9) hits.push([best, row]);
  }
  return hits.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).map(([, r]) => r.code);
}
