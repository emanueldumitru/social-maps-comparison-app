// Draws pieces to a PNG, to check the geometry by eye.  node tools/preview.mjs out.png ROU USA …
import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path'; import sharp from 'sharp';
import { parsePack } from '../src/unpack.js';
const [out, ...codes] = process.argv.slice(2);
const cell = 420; const cols = Math.min(4, codes.length); let body = '';
codes.forEach((code, i) => {
  const raw = zlib.gunzipSync(fs.readFileSync(path.join('public/geo/p', `${code}.bin`)));
  const p = parsePack(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  let m = 0; for (const v of p.xy) m = Math.max(m, Math.abs(v)); const k = (cell / 2 - 14) / m;
  const X = (v) => (p.xy[v * 2] * k).toFixed(1), Y = (v) => (-p.xy[v * 2 + 1] * k).toFixed(1);
  let top = '', rim = '';
  for (let t = 0; t < p.tri.length; t += 3) { const [a, b, c] = [p.tri[t], p.tri[t + 1], p.tri[t + 2]]; const kinds = [a, b, c].map((v) => p.kind[v] & 3); if (kinds.includes(0)) continue; const d = `M${X(a)} ${Y(a)}L${X(b)} ${Y(b)}L${X(c)} ${Y(c)}Z`; if (kinds.every((q) => q === 2)) top += d; else rim += d; }
  body += `<g transform="translate(${(i % cols) * cell + cell / 2} ${Math.floor(i / cols) * cell + cell / 2})"><path d="${rim}" fill="#c33" stroke="#c33" stroke-width=".3"/><path d="${top}" fill="#fc6" stroke="#a70" stroke-width=".25"/><text x="${-cell / 2 + 8}" y="${-cell / 2 + 22}" font-size="18" font-family="Helvetica">${code} ${p.tri.length / 3}</text></g>`;
});
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cols * cell}" height="${Math.ceil(codes.length / cols) * cell}"><rect width="100%" height="100%" fill="#dfeff5"/>${body}</svg>`)).png().toFile(out);
