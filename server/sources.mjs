// Everything that is fetched from elsewhere. All sources are public, free and need
// no key. Each function returns plain data; what to store and when is sync.mjs's job.
import { METRICS, isBank } from '../shared/metrics.js';

const AGENT = 'atlas-sync/1.0';
const HOUR = 3600e3, DAY = 24 * HOUR;

export async function get(url, { type = 'json', timeout = 30000, headers = {}, ...init } = {}) {
  const res = await fetch(url, { ...init, headers: { 'user-agent': AGENT, ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return type === 'json' ? res.json() : type === 'text' ? res.text() : Buffer.from(await res.arrayBuffer());
}
const six = (v) => Number(Number(v).toPrecision(7)); // more digits than any of these figures deserve

/** One line of CSV → fields. Quoted fields may hold commas; none of these files break lines inside quotes. */
export function csv(line) {
  const out = []; let field = '', quoted = false;
  for (let i = 0; i < line.length; i++) { const ch = line[i]; if (ch === '"') { if (quoted && line[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; } else if (ch === ',' && !quoted) { out.push(field); field = ''; } else if (ch !== '\r') field += ch; }
  out.push(field);
  return out;
}
const table = (text) => { const [head, ...rows] = text.split('\n').filter(Boolean).map(csv); return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))); };

// --------------------------------------------------------------- sets of figures

/** World Bank, World Development Indicators (CC BY 4.0): one indicator, all countries, all years. */
async function worldBank(id, since, known) {
  const url = `https://api.worldbank.org/v2/country/all/indicator/${id}?format=json&per_page=22000&date=${since}:${new Date().getUTCFullYear()}`;
  const [meta, rows] = await get(url, { timeout: 60000 });
  if (!Array.isArray(rows)) throw new Error('World Bank sent no figures');
  const out = [];
  for (const r of rows) { const code = r.countryiso3code; if (r.value !== null && (known.has(code) || code === 'WLD')) out.push([code, Number(r.date), six(r.value)]); }
  return { updated: meta.lastupdated, rows: out };
}

/** IMF, World Economic Outlook: its estimates for the current year. */
const IMF_CODES = { KOS: 'XKX', WBG: 'PSE' };
async function outlook(indicator, known, { of = '', since }) {
  const url = `https://api.imf.org/external/sdmx/2.1/data/IMF.RES,WEO/${of}.${indicator}.A?startPeriod=${since}&endPeriod=${new Date().getUTCFullYear()}`;
  const body = await get(url, { headers: { accept: 'application/vnd.sdmx.data+json;version=1.0.0-wd, application/json' }, timeout: 60000 });
  const data = body.data ?? body, structure = data.structure ?? data.structures[0];
  const at = structure.dimensions.series.findIndex((d) => d.id === 'COUNTRY'), countries = structure.dimensions.series[at].values.map((v) => v.id), years = structure.dimensions.observation[0].values.map((v) => Number(v.id));
  const out = [];
  for (const [key, series] of Object.entries(data.dataSets[0].series)) {
    const raw = countries[Number(key.split(':')[at])], code = IMF_CODES[raw] ?? raw;
    if (!known.has(code)) continue;
    for (const [i, [v]] of Object.entries(series.observations)) if (v !== null && v !== '' && Number.isFinite(Number(v))) out.push([code, years[Number(i)], six(v)]);
  }
  return out;
}
async function imf(indicator, known) {
  const rows = await outlook(indicator, known, { since: new Date().getUTCFullYear() - 3 });
  if (rows.length < 100) throw new Error(`IMF sent only ${rows.length} figures`);
  return { updated: null, rows };
}
/** The same where it fills what the World Bank leaves out: Taiwan above all, which gets its whole history. */
async function stopgap(indicator, known) {
  const { rows } = await imf(indicator, known), past = await outlook(indicator, known, { of: 'TWN', since: 1980 });
  return { updated: null, rows: [...rows.filter(([code]) => code !== 'TWN'), ...past] };
}

/** UNDP's Human Development Index, as published by Our World in Data (CC BY). */
async function hdi(known) {
  const text = await get('https://ourworldindata.org/grapher/human-development-index.csv?useColumnShortNames=true', { type: 'text' });
  const out = [], rows = table(text);
  const codeKey = Object.keys(rows[0]).find((k) => /^code$/i.test(k)), yearKey = Object.keys(rows[0]).find((k) => /^year$/i.test(k)), valueKey = Object.keys(rows[0]).find((k) => /hdi/i.test(k));
  for (const r of rows) { const code = r[codeKey] === 'OWID_KOS' ? 'XKX' : r[codeKey] === 'OWID_WRL' ? 'WLD' : r[codeKey], v = Number(r[valueKey]); if ((known.has(code) || code === 'WLD') && v > 0) out.push([code, Number(r[yearKey]), six(v)]); }
  if (out.length < 1000) throw new Error('the HDI table looks incomplete');
  return { updated: null, rows: out };
}

/** The sets of figures: id, how long they stay fresh, how to fetch them. */
export function figures(known) {
  const extra = [...new Set(METRICS.filter((m) => m.imf).map((m) => m.imf))];
  return [
    ...METRICS.filter((m) => isBank(m.id)).map((m) => ({ id: m.id, ttl: 7 * DAY, load: () => worldBank(m.id, m.since, known) })),
    ...METRICS.filter((m) => m.id.startsWith('imf:')).map((m) => ({ id: m.id, ttl: 7 * DAY, load: () => imf(m.id.slice(4), known) })),
    ...extra.map((x) => ({ id: `imf:${x}`, ttl: 7 * DAY, load: () => stopgap(x, known) })),
    { id: 'owid:hdi', ttl: 30 * DAY, load: () => hdi(known) }
  ];
}

// ------------------------------------------------------------------ single answers

const sparql = async (query) => (await get('https://query.wikidata.org/sparql', { method: 'POST', body: `query=${encodeURIComponent(query)}`, headers: { accept: 'application/sparql-results+json', 'content-type': 'application/x-www-form-urlencoded' }, timeout: 45000 })).results.bindings;
const tail = (iri) => iri.split('/').pop();

/** Who leads each country, from Wikidata (CC0): head of state and head of government. */
async function leaders(ids) {
  const byQ = Object.fromEntries(Object.entries(ids).map(([code, q]) => [q, code]));
  const rows = await sparql(`SELECT ?c ?role ?person ?personLabel ?since ?r ?office ?officeLabel WHERE { VALUES ?c {${Object.values(ids).map((q) => `wd:${q}`).join(' ')}} VALUES (?p ?ps ?role ?o) { (p:P35 ps:P35 "state" wdt:P1906) (p:P6 ps:P6 "gov" wdt:P1313) } ?c ?p ?s . ?s ?ps ?person ; wikibase:rank ?r . FILTER(?r != wikibase:DeprecatedRank) FILTER NOT EXISTS { ?s pq:P582 ?end } OPTIONAL { ?s pq:P580 ?since } OPTIONAL { ?c ?o ?office } SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". } }`);
  const out = {};
  for (const r of rows) {
    const code = byQ[tail(r.c.value)], role = r.role.value, name = r.personLabel?.value;
    if (!code || !name || /^Q\d+$/.test(name)) continue;
    const since = r.since?.value?.slice(0, 10) ?? null, best = r.r.value.endsWith('PreferredRank') ? 1 : 0, old = out[code]?.[role];
    const office = r.officeLabel && !/^Q\d+$/.test(r.officeLabel.value) ? r.officeLabel.value : null;
    if (old && (old.best > best || (old.best === best && (old.since ?? '') >= (since ?? '')))) continue;
    (out[code] ??= {})[role] = { name, since, office, best };
  }
  for (const o of Object.values(out)) for (const r of Object.values(o)) delete r.best;
  if (Object.keys(out).length < 150) throw new Error('Wikidata sent too few leaders');
  return out;
}

/**
 * Some rows of an OECD table (CC BY 4.0), its latest years, through DB.nomics, which republishes official
 * statistics. The OECD's own server fails when it is asked for only a part of a table.
 */
async function picked(name, dimensions) {
  const { series } = await get(`https://api.db.nomics.world/v22/series/OECD/${name}?observations=1&limit=1000&dimensions=${encodeURIComponent(JSON.stringify(dimensions))}`, { timeout: 60000 });
  if (series.num_found > series.docs.length) throw new Error(`only ${series.docs.length} of ${series.num_found} rows of the OECD's table came`);
  const since = new Date().getUTCFullYear() - 3;
  return series.docs.flatMap((d) => d.period.map((p, i) => ({ ...d.dimensions, year: Number(p), value: d.value[i] }))).filter((r) => r.year >= since && typeof r.value === 'number');
}

/**
 * A whole table from the OECD itself, where it is some months newer. It answers one form of the question while
 * another fails, so there are three. It allows 60 requests an hour, so a refusal ends the matter at once.
 */
async function whole(name, version, since) {
  let failure;
  for (const [v, year] of [[version, since + 1], [version, since], ['', since]]) {
    try { return table(await get(`https://sdmx.oecd.org/public/rest/data/OECD.CTP.TPS,${name},${v}/all?startPeriod=${year}&dimensionAtObservation=AllDimensions&format=csvfilewithlabels`, { type: 'text', timeout: 60000 })).map((r) => ({ ...r, year: Number(r.TIME_PERIOD), value: r.OBS_VALUE === '' ? NaN : Number(r.OBS_VALUE) })); }
    catch (error) { failure = error; if (/ 429$/.test(error.message)) break; await new Promise((r) => { setTimeout(r, 1200); }); }
  }
  throw failure;
}

/** What is left of an average wage in the EU (Eurostat). */
const EURO = { EL: 'GRC', UK: 'GBR', BE: 'BEL', BG: 'BGR', CZ: 'CZE', DK: 'DNK', DE: 'DEU', EE: 'EST', IE: 'IRL', ES: 'ESP', FR: 'FRA', HR: 'HRV', IT: 'ITA', CY: 'CYP', LV: 'LVA', LT: 'LTU', LU: 'LUX', HU: 'HUN', MT: 'MLT', NL: 'NLD', AT: 'AUT', PL: 'POL', PT: 'PRT', RO: 'ROU', SI: 'SVN', SK: 'SVK', FI: 'FIN', SE: 'SWE', IS: 'ISL', NO: 'NOR', CH: 'CHE', TR: 'TUR' };
async function earnings() {
  const out = {}, j = await get(`https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/earn_nt_net?format=JSON&lang=EN&currency=NAC&ecase=P1_NCH_AW100&sinceTimePeriod=${new Date().getUTCFullYear() - 3}`);
  {
    const size = j.size, cat = (d) => j.dimension[d].category.index, stride = size.map((_, i) => size.slice(i + 1).reduce((a, b) => a * b, 1));
    const read = (part, geo, time) => j.value[j.id.reduce((s, d, i) => s + stride[i] * ({ estruct: cat('estruct')[part], geo: cat('geo')[geo], time: cat('time')[time] }[d] ?? 0), 0)];
    for (const geo of Object.keys(cat('geo'))) for (const time of Object.keys(cat('time')).sort()) {
      const code = EURO[geo], gross = read('GRS', geo, time), net = read('NET', geo, time), social = read('SOC', geo, time);
      if (code && gross > 0 && net > 0) out[code] = { year: Number(time), gross: Math.round(gross), net: Math.round(net), social: six(social / gross * 100), from: 'Eurostat' };
    }
  }
  if (Object.keys(out).length < 20) throw new Error('Eurostat sent too few countries');
  return out;
}

/** The same for the OECD's members, from its Taxing Wages report: one person without children on the average wage. */
async function wages(known) {
  const found = {}, out = {};
  const part = { 'GEBT/XDC': 'gross', 'NIAT/XDC': 'net', 'AV_R_EMPEE_SSC/PT_WG_EARN_G': 'social' };
  for (const r of await picked('DSD_TAX_WAGES_COMP@DF_TW_COMP', { MEASURE: ['GEBT', 'NIAT', 'AV_R_EMPEE_SSC'], UNIT_MEASURE: ['XDC', 'PT_WG_EARN_G'], HOUSEHOLD_TYPE: ['S_C0'], INCOME_PRINCIPAL: ['AW100'] })) {
    const k = part[`${r.MEASURE}/${r.UNIT_MEASURE}`];
    if (k && known.has(r.REF_AREA)) ((found[r.REF_AREA] ??= {})[r.year] ??= {})[k] = k === 'social' ? six(r.value) : Math.round(r.value);
  }
  for (const [code, years] of Object.entries(found)) { const last = Object.keys(years).sort().findLast((y) => years[y].gross > 0 && years[y].net > 0); if (last) out[code] = { year: Number(last), ...years[last], from: 'OECD' }; }
  if (Object.keys(out).length < 25) throw new Error('the OECD\'s table of wages has too few countries');
  return out;
}

/** Combined corporate income tax rate (OECD, about 140 countries). */
async function corporate(known) {
  const out = {}, rows = await whole('DSD_TAX_CIT@DF_CIT', '2.0', new Date().getUTCFullYear() - 1).catch(() => picked('DSD_TAX_CIT@DF_CIT', { MEASURE: ['CIT_C'], SECTOR: ['S13'], TARGETING: ['ST'] }));
  for (const r of rows) {
    if (r.MEASURE !== 'CIT_C' || !known.has(r.REF_AREA) || !Number.isFinite(r.value) || (r.SECTOR && r.SECTOR !== 'S13') || (r.TARGETING && r.TARGETING !== 'ST')) continue;
    if (!(out[r.REF_AREA]?.year > r.year)) out[r.REF_AREA] = { rate: six(r.value), year: r.year };
  }
  if (Object.keys(out).length < 60) throw new Error('the OECD\'s table of corporate tax rates has too few countries');
  return out;
}

/** Ages in five-year steps, women and men together, in percent (World Bank). One request per step: it hangs on more. */
const STEPS = ['0004', '0509', '1014', '1519', '2024', '2529', '3034', '3539', '4044', '4549', '5054', '5559', '6064', '6569', '7074', '7579', '80UP'];
async function ages(known) {
  const ids = [...STEPS.flatMap((s) => [`SP.POP.${s}.FE.5Y`, `SP.POP.${s}.MA.5Y`]), 'SP.POP.TOTL.FE.ZS'], got = {}, todo = [...ids];
  let year = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let id = todo.shift(); id; id = todo.shift()) {
      const [, rows] = await get(`https://api.worldbank.org/v2/country/all/indicator/${id}?format=json&mrnev=1&per_page=400`, { timeout: 20000 });
      got[id] = Object.fromEntries((rows ?? []).filter((r) => r.value !== null).map((r) => { year = Math.max(year, Number(r.date)); return [r.countryiso3code, r.value]; }));
    }
  }));
  const share = {};
  for (const code of Object.keys(got['SP.POP.TOTL.FE.ZS'])) {
    const women = got['SP.POP.TOTL.FE.ZS'][code] / 100, list = STEPS.map((s) => got[`SP.POP.${s}.FE.5Y`][code] * women + got[`SP.POP.${s}.MA.5Y`][code] * (1 - women));
    if ((known.has(code) || code === 'WLD') && list.every(Number.isFinite)) share[code] = list.map((v) => Math.round(v * 100) / 100);
  }
  if (Object.keys(share).length < 150) throw new Error('the ages are incomplete');
  return { year, share };
}

/** Exchange rates against the US dollar, about 160 currencies, once a day. */
async function rates() {
  const j = await get('https://open.er-api.com/v6/latest/USD');
  if (j.result !== 'success') throw new Error('no exchange rates');
  return { day: new Date(j.time_last_update_unix * 1000).toISOString().slice(0, 10), usd: j.rates };
}

/** Earthquakes: magnitude 2.5 and up in the last day, 4.5 and up in the last week (USGS, public domain). */
async function quakes() {
  const [day, week] = await Promise.all(['2.5_day', '4.5_week'].map((f) => get(`https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/${f}.geojson`)));
  const all = new Map();
  for (const f of [...week.features, ...day.features]) { const p = f.properties, [lon, lat, depth] = f.geometry.coordinates; if (p.type === 'earthquake' && p.mag) all.set(f.id, { id: f.id, mag: Math.round(p.mag * 10) / 10, place: p.place, time: p.time, lon: six(lon), lat: six(lat), depth: Math.round(depth) }); }
  return [...all.values()].sort((a, b) => b.time - a.time);
}

export const documents = (known, ids) => ({
  leaders: { ttl: 12 * HOUR, load: () => leaders(ids) },
  wages: { ttl: 14 * DAY, load: () => wages(known) },
  earnings: { ttl: 14 * DAY, load: earnings },
  corporate: { ttl: 14 * DAY, load: () => corporate(known) },
  ages: { ttl: 30 * DAY, load: () => ages(known) },
  rates: { ttl: 8 * HOUR, load: rates },
  quakes: { ttl: 10 * 60e3, load: quakes }
});

// --------------------------------------------------------------------- one place

const point = ([lon, lat]) => `latitude=${lat}&longitude=${lon}`;

/** The sky over the capital: Open-Meteo (CC BY 4.0). Waves and water for an ocean. */
export async function weather(place) {
  const at = place.city?.at ?? place.at;
  const [sky, air, sea] = await Promise.all([
    get(`https://api.open-meteo.com/v1/forecast?${point(at)}&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`, { timeout: 12000 }),
    place.kind === 'ocean' ? null : get(`https://air-quality-api.open-meteo.com/v1/air-quality?${point(at)}&current=european_aqi,pm2_5`, { timeout: 12000 }).catch(() => null),
    place.kind === 'ocean' ? get(`https://marine-api.open-meteo.com/v1/marine?${point(at)}&current=wave_height,wave_period,sea_surface_temperature`, { timeout: 12000 }).catch(() => null) : null
  ]);
  const c = sky.current;
  return {
    time: c.time, offset: sky.utc_offset_seconds, temp: c.temperature_2m, feels: c.apparent_temperature, humidity: c.relative_humidity_2m, day: c.is_day === 1, code: c.weather_code, cloud: c.cloud_cover,
    rain: c.rain + c.showers, snow: c.snowfall, wind: c.wind_speed_10m, from: c.wind_direction_10m, high: sky.daily.temperature_2m_max[0], low: sky.daily.temperature_2m_min[0], sunrise: sky.daily.sunrise[0], sunset: sky.daily.sunset[0],
    air: air?.current?.european_aqi ?? null, pm: air?.current?.pm2_5 ?? null,
    waves: sea?.current?.wave_height ?? null, period: sea?.current?.wave_period ?? null, water: sea?.current?.sea_surface_temperature ?? null
  };
}

/** The opening of the Wikipedia article (CC BY-SA) and how many people read it lately. */
export async function brief(place) {
  const title = encodeURIComponent(place.wiki.replaceAll(' ', '_'));
  const ymd = (t) => new Date(t).toISOString().slice(0, 10).replaceAll('-', '');
  const [text, reads] = await Promise.all([
    get(`https://en.wikipedia.org/api/rest_v1/page/summary/${title}`, { timeout: 12000 }),
    get(`https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${title}/daily/${ymd(Date.now() - 31 * DAY)}/${ymd(Date.now() - DAY)}`, { timeout: 12000 }).catch(() => null)
  ]);
  return { text: text.extract, url: text.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${title}`, edited: text.timestamp ?? null, reads: reads?.items?.map((i) => i.views) ?? [], lastRead: reads?.items?.at(-1)?.timestamp?.slice(0, 8) ?? null };
}

/** Yesterday's Earth, stitched by NASA from one satellite's passes (public domain). */
export async function earth(width = 2048) {
  for (const back of [1, 2]) {
    const day = new Date(Date.now() - back * DAY).toISOString().slice(0, 10);
    for (const layer of ['VIIRS_NOAA21_CorrectedReflectance_TrueColor', 'VIIRS_NOAA20_CorrectedReflectance_TrueColor']) {
      const body = await get(`https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&SRS=EPSG:4326&BBOX=-180,-90,180,90&FORMAT=image/jpeg&WIDTH=${width}&HEIGHT=${width / 2}&LAYERS=${layer}&TIME=${day}`, { type: 'bytes', timeout: 60000 }).catch(() => null);
      // A day that is still missing comes back black, and a black picture is small.
      if (body && body.length > 150_000 && body[0] === 0xff && body[1] === 0xd8) return { body, day };
    }
  }
  throw new Error('NASA has no picture of yesterday yet');
}
