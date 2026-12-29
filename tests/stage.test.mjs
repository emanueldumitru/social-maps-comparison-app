// The geometry behind the promise "at true size".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EARTH_KM, RAD, applyColumns, distanceKm, mercatorArea, pieceUnit, placement, surface, origin, unproject } from '../src/stage/projection.js';
import { pack } from '../src/stage/pack.js';
import { skyAt } from '../src/data/sun.js';

const close = (a, b, e, text) => assert.ok(Math.abs(a - b) <= e, `${text ?? ''} ${a} is not ${b}`);
/** Area on the unit sphere of the triangle between three vectors. */
const spherical = (a, b, c) => { const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], x = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; return 2 * Math.atan2(Math.abs(dot(x, c)), 1 + dot(a, b) + dot(b, c) + dot(c, a)); };

test('a piece keeps its size and shape wherever it is carried', () => {
  const at = [[0, 0], [600, 100], [250, 900], [-700, 400]].map(([x, y]) => pieceUnit(x, y)), size = (m) => { const [a, b, c, d] = at.map((v) => applyColumns(m, v)); return [spherical(a, b, c), Math.acos(a[0] * d[0] + a[1] * d[1] + a[2] * d[2])]; };
  const [area, far] = size(placement(25 * RAD, 46 * RAD));
  for (const [lon, lat, turn] of [[-98, 39, 0], [0, 0, 1], [170, -80, 2.5], [12, 89, -1]]) { const [a, f] = size(placement(lon * RAD, lat * RAD, turn)); close(a, area, 1e-12); close(f, far, 1e-9); }
});

test('the drawing plane of a piece keeps areas exact, far from its centre too', () => {
  for (const [x, y] of [[0, 0], [2000, 500], [-5000, 3000]]) { const s = 4, [a, b, c, d] = [[x, y], [x + s, y], [x + s, y + s], [x, y + s]].map(([p, q]) => pieceUnit(p, q)); close((spherical(a, b, c) + spherical(a, c, d)) * EARTH_KM ** 2, s * s, 1e-3, `at ${x}, ${y}:`); }
});

test('what is under the pointer is what is drawn there', () => {
  for (const flat of [0, 1]) for (const equal of flat ? [0, 1] : [0]) {
    const view = { lon: 0.4, lat: 0.3, flat, equal }, o = origin(view);
    for (const [lon, lat] of [[0.5, 0.2], [0.1, 0.6], [0.9, -0.3]]) { const p = surface(lon, lat, view, o), hit = unproject([p[0], p[1], 5], [0, 0, -1], view); assert.ok(hit, `nothing at ${lon}, ${lat}`); close(hit[0], lon, 2e-3); close(hit[1], lat, 2e-3); }
  }
});

test('Mercator draws 60° north four times too large', () => { close(mercatorArea(0), 1, 1e-12); close(mercatorArea(60 * RAD), 4, 1e-9); close(distanceKm([0, 0], [Math.PI, 0]), Math.PI * EARTH_KM, 1e-6); });

/** A flat rectangle in the form the packer takes. */
const plate = (w, h) => ({ xy: Float32Array.from([0, 0, w, 0, w, h, 0, h]), tri: Uint32Array.from([0, 1, 2, 0, 2, 3]), kind: Uint8Array.from([2, 2, 2, 2]) });
test('packed copies stay inside, and never overlap', () => {
  const host = plate(10, 8), guest = plate(3, 1.5), { spots } = pack(host, guest, { ratio: 80 / 4.5, budget: 600 });
  assert.ok(spots.length >= 13 && spots.length <= 17, `${spots.length} copies`);
  const boxes = spots.map(({ x, y, angle }) => [[0, 0], [3, 0], [3, 1.5], [0, 1.5]].map(([p, q]) => [x + p * Math.cos(angle) - q * Math.sin(angle), y + p * Math.sin(angle) + q * Math.cos(angle)]));
  for (const b of boxes) for (const [x, y] of b) assert.ok(x > -0.12 && x < 10.12 && y > -0.12 && y < 8.12, `a corner at ${x.toFixed(2)}, ${y.toFixed(2)}`);
  // Two convex shapes overlap unless a line along one of their sides parts them.
  const parted = (p, q) => [p, q].some((s) => s.some((a, i) => { const b = s[(i + 1) % 4], n = [b[1] - a[1], a[0] - b[0]], l = Math.hypot(...n), on = (t) => t.map(([x, y]) => (x * n[0] + y * n[1]) / l); const u = on(p), v = on(q); return Math.min(...u) > Math.max(...v) - 0.12 || Math.min(...v) > Math.max(...u) - 0.12; }));
  for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) assert.ok(parted(boxes[i], boxes[j]), `${i} lies on ${j}`);
});

test('the sun and the moon stand where the almanac puts them', () => {
  const noon = skyAt([0, 0], Date.UTC(2026, 2, 20, 12, 8)), night = skyAt([0, 0], Date.UTC(2026, 2, 21, 0, 8));
  assert.ok(noon.sun.height > 88, `equinox noon at the equator: ${noon.sun.height}`); assert.ok(night.sun.height < -87);
  close(skyAt([25, 66.56], Date.UTC(2026, 5, 21, 22, 20)).sun.height, 0, 1.2, 'midnight sun on the polar circle:');
  assert.ok(skyAt([0, 51], Date.UTC(2026, 7, 28, 4, 18)).moon.full > 0.98, 'full moon on 28 August 2026'); assert.ok(skyAt([0, 51], Date.UTC(2026, 7, 12, 17, 37)).moon.full < 0.02, 'new moon, and an eclipse, on 12 August 2026');
});
