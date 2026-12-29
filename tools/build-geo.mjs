// Builds the 3D pieces: every place as a bevelled, extruded cut-out at its true
// size, plus one light mesh of the whole world.
//
//   node tools/build-geo.mjs            everything
//   node tools/build-geo.mjs ROU USA    only these pieces (and no world mesh)
//
// Input:  Natural Earth 1:10m (public domain), downloaded into .cache/.
//         The base file is Natural Earth's "UKR" point of view, because it is the
//         one that follows UN-recognised borders: Crimea in Ukraine, Cyprus and
//         Somalia whole, Western Sahara at its full extent. Kosovo comes from the
//         default file and is listed separately, as the World Bank does.
// Output: public/geo/world.bin        all countries, simplified, lon/lat
//         public/geo/p/<code>.bin     one place in detail, in km around its centre
//         data/geo-index.json         centre, size and area of every place
//
// A piece is stored in the Lambert azimuthal equal-area plane around its own
// centre. That projection keeps areas exact, and it turns into a point on the
// sphere with one square root, so the shader can lay the same piece flat on a
// table or bend it over the globe without distortion.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import ClipperLib from 'clipper-lib';
import cdt2d from 'cdt2d';
import { CONTINENTS, OCEANS, ATTACH, NEUTRAL, REMOTE_KM, REMOTE_RULE, URALS, FINER } from './geo-rules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache');
const OUT = path.join(ROOT, 'public', 'geo');
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';

const R = 6371.0088; // km, mean Earth radius
const RAD = Math.PI / 180;
const SCALE = 1000; // clipper units per km (1 unit = 1 m)

async function source(name) {
  const file = path.join(CACHE, `${name}.geojson`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(CACHE, { recursive: true });
    const res = await fetch(`${NE}${name}.geojson`);
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return JSON.parse(fs.readFileSync(file, 'utf8')).features;
}

// ---------------------------------------------------------------- sphere maths

const vec = (lon, lat) => {
  const c = Math.cos(lat * RAD);
  return [c * Math.sin(lon * RAD), Math.sin(lat * RAD), c * Math.cos(lon * RAD)];
};

/** Lambert azimuthal equal-area around (lon0, lat0), in km. */
export function laea(lon0, lat0) {
  const s0 = Math.sin(lat0 * RAD), c0 = Math.cos(lat0 * RAD);
  return {
    forward(lon, lat) {
      const l = (lon - lon0) * RAD, s = Math.sin(lat * RAD), c = Math.cos(lat * RAD);
      const cosc = s0 * s + c0 * c * Math.cos(l);
      const k = Math.sqrt(2 / Math.max(1e-9, 1 + cosc)) * R;
      return [k * c * Math.sin(l), k * (c0 * s - s0 * c * Math.cos(l))];
    },
    inverse(x, y) {
      const rho = Math.hypot(x, y);
      if (rho < 1e-9) return [lon0, lat0];
      const c = 2 * Math.asin(Math.min(1, rho / (2 * R)));
      const sc = Math.sin(c), cc = Math.cos(c);
      const lat = Math.asin(Math.max(-1, Math.min(1, cc * s0 + (y * sc * c0) / rho)));
      const lon = Math.atan2(x * sc, rho * cc * c0 - y * sc * s0);
      return [lon0 + lon / RAD, lat / RAD];
    }
  };
}

const ringArea = (ring) => {
  let a = 0;
  for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return a / 2;
};

/** Area-weighted centre of a set of lon/lat polygons, on the sphere. */
function sphereCentre(polys) {
  let x = 0, y = 0, z = 0;
  for (const poly of polys) {
    const ring = ringArea(poly[0]) > 0 ? poly[0] : [...poly[0]].reverse();
    for (let i = 0; i < ring.length - 1; i++) {
      const a = vec(...ring[i]), b = vec(...ring[i + 1]);
      // Sum of edge cross products: the area vector of the spherical polygon.
      x += a[1] * b[2] - a[2] * b[1];
      y += a[2] * b[0] - a[0] * b[2];
      z += a[0] * b[1] - a[1] * b[0];
    }
  }
  const len = Math.hypot(x, y, z) || 1;
  // Exterior rings can wind either way in the source: keep the side the land is on.
  const mid = [0, 0, 0];
  for (const poly of polys) for (const p of poly[0]) { const v = vec(...p); mid[0] += v[0]; mid[1] += v[1]; mid[2] += v[2]; }
  const sign = x * mid[0] + y * mid[1] + z * mid[2] < 0 ? -1 : 1;
  const c = [x / len * sign, y / len * sign, z / len * sign];
  return [Math.atan2(c[0], c[2]) / RAD, Math.asin(c[1]) / RAD];
}

// ------------------------------------------------------------- polygon helpers

const toPath = (ring) => ring.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
const fromPath = (p) => p.map(({ X, Y }) => [X / SCALE, Y / SCALE]);

/** Clipper's flat path list → [{outer, holes}] */
function treeToPolys(tree) {
  const polys = [];
  const walk = (node) => {
    for (const child of node.Childs()) {
      if (!child.IsHole()) {
        const poly = { outer: fromPath(child.Contour()), holes: [] };
        for (const hole of child.Childs()) {
          poly.holes.push(fromPath(hole.Contour()));
          walk(hole);
        }
        polys.push(poly);
      }
    }
  };
  walk(tree);
  return polys;
}

function clip(subjects, clips, op, fill = ClipperLib.PolyFillType.pftNonZero) {
  const c = new ClipperLib.Clipper(ClipperLib.Clipper.ioStrictlySimple);
  c.AddPaths(subjects, ClipperLib.PolyType.ptSubject, true);
  if (clips?.length) c.AddPaths(clips, ClipperLib.PolyType.ptClip, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(op, tree, fill, fill);
  return tree;
}

const polysToPaths = (polys) => polys.flatMap((p) => [p.outer, ...p.holes]).map(toPath);

function offset(polys, km, round = false) {
  const co = new ClipperLib.ClipperOffset(2, Math.max(20, Math.abs(km) * SCALE * 0.04));
  // Outer rings positive, holes negative, as clipper expects.
  const paths = [];
  for (const p of polys) {
    const o = toPath(p.outer); if (!ClipperLib.Clipper.Orientation(o)) o.reverse(); paths.push(o);
    for (const h of p.holes) { const q = toPath(h); if (ClipperLib.Clipper.Orientation(q)) q.reverse(); paths.push(q); }
  }
  co.AddPaths(paths, round ? ClipperLib.JoinType.jtRound : ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const tree = new ClipperLib.PolyTree();
  co.Execute(tree, km * SCALE);
  return treeToPolys(tree);
}

/** Visvalingam–Whyatt: drops the vertices that matter least. `tol` in km. */
function simplifyRing(ring, tol) {
  const n = ring.length;
  if (n < 8 || tol <= 0) return ring;
  const limit = tol * tol;
  const prev = new Int32Array(n), next = new Int32Array(n), area = new Float64Array(n), alive = new Uint8Array(n).fill(1);
  const tri = (i) => {
    const a = ring[prev[i]], b = ring[i], c = ring[next[i]];
    return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
  };
  for (let i = 0; i < n; i++) { prev[i] = (i + n - 1) % n; next[i] = (i + 1) % n; }
  const heap = []; // binary heap of [area, index]
  const push = (item) => { heap.push(item); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  for (let i = 0; i < n; i++) { area[i] = tri(i); push([area[i], i]); }
  let left = n;
  while (heap.length && left > 6) {
    const [a, i] = pop();
    if (!alive[i] || a !== area[i]) continue;
    if (a > limit) break;
    alive[i] = 0; left--;
    const p = prev[i], q = next[i];
    next[p] = q; prev[q] = p;
    area[p] = Math.max(a, tri(p)); push([area[p], p]);
    area[q] = Math.max(a, tri(q)); push([area[q], q]);
  }
  return ring.filter((_, i) => alive[i]);
}

function simplify(polys, tol, minArea) {
  const paths = [];
  for (const p of polys) {
    if (Math.abs(ringArea(p.outer)) < minArea) continue;
    paths.push(toPath(simplifyRing(p.outer, tol)));
    for (const h of p.holes) if (Math.abs(ringArea(h)) > Math.max(minArea * 4, tol * tol * 30)) paths.push(toPath(simplifyRing(h, tol)));
  }
  // Simplifying can make a ring cross itself: the even-odd union repairs that.
  return treeToPolys(clip(paths, null, ClipperLib.ClipType.ctUnion, ClipperLib.PolyFillType.pftEvenOdd));
}

const polyArea = (p) => Math.abs(ringArea(p.outer)) - p.holes.reduce((s, h) => s + Math.abs(ringArea(h)), 0);

function insidePolys(polys, x, y) {
  let inside = false;
  for (const p of polys) for (const ring of [p.outer, ...p.holes]) {
    for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) {
      const a = ring[i], b = ring[j];
      if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
  }
  return inside;
}

// ------------------------------------------------------------------- the mesh

const BOTTOM = 0, RIM = 1, TOP = 2;

/**
 * Which way the wall faces at every corner, averaged over a stretch of outline:
 * a rough coast then catches the light as one edge instead of a thousand facets.
 */
function smoothNormals(ring, reach) {
  const n = ring.length;
  const len = [], out = [];
  for (let i = 0; i < n; i++) { const a = ring[i], b = ring[(i + 1) % n]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9; len.push(l); out.push([(b[1] - a[1]) / l, -(b[0] - a[0]) / l]); } // right of travel = outside
  return ring.map((_, i) => {
    let x = 0, y = 0;
    for (const dir of [1, -1]) {
      let gone = 0;
      for (let k = dir > 0 ? i : i - 1, steps = 0; steps < n && gone < reach; k += dir, steps++) {
        const e = ((k % n) + n) % n, l = Math.min(len[e], reach - gone), w = l * (1 - (gone + l / 2) / reach);
        x += out[e][0] * w; y += out[e][1] * w; gone += len[e];
      }
    }
    const l = Math.hypot(x, y);
    return l > 1e-9 ? [x / l, y / l] : out[i];
  });
}

/** Drops repeated points and spikes, which a constrained triangulation can't take. */
function cleanRing(ring, eps) {
  const out = [];
  for (const p of ring) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > eps) out.push(p); }
  while (out.length > 3 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= eps) out.pop();
  return out;
}

/**
 * One extruded polygon: wall, rounded rim and top, with grid points inside so
 * that large pieces bend with the globe.
 */
function extrude(poly, bevel, grid, mesh, flags, reach = bevel * 1.6) {
  const eps = Math.max(0.002, bevel * 0.02);
  const rings = [poly.outer, ...poly.holes].map((r) => cleanRing(r, eps)).filter((r) => r.length >= 3);
  if (!rings.length || rings[0] === undefined) return;
  const want = (ring, i) => (ringArea(ring) > 0) === (i === 0) ? ring : [...ring].reverse(); // outer CCW, holes CW
  const outer = rings.map(want);
  const base = mesh.x.length;
  const outerIds = [];
  const add = (x, y, nx, ny, kind) => { mesh.x.push(x); mesh.y.push(y); mesh.nx.push(nx); mesh.ny.push(ny); mesh.kind.push(kind | flags); return mesh.x.length - 1; };

  for (const ring of outer) {
    const n = ring.length, rim = [], bottom = [];
    const facing = smoothNormals(ring, reach);
    for (let i = 0; i < n; i++) {
      const b = ring[i], [nx, ny] = facing[i];
      rim.push(add(b[0], b[1], nx, ny, RIM));
      bottom.push(add(b[0], b[1], nx, ny, BOTTOM));
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      mesh.tri.push(bottom[i], bottom[j], rim[j], bottom[i], rim[j], rim[i]);
    }
    outerIds.push(rim);
  }

  // The bevel: everything between the outline and the outline moved inwards.
  let inner = offset([{ outer: outer[0], holes: outer.slice(1) }], -bevel);
  inner = inner.map((p) => ({
    outer: cleanRing(simplifyRing(p.outer, bevel * 0.22), eps),
    holes: p.holes.map((h) => cleanRing(simplifyRing(h, bevel * 0.22), eps)).filter((h) => h.length >= 3)
  })).filter((p) => p.outer.length >= 3 && Math.abs(ringArea(p.outer)) > bevel * bevel * 0.5);

  const pts = [], ids = [], edges = [];
  const addRing = (coords, idOf) => {
    const start = pts.length;
    coords.forEach((p, i) => { pts.push(p); ids.push(idOf(i)); edges.push([start + i, start + ((i + 1) % coords.length)]); });
  };
  outer.forEach((ring, k) => addRing(ring, (i) => outerIds[k][i]));
  const innerRings = [];
  for (const p of inner) for (const ring of [p.outer, ...p.holes]) {
    const list = ring.map(([x, y]) => add(x, y, 0, 0, TOP));
    innerRings.push({ ring, list });
    addRing(ring, (i) => list[i]);
  }
  const within = insideTest(outer), beyond = innerRings.length ? insideTest(innerRings.map((r) => r.ring)) : () => false;
  triangulate(pts, edges, ids, mesh, (x, y) => within(x, y) && !beyond(x, y));

  // The top: the inner outlines with a grid of points inside.
  for (const p of inner) {
    const tp = [], tid = [], te = [];
    const ring2 = (ring) => {
      const found = innerRings.find((r) => r.ring === ring);
      const start = tp.length;
      ring.forEach((q, i) => { tp.push(q); tid.push(found.list[i]); te.push([start + i, start + ((i + 1) % ring.length)]); });
    };
    ring2(p.outer); p.holes.forEach(ring2);
    const xs = p.outer.map((q) => q[0]), ys = p.outer.map((q) => q[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (x1 - x0 > grid || y1 - y0 > grid) {
      const near = grid * 0.32;
      let row = 0;
      for (let y = Math.ceil(y0 / grid) * grid; y < y1; y += grid * 0.866, row++) {
        for (let x = Math.ceil(x0 / grid) * grid + (row % 2 ? grid / 2 : 0); x < x1; x += grid) {
          if (!insidePolys([p], x, y)) continue;
          if (tooClose([p.outer, ...p.holes], x, y, near)) continue;
          tp.push([x, y]); tid.push(add(x, y, 0, 0, TOP));
        }
      }
    }
    triangulate(tp, te, tid, mesh, insideTest([p.outer, ...p.holes]));
  }
  return base;
}

function tooClose(rings, x, y, d) {
  const d2 = d * d;
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / l2));
    if ((a[0] + ex * t - x) ** 2 + (a[1] + ey * t - y) ** 2 < d2) return true;
  }
  return false;
}

/** Is a point inside these rings (even-odd)? The edges lie in horizontal strips, so each question looks at few. */
function insideTest(rings) {
  let y0 = Infinity, y1 = -Infinity, n = 0;
  for (const r of rings) for (const p of r) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); n++; }
  const k = Math.max(1, Math.min(4096, n >> 2)), h = (y1 - y0) / k || 1, strips = Array.from({ length: k }, () => []);
  const at = (y) => Math.max(0, Math.min(k - 1, Math.floor((y - y0) / h)));
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[j], b = r[i]; for (let s = at(Math.min(a[1], b[1])), e = at(Math.max(a[1], b[1])); s <= e; s++) strips[s].push(a, b); }
  return (x, y) => {
    if (!(y >= y0 && y <= y1)) return false;
    const s = strips[at(y)]; let odd = false;
    for (let i = 0; i < s.length; i += 2) { const a = s[i], b = s[i + 1]; if ((a[1] > y) !== (b[1] > y) && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) odd = !odd; }
    return odd;
  };
}

/**
 * Fills the part of a drawing that `keep` accepts. The library can tell inside from
 * outside itself, by counting borders, but it loses count where an outline touches
 * itself. So every triangle is asked where its middle lies.
 */
function triangulate(pts, edges, ids, mesh, keep) {
  if (pts.length < 3) return;
  let tris;
  try { tris = cdt2d(pts, edges); } catch (error) { mesh.failed = (mesh.failed ?? 0) + 1; return; }
  for (const [a, b, c] of tris) {
    const A = pts[a], B = pts[b], C = pts[c];
    if (!keep((A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3)) continue;
    const s = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
    if (Math.abs(s) < 1e-9) continue;
    if (s > 0) mesh.tri.push(ids[a], ids[b], ids[c]); else mesh.tri.push(ids[a], ids[c], ids[b]);
  }
}

// ------------------------------------------------------------------ the places

const newMesh = () => ({ x: [], y: [], nx: [], ny: [], kind: [], tri: [] });
const REMOTE = 4;

/** Splits a place into its main part and the parts too far away to belong to the shape. */
function splitRemote(code, polys, proj) {
  const n = polys.length;
  const rule = REMOTE_RULE[code];
  const remote = new Uint8Array(n);
  if (rule === 'none' || n === 1) return remote;
  if (typeof rule === 'function') { polys.forEach((p, i) => { const [x, y] = p.outer[0]; const [lon, lat] = proj.inverse(x, y); remote[i] = rule(lon, lat) ? 1 : 0; }); return remote; }
  const order = [...polys.keys()].sort((a, b) => polyArea(polys[b]) - polyArea(polys[a]));
  const thin = polys.map((p) => { const step = Math.max(1, Math.floor(p.outer.length / 60)); return p.outer.filter((_, i) => i % step === 0); });
  const main = new Set([order[0]]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const i of order) {
      if (main.has(i)) continue;
      let best = Infinity;
      for (const j of main) { for (const a of thin[i]) { for (const b of thin[j]) { const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (d < best) best = d; } if (best < REMOTE_KM) break; } if (best < REMOTE_KM) break; }
      if (best < REMOTE_KM) { main.add(i); grew = true; }
    }
  }
  for (let i = 0; i < n; i++) remote[i] = main.has(i) ? 0 : 1;
  return remote;
}

const lonLatPolys = (feature) => (feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates);

/**
 * Removes the borders inside a group of polygons: an edge that two of them share
 * runs once in each direction, so the pair cancels and what is left is the outline.
 */
function dissolve(polys) {
  const key = (p) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)}`;
  const edges = new Map();
  const at = new Map();
  for (const poly of polys) for (const [k, given] of poly.entries()) {
    // Outlines one way round, holes the other, whatever the source did.
    const ring = ringArea(given) > 0 === (k === 0) ? given : [...given].reverse();
    for (let i = 0; i < ring.length - 1; i++) {
      const a = key(ring[i]), b = key(ring[i + 1]);
      if (a === b) continue;
      at.set(a, ring[i]); at.set(b, ring[i + 1]);
      const back = `${b}>${a}`;
      if (edges.has(back)) edges.delete(back); else edges.set(`${a}>${b}`, [a, b]);
    }
  }
  const from = new Map();
  for (const [a, b] of edges.values()) { if (!from.has(a)) from.set(a, []); from.get(a).push(b); }
  const rings = [];
  for (const [start, list] of from) {
    while (list.length) {
      const ring = [at.get(start)];
      let here = list.pop();
      let guard = 0;
      while (here !== start && guard++ < 4e6) {
        ring.push(at.get(here));
        const next = from.get(here);
        if (!next?.length) break;
        here = next.pop();
      }
      ring.push(ring[0]);
      if (ring.length > 3) rings.push(ring);
    }
  }
  return rings.map((r) => [r]);
}

/** All polygons of a place, merged, in km around its centre. */
function planar(polys, centre) {
  const proj = laea(...centre);
  const paths = [];
  for (const poly of polys) for (const ring of poly) {
    // Long straight edges (the seams at ±180° and at the poles) must follow the
    // parallel or meridian they stand for, or the two halves don't meet.
    const dense = [];
    for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i];
      let b = ring[i + 1];
      if (Math.abs(b[0] - a[0]) > 180 && Math.abs(a[1]) < 89.9) b = [b[0] - Math.sign(b[0] - a[0]) * 360, b[1]]; // the short way round
      const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1));
      for (let s = 0; s < steps; s++) dense.push(proj.forward(a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps));
    }
    paths.push(toPath(dense));
  }
  return { proj, paths };
}

function merge(paths, closeKm = 0.03) {
  // Grow, union, shrink: closes the seams where the source was cut in two.
  const polys = treeToPolys(clip(paths, null, ClipperLib.ClipType.ctUnion, ClipperLib.PolyFillType.pftEvenOdd));
  if (!closeKm) return polys;
  return offset(offset(polys, closeKm), -closeKm);
}

function centreOf(code, polys, kind) {
  if (code === 'ATA') return [0, -90];
  if (code === 'ARCO') return [0, 90];
  if (code === 'SOUO') return [0, -90];
  const first = sphereCentre(polys);
  if (kind !== 'country') return first;
  // Centre on the main part only, so France sits on France and not in the Atlantic.
  const { proj, paths } = planar(polys, first);
  const merged = merge(paths, 0);
  const remote = splitRemote(code, merged, proj);
  let sx = 0, sy = 0, sa = 0;
  merged.forEach((p, i) => {
    if (remote[i]) return;
    const r = p.outer; let a = 0, cx = 0, cy = 0;
    for (let k = 0, m = r.length, j = m - 1; k < m; j = k++) { const f = r[j][0] * r[k][1] - r[k][0] * r[j][1]; a += f; cx += (r[j][0] + r[k][0]) * f; cy += (r[j][1] + r[k][1]) * f; }
    if (!a) return;
    sx += cx / 6 * Math.sign(a); sy += cy / 6 * Math.sign(a); sa += Math.abs(a / 2);
  });
  return sa ? proj.inverse(sx / sa, sy / sa) : first;
}

const wrap = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;

function buildPlace(code, polys, kind) {
  let centre = centreOf(code, polys, kind);
  centre = [wrap(centre[0]), centre[1]];
  let merged, proj;
  if (kind === 'country') {
    const flat = planar(polys, centre);
    proj = flat.proj;
    // Only places cut at ±180° have a seam to close.
    const seam = polys.some((poly) => poly[0].some((p) => Math.abs(p[0]) > 179.99));
    merged = merge(flat.paths, seam ? 0.03 : 0);
  } else {
    // Big groups: borders out first, then detail nobody can see at this size.
    const flat = planar(dissolve(polys), centre);
    proj = flat.proj;
    const rings = flat.paths.map(fromPath);
    const span = Math.max(...[0, 1].map((k) => { let a = Infinity, b = -Infinity; for (const r of rings) for (const p of r) { a = Math.min(a, p[k]); b = Math.max(b, p[k]); } return b - a; }));
    const tol = span / 1700;
    const light = rings.filter((r) => Math.abs(ringArea(r)) > tol * tol * 6).map((r) => toPath(simplifyRing(r, tol * 0.7)));
    merged = merge(light, kind === 'ocean' ? tol * 1.3 : 0.05);
  }
  const remote = splitRemote(code, merged, proj);
  const areas = merged.map(polyArea);
  const total = areas.reduce((s, a) => s + a, 0);
  const mainArea = areas.reduce((s, a, i) => s + (remote[i] ? 0 : a), 0);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, fx0 = Infinity, fx1 = -Infinity, fy0 = Infinity, fy1 = -Infinity;
  merged.forEach((p, i) => { for (const [x, y] of p.outer) { fx0 = Math.min(fx0, x); fx1 = Math.max(fx1, x); fy0 = Math.min(fy0, y); fy1 = Math.max(fy1, y); if (!remote[i]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } } });
  const size = Math.max(x1 - x0, y1 - y0);

  let tol = Math.max(size / 1700, 0.02);
  // In a state of far-flung islands each one is a speck at the scale of the whole. There
  // each one is drawn as finely as its own size needs, until all but a trace of the land is in.
  const specks = areas.reduce((s, a) => s + (a < tol * tol * 5 ? a : 0), 0) / total > 0.02 || Math.sqrt(Math.max(...areas)) < tol * 12;
  const kept = new Set(); if (specks) { let sum = 0; for (const i of [...areas.keys()].sort((a, b) => areas[b] - areas[a])) { if (sum > total * 0.997) break; kept.add(i); sum += areas[i]; } }
  let shapes, coarse = 1;
  for (;;) {
    shapes = [];
    merged.forEach((p, i) => {
      const own = kept.has(i) ? Math.min(tol, Math.max(0.01, Math.sqrt(areas[i]) * 0.03 * coarse)) : tol;
      for (const s of simplify([p], own, kept.has(i) ? 0 : Math.max(tol * tol * 5, total * 2e-7))) shapes.push({ poly: s, remote: remote[i] });
    });
    const corners = shapes.reduce((n, { poly }) => n + poly.outer.length + poly.holes.reduce((m, h) => m + h.length, 0), 0);
    if (corners < 7500) break;
    const more = Math.min(1.6, Math.max(1.12, corners / 7500));
    if (specks && coarse > 6) break; // finer than this limit allows, but an island is no triangle
    tol *= more; coarse *= more;
  }
  // Nothing may vanish: a place of specks keeps its largest speck.
  if (!shapes.length) shapes.push({ poly: merged[areas.indexOf(Math.max(...areas))], remote: 0 });

  const bevel = Math.min(14, Math.max(size * 0.0055, 0.004));
  const grid = Math.max(size / 26, 60);
  const mesh = newMesh();
  for (const { poly, remote: far } of shapes) {
    const own = Math.min(bevel, Math.sqrt(Math.abs(ringArea(poly.outer))) * 0.16);
    extrude(poly, own, Math.min(grid, 260), mesh, far ? REMOTE : 0);
  }
  return { code, centre, area: total, mainArea, bbox: [x0, y0, x1, y1], fullBbox: [fx0, fy0, fx1, fy1], bevel, mesh, merged, remote, proj };
}

// ---------------------------------------------------------------------- output

/** Header (JSON) + arrays, gzipped. Values are delta-coded so that gzip bites. */
function pack(header, arrays) {
  const parts = [];
  const meta = [];
  let at = 0;
  for (const [name, type, values, stride = 1] of arrays) {
    const n = values.length;
    let bytes;
    if (type === 'i8' || type === 'u8') {
      bytes = Buffer.from(Uint8Array.from(values, (v) => v & 255));
    } else {
      // zigzag deltas, high and low bytes apart
      const wide = type === 'u32' ? 3 : 2;
      bytes = Buffer.alloc(n * wide);
      const last = new Array(stride).fill(0);
      for (let i = 0; i < n; i++) {
        const v = Math.round(values[i]);
        let d = v - last[i % stride]; last[i % stride] = v;
        if (wide === 2) d = ((d + 98304) % 65536) - 32768; // wraps like the int16 it ends up in
        const z = d >= 0 ? d * 2 : -d * 2 - 1;
        if (z >= 2 ** (8 * wide)) throw new Error(`${name}: delta ${d} too large`);
        for (let b = 0; b < wide; b++) bytes[b * n + i] = (z >>> (8 * b)) & 255;
      }
    }
    meta.push({ name, type, n, at, len: bytes.length, stride });
    parts.push(bytes); at += bytes.length;
  }
  const head = Buffer.from(JSON.stringify({ ...header, arrays: meta }));
  const size = Buffer.alloc(4); size.writeUInt32LE(head.length);
  return zlib.gzipSync(Buffer.concat([size, head, ...parts]), { level: 9 });
}

/** Orders triangles for small index deltas and drops vertices nothing uses. */
function compact(mesh) {
  const map = new Int32Array(mesh.x.length).fill(-1);
  const order = [];
  for (const v of mesh.tri) if (map[v] < 0) { map[v] = order.length; order.push(v); }
  return { tri: mesh.tri.map((v) => map[v]), order };
}

function writePiece(place) {
  const { mesh } = place;
  const { tri, order } = compact(mesh);
  const limit = Math.max(...order.map((i) => Math.max(Math.abs(mesh.x[i]), Math.abs(mesh.y[i]))), 0.001);
  const unit = limit / 32000;
  const xy = [], n = [], kind = [];
  for (const i of order) { xy.push(mesh.x[i] / unit, mesh.y[i] / unit); n.push(Math.round(mesh.nx[i] * 127), Math.round(mesh.ny[i] * 127)); kind.push(mesh.kind[i]); }
  const file = pack({ code: place.code, unit, centre: place.centre, bevel: place.bevel }, [['xy', 'i16', xy, 2], ['n', 'i8', n], ['kind', 'u8', kind], ['tri', 'u32', tri, 1]]);
  fs.mkdirSync(path.join(OUT, 'p'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'p', `${place.code}.bin`), file);
  return { verts: order.length, tris: tri.length / 3, bytes: file.length };
}

// ------------------------------------------------------------------------ main

const only = process.argv.slice(2);
const t0 = Date.now();
const [ukr, def, marine] = await Promise.all([source('ne_10m_admin_0_countries_ukr'), source('ne_10m_admin_0_countries'), source('ne_10m_geography_marine_polys')]);
const keyOf = (f) => (f.properties.ISO_A3_EH !== '-99' ? f.properties.ISO_A3_EH : f.properties.ADM0_A3);

const countries = new Map();
const neutral = [];
const labels = {};
const put = (code, feature) => {
  if (!countries.has(code)) countries.set(code, []);
  countries.get(code).push(...lonLatPolys(feature));
};
for (const f of ukr) {
  const key = keyOf(f);
  if (key === 'SRB') continue; // taken from the default file, without Kosovo
  if (NEUTRAL.has(key)) { neutral.push(...lonLatPolys(f)); continue; }
  put(ATTACH[key] ?? key, f);
  // Some countries come as several features (Australia and its reefs): the largest speaks for all.
  const size = lonLatPolys(f).reduce((n, poly) => n + poly[0].length, 0);
  if (!ATTACH[key] && size > (labels[key]?.size ?? 0)) labels[key] = { size, name: f.properties.NAME_EN, label: [f.properties.LABEL_X, f.properties.LABEL_Y], continent: f.properties.CONTINENT, un: f.properties.SUBREGION, type: f.properties.TYPE, wikidata: f.properties.WIKIDATAID, iso2: f.properties.ISO_A2_EH };
}
for (const f of def) {
  const key = keyOf(f);
  if (key === 'SRB' || key === 'KOS') {
    const code = key === 'KOS' ? 'XKX' : 'SRB';
    put(code, f);
    labels[code] = { name: f.properties.NAME_EN, label: [f.properties.LABEL_X, f.properties.LABEL_Y], continent: f.properties.CONTINENT, un: f.properties.SUBREGION, type: f.properties.TYPE, wikidata: f.properties.WIKIDATAID, iso2: key === 'KOS' ? 'XK' : 'RS' };
  }
}

// Bouvet Island, a nature reserve off Antarctica, is drawn but is no part of Norway's area.
const southern = (poly) => poly[0][0][1] < 0;
neutral.push(...countries.get('NOR').filter(southern));
countries.set('NOR', countries.get('NOR').filter((poly) => !southern(poly)));

// The smallest states are little more than a dot at 1:10m: these outlines come from
// geoBoundaries (CC BY 4.0 / ODbL), which follows the official areas closely.
await Promise.all(FINER.map(async (code) => {
  const file = path.join(CACHE, 'gb', `${code}.geojson`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const meta = await (await fetch(`https://www.geoboundaries.org/api/current/gbOpen/${code}/ADM0/`)).json();
    fs.writeFileSync(file, Buffer.from(await (await fetch(meta.gjDownloadURL)).arrayBuffer()));
  }
  const polys = JSON.parse(fs.readFileSync(file, 'utf8')).features.flatMap(lonLatPolys);
  polys.sort((a, b) => Math.abs(ringArea(b[0])) - Math.abs(ringArea(a[0])));
  countries.set(code, polys.slice(0, 420));
}));

const jobs = [];
for (const [code, polys] of countries) jobs.push([code, polys, 'country']);

// Continents: whole countries, with single parts moved where they lie, and
// Russia cut along the Urals.
for (const [code, rule] of Object.entries(CONTINENTS)) {
  const polys = [];
  for (const [country, parts] of countries) for (const poly of parts) {
    const [lon, lat] = poly[0].reduce((s, p) => [s[0] + p[0] / poly[0].length, s[1] + p[1] / poly[0].length], [0, 0]);
    if (country === 'RUS') continue;
    if (rule.has(country, labels[country], lon, lat)) polys.push(poly);
  }
  if (rule.russia) {
    const east = rule.russia === 'east';
    for (const poly of countries.get('RUS')) {
      const paths = poly.map((r) => r.map(([lon, lat]) => ({ X: Math.round((lon < -100 ? lon + 360 : lon) * 1e7), Y: Math.round(lat * 1e7) })));
      const west = [[...URALS, [20, 84], [20, 40]].map(([lon, lat]) => ({ X: Math.round(lon * 1e7), Y: Math.round(lat * 1e7) }))];
      const tree = clip(paths, west, east ? ClipperLib.ClipType.ctDifference : ClipperLib.ClipType.ctIntersection, ClipperLib.PolyFillType.pftEvenOdd);
      const walk = (node) => node.Childs().forEach((c) => { if (!c.IsHole()) { const rings = [c.Contour(), ...c.Childs().map((h) => h.Contour())].map((r) => { const q = r.map(({ X, Y }) => [X / 1e7, Y / 1e7]); q.push(q[0]); return q; }); polys.push(rings); } c.Childs().forEach(walk); });
      walk(tree);
    }
  }
  jobs.push([code, polys, 'continent']);
}

// Oceans: the ocean plus the seas that belong to it.
for (const [code, rule] of Object.entries(OCEANS)) {
  if (rule.cap) { jobs.push([code, null, 'ocean', rule]); continue; }
  const names = new Set(rule.names.map((n) => n.toLowerCase()));
  const found = new Set();
  const polys = [];
  for (const f of marine) { const name = String(f.properties.name ?? '').toLowerCase(); if (names.has(name)) { found.add(name); polys.push(...lonLatPolys(f)); } }
  const missing = [...names].filter((n) => !found.has(n));
  if (missing.length) console.warn(`${code}: no polygon named ${missing.join(', ')}`);
  jobs.push([code, polys, 'ocean']);
}

const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/** A place's share of the light world mesh, in lon/lat. */
function worldPart(place) {
  const part = newMesh();
  const { proj } = place;
  const biggest = Math.max(...place.merged.map(polyArea));
  place.merged.forEach((p, i) => {
    const a = polyArea(p);
    const side = Math.sqrt(a);
    if (a < 14 || (a < 90 && a < biggest * 0.2)) return; // specks: the piece itself is still there when chosen
    const tol = Math.min(4.6, Math.max(side / 15, 0.5));
    const gap = Math.min(5.5, side * 0.045);
    const bevel = Math.min(11, side * 0.11);
    const holes = p.holes.filter((h) => Math.abs(ringArea(h)) > 900);
    for (const s of simplify([{ outer: p.outer, holes }], tol, 8)) {
      for (const cut of offset([s], -gap)) {
        if (polyArea(cut) < 6) continue;
        const local = newMesh();
        extrude({ outer: simplifyRing(cut.outer, tol), holes: cut.holes.map((h) => simplifyRing(h, tol)) }, bevel, 330, local, place.remote[i] ? REMOTE : 0, Math.min(38, side * 0.22));
        const base = part.x.length;
        // Longitudes run on past 180° inside a polygon, and every polygon starts in
        // the flat map's range, -170° … 190°, which cuts no land but Antarctica.
        const first = proj.inverse(local.x[0], local.y[0])[0];
        let mean = 0;
        for (let v = 0; v < local.x.length; v++) mean += first + wrap(proj.inverse(local.x[v], local.y[v])[0] - first);
        const shift = 360 * Math.floor((mean / local.x.length + 170) / 360);
        for (let v = 0; v < local.x.length; v++) {
          const [lon, lat] = proj.inverse(local.x[v], local.y[v]);
          let nx = 0, ny = 0;
          if (local.nx[v] || local.ny[v]) {
            const [lo2, la2] = proj.inverse(local.x[v] + local.nx[v], local.y[v] + local.ny[v]);
            nx = (lo2 - lon) * Math.cos(lat * RAD); ny = la2 - lat;
            const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
          }
          part.x.push(first + wrap(lon - first) - shift); part.y.push(lat); part.nx.push(nx); part.ny.push(ny); part.kind.push(local.kind[v]);
        }
        for (const t of local.tri) part.tri.push(base + t);
        part.failed = (part.failed ?? 0) + (local.failed ?? 0);
      }
    }
  });
  return part;
}

function southernOcean(lat) {
  // Everything south of `lat` that isn't Antarctica.
  const cap = [];
  for (let lon = -180; lon < 180; lon += 1) cap.push([lon, lat]);
  cap.push(cap[0]);
  const { proj, paths } = planar([[cap]], [0, -90]);
  const land = polysToPaths(merge(planar(countries.get('ATA'), [0, -90]).paths, 0.4));
  const sea = treeToPolys(clip(paths, land, ClipperLib.ClipType.ctDifference, ClipperLib.PolyFillType.pftEvenOdd));
  return sea.map((p) => [p.outer, ...p.holes].map((r) => { const q = r.map(([x, y]) => proj.inverse(x, y)); q.push(q[0]); return q; }));
}

function run([code, polys, kind, rule]) {
  const place = buildPlace(code, rule?.cap ? southernOcean(rule.cap) : polys, kind);
  const out = writePiece(place);
  const meta = labels[code] ?? {};
  const entry = {
    kind, centre: place.centre.map((v) => round(v, 4)), area: Math.round(place.area * 100) / 100, main: round(place.mainArea / place.area, 4),
    box: place.bbox.map((v) => round(v, 2)), full: place.fullBbox.map((v) => round(v, 2)), bevel: round(place.bevel, 4), bytes: out.bytes, tris: out.tris,
    ...(meta.name ? { name: meta.name, label: meta.label.map((v) => round(v, 3)), continent: meta.continent, un: meta.un, type: meta.type, wikidata: meta.wikidata, iso2: meta.iso2 } : {})
  };
  const line = `${code} ${out.verts} v, ${out.tris} t, ${(out.bytes / 1024).toFixed(0)} KB, ${Math.round(place.area)} km², main ${(place.mainArea / place.area * 100).toFixed(1)}%${place.mesh.failed ? ` FAILED ${place.mesh.failed}` : ''}`;
  return { code, entry, line, bytes: out.bytes, failed: place.mesh.failed ?? 0, world: kind === 'country' ? worldPart(place) : null };
}

if (!isMainThread) {
  parentPort.on('message', (i) => {
    if (i === null) process.exit(0);
    try { parentPort.postMessage(i === 'neutral' ? { code: '', world: neutralPart() } : i === 'ice' ? { code: 'ATA~flat', world: flatIce() } : run(jobs[i])); } catch (error) { parentPort.postMessage({ code: jobs[i]?.[0], error: String(error.stack) }); }
  });
  parentPort.postMessage(null);
}

function neutralPart() {
  const all = newMesh();
  for (const poly of neutral) {
    const c = sphereCentre([poly]); const { proj, paths } = planar([poly], c);
    const merged = merge(paths, 0);
    append(all, worldPart({ proj, centre: c, merged, remote: new Uint8Array(merged.length) }));
  }
  return all;
}

/**
 * Antarctica once more, for the flat maps: they cut the world open at 170°W, and a
 * mesh that runs around the pole can't be cut. This one is built in lon/lat.
 */
function flatIce() {
  const U = 100; // clipper km per degree
  const rings = countries.get('ATA').map((poly) => poly[0].map(([lon, lat]) => ({ X: Math.round(lon * U * SCALE), Y: Math.round(lat * U * SCALE) })));
  const box = (a, b) => [[a, -91], [b, -91], [b, -50], [a, -50]].map(([lon, lat]) => ({ X: lon * U * SCALE, Y: lat * U * SCALE }));
  const part = (a, b, move) => treeToPolys(clip(rings, [box(a, b)], ClipperLib.ClipType.ctIntersection)).flatMap((p) => [p.outer, ...p.holes]).map((r) => toPath(r.map(([x, y]) => [x + move * U, y])));
  const whole = treeToPolys(clip([...part(-170, 181, 0), ...part(-181, -170, 360)], null, ClipperLib.ClipType.ctUnion));
  const out = newMesh();
  for (const p of offset(offset(whole, 0.4), -0.4)) {
    if (polyArea(p) < 3000) continue;
    for (const s of simplify([p], 9, 2500)) {
      const local = newMesh();
      extrude(s, 11, 330, local, 0);
      const base = out.x.length;
      for (let v = 0; v < local.x.length; v++) { out.x.push(local.x[v] / U); out.y.push(Math.max(-90, local.y[v] / U)); out.nx.push(local.nx[v]); out.ny.push(local.ny[v]); out.kind.push(local.kind[v]); }
      for (const t of local.tri) out.tri.push(base + t);
    }
  }
  return out;
}

function append(mesh, part) {
  const base = mesh.x.length;
  for (const k of ['x', 'y', 'nx', 'ny', 'kind']) for (const v of part[k]) mesh[k].push(v);
  for (const t of part.tri) mesh.tri.push(base + t);
}

if (isMainThread) {
  const file = path.join(ROOT, 'data', 'geo-index.json');
  const index = fs.existsSync(file) && only.length ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  // Big ones first, so that no worker ends up alone with Canada.
  const weight = (job) => (job[1] ?? []).reduce((n, poly) => n + poly.reduce((m, r) => m + r.length, 0), 0);
  const queue = [...jobs.keys()].filter((i) => !only.length || only.includes(jobs[i][0])).sort((a, b) => weight(jobs[b]) - weight(jobs[a]));
  if (!only.length) queue.push('neutral', 'ice');
  const results = [];
  const workers = Math.min(queue.length, Math.max(1, Math.min(8, os.availableParallelism() - 2)));
  await Promise.all(Array.from({ length: workers }, () => new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { argv: only });
    w.on('message', (r) => {
      if (r?.error) return reject(new Error(`${r.code}: ${r.error}`));
      if (r) { results.push(r); if (only.length || r.failed) console.log(r.line); }
      w.postMessage(queue.length ? queue.shift() : null);
    });
    w.on('error', reject);
    w.on('exit', resolve);
  })));

  results.sort((a, b) => (a.code < b.code ? -1 : 1));
  for (const r of results) if (r.entry) index[r.code] = r.entry;

  if (!only.length) {
    const world = newMesh(); const owner = []; const codes = [''];
    for (const r of results) {
      if (!r.world) continue;
      const id = r.code ? codes.push(r.code) - 1 : 0;
      append(world, r.world);
      while (owner.length < world.x.length) owner.push(id);
    }
    if (codes.length > 256) throw new Error(`too many places for one byte: ${codes.length}`);
    const { tri, order } = compact(world);
    const ll = [], n = [], kind = [], country = [];
    for (const i of order) { ll.push(world.x[i] * 150, world.y[i] * 150); n.push(Math.round(world.nx[i] * 127), Math.round(world.ny[i] * 127)); kind.push(world.kind[i]); country.push(owner[i]); }
    const packed = pack({ unit: 1 / 150, codes }, [['ll', 'i16', ll, 2], ['n', 'i8', n], ['kind', 'u8', kind], ['country', 'u8', country], ['tri', 'u32', tri, 1]]);
    fs.writeFileSync(path.join(OUT, 'world.bin'), packed);
    console.log(`world: ${order.length} vertices, ${tri.length / 3} triangles, ${(packed.length / 1024).toFixed(0)} KB`);
  }
  fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(index, null, 1));
  const bytes = Object.values(index).reduce((n, e) => n + e.bytes, 0);
  console.log(`${Object.keys(index).length} places, ${(bytes / 1048576).toFixed(1)} MB of pieces, ${((Date.now() - t0) / 1000).toFixed(0)} s, ${workers} workers`);
}
