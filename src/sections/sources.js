// Where everything comes from, how fresh it is, and what to keep in mind.
import { h } from '../ui/dom.js';
import { loadStatus } from '../data/live.js';
import { ago } from '../data/format.js';

const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
const MAPS = [
  ['Outlines', link('https://www.naturalearthdata.com/', 'Natural Earth'), '1:10 million, public domain. Eighteen of the smallest places come from ', link('https://www.geoboundaries.org/', 'geoBoundaries'), ' (CC BY 4.0, ODbL).'],
  ['Heights and depths', link('https://www.ncei.noaa.gov/products/etopo-global-relief-model', 'ETOPO'), 'by NOAA, public domain.'],
  ['City lights', link('https://earthobservatory.nasa.gov/features/NightLights', 'Black Marble 2016'), 'by NASA, public domain.'],
  ['Capitals, peaks, names', link('https://www.wikidata.org/', 'Wikidata'), 'CC0.'],
  ['Languages, currencies, borders', link('https://github.com/mledoze/countries', 'mledoze/countries'), 'ODbL. Both lists are corrected by hand where they were wrong or out of date.'],
  ['Flags', link('https://flagicons.lipis.dev/', 'flag-icons'), 'MIT.'],
  ['Letters', link('https://fonts.google.com/specimen/Geologica', 'Geologica'), 'SIL Open Font License.']
];

export function createSources() {
  const title = h('h2', { id: 'sources-h' }), lead = h('p', { class: 'lead' }), table = h('table', { class: 'credits' });
  const el = h('section', { class: 'sheet sources', id: 'sources', 'aria-labelledby': 'sources-h' }, h('div', { class: 'wrap' }, title, lead, table,
    h('div', { class: 'notes' },
      h('div', {}, h('h3', {}, 'How the sizes stay true'), h('p', {}, 'Every place is cut out in a map projection of its own, centred on itself, that keeps areas exact. Carrying it across the globe turns it as one stiff piece, so nothing stretches. The areas in the text are the official totals, lakes and rivers included.'),
        h('p', {}, 'The outlines are simplified, so for a few places the drawing and the official figure differ by more than a tenth: the Maldives and other coral islands above all, and the Netherlands and Saudi Arabia by about 11%.')),
      h('div', {}, h('h3', {}, 'What to keep in mind'), h('p', {}, 'A border on this map is the line that its source draws, not an opinion. Figures are the latest that each source has, so two places can stand side by side with different years; the table shows which.'),
        h('p', {}, 'Russia’s land is split at the Urals between Europe and Asia, while its people count towards Europe, as in the statistics of the United Nations.')),
      h('div', {}, h('h3', {}, 'The maps'), h('dl', {}, MAPS.map(([name, a, ...rest]) => h('div', {}, h('dt', {}, name), h('dd', {}, a, ' ', rest)))))),
    h('footer', {}, h('p', {}, 'Terra Scale. No account, no cookies, no tracking.'), h('div', {}, h('a', { href: '/' }, 'More apps by Emanuel'), h('a', { href: '#top' }, 'Back to the globe')))));

  async function draw(changed) {
    if (changed && !changed.has('all')) return;
    let s; try { s = await loadStatus(); } catch { title.textContent = 'Where it all comes from'; lead.textContent = 'The list of sources can’t be reached right now. Try again in a minute.'; return; }
    const last = Math.max(...s.sources.map((x) => x.fetched ?? 0));
    title.textContent = `${s.sources.length} open sources feed this page, last checked ${ago(last)}`;
    lead.textContent = 'Nobody types these numbers in. A small server asks each source again on its own schedule and keeps the last good answer, so the page works even when one of them is down.';
    table.replaceChildren(
      h('thead', {}, h('tr', {}, ['Source', 'What it is used for', 'Checked', 'Licence'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, s.sources.map((x) => h('tr', {},
        h('th', { scope: 'row' }, link(x.link, x.name), h('span', {}, x.by)),
        h('td', {}, x.what),
        h('td', {}, x.fetched ? ago(x.fetched)[0].toUpperCase() + ago(x.fetched).slice(1) : 'When someone looks', h('span', {}, x.failing ? 'not answering now, older figures shown' : x.every)),
        h('td', {}, x.licence[0].toUpperCase() + x.licence.slice(1))))));
  }
  return { el, draw, name: 'Sources' };
}
