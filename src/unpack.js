// Reads the packed geometry written by tools/build-geo.mjs.

/** Gzipped bytes → { header, arrays by name } */
export async function unpack(response) {
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  return parsePack(await new Response(stream).arrayBuffer());
}

/** Header (JSON), then delta-coded arrays with their bytes split by weight. */
export function parsePack(buffer) {
  const bytes = new Uint8Array(buffer);
  const size = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + size)));
  const out = {};
  for (const { name, type, n, at, stride } of header.arrays) {
    const start = 4 + size + at;
    if (type === 'u8') { out[name] = bytes.slice(start, start + n); continue; }
    if (type === 'i8') { out[name] = new Int8Array(bytes.slice(start, start + n).buffer); continue; }
    const wide = type === 'u32' ? 3 : 2;
    const values = type === 'u32' ? new Uint32Array(n) : new Int16Array(n);
    const last = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      let z = bytes[start + i] | (bytes[start + n + i] << 8);
      if (wide === 3) z |= bytes[start + 2 * n + i] << 16;
      const v = last[i % stride] + (z & 1 ? -((z + 1) >> 1) : z >> 1);
      last[i % stride] = wide === 2 ? (v << 16) >> 16 : v;
      values[i] = last[i % stride];
    }
    out[name] = values;
  }
  return { header, ...out };
}
