// What belongs to what: the few decisions the geometry build can't read from the
// source data.

/** Features that are part of another place on this map. */
export const ATTACH = {
  ESB: 'CYP', WSB: 'CYP', // the UK bases on Cyprus: the island is shown whole
  USG: 'CUB', // Guantánamo Bay
  ALA: 'FIN', ALD: 'FIN' // Åland: Finland's figures include it
};

/** Land that is drawn but can't be chosen: nobody lives there, or nobody's figures cover it. */
export const NEUTRAL = new Set(['ATF', 'HMD', 'SGS', 'IOT', 'UMI', 'BRT', 'PGA', 'SCR', 'BVT', 'SPI']);

/** A part farther than this from the rest of a place is "remote" (Alaska, French Guiana…). */
export const REMOTE_KM = 600;

/** Where distance alone gives the wrong answer. */
export const REMOTE_RULE = {
  NOR: (lon, lat) => lat > 72 || lon < 0, // Svalbard, Jan Mayen
  PRT: (lon) => lon < -11, // Madeira, the Azores
  // Archipelagos: every island counts.
  KIR: 'none', FSM: 'none', PYF: 'none', MHL: 'none', TUV: 'none', SYC: 'none', MUS: 'none', COK: 'none', PCN: 'none', SHN: 'none', TON: 'none', VUT: 'none', SLB: 'none', PLW: 'none', MNP: 'none', BHS: 'none', MDV: 'none', TCA: 'none', CYM: 'none', BMU: 'none', BLM: 'none', SGP: 'none', BHR: 'none', GIB: 'none', IDN: 'none', PHL: 'none', ATA: 'none',
  AFR: 'none', ASI: 'none', EUR: 'none', NAC: 'none', SAC: 'none', OCE: 'none', EUU: 'none',
  PACO: 'none', ATLO: 'none', INDO: 'none', ARCO: 'none', SOUO: 'none', MEDS: 'none', CARS: 'none', BLKS: 'none'
};

/** Small places whose outline comes from geoBoundaries instead of Natural Earth. */
export const FINER = 'MCO VAT GIB NRU SGP BHR CYM SMR NIU LIE AND BMU COK BLM MDV TON KIR TCA'.split(' ');

/** The Europe–Asia line through Russia, south to north: the Caspian, the Ural river, the Urals, the Kara Sea. */
export const URALS = [
  [48.9, 40.0], [49.6, 44.0], [50.6, 46.2], [51.4, 48.6], [51.3, 51.35], [54.6, 51.0], [58.4, 50.6], [59.1, 52.3], [58.8, 53.6],
  [59.4, 54.6], [59.6, 55.9], [59.1, 57.6], [59.4, 59.2], [59.2, 61.4], [59.6, 63.2], [60.9, 64.9], [63.6, 66.4], [66.0, 67.7], [66.3, 68.6], [65.0, 69.3], [62.0, 69.95], [59.0, 70.5], [58.5, 71.2], [64.0, 74.0], [70.0, 78.0], [68.0, 84.0]
];

const EU = new Set('AUT BEL BGR HRV CYP CZE DNK EST FIN FRA DEU GRC HUN IRL ITA LVA LTU LUX MLT NLD POL PRT ROU SVK SVN ESP SWE'.split(' '));
const ASIA_TOO = new Set(['CYP', 'TUR', 'GEO', 'ARM', 'AZE', 'KAZ']);

/** Parts of a country that lie on another continent. */
function placeOf(country, meta, lon, lat) {
  if (country === 'FRA') {
    if (lon < -50 && lat < 7) return 'SAC';
    if (lon < -50) return 'NAC';
    if (lon > 40) return 'AFR';
  }
  if (country === 'NLD' && lon < -50) return lat < 13 ? 'SAC' : 'NAC';
  if (country === 'USA' && lon < -150 && lat < 30) return 'OCE';
  if (country === 'ESP' && lat < 30) return 'AFR';
  if (country === 'PRT' && lat < 34) return 'AFR';
  if (country === 'NOR' && lat < 0) return null;
  if (country === 'GRL') return 'NAC';
  if (ASIA_TOO.has(country)) return 'ASI';
  const byName = { Africa: 'AFR', Asia: 'ASI', Europe: 'EUR', 'North America': 'NAC', 'South America': 'SAC', Oceania: 'OCE', Antarctica: 'ATA' };
  return byName[meta?.continent] ?? { MDV: 'ASI', SYC: 'AFR', MUS: 'AFR', SHN: 'AFR' }[country] ?? null;
}

const whole = (code) => (country, meta, lon, lat) => placeOf(country, meta, lon, lat) === code;

export const CONTINENTS = {
  AFR: { has: whole('AFR') },
  ASI: { has: whole('ASI'), russia: 'east' },
  EUR: { has: whole('EUR'), russia: 'west' },
  NAC: { has: whole('NAC') },
  SAC: { has: whole('SAC') },
  OCE: { has: whole('OCE') },
  EUU: { has: (country, meta, lon, lat) => EU.has(country) && !(country === 'FRA' && (lon < -20 || lon > 20)) && !(country === 'NLD' && lon < -20) }
};

/** Which continent a whole country is counted in (for sums of people and money). */
export const continentOf = (country, meta) => (country === 'RUS' ? 'EUR' : placeOf(country, meta, country === 'FRA' ? 2 : country === 'USA' ? -98 : country === 'ESP' ? -3 : country === 'PRT' ? -8 : country === 'NLD' ? 5 : 0, country === 'FRA' ? 46 : country === 'USA' ? 39 : country === 'ESP' ? 40 : country === 'PRT' ? 39 : country === 'NLD' ? 52 : 45));
export const inEU = (country) => EU.has(country);

export const OCEANS = {
  PACO: { names: ['North Pacific Ocean', 'South Pacific Ocean', 'Philippine Sea', 'Coral Sea', 'Tasman Sea', 'South China Sea', 'Bering Sea', 'Sea of Okhotsk', 'Sea of Japan', 'Solomon Sea', 'Banda Sea', 'Arafura Sea', 'East China Sea', 'Java Sea', 'Celebes Sea', 'Timor Sea', 'Yellow Sea', 'Bismarck Sea', 'Sulu Sea', 'Gulf of Alaska', 'Gulf of Thailand', 'Gulf of Carpentaria', 'Molucca Sea', 'Makassar Strait', 'Golfo de California', 'Ceram Sea', 'Shelikhova Gulf', 'Gulf of Tonkin', 'Flores Sea', 'Bass Strait', 'Savu Sea', "Gulf of Anadyr'", 'Korea Strait', 'Bo Hai', 'Bristol Bay', 'Great Barrier Reef'] },
  ATLO: { names: ['North Atlantic Ocean', 'South Atlantic Ocean', 'Sargasso Sea', 'Caribbean Sea', 'Norwegian Sea', 'Gulf of Mexico', 'Labrador Sea', 'Davis Strait', 'Gulf of Guinea', 'North Sea', 'Gulf of Saint Lawrence', 'Bay of Biscay', 'Bahía de Campeche', 'English Channel', 'Straits of Florida', 'Gulf of Maine'] },
  INDO: { names: ['INDIAN OCEAN', 'Arabian Sea', 'Bay of Bengal', 'Great Australian Bight', 'Mozambique Channel', 'Laccadive Sea', 'Andaman Sea', 'Red Sea', 'Gulf of Aden', 'Persian Gulf', 'Gulf of Oman', 'Strait of Malacca'] },
  ARCO: { names: ['Arctic Ocean', 'Barents Sea', 'Greenland Sea', 'Kara Sea', 'Hudson Bay', 'East Siberian Sea', 'The North Western Passages', 'Laptev Sea', 'Beaufort Sea', 'Baffin Bay', 'Chukchi Sea', 'Foxe Basin', 'Hudson Strait', 'White Sea', 'Amundsen Gulf', 'James Bay', 'Gulf of Yana'] },
  SOUO: { cap: -60 },
  MEDS: { names: ['Mediterranean Sea', 'Tyrrhenian Sea', 'Ionian Sea', 'Adriatic Sea', 'Aegean Sea', 'Balearic Sea', 'Sea of Crete'] },
  CARS: { names: ['Caribbean Sea'] },
  BLKS: { names: ['Black Sea'] }
};
