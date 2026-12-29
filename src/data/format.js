// Numbers as people read them.
const MI2 = 0.38610215854, MI = 0.62137119, FT = 3.280839895;
const cache = new Map();
const nf = (o) => { const k = JSON.stringify(o); if (!cache.has(k)) cache.set(k, new Intl.NumberFormat('en', o)); return cache.get(k); };

export const num = (v, digits = 0) => nf({ minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v).replace('-', '−');
/** As many digits as the size of the number deserves: 0.49 · 2.4 · 41 · 9,833,517 */
export const plain = (v) => num(v, Math.abs(v) >= 100 || Number.isInteger(v) ? 0 : Math.abs(v) >= 10 ? 1 : Math.abs(v) >= 1 ? 1 : 2);
/** 19.1 million, 4.7 thousand becomes 4,700 */
export function words(v, digits = 1) {
  const a = Math.abs(v);
  for (const [n, w] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']]) if (a >= n * 0.9995) { const x = v / n; return `${num(x, Math.abs(x) >= 100 ? 0 : digits)}\u00a0${w}`; }
  return num(v, a < 10 && !Number.isInteger(v) ? 1 : 0);
}
/** 19.1M */
export function short(v, digits = 1) {
  const a = Math.abs(v);
  for (const [n, w] of [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e4, 'K']]) if (a >= n * 0.9995) { const x = v / (w === 'K' ? 1e3 : n); return `${num(x, Math.abs(x) >= 100 ? 0 : digits)}${w}`; }
  return num(v, a < 10 && !Number.isInteger(v) ? 1 : 0);
}
export const times = (r) => (r >= 1e6 ? words(r) : r >= 9.95 ? num(Math.round(r)) : num(r, 1).replace(/\.0$/, ''));
/** 'twice', '3.5 times' */
export const over = (r) => (times(r) === '2' ? 'twice' : `${times(r)} times`);
export const pct = (v, digits = 1) => `${num(v, digits)}%`;

export const area = (km2, units) => (units === 'mi' ? `${plain(km2 * MI2)}\u00a0mi²` : `${plain(km2)}\u00a0km²`);
export const areaWords = (km2, units) => { const v = units === 'mi' ? km2 * MI2 : km2; return `${v >= 1e6 ? words(v, 2) : plain(v)}\u00a0${units === 'mi' ? 'mi²' : 'km²'}`; };
export const distance = (km, units) => (units === 'mi' ? `${plain(km * MI)} mi` : `${plain(km)} km`);
export const height = (m, units) => (units === 'mi' ? `${num(m * FT)} ft` : `${num(m)} m`);
export const temperature = (c, units) => `${num(units === 'mi' ? c * 1.8 + 32 : c)}°`;
export const speed = (kmh, units) => (units === 'mi' ? `${num(kmh * MI)} mph` : `${num(kmh)} km/h`);
export const day = (iso) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replaceAll(' ', '\u00a0');
export const ago = (t) => { const s = (Date.now() - t) / 1000; const r = new Intl.RelativeTimeFormat('en', { numeric: 'auto' }); return s < 90 ? 'just now' : s < 3300 ? r.format(-Math.round(s / 60), 'minute') : s < 129600 ? r.format(-Math.round(s / 3600), 'hour') : r.format(-Math.round(s / 86400), 'day'); };
