# Terra Scale

Pick two places and see how they really compare. Carry one across a 3D relief globe
at true size, unroll the map that distorts it, fill one with copies of the other, and
read their weather, people, money and mountains side by side.

Live: https://artifactory.saikobit.com/applications/4d711452-dbb5-45f5-8d64-da58aacdf363

![Romania laid over the United States on the relief globe](public/share.jpg)

233 countries and territories, the continents, the oceans and the European Union. No
account, no cookies, no tracking, no API keys.

## Run it

Needs Node 24 or newer (the server uses the SQLite that is built into Node; with nvm,
`nvm use` picks it from `.nvmrc`).

```bash
npm install
npm run build && npm start   # everything, on http://127.0.0.1:4330
npm test
```

To work on the page, keep `npm start` running for the live data and open the
self-updating version from `npm run dev`, on http://127.0.0.1:4320.

## Publish it

```bash
npm run release
```

builds the page and puts it, with its small server, into the artifactory's repository
next door (`../emi-applications-artifactory/applications/<id>/`). Commit and deploy
there. The folder is written from scratch each time, so never edit it by hand.

## How it works

| Folder | What is in it |
| --- | --- |
| `src/stage` | The globe: three.js, one mesh that the graphics card bends between globe, web map and equal-area map |
| `src/sections` | The rest of the page, one file per section |
| `src/ui` | Headline, search, charts, sharing |
| `server` | The live data: a request handler without dependencies, and one SQLite file |
| `shared/metrics.js` | The list of figures, used by both |
| `data`, `public/geo` | Prepared maps, names, facts |
| `tools` | The scripts that prepare them, and the release |

**Sizes stay true.** Each place is cut out in an equal-area projection centred on
itself. Dragging it turns it as one stiff piece, so nothing stretches. The areas in the
text are the official totals, lakes and rivers included.

**Nothing runs on a timer.** A visit gets the stored answer at once, and whatever is
old is fetched behind it. A source that is down, or that suddenly sends almost
nothing, costs freshness and nothing else. The first start uses
`server/seed.json.gz`, so the page is never empty, and the host can sleep when nobody
is there. However many people come, the free services are asked at most 90 times in
ten minutes and 2,500 times a day.

## Where the live data comes from

All of it is public, free and needs no key.

| Source | Used for | Asked again | Licence |
| --- | --- | --- | --- |
| World Bank, World Development Indicators | People, life, land, most of the money figures | weekly | CC BY 4.0 |
| IMF, World Economic Outlook (SDMX) | The current year's growth, inflation, debt; Taiwan, and where the World Bank is more than two years behind | weekly | free with attribution |
| UNDP's Human Development Index, via Our World in Data | Human development | monthly | CC BY 4.0 |
| OECD, Taxing Wages, through DB.nomics | What is left of a wage | every two weeks | CC BY 4.0 |
| OECD, corporate tax rates (SDMX; DB.nomics if that fails) | Company tax | every two weeks | CC BY 4.0 |
| Eurostat, `earn_nt_net` | Wages where the OECD has none | every two weeks | CC BY 4.0 |
| Wikidata (SPARQL) | Heads of state and government | twice a day | CC0 |
| ExchangeRate-API, open access | Exchange rates | every 8 hours | free, needs a link back |
| US Geological Survey | Earthquakes of the last week | every 10 minutes | public domain |
| Open-Meteo | Weather, air, waves | every 15 minutes, for the places on screen | CC BY 4.0, 10,000 calls a day, non-commercial |
| Wikipedia and Wikimedia page views | Introductions, how often they are read | daily, for the places on screen | CC BY-SA 4.0 |
| NASA GIBS, VIIRS on NOAA-21 | Yesterday's Earth | daily | public domain |

The OECD's own server allows 60 requests an hour and fails when asked for a part of a
table, so the wages come from DB.nomics' copy. The tax rates stay with the OECD, whose
table is some months newer than the copy.

Looked at and left out: REST Countries (its free v3.1 is retired), the IMF's
DataMapper (turns away programs; the SDMX service has the same figures), UNDP's own
API (needs a key), the World Bank's land area `AG.SRF.TOTL.K2` (gaps and odd values)
and tourist arrivals (stops in 2020), the OECD's personal income tax tables
(errors or empty), NASA EONET, Frankfurter, GBIF, WHO and UNESCO (they work, the page
does not need them).

If the page ever earns money, Open-Meteo needs a paid plan.

## Prepared once, kept in the repository

| Command | Makes | From |
| --- | --- | --- |
| `npm run assets:geo` | Outlines and the world mesh | Natural Earth 1:10m; geoBoundaries for 18 tiny places |
| `npm run assets:relief` | Heights of each place, land and sea floor | ETOPO (NOAA) |
| `npm run assets:places` | Names, capitals, peaks, areas, languages, currencies | Wikidata, mledoze/countries (ODbL), NOAA's ocean table, corrections by hand in the script |
| `npm run assets:flags` | The sheet of flags | flag-icons (MIT) |
| `npm run assets:city` | City lights | Black Marble 2016 (NASA) |
| `npm run seed` | The figures a new server starts with | the live sources above |

Run them in that order. Downloads are kept in `.cache/`. The typeface is Geologica
(SIL Open Font License), in `public/fonts`.

Because the outlines are simplified, the drawing of a few places differs from the
official area by more than a tenth: coral islands above all, and the Netherlands and
Saudi Arabia by about 11%. The text always gives the official figure.
