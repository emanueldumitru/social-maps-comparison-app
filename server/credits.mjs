// Where the live figures come from, for the page and for anyone who wants to check.
import { METRICS, isBank } from '../shared/metrics.js';

export const SOURCES = [
  { id: 'worldbank', name: 'World Development Indicators', by: 'World Bank', what: 'People, life, land and most of the money figures', link: 'https://data.worldbank.org/', licence: 'CC BY 4.0', every: 'weekly', sets: [...METRICS.filter((m) => isBank(m.id)).map((m) => m.id), 'doc:ages'] },
  { id: 'imf', name: 'World Economic Outlook', by: 'International Monetary Fund', what: 'The current year’s growth, inflation and debt; Taiwan, and where the World Bank’s figures are old', link: 'https://data.imf.org/', licence: 'free with attribution', every: 'weekly', sets: [...METRICS.filter((m) => m.id.startsWith('imf:')).map((m) => m.id), ...new Set(METRICS.filter((m) => m.imf).map((m) => `imf:${m.imf}`))] },
  { id: 'hdi', name: 'Human Development Index', by: 'UNDP, via Our World in Data', what: 'Human Development Index', link: 'https://ourworldindata.org/human-development-index', licence: 'CC BY 4.0', every: 'monthly', sets: ['owid:hdi'] },
  { id: 'wages', name: 'Taxing Wages, corporate tax rates, net earnings', by: 'OECD (wages via DB.nomics) and Eurostat', what: 'What is left of an average wage, company tax', link: 'https://data-explorer.oecd.org/', licence: 'CC BY 4.0', every: 'every two weeks', sets: ['doc:wages', 'doc:earnings', 'doc:corporate'] },
  { id: 'wikidata', name: 'Wikidata', by: 'Wikimedia volunteers', what: 'Heads of state and government', link: 'https://www.wikidata.org/', licence: 'CC0', every: 'twice a day', sets: ['doc:leaders'] },
  { id: 'rates', name: 'Exchange rates', by: 'ExchangeRate-API', what: 'What one currency buys of the other', link: 'https://www.exchangerate-api.com', licence: 'free with attribution', every: 'every eight hours', sets: ['doc:rates'] },
  { id: 'quakes', name: 'Earthquake feed', by: 'US Geological Survey', what: 'Earthquakes of the last week', link: 'https://earthquake.usgs.gov/earthquakes/feed/', licence: 'public domain', every: 'every ten minutes', sets: ['doc:quakes'] },
  { id: 'weather', name: 'Weather, air and sea forecast', by: 'Open-Meteo', what: 'The sky over both capitals, air quality, waves', link: 'https://open-meteo.com/', licence: 'CC BY 4.0', every: 'every 15 minutes, for the places on screen', sets: [] },
  { id: 'wikipedia', name: 'Wikipedia', by: 'Wikimedia volunteers', what: 'The opening of each article, and how often it is read', link: 'https://en.wikipedia.org/', licence: 'CC BY-SA 4.0', every: 'daily, for the places on screen', sets: [] },
  { id: 'earth', name: 'Yesterday’s Earth', by: 'NASA EOSDIS GIBS, NOAA-21 satellite', what: 'The satellite view of the globe', link: 'https://www.earthdata.nasa.gov/data/instruments/viirs', licence: 'public domain', every: 'daily', sets: [] }
];
