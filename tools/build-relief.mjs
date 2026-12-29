// Builds the height maps behind the stacked-layer look.
//
//   node tools/build-relief.mjs            every place, and the world
//   node tools/build-relief.mjs ROU USA    only these places
//
// Source: NOAA ETOPO1 (public domain) through NOAA's image service, which can
// answer in any projection: every place is asked for in its own equal-area plane,
// so its height map lines up with its piece pixel for pixel.
// A pixel holds the height as a position in a list of layers (see LAYERS in
// src/layers.js): layer 3.5 is halfway up the fourth sheet.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { readTiff } from './tiff.mjs';
import { LAYERS, toLayer, pickLayers } from '../src/layers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache', 'dem');
const OUT = path.join(ROOT, 'public', 'geo');
const SERVICE = 'https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/ETOPO1_ice_surface/ImageServer/exportImage';
const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'geo-index.json'), 'utf8'));
const only = process.argv.slice(2);
fs.mkdirSync(CACHE, { recursive: true });

const laeaWkt = ([lon, lat]) => `PROJCS["L",GEOGCS["S",DATUM["D_S",SPHEROID["S",6371008.8,0]],PRIMEM["Greenwich",0],UNIT["Degree",0.0174532925199433]],PROJECTION["Lambert_Azimuthal_Equal_Area"],PARAMETER["False_Easting",0],PARAMETER["False_Northing",0],PARAMETER["Central_Meridian",${lon}],PARAMETER["Latitude_Of_Origin",${lat}],UNIT["Meter",1]]`;

async function elevation(name, bbox, sr, width, height) {
  const file = path.join(CACHE, `${name}.tif`);
  if (!fs.existsSync(file)) {
    const query = new URLSearchParams({ bbox: bbox.join(','), bboxSR: sr, imageSR: sr, size: `${width},${height}`, format: 'tiff', pixelType: 'S16', interpolation: 'RSP_BilinearInterpolation', f: 'image' });
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(`${SERVICE}?${query}`, { headers: { 'user-agent': 'atlas-sync/1.0' }, signal: AbortSignal.timeout(45000) });
        const body = Buffer.from(await res.arrayBuffer());
        if (!res.ok || body.length < 5000) throw new Error(`${res.status} ${body.toString('utf8', 0, 160)}`);
        fs.writeFileSync(file, body);
        break;
      } catch (error) {
        if (attempt === 4) throw new Error(`${name}: ${error.message}`);
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
  }
  return readTiff(fs.readFileSync(file));
}

/** Gaussian blur that only mixes pixels where `keep` holds, and fills the rest from them. */
function maskedBlur(src, w, h, sigma, keep, wrapX) {
  const bell = (s) => { const r = Math.max(1, Math.ceil(s * 2.6)); return { r, k: Array.from({ length: r * 2 + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * s * s))) }; };
  const plain = bell(sigma);
  let v = new Float32Array(w * h), m = new Float32Array(w * h);
  for (let i = 0; i < v.length; i++) if (keep(src[i])) { v[i] = src[i]; m[i] = 1; }
  for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const v2 = new Float32Array(w * h), m2 = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      // On the world map a pixel gets narrower towards the poles: blur wider there.
      const { r: radius, k: kernel } = wrapX && dx ? bell(sigma * Math.min(14, 1 / Math.max(0.05, Math.cos(((y + 0.5) / h - 0.5) * Math.PI)))) : plain;
      for (let x = 0; x < w; x++) {
      let sv = 0, sm = 0;
      for (let k = -radius; k <= radius; k++) {
        let xx = x + k * dx; const yy = y + k * dy;
        if (yy < 0 || yy >= h) continue;
        if (xx < 0 || xx >= w) { if (!wrapX) continue; xx = (xx + w) % w; }
        const i = yy * w + xx, g = kernel[k + radius];
        sv += v[i] * g; sm += m[i] * g;
      }
      v2[y * w + x] = sv; m2[y * w + x] = sm;
      }
    }
    v = v2; m = m2;
  }
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = m[i] > 1e-4 ? v[i] / m[i] : NaN;
  return out;
}

const encode = (heights, levels) => {
  const out = Buffer.alloc(heights.length);
  const span = levels.length - 1;
  for (let i = 0; i < out.length; i++) out[i] = Number.isNaN(heights[i]) ? 0 : Math.max(0, Math.min(255, Math.round((toLayer(heights[i], levels) / span) * 255)));
  return out;
};

async function piece(code) {
  const e = index[code];
  const half = Math.max(...e.box.map(Math.abs)) * 1.03;
  const size = 768;
  const m = Math.round(half * 1000);
  const dem = await elevation(code, [-m, -m, m, m], JSON.stringify({ wkt: laeaWkt(e.centre) }), size, size);
  const sea = e.kind === 'ocean';
  const keep = sea ? (v) => v < 0 && v > -12000 : (v) => v > -430 && v !== -32768;
  const blurred = maskedBlur(dem.data, size, size, sea ? 2.2 : 1.35, sea ? keep : (v) => keep(v) && (v > 0 || !index[code]), false);
  // Which layers suit it: a flat country gets thin sheets, a mountainous one thick ones.
  const sorted = Float32Array.from(blurred.filter((v) => !Number.isNaN(v))).sort();
  const q = (p) => sorted[Math.floor((sorted.length - 1) * p)];
  const key = sea ? 'sea' : pickLayers(q(0.985));
  const file = path.join(OUT, 'h', `${code}.webp`);
  await sharp(encode(blurred, LAYERS[key]), { raw: { width: size, height: size, channels: 1 } }).webp({ quality: 86, effort: 5 }).toFile(file);
  e.relief = { half: Math.round(half * 100) / 100, layers: key };
  return fs.statSync(file).size;
}

async function world() {
  // 8192 × 4096 in eight tiles, then two maps: land spread under the sea, sea spread under the land.
  const W = 8192, H = 4096, full = new Int16Array(W * H);
  const tiles = [];
  for (const [row, y0] of [[0, 0], [1, -90]]) for (const [col, x0] of [[0, -180], [1, -90], [2, 0], [3, 90]]) tiles.push({ row, col, x0, y0 });
  await Promise.all(tiles.map(async ({ row, col, x0, y0 }) => {
    const t = await elevation(`world_${x0}_${y0}`, [x0, y0, x0 + 90, y0 + 90], '4326', 2048, 2048);
    for (let y = 0; y < 2048; y++) full.set(t.data.subarray(y * 2048, (y + 1) * 2048), (row * 2048 + y) * W + col * 2048);
  }));
  const half = (src, w, h) => { const o = new Float32Array((w / 2) * (h / 2)); for (let y = 0; y < h / 2; y++) for (let x = 0; x < w / 2; x++) { const i = 2 * y * w + 2 * x; o[y * (w / 2) + x] = (src[i] + src[i + 1] + src[i + w] + src[i + w + 1]) / 4; } return o; };
  const land = maskedBlur(half(full, W, H), W / 2, H / 2, 1.1, (v) => v > 0, true);
  for (let i = 0; i < land.length; i++) if (Number.isNaN(land[i])) land[i] = 0;
  await sharp(encode(land, LAYERS.high), { raw: { width: 4096, height: 2048, channels: 1 } }).webp({ quality: 76, effort: 5 }).toFile(path.join(OUT, 'land-4k.webp'));
  await sharp(encode(land, LAYERS.high), { raw: { width: 4096, height: 2048, channels: 1 } }).resize(2048, 1024, { kernel: 'cubic' }).webp({ quality: 78, effort: 5 }).toFile(path.join(OUT, 'land-2k.webp'));
  const seaHalf = half(half(full, W, H), W / 2, H / 2);
  const sea = maskedBlur(seaHalf, W / 4, H / 4, 2.9, (v) => v < 0, true);
  for (let i = 0; i < sea.length; i++) if (Number.isNaN(sea[i])) sea[i] = -20;
  await sharp(encode(sea, LAYERS.sea), { raw: { width: 2048, height: 1024, channels: 1 } }).webp({ quality: 82, effort: 5 }).toFile(path.join(OUT, 'sea-2k.webp'));
  for (const f of ['land-4k', 'land-2k', 'sea-2k']) console.log(f, (fs.statSync(path.join(OUT, `${f}.webp`)).size / 1024).toFixed(0), 'KB');
}

fs.mkdirSync(path.join(OUT, 'h'), { recursive: true });
const t0 = Date.now();
const queue = Object.keys(index).filter((c) => !only.length || only.includes(c));
let bytes = 0, done = 0; const failed = [];
const jobs = only.includes('world') || !only.length ? [world()] : [];
await Promise.all([...jobs, ...Array.from({ length: 6 }, async () => {
  while (queue.length) {
    const code = queue.shift();
    try { const size = await piece(code); bytes += size; done++; if (done % 40 === 0) console.log(`${done} done, ${((Date.now() - t0) / 1000).toFixed(0)} s`); } catch (error) { failed.push(`${code}: ${error.message}`); }
  }
})]);
fs.writeFileSync(path.join(ROOT, 'data', 'geo-index.json'), JSON.stringify(index, null, 1));
console.log(`${done} height maps, ${(bytes / 1048576).toFixed(1)} MB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
if (failed.length) { console.log(`FAILED ${failed.length}\n${failed.join('\n')}`); process.exitCode = 1; }
