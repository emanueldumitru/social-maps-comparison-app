// How many whole copies of one country fit inside another? A greedy packer on a
// grid: try every place and a dozen turns, and always take the spot that touches
// the most edge. It is not the mathematical optimum, which nobody can compute for
// shapes like these, but it never overlaps and never leaves the border.

/**
 * Draws the outline triangles of a piece into a grid of cells.
 * @returns {{w:number,h:number,x0:number,y0:number,data:Uint8Array,count:number}}
 */
export function rasterize({ xy, tri, kind }, cell, { angle = 0, far = false, pad = 0 } = {}) {
  const c = Math.cos(angle), s = Math.sin(angle), n = xy.length / 2;
  const px = new Float32Array(n), py = new Float32Array(n);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = xy[i * 2] * c - xy[i * 2 + 1] * s, y = xy[i * 2] * s + xy[i * 2 + 1] * c;
    px[i] = x; py[i] = y;
    if (!far && kind[i] & 4) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  x0 -= pad * cell; y0 -= pad * cell; x1 += pad * cell; y1 += pad * cell;
  const w = Math.max(1, Math.ceil((x1 - x0) / cell)), h = Math.max(1, Math.ceil((y1 - y0) / cell));
  const data = new Uint8Array(w * h);
  let count = 0;
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t], b = tri[t + 1], d = tri[t + 2];
    if (!(kind[a] & 3) || !(kind[b] & 3) || !(kind[d] & 3)) continue; // walls
    if (!far && kind[a] & 4) continue;
    const ax = (px[a] - x0) / cell, ay = (py[a] - y0) / cell, bx = (px[b] - x0) / cell, by = (py[b] - y0) / cell, dx = (px[d] - x0) / cell, dy = (py[d] - y0) / cell;
    const area = (bx - ax) * (dy - ay) - (dx - ax) * (by - ay);
    if (!area) continue;
    const lx = Math.max(0, Math.floor(Math.min(ax, bx, dx) - 0.5)), hx = Math.min(w - 1, Math.ceil(Math.max(ax, bx, dx) - 0.5));
    const ly = Math.max(0, Math.floor(Math.min(ay, by, dy) - 0.5)), hy = Math.min(h - 1, Math.ceil(Math.max(ay, by, dy) - 0.5));
    for (let y = ly; y <= hy; y++) for (let x = lx; x <= hx; x++) {
      const i = y * w + x; if (data[i]) continue;
      const qx = x + 0.5, qy = y + 0.5;
      const u = ((bx - ax) * (qy - ay) - (qx - ax) * (by - ay)) / area, v = ((qx - ax) * (dy - ay) - (dx - ax) * (qy - ay)) / area;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) { data[i] = 1; count++; }
    }
  }
  return { w, h, x0, y0, data, count };
}

/** The cells of a mask, the ones that find a collision soonest, and its border. */
function shape(mask) {
  const { w, h, data } = mask, body = [], rim = [];
  const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[y * w + x] === 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!at(x, y)) continue;
    body.push(x, y);
    if (!(at(x - 1, y) && at(x + 1, y) && at(x, y - 1) && at(x, y + 1))) rim.push(x, y);
  }
  // A coarse sample of the inside finds most collisions at once.
  const step = Math.max(1, Math.round(Math.sqrt(body.length / 2 / 24))), test = [];
  for (let i = 0; i < body.length; i += 2) if (body[i] % step === 0 && body[i + 1] % step === 0) test.push(body[i], body[i + 1]);
  const skip = Math.max(1, Math.floor(rim.length / 2 / 90)), touch = [];
  for (let i = 0; i < rim.length / 2; i += skip) touch.push(rim[i * 2], rim[i * 2 + 1]);
  return { body: Int32Array.from(body), test: Int32Array.from([...test, ...rim]), touch: Int32Array.from(touch) };
}

/** One attempt. `reach`: how far a neighbour's pull is felt, as a share of the guest's size. */
function attempt(big, turns, { reach, limit, until }) {
  const { w, h } = big, free = big.data.slice();
  const size = Math.sqrt(turns[0].mask.count), r = Math.max(1, Math.round(size * reach)), m = r + 1;
  // pull: how much of the neighbourhood of a cell is taken (outside counts as taken)
  const W = w + 2 * m, H = h + 2 * m, taken = new Uint8Array(W * H).fill(1), pull = new Float32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (free[y * w + x]) taken[(y + m) * W + x + m] = 0;
  const row = new Float32Array(W * H), norm = 1 / ((2 * r + 1) ** 2);
  const blur = (xa, ya, xb, yb) => { // cell range in padded coordinates
    const x0 = Math.max(r, xa - r), x1 = Math.min(W - r - 1, xb + r), y0 = Math.max(0, ya - 2 * r), y1 = Math.min(H - 1, yb + 2 * r);
    for (let y = y0; y <= y1; y++) { let sum = 0; for (let k = -r; k <= r; k++) sum += taken[y * W + x0 + k]; for (let x = x0; ; x++) { row[y * W + x] = sum; if (x === x1) break; sum += taken[y * W + x + r + 1] - taken[y * W + x - r]; } }
    const v0 = Math.max(r, ya - r), v1 = Math.min(H - r - 1, yb + r);
    for (let x = x0; x <= x1; x++) { let sum = 0; for (let k = -r; k <= r; k++) sum += row[(v0 + k) * W + x]; for (let y = v0; ; y++) { pull[y * W + x] = sum * norm; if (y === v1) break; sum += row[(y + r + 1) * W + x] - row[(y - r) * W + x]; } }
  };
  blur(0, 0, W - 1, H - 1);
  const fits = (t, x, y) => { const c = t.test; for (let i = 0; i < c.length; i += 2) if (free[(y + c[i + 1]) * w + x + c[i]] !== 1) return false; return true; };
  const value = (t, x, y) => { const c = t.touch; let s = 0; for (let i = 0; i < c.length; i += 2) s += pull[(y + m + c[i + 1]) * W + x + m + c[i]]; return (s * 2) / c.length; };
  const boards = turns.map((t) => {
    const gw = w - t.mask.w + 1, gh = h - t.mask.h + 1, score = new Float32Array(Math.max(0, gw) * Math.max(0, gh)).fill(-1);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (fits(t, x, y)) score[y * gw + x] = value(t, x, y);
    return { t, gw, gh, score };
  });
  const spots = []; let used = 0;
  while (spots.length < limit && performance.now() < until) {
    let best = -1, on = null, at = 0;
    for (const b of boards) { const s = b.score; for (let i = 0; i < s.length; i++) if (s[i] > best) { best = s[i]; on = b; at = i; } }
    if (!on) break;
    const { t, gw } = on, x = at % gw, y = (at - x) / gw;
    for (let i = 0; i < t.body.length; i += 2) { const cx = x + t.body[i], cy = y + t.body[i + 1]; free[cy * w + cx] = 0; taken[(cy + m) * W + cx + m] = 1; }
    used += t.body.length / 2;
    blur(x + m, y + m, x + m + t.mask.w, y + m + t.mask.h);
    spots.push({ x: big.x0 + x * big.cell - t.mask.x0, y: big.y0 + y * big.cell - t.mask.y0, angle: t.angle });
    for (const b of boards) { // only places near the new piece can have changed
      const xa = Math.max(0, x - b.t.mask.w - r), xb = Math.min(b.gw - 1, x + t.mask.w + r), ya = Math.max(0, y - b.t.mask.h - r), yb = Math.min(b.gh - 1, y + t.mask.h + r);
      for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) { const i = yy * b.gw + xx; if (b.score[i] >= 0) b.score[i] = fits(b.t, xx, yy) ? value(b.t, xx, yy) : -1; }
    }
  }
  return { spots, covered: used / big.count };
}

/**
 * @param host, guest  geometry { xy, tri, kind } in the same unit
 * @returns {{ spots: {x:number,y:number,angle:number}[], covered:number }}  where the guest's own origin goes
 */
export function pack(host, guest, { ratio, far = false, budget = 1600, limit = 1200 } = {}) {
  const end = performance.now() + budget;
  // Enough cells for the guest to keep its shape, few enough to stay quick.
  const cells = Math.min(170000, Math.max(16000, ratio * 230)), cell = Math.sqrt(landOf(host, far) / cells);
  const big = { ...rasterize(host, cell, { far }), cell };
  let best = { spots: [], covered: 0 };
  const plans = [[12, 0, 0.3], [12, 0.13, 0.16], [16, 0, 0.45], [12, 0.26, 0.24], [18, 0.09, 0.12], [16, 0.2, 0.6], [24, 0, 0.3], [20, 0.07, 0.2]];
  let slowest = 0;
  for (const [angles, offset, reach] of plans) {
    const t0 = performance.now();
    if (best.spots.length && t0 + slowest * 1.1 > end) break;
    const count = ratio > 250 ? Math.min(8, angles) : angles, turns = [];
    for (let k = 0; k < count; k++) { const angle = offset + (k * 2 * Math.PI) / count, mask = rasterize(guest, cell, { angle }); if (mask.count && mask.w <= big.w && mask.h <= big.h) turns.push({ angle, mask, ...shape(mask) }); }
    if (!turns.length) continue;
    const result = attempt(big, turns, { reach, limit, until: end + 900 });
    if (result.spots.length > best.spots.length) best = result;
    slowest = Math.max(slowest, performance.now() - t0);
  }
  return best;
}

/** Land area of a piece in its own units. */
function landOf({ xy, tri, kind }, far) {
  let area = 0;
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t], b = tri[t + 1], d = tri[t + 2];
    if (!(kind[a] & 3) || !(kind[b] & 3) || !(kind[d] & 3) || (!far && kind[a] & 4)) continue;
    area += Math.abs((xy[b * 2] - xy[a * 2]) * (xy[d * 2 + 1] - xy[a * 2 + 1]) - (xy[d * 2] - xy[a * 2]) * (xy[b * 2 + 1] - xy[a * 2 + 1])) / 2;
  }
  return area;
}
