// Builds data/places.json: everything about a place that does not change from month
// to month. What does change (population, leaders, weather …) comes from the server.
//
//   node tools/build-places.mjs
//
// Sources: mledoze/countries (ODbL) for names, languages, currencies, borders;
// Wikidata (CC0) for capitals, highest points and article titles; Open-Meteo for the
// time zone of each capital. Areas of countries whose official figure depends on what
// is counted are set by hand below, with the reason.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { continentOf, inEU } from './geo-rules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REF = path.join(ROOT, '.cache', 'ref');
fs.mkdirSync(REF, { recursive: true });
const geo = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'geo-index.json'), 'utf8'));
const codes = Object.keys(geo);
const agent = { 'user-agent': 'atlas-sync/1.0' };

async function cached(name, load) {
  const file = path.join(REF, name);
  if (!fs.existsSync(file)) fs.writeFileSync(file, await load());
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
const text = async (url, init) => { const r = await fetch(url, { headers: agent, signal: AbortSignal.timeout(60000), ...init }); if (!r.ok) throw new Error(`${r.status} ${url.slice(0, 90)}`); return r.text(); };
const sparql = async (name, query) => (await cached(`${name}.json`, () => text('https://query.wikidata.org/sparql', {
  method: 'POST', headers: { ...agent, accept: 'application/sparql-results+json', 'content-type': 'application/x-www-form-urlencoded' }, body: `query=${encodeURIComponent(query)}`
}))).results.bindings;

const base = await cached('mledoze.json', () => text('https://raw.githubusercontent.com/mledoze/countries/master/countries.json'));
const by = Object.fromEntries(base.map((c) => [c.cca3 === 'UNK' ? 'XKX' : c.cca3, c]));

// ------------------------------------------------------------------ by hand

/** Total area in km² where the usual figure needs a decision. */
const AREA = {
  FRA: 643801, // with the five overseas regions, as its population is counted
  SRB: 77474, // without Kosovo, which has its own entry
  XKX: 10887, ECU: 256370, MAR: 446550, ESH: 266000, BHR: 787, MCO: 2.08, VAT: 0.49, NOR: 385207,
  ATA: 14200000, ROU: 238397, USA: 9833517, CHN: 9596961, SDN: 1861484, SSD: 644329, GRL: 2166086, SHN: 394, TWN: 36193, PSE: 6020
};
const NAME = { CIV: "Côte d'Ivoire", CPV: 'Cabo Verde', COG: 'Republic of the Congo', MAC: 'Macao', SHN: 'Saint Helena', VIR: 'US Virgin Islands', FSM: 'Micronesia' };
const THE = new Set('USA GBR NLD PHL BHS GMB MDV COM SYC SLB MHL ARE CAF DOM COD COG FRO FLK CYM COK MNP TCA VGB VIR IMN PCN EUU PACO ATLO INDO ARCO SOUO MEDS CARS BLKS'.split(' '));
const ALIAS = { USA: 'America US', GBR: 'Britain England Scotland Wales Great Britain', NLD: 'Holland', TUR: 'Turkey', CIV: 'Ivory Coast', CPV: 'Cape Verde', TLS: 'East Timor', SWZ: 'Swaziland', MMR: 'Burma', CZE: 'Czech Republic', ARE: 'Emirates Dubai', VAT: 'Holy See', COD: 'Congo Kinshasa Zaire', COG: 'Congo Brazzaville', MKD: 'Macedonia', PRK: 'DPRK', KOR: 'Korea', RUS: 'Russian Federation', CHN: 'PRC', ATA: 'South Pole', EUU: 'EU', MEDS: 'Mediterranean', PACO: 'Pacific', ATLO: 'Atlantic', INDO: 'Indian', ARCO: 'Arctic', SOUO: 'Southern Antarctic Ocean', NAC: 'North America', SAC: 'South America' };

/** Continents and waters. `city` stands in for a capital in the live section. */
const WHOLES = {
  AFR: { name: 'Africa', demonym: 'African', wiki: 'Africa', city: ['Lagos', 3.39, 6.45, 'Africa/Lagos'], high: ['Kilimanjaro', 5895] },
  ASI: { name: 'Asia', demonym: 'Asian', wiki: 'Asia', city: ['Tokyo', 139.69, 35.69, 'Asia/Tokyo'], high: ['Mount Everest', 8849] },
  EUR: { name: 'Europe', demonym: 'European', wiki: 'Europe', city: ['Paris', 2.35, 48.86, 'Europe/Paris'], high: ['Mount Elbrus', 5642] },
  NAC: { name: 'North America', demonym: 'North American', wiki: 'North America', city: ['Mexico City', -99.13, 19.43, 'America/Mexico_City'], high: ['Denali', 6190] },
  SAC: { name: 'South America', demonym: 'South American', wiki: 'South America', city: ['São Paulo', -46.63, -23.55, 'America/Sao_Paulo'], high: ['Aconcagua', 6961] },
  OCE: { name: 'Oceania', demonym: 'Oceanian', wiki: 'Oceania', city: ['Sydney', 151.21, -33.87, 'Australia/Sydney'], high: ['Mount Wilhelm', 4509] },
  EUU: { name: 'European Union', demonym: 'EU', wiki: 'European Union', city: ['Brussels', 4.35, 50.85, 'Europe/Brussels'], high: ['Mont Blanc', 4806] },
  // Depths: Five Deeps Expedition (2018–2019) where it dived, else the charted maximum.
  PACO: { name: 'Pacific Ocean', wiki: 'Pacific Ocean', area: 161760000, volume: 660000000, mean: 4080, deep: ['Challenger Deep', 10925], at: [-160, 0] },
  ATLO: { name: 'Atlantic Ocean', wiki: 'Atlantic Ocean', area: 85133000, volume: 310410900, mean: 3646, deep: ['Brownson Deep', 8376], at: [-30, 15] },
  INDO: { name: 'Indian Ocean', wiki: 'Indian Ocean', area: 70560000, volume: 264000000, mean: 3741, deep: ['Java Trench', 7192], at: [78, -18] },
  SOUO: { name: 'Southern Ocean', wiki: 'Southern Ocean', area: 21960000, volume: 71800000, mean: 3270, deep: ['Factorian Deep', 7434], at: [0, -60.5] },
  ARCO: { name: 'Arctic Ocean', wiki: 'Arctic Ocean', area: 15558000, volume: 18750000, mean: 1205, deep: ['Molloy Deep', 5551], at: [2, 78] },
  MEDS: { name: 'Mediterranean Sea', wiki: 'Mediterranean Sea', area: 2967000, volume: 4390000, mean: 1480, deep: ['Calypso Deep', 5109], at: [18, 36] },
  CARS: { name: 'Caribbean Sea', wiki: 'Caribbean Sea', area: 2754000, mean: 2200, deep: ['Cayman Trough', 7686], at: [-75, 15] },
  BLKS: { name: 'Black Sea', wiki: 'Black Sea', area: 436402, volume: 547000, mean: 1253, deep: ['Yalta Abyssal Plain', 2212], at: [34, 43] }
};

// ------------------------------------------------------------------- Wikidata

const ids = codes.map((c) => geo[c].wikidata).filter(Boolean);
const values = `VALUES ?c {${ids.map((i) => `wd:${i}`).join(' ')}}`;
/** Neither the World Bank nor the IMF counts the people here. */
const UNCOUNTED = ['AIA', 'BLM', 'COK', 'ESH', 'FLK', 'GGY', 'JEY', 'MSR', 'NFK', 'NIU', 'PCN', 'SHN', 'SPM', 'VAT', 'WLF'];
const [capRows, wikiRows, peakRows, peopleRows] = await Promise.all([
  sparql('wd-capitals', `SELECT ?iso ?cap ?capLabel ?coord ?start WHERE { ?c wdt:P298 ?iso . ?c p:P36 ?s . ?s ps:P36 ?cap ; wikibase:rank ?r . FILTER(?r != wikibase:DeprecatedRank) FILTER NOT EXISTS { ?s pq:P582 ?end } OPTIONAL { ?s pq:P580 ?start } ?cap wdt:P625 ?coord . SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } }`),
  sparql('wd-wiki', `SELECT ?c ?title WHERE { ${values} ?a schema:about ?c ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title . }`),
  sparql('wd-peaks', `SELECT ?iso ?peak ?peakLabel ?m ?u ?coord ?r WHERE { ?c wdt:P298 ?iso ; p:P610 ?s . ?s ps:P610 ?peak ; wikibase:rank ?r . OPTIONAL { ?peak p:P2044/psn:P2044 [ wikibase:quantityAmount ?m ] } OPTIONAL { ?peak wdt:P625 ?coord } SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". } }`),
  sparql('wd-people', `SELECT ?c ?n ?when ?r WHERE { VALUES ?c {${UNCOUNTED.map((c) => `wd:${geo[c].wikidata}`).join(' ')}} ?c p:P1082 ?s . ?s ps:P1082 ?n ; wikibase:rank ?r ; pq:P585 ?when . FILTER(?r != wikibase:DeprecatedRank) }`)
]);
const point = (s) => s.match(/-?[\d.]+(?:E-?\d+)?/g).map(Number);
const capAt = {};
for (const r of capRows) (capAt[r.iso.value] ??= []).push({ name: r.capLabel.value, at: point(r.coord.value) });
const peopleOf = {};
for (const r of peopleRows) {
  const code = UNCOUNTED.find((c) => geo[c].wikidata === r.c.value.split('/').pop()), year = Number(r.when.value.slice(0, 4));
  if (code && (!peopleOf[code] || peopleOf[code][1] < year)) peopleOf[code] = [Number(r.n.value), year];
}
peopleOf.NFK = [2188, 2021]; // the census; Wikidata has an older count under this date
const wiki = Object.fromEntries(wikiRows.map((r) => [r.c.value.split('/').pop(), r.title.value]));

/** Highest points Wikidata has wrong, missing, or under a name nobody uses in English. */
const PEAK = {
  DNK: ['Møllehøj', 171], NLD: ['Mount Scenery', 887], FRA: ['Mont Blanc', 4806], ITA: ['Mont Blanc', 4806], CHN: ['Mount Everest', 8849], NPL: ['Mount Everest', 8849], ESP: ['Teide', 3715],
  XKX: ['Gjeravica', 2656], PSE: ['Mount Nabi Yunis', 1030], GRL: ['Gunnbjørn Fjeld', 3694], ATA: ['Vinson Massif', 4892], ESH: null, HKG: ['Tai Mo Shan', 957], TWN: ['Yu Shan', 3952], PAK: ['K2', 8611],
  AUS: ['Mount Kosciuszko', 2228], MCO: ['Chemin des Révoires', 162], SEN: ['Népen Diakha', 648], SAU: ['Jabal Sawda', 3015], FIN: ['Halti', 1324], TZA: ['Kilimanjaro', 5895], SWE: ['Kebnekaise', 2097], SRB: ['Midžor', 2169],
  AIA: ['Crocus Hill', 73], BMU: ['Town Hill', 79], CUW: ['Christoffelberg', 372], CYM: ['The Bluff', 43], GIB: ['Rock of Gibraltar', 426], GMB: ['Red Rock', 53], JEY: ['Les Platons', 136], MNP: ['Agrihan', 965], MSR: ['Soufrière Hills', 1050], NCL: ['Mont Panié', 1628], NFK: ['Mount Bates', 319], PCN: ['Pawala Valley Ridge', 347], SXM: ['Mount Flagstaff', 383], VGB: ['Mount Sage', 521],
  VAT: ['Vatican Hill', 75], GUM: ['Mount Lamlam', 406], PRI: ['Cerro de Punta', 1338]
};
/** The highest ground of the main part, where the very highest point lies overseas. */
const MAIN_PEAK = { USA: ['Mount Whitney', 4421], ESP: ['Mulhacén', 3479], PRT: ['Serra da Estrela', 1993], NLD: ['Vaalserberg', 322] };
// Where they stand: by name, taking the one with (nearly) the right height.
const spotRows = await sparql('wd-spots', `SELECT ?name ?coord ?m WHERE { VALUES ?name {${[...Object.values(PEAK), ...Object.values(MAIN_PEAK)].filter(Boolean).map(([n]) => JSON.stringify(n) + '@en').join(' ')}} ?peak rdfs:label ?name ; wdt:P625 ?coord . OPTIONAL { ?peak p:P2044/psn:P2044 [ wikibase:quantityAmount ?m ] } }`);
const spotOf = {};
for (const r of spotRows) { const [n, m] = [...Object.values(PEAK), ...Object.values(MAIN_PEAK)].filter(Boolean).find(([x]) => x === r.name.value), off = r.m ? Math.abs(Number(r.m.value) - m) / m : 0.5; if (!spotOf[n] || off < spotOf[n].off) spotOf[n] = { at: point(r.coord.value), off }; }
/** Names shared by several mountains, and the tops of the continents. */
Object.assign(spotOf, { 'Yu Shan': { at: [120.96, 23.47] }, 'Red Rock': {}, Kilimanjaro: { at: [37.35, -3.07] }, 'Mount Everest': { at: [86.93, 27.99] }, 'Mount Elbrus': { at: [42.44, 43.35] }, 'Mont Blanc': { at: [6.86, 45.83] }, Denali: { at: [-151.01, 63.07] }, 'Mount Wilhelm': { at: [145.03, -5.78] }, Aconcagua: { at: [-70.01, -32.65] } });
const round2 = (p) => p?.map((v) => Math.round(v * 100) / 100);
const peakOf = {};
for (const r of peakRows) {
  const m = Number(r.m?.value); if (!m || /^Q\d+$/.test(r.peakLabel.value)) continue;
  const rank = r.r.value.endsWith('PreferredRank') ? 1 : 0, old = peakOf[r.iso.value];
  if (!old || rank > old.rank || (rank === old.rank && m > old.m)) peakOf[r.iso.value] = { name: r.peakLabel.value, m, rank, at: r.coord ? point(r.coord.value) : null };
}

// --------------------------------------------------------------------- places

const DIAL = { ESH: '+212', SHN: '+290', VAT: '+39' };
const CAP_NAME = { USA: 'Washington', ZAF: 'Pretoria', MNG: 'Ulaanbaatar', ATG: "Saint John's", HKG: 'Hong Kong', MAC: 'Macao', SMR: 'San Marino', ISL: 'Reykjavik', NRU: 'Yaren', ESH: 'Laayoune', SXM: 'Philipsburg' };
const CAP_AT = { HKG: [114.17, 22.28], MAC: [113.54, 22.19], ESH: [-13.2, 27.15], XKX: [21.17, 42.67], YEM: [44.21, 15.35], ATA: [0, -90] };
/**
 * Official languages. The open list mixes them with national and merely common ones, and is behind
 * on some changes, so these are corrected by hand (checked in December 2026).
 */
const TONGUE = { 'Austro-Bavarian German': 'German', 'Swiss German': 'German', Moldavian: 'Romanian', Maldivian: 'Dhivehi', Nauru: 'Nauruan', 'Norwegian Nynorsk': 'Norwegian', 'Norwegian Bokmål': 'Norwegian', Sorani: 'Kurdish', 'Persian (Farsi)': 'Persian' };
const OFFICIAL = {
  AFG: ['Dari', 'Pashto'], ARG: ['Spanish'], AZE: ['Azerbaijani'], BDI: ['Kirundi', 'French', 'English'], BFA: ['Mooré', 'Bissa', 'Dyula', 'Fula'], BLZ: ['English'], BWA: ['English'], COD: ['French'], COG: ['French'],
  CZE: ['Czech'], DZA: ['Arabic', 'Berber'], ESH: ['Arabic'], GGY: ['English'], GIN: ['French', 'the national languages'], GNB: ['Portuguese'], GUM: ['Chamorro', 'English'], IND: ['Hindi', 'English'], IRQ: ['Arabic', 'Kurdish'], ISR: ['Hebrew'],
  JAM: ['English'], LBN: ['Arabic'], LSO: ['Sotho', 'English', 'Xhosa', 'Phuthi'], MKD: ['Macedonian', 'Albanian'], MUS: ['English', 'French'], MYS: ['Malay'], NAM: ['English'], NER: ['Hausa'], RWA: ['Kinyarwanda', 'English', 'French', 'Swahili'],
  MLI: ['Bambara', 'Fula', 'Songhay', 'Soninke', 'Bobo', 'Bozo', 'Dogon', 'Hassaniya', 'Kassonke', 'Maninke', 'Minyanka', 'Senufo', 'Tamasheq'], SXM: ['Dutch', 'English'], TJK: ['Tajik'], TKM: ['Turkmen'], UZB: ['Uzbek'],
  ZAF: ['Zulu', 'Xhosa', 'Afrikaans', 'English', 'Northern Sotho', 'Tswana', 'Southern Sotho', 'Tsonga', 'Swazi', 'Venda', 'Southern Ndebele', 'South African Sign Language'],
  ZWE: ['English', 'Shona', 'Northern Ndebele', 'Chewa', 'Chibarwe', 'Kalanga', 'Khoisan', 'Nambya', 'Ndau', 'Sotho', 'Tonga', 'Tswana', 'Tsonga', 'Venda', 'Xhosa', 'Zimbabwean Sign Language']
};
/** What people pay with first, where several currencies are listed or the first one is only a local note of another. */
const MONEY_FIRST = { PSE: 'ILS', ZWE: 'ZWG', COK: 'NZD', ESH: 'MAD' };
const MONEY_NAME = { GEL: 'Georgian lari', GMD: 'Gambian dalasi', MKD: 'Macedonian denar', DKK: 'Danish krone', GBP: 'British pound', VES: 'Venezuelan bolívar' };
const deaccent = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const places = {}, names = {};

for (const code of codes) {
  const g = geo[code], c = by[code], w = WHOLES[code];
  const place = { name: NAME[code] ?? w?.name ?? c.name.common, kind: g.kind, continent: w ? null : continentOf(code, g) ?? null };
  if (THE.has(code)) place.the = true;
  if (w) {
    Object.assign(place, { demonym: w.demonym, wiki: w.wiki, area: w.area, high: w.high && [...w.high, ...(spotOf[w.high[0]]?.at ?? [])], deep: w.deep, volume: w.volume, mean: w.mean });
    if (w.city) place.city = { name: w.city[0], at: [w.city[1], w.city[2]], tz: w.city[3], standIn: true };
    if (w.at) place.at = w.at;
    names[code] = ALIAS[code] ?? '';
  } else {
    const tongue = (lang) => TONGUE[c.languages?.[lang]] ?? c.languages?.[lang], languages = OFFICIAL[code] ?? [...new Set(Object.keys(c.languages ?? {}).map(tongue))];
    const native = Object.entries(c.name.native ?? {}).filter(([lang]) => languages.includes(tongue(lang))).map(([lang, n]) => ({ lang, name: n.common, official: n.official }));
    const capName = CAP_NAME[code] ?? c.capital?.[0];
    Object.assign(place, {
      official: c.name.official, native: native.filter((n, i) => n.name !== place.name && native.findIndex((o) => o.name === n.name) === i).slice(0, 3), iso2: c.cca2, un: c.unMember === true, independent: c.independent === true,
      region: c.subregion || c.region, area: AREA[code] ?? c.area, languages,
      currencies: Object.entries(c.currencies ?? {}).map(([k, v]) => ({ code: k, name: MONEY_NAME[k] ?? v.name, symbol: v.symbol })).sort((x, y) => (y.code === MONEY_FIRST[code]) - (x.code === MONEY_FIRST[code])).slice(0, code === 'ZWE' ? 1 : 9),
      people: peopleOf[code],
      dial: DIAL[code] ? DIAL[code] : c.idd?.root ? (c.idd.suffixes.length === 1 ? c.idd.root + c.idd.suffixes[0] : c.idd.root) : null, tld: c.tld?.[0] ?? null, demonym: c.demonyms?.eng?.m || null,
      borders: [...(c.borders ?? []).map((b) => (b === 'UNK' ? 'XKX' : b === 'GUF' ? 'FRA' : b)), ...(code === 'FRA' ? ['BRA', 'SUR'] : [])].filter((b) => geo[b]), // French Guiana belongs to France here
      landlocked: c.landlocked, eu: inEU(code) || undefined, wiki: wiki[g.wikidata] ?? c.name.common
    });
    if (capName) {
      const list = capAt[code] ?? [];
      const hit = list.find((x) => deaccent(x.name).toLowerCase().includes(deaccent(capName).toLowerCase())) ?? list[0];
      const at = CAP_AT[code] ?? hit?.at;
      if (!at) console.log('no coordinates for', code, capName);
      else place.city = { name: capName, at: at.map((v) => Math.round(v * 100) / 100) };
    }
    const peak = code in PEAK ? PEAK[code] : peakOf[code] && [peakOf[code].name, Math.round(peakOf[code].m)];
    if (peak) { const at = round2(code in PEAK ? spotOf[peak[0]]?.at : peakOf[code].at); place.high = at ? [...peak, ...at] : peak; }
    if (MAIN_PEAK[code]) place.mainHigh = [...MAIN_PEAK[code], ...(round2(spotOf[MAIN_PEAK[code][0]]?.at) ?? [])];
    const alt = new Set();
    for (const s of [...(c.altSpellings ?? []).filter((x) => x.length > 2), ...Object.values(c.translations ?? {}).map((t) => t.common), ...native.map((n) => n.name), c.name.common, c.name.official, ALIAS[code] ?? '', capName ?? '']) for (const v of [s, deaccent(s)]) if (v && v !== place.name) alt.add(v);
    names[code] = [code, c.cca2, ...alt].join('|');
  }
  places[code] = JSON.parse(JSON.stringify(place));
}
places.ATA.city = { name: 'the South Pole station', at: [0, -90], tz: 'Pacific/Auckland', standIn: true };

// Continents add up from their countries.
for (const code of codes) if (places[code].kind === 'continent') {
  const members = codes.filter((k) => geo[k].kind === 'country' && (code === 'EUU' ? inEU(k) : places[k].continent === code));
  places[code].members = members;
  // Russia east of the Urals lies in Asia: 13.1 of its 17.1 million km².
  places[code].area = Math.round(members.reduce((s, k) => s + places[k].area, 0) + (code === 'ASI' ? 13_100_000 : code === 'EUR' ? -13_100_000 : 0));
}

// Time zones of the capitals.
const need = codes.filter((c) => places[c].city && !places[c].city.tz);
const zones = await cached('zones.json', async () => {
  const out = {};
  for (let i = 0; i < need.length; i += 60) {
    const part = need.slice(i, i + 60);
    const list = JSON.parse(await text(`https://api.open-meteo.com/v1/forecast?latitude=${part.map((c) => places[c].city.at[1]).join(',')}&longitude=${part.map((c) => places[c].city.at[0]).join(',')}&current=temperature_2m&timezone=auto`));
    part.forEach((c, k) => { out[c] = list[k].timezone; });
  }
  return JSON.stringify(out);
});
for (const c of need) places[c].city.tz = zones[c];

fs.writeFileSync(path.join(ROOT, 'data', 'places.json'), JSON.stringify(places));
// A module and not JSON: the page loads it on demand, and browsers refuse a JSON module that a bundler has turned into a script.
fs.writeFileSync(path.join(ROOT, 'data', 'names.js'), `// Names of every place in 25 languages, for the search box. Written by tools/build-places.mjs.\nexport default ${JSON.stringify(names)};\n`);
console.log(`${codes.length} places, ${(fs.statSync(path.join(ROOT, 'data', 'places.json')).size / 1024).toFixed(0)} KB + ${(fs.statSync(path.join(ROOT, 'data', 'names.js')).size / 1024).toFixed(0)} KB of names`);
const missing = (key) => codes.filter((c) => places[c].kind === 'country' && !places[c][key]);
console.log('no city:', missing('city').join(' '), '| no peak:', missing('high').join(' '), '| no demonym:', missing('demonym').join(' '), '| no dial:', missing('dial').join(' '));
if (process.argv.includes('--peaks')) console.log(codes.filter((c) => places[c].high).map((c) => `${c} ${places[c].high.join(' ')}`).join('; '));
