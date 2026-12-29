// A place as a flat drawing: its outline as an SVG path, and its skyline, which is
// the highest ground in every column of the map, as if you looked at it from the south.
import { index } from './places.js';
import { asset } from '../assets.js';
import { unpack } from '../unpack.js';
import { LAYERS, LAYER_STEPS, fromLayer } from '../layers.js';

const shapes = new Map(), skylines = new Map();
const keep = (map, code, make) => { if (!map.has(code)) { const job = make(); map.set(code, job); job.catch(() => map.delete(code)); } return map.get(code); };

/** Closed rings in km around the place's centre. The mesh knows them as the feet of its walls. */
export function rings({ xy, kind, tri }, unit, far) {
  const next = new Map();
  const foot = (v) => (kind[v] & 3) === 0 && (far || kind[v] < 4);
  for (let t = 0; t < tri.length; t += 3) {
    const v = [tri[t], tri[t + 1], tri[t + 2]], f = v.map(foot);
    if (f[0] + f[1] + f[2] !== 2) continue;
    const k = f.indexOf(false), a = v[(k + 1) % 3], b = v[(k + 2) % 3];
    next.set(a, b);
  }
  const out = [];
  while (next.size) {
    const [start] = next.keys(), ring = [];
    let v = start;
    while (next.has(v)) { ring.push([xy[v * 2] * unit, xy[v * 2 + 1] * unit]); const n = next.get(v); next.delete(v); v = n; }
    if (ring.length > 2) out.push(ring);
  }
  return out;
}

const size = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const [x, y] = r[i], [u, v] = r[(i + 1) % r.length]; s += x * v - u * y; } return Math.abs(s / 2); };

/** { d, box, rings }: the outline in km, y down, without the far parts. Specks too small to see are left out. */
export const outline = (code) => keep(shapes, code, async () => {
  const pack = await unpack(await fetch(asset(`geo/p/${code}.bin`)));
  const all = rings(pack, pack.header.unit, false), [x0, y0, x1, y1] = index[code].box, span = Math.max(x1 - x0, y1 - y0);
  const large = all.filter((r) => size(r) > (span / 260) ** 2).sort((a, b) => size(b) - size(a)), step = span / 420;
  const d = large.map((r) => { let last = r[0], s = `M${r[0][0].toFixed(1)} ${(-r[0][1]).toFixed(1)}`; for (const p of r) if (Math.hypot(p[0] - last[0], p[1] - last[1]) > step) { s += `L${p[0].toFixed(1)} ${(-p[1]).toFixed(1)}`; last = p; } return `${s}Z`; }).join('');
  return { d, box: { x: x0, y: -y1, w: x1 - x0, h: y1 - y0 }, area: all.reduce((s, r) => s + size(r), 0), rings: all };
});

/** { km, step, from, heights[], top: { x, m } }: metres above (or below) the sea for every column. */
export const skyline = (code) => keep(skylines, code, async () => {
  const { relief, box, kind } = index[code], levels = LAYERS[relief.layers], down = kind === 'ocean';
  const [shape, blob] = await Promise.all([outline(code), fetch(asset(`geo/h/${code}.webp`)).then((r) => r.blob())]);
  const image = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const n = Math.min(900, image.width), canvas = Object.assign(document.createElement('canvas'), { width: n, height: n }), ctx = canvas.getContext('2d', { willReadFrequently: true });
  const k = n / (2 * relief.half), at = ([x, y]) => [(x + relief.half) * k, (relief.half - y) * k];
  ctx.beginPath(); for (const r of shape.rings) { r.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...at(p))); ctx.closePath(); }
  ctx.fill('evenodd');
  const mask = ctx.getImageData(0, 0, n, n).data;
  ctx.globalCompositeOperation = 'copy'; ctx.drawImage(image, 0, 0, n, n); image.close();
  const data = ctx.getImageData(0, 0, n, n).data;
  const i0 = Math.max(0, Math.floor((box[0] + relief.half) * k)), i1 = Math.min(n - 1, Math.ceil((box[2] + relief.half) * k)), heights = [];
  let best = 0, bx = 0;
  for (let i = i0; i <= i1; i++) {
    let v = -1;
    for (let j = 0; j < n; j++) { const o = (j * n + i) * 4; if (mask[o + 3] > 110 && data[o] > v) v = data[o]; }
    const m = v < 0 ? null : fromLayer((v / 255) * LAYER_STEPS, levels);
    heights.push(m);
    if (m !== null && Math.abs(m) > Math.abs(best)) { best = m; bx = i - i0; }
  }
  return { km: (i1 - i0) / k, step: 1 / k, heights, top: { x: bx / k, m: best }, down };
});
