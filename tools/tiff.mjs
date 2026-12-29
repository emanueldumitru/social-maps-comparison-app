// Just enough TIFF for NOAA's elevation exports: one band, uncompressed, 16-bit signed.
export function readTiff(buf) {
  const le = buf.toString('latin1', 0, 2) === 'II';
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const tags = {};
  let at = u32(4);
  const n = u16(at); at += 2;
  for (let i = 0; i < n; i++, at += 12) {
    const tag = u16(at), type = u16(at + 2), count = u32(at + 4);
    const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 12: 8, 11: 4 }[type] ?? 1;
    const where = size * count <= 4 ? at + 8 : u32(at + 8);
    if (type === 3 || type === 4) tags[tag] = Array.from({ length: count }, (_, k) => (type === 3 ? u16(where + k * 2) : u32(where + k * 4)));
  }
  const width = tags[256][0], height = tags[257][0];
  if ((tags[259]?.[0] ?? 1) !== 1) throw new Error('compressed TIFF');
  const out = new Int16Array(width * height);
  const get = (o) => (le ? buf.readInt16LE(o) : buf.readInt16BE(o));
  if (tags[324]) {
    const tw = tags[322][0], th = tags[323][0], across = Math.ceil(width / tw);
    tags[324].forEach((o, i) => {
      const tx = (i % across) * tw, ty = Math.floor(i / across) * th;
      for (let y = 0; y < th && ty + y < height; y++) for (let x = 0; x < tw && tx + x < width; x++) out[(ty + y) * width + tx + x] = get(o + (y * tw + x) * 2);
    });
  } else {
    const rows = tags[278]?.[0] ?? height;
    tags[273].forEach((o, i) => { for (let y = 0; y < rows && i * rows + y < height; y++) for (let x = 0; x < width; x++) out[(i * rows + y) * width + x] = get(o + (y * width + x) * 2); });
  }
  return { width, height, data: out };
}
