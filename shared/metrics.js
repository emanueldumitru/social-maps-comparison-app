// Every figure the site compares: where it comes from, how to read it, and how the
// countries of a continent add up. Used by the server (what to fetch) and by the
// page (what to show).
//
// said: what it is called in the middle of a sentence.
// sum: 'sum' adds up; 'people' / 'land' is an average weighted by population or
// area; 'ratio' divides two sums; null means a continent has no meaningful value.

export const METRICS = [
  // People
  { id: 'SP.POP.TOTL', key: 'population', group: 'People', name: 'Population', said: 'population', unit: 'people', since: 1960, sum: 'sum', imf: 'LP' },
  { id: 'EN.POP.DNST', key: 'density', group: 'People', name: 'People per km²', said: 'how crowded they are', unit: 'density', since: 1961, sum: ['SP.POP.TOTL', 'area'], log: true },
  { id: 'SP.POP.GROW', key: 'growth', group: 'People', name: 'Population growth', said: 'population growth', unit: '%/yr', digits: 2, since: 1961, sum: 'people' },
  { id: 'SP.URB.TOTL.IN.ZS', key: 'urban', group: 'People', name: 'Live in towns and cities', said: 'city life', unit: '%', since: 1960, sum: 'people' },
  { id: 'SP.POP.0014.TO.ZS', key: 'young', group: 'People', name: 'Younger than 15', said: 'their share of children', unit: '%', since: 1960, sum: 'people' },
  { id: 'SP.POP.65UP.TO.ZS', key: 'old', group: 'People', name: '65 and older', said: 'their share of old people', unit: '%', since: 1960, sum: 'people' },
  { id: 'SP.DYN.TFRT.IN', key: 'children', group: 'People', name: 'Births per woman', said: 'births per woman', unit: 'each', digits: 2, since: 1960, sum: 'people' },
  { id: 'SM.POP.NETM', key: 'migration', group: 'People', name: 'Arrivals minus departures', said: 'migration', unit: 'people/yr', since: 1960, sum: 'sum', signed: true },
  // Life
  { id: 'SP.DYN.LE00.IN', key: 'life', group: 'Life', name: 'Life expectancy at birth', said: 'life expectancy', unit: 'years', digits: 1, since: 1960, sum: 'people' },
  { id: 'owid:hdi', key: 'hdi', group: 'Life', name: 'Human Development Index', said: 'human development', unit: 'index', digits: 3, since: 1990, sum: null },
  { id: 'SH.DYN.MORT', key: 'mortality', group: 'Life', name: 'Children who die before five, per 1,000', said: 'child deaths', unit: 'each', digits: 1, since: 1960, sum: null, log: true },
  { id: 'SH.MED.PHYS.ZS', key: 'doctors', group: 'Life', name: 'Doctors per 1,000 people', said: 'doctors per person', unit: 'each', digits: 1, since: 1990, sum: null },
  { id: 'IT.NET.USER.ZS', key: 'internet', group: 'Life', name: 'Use the internet', said: 'internet use', unit: '%', since: 1995, sum: 'people' },
  { id: 'VC.IHR.PSRC.P5', key: 'homicides', group: 'Life', name: 'Homicides per 100,000 people', said: 'homicides', unit: 'each', digits: 1, since: 1990, sum: null, log: true },
  // Money
  { id: 'NY.GDP.MKTP.CD', key: 'gdp', group: 'Money', name: 'Size of the economy (GDP)', said: 'the size of the economy', unit: '$', since: 1960, sum: 'sum', imf: 'NGDPD' },
  { id: 'NY.GDP.PCAP.CD', key: 'gdpEach', group: 'Money', name: 'GDP per person', said: 'GDP per person', unit: '$', since: 1960, sum: ['NY.GDP.MKTP.CD', 'SP.POP.TOTL'], log: true, imf: 'NGDPDPC' },
  { id: 'NY.GDP.PCAP.PP.CD', key: 'gdpPpp', group: 'Money', name: 'GDP per person at local prices', said: 'GDP per person at local prices', unit: '$', since: 1990, sum: 'people', log: true, imf: 'PPPPC' },
  { id: 'imf:NGDP_RPCH', key: 'growthNow', group: 'Money', name: 'Economic growth', said: 'economic growth', unit: '%/yr', digits: 1, sum: null, signed: true },
  { id: 'imf:PCPIPCH', key: 'inflation', group: 'Money', name: 'Inflation', said: 'inflation', unit: '%/yr', digits: 1, sum: null, log: true },
  { id: 'SL.UEM.TOTL.ZS', key: 'jobless', group: 'Money', name: 'Unemployment', said: 'unemployment', unit: '%', digits: 1, since: 1991, sum: 'people' },
  { id: 'imf:GGXWDG_NGDP', key: 'debt', group: 'Money', name: 'Government debt, share of GDP', said: 'government debt', unit: '%', digits: 0, sum: null },
  { id: 'SI.POV.GINI', key: 'gini', group: 'Money', name: 'Income inequality (Gini)', said: 'inequality', unit: 'index', digits: 1, since: 1990, sum: null },
  { id: 'SH.XPD.CHEX.GD.ZS', key: 'health', group: 'Money', name: 'Spent on health, share of GDP', said: 'health spending', unit: '%', digits: 1, since: 2000, sum: null },
  { id: 'MS.MIL.XPND.GD.ZS', key: 'military', group: 'Money', name: 'Spent on the military, share of GDP', said: 'military spending', unit: '%', digits: 1, since: 1960, sum: null },
  // Land and climate
  { id: 'area', key: 'area', group: 'Land and climate', name: 'Area', said: 'area', unit: 'area', sum: 'sum', still: true },
  { id: 'high', key: 'high', group: 'Land and climate', name: 'Highest point', said: 'their highest point', unit: 'height', sum: 'max', still: true },
  { id: 'AG.LND.FRST.ZS', key: 'forest', group: 'Land and climate', name: 'Covered by forest', said: 'forest cover', unit: '%', digits: 1, since: 1990, sum: 'land' },
  { id: 'AG.LND.AGRI.ZS', key: 'farmland', group: 'Land and climate', name: 'Farmland', said: 'farmland', unit: '%', digits: 1, since: 1961, sum: 'land' },
  { id: 'ER.LND.PTLD.ZS', key: 'protected', group: 'Land and climate', name: 'Protected land', said: 'protected land', unit: '%', digits: 1, since: 2016, sum: 'land' },
  { id: 'AG.LND.PRCP.MM', key: 'rain', group: 'Land and climate', name: 'Rain and snow in a year', said: 'rainfall', unit: 'rain', since: 1961, sum: 'land' },
  { id: 'EN.GHG.CO2.PC.CE.AR5', key: 'co2', group: 'Land and climate', name: 'CO₂ per person', said: 'CO₂ per person', unit: 't', digits: 1, since: 1970, sum: 'people', log: true },
  { id: 'EG.ELC.RNEW.ZS', key: 'renewable', group: 'Land and climate', name: 'Electricity from renewables', said: 'renewable electricity', unit: '%', digits: 0, since: 1990, sum: null }
];

export const byId = Object.fromEntries(METRICS.map((m) => [m.id, m]));
export const byKey = Object.fromEntries(METRICS.map((m) => [m.key, m]));
export const isBank = (id) => /^[A-Z]{2}\./.test(id);
