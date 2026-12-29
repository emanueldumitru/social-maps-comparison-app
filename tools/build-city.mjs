// City lights for the night theme: NASA Black Marble 2016 (public domain), reduced
// to one channel. The sensor's faint blue background is taken out, so what is left
// is what people switched on.
//
//   node tools/build-city.mjs            fetches the picture from NASA GIBS
//   node tools/build-city.mjs file.jpg   uses this one
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL_ = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&SRS=EPSG:4326&BBOX=-180,-90,180,90&FORMAT=image/jpeg&WIDTH=4096&HEIGHT=2048&LAYERS=VIIRS_Black_Marble&TIME=2016-01-01';
const source = process.argv[2] ? fs.readFileSync(process.argv[2]) : Buffer.from(await (await fetch(URL_)).arrayBuffer());
const { data, info } = await sharp(source).resize(4096, 2048).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const out = Buffer.alloc(info.width * info.height);
for (let i = 0; i < out.length; i++) {
  const r = data[i * 3], g = data[i * 3 + 1], b = data[i * 3 + 2];
  // City light is warm or white; snow, ice and the dark ground are blue.
  const warm = Math.min(r, g) - 0.55 * Math.max(0, b - r) - 34;
  out[i] = Math.max(0, Math.min(255, Math.round((Math.max(0, warm) / 190) ** 0.8 * 255)));
}
const file = path.join(ROOT, 'public', 'geo', 'city-4k.webp');
await sharp(out, { raw: { width: info.width, height: info.height, channels: 1 } }).webp({ quality: 60, effort: 5 }).toFile(file);
console.log(`${path.relative(ROOT, file)} ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
