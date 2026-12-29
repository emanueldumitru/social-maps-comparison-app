// The Columns view: every country as high as one of its figures.
import { h, icon } from './dom.js';
import { places, named } from '../data/places.js';
import { live, loadWorld, figure, ranked, byId } from '../data/live.js';
import { show, label } from '../data/figures.js';
import { rich } from './dom.js';
import { state, set } from '../state.js';

const CHOICE = ['SP.POP.TOTL', 'NY.GDP.MKTP.CD', 'NY.GDP.PCAP.CD', 'SP.DYN.LE00.IN', 'SP.DYN.TFRT.IN', 'SP.POP.65UP.TO.ZS', 'SP.URB.TOTL.IN.ZS', 'IT.NET.USER.ZS', 'EN.GHG.CO2.PC.CE.AR5', 'AG.LND.FRST.ZS', 'EG.ELC.RNEW.ZS', 'AG.LND.PRCP.MM', 'MS.MIL.XPND.GD.ZS', 'high'];
export const columnMetrics = CHOICE.map((id) => byId[id]);
const bulk = (m) => m.sum === 'sum'; // people, money: the volume of a column is the total
const LARGE = 4000; // km²: smaller places are thinner than a line and don't set the scale

/** Value a column is drawn with: per km² for totals, the figure itself for the rest. */
const drawn = (m, code) => { const f = figure(m.id, code); return f === null ? null : bulk(m) ? f.v / places[code].area : f.v; };

export function scaleOf(m) {
  const all = ranked(m.id).map(([c]) => [c, drawn(m, c)]).filter(([c]) => c !== 'ATA');
  const log = m.log || bulk(m);
  const large = all.filter(([c]) => places[c].area > LARGE).map(([, v]) => v).sort((a, b) => a - b);
  const at = (q) => large[Math.round((large.length - 1) * q)], top = log ? at(0.97) : large.at(-1);
  const lo = log ? Math.max(at(0.03), top / 1e5) : at(0.02), hi = at(0.985);
  const k = (v) => Math.max(0, Math.min(1, log ? Math.log(v / lo) / Math.log(hi / lo) : (v - lo) / (hi - lo)));
  const back = (t) => (log ? lo * (hi / lo) ** t : lo + (hi - lo) * t);
  const values = {}, heat = {};
  // The densest large countries may tower over the rest; tiny ones are cut at the same height.
  for (const [c, v] of all) { values[c] = Math.max(0, Math.min(places[c].area > LARGE ? 2.6 : 1.3, v / top)); heat[c] = k(v); }
  return { values, heat, back, top };
}

export function createColumns({ director, onText }) {
  let token = 0;

  async function raise() {
    const mine = ++token, m = byId[state.metric];
    if (!live.metrics) onText(['Fetching the figures …']);
    try { await loadWorld(); } catch { if (mine === token && state.mode === 'rise') onText(['The live figures can’t be reached right now. Try again in a minute.']); return; }
    if (mine !== token || state.mode !== 'rise') return;
    const { values, heat, back } = scaleOf(m);
    director.raise(values, heat);
    director.notes = ['a', 'b'].map((s) => { const f = figure(m.id, state[s]); return f ? show(m, f.v, state.units) : 'no figure'; });
    onText(words(m, back));
  }

  function words(m, back) {
    const a = figure(m.id, state.a), b = figure(m.id, state.b), u = state.units;
    const per = (x) => { const v = Number(x.toPrecision(2)); return (bulk(m) ? `${show(m.unit === '$' ? m : byId['EN.POP.DNST'], v, u, { bare: true })}` : show(m, v, u, { bare: true })); };
    const both = a && b ? `${named(state.a, true)}: **${show(m, a.v, u)}**. ${named(state.b, true)}: **${show(m, b.v, u)}**.` : '';
    const how = m.id === 'high' ? 'Each country is as tall as its highest mountain.' : bulk(m) ? `Tall means dense: each column holds ${m.unit === '$' ? 'the country’s whole economy' : 'the country’s people'}, so its volume is the total.` : 'The taller the column, the higher the figure.';
    const unit = bulk(m) ? (m.unit === '$' ? '$ per km²' : u === 'mi' ? 'people per mi²' : 'people per km²') : m.unit === 'years' ? 'years' : '';
    const legend = h('span', { class: 'legend' }, h('i', { class: 'heat' }), h('span', {}, h('b', {}, per(back(0))), h('b', {}, per(back(0.5))), h('b', {}, per(back(1)))), unit ? h('em', {}, unit) : null);
    return [h('span', { class: 'twice' }, rich(both), ' '), ...rich(how), legend];
  }

  const select = () => {
    const box = h('select', { id: 'metric', onchange: (e) => set({ metric: e.target.value }) }, columnMetrics.map((m) => h('option', { value: m.id, selected: m.id === state.metric }, label(m, state.units))));
    return h('label', { class: 'pickbox' }, h('span', { class: 'hush' }, 'Figure shown by the columns'), box, icon('down'));
  };
  return { raise, select, stop: () => { token++; director.notes = null; }, value: (code) => { const m = byId[state.metric], f = figure(m.id, code); return f ? show(m, f.v, state.units) : 'no figure'; } };
}
