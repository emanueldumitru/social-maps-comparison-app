// The world's shapes, in plain JavaScript: the same formulas as in shaders.js, for
// labels, picking and tests. Angles in radians, lengths in Earth radii.
//
// View space: x to the right, y up, z towards the camera. The point the camera
// looks at (the "centre", a longitude and latitude) always sits at the origin.

export const EARTH_KM = 6371.0088;
export const RAD = Math.PI / 180;
const MERCATOR_SOUTH = -80 * RAD, MERCATOR_NORTH = 84 * RAD;

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const wrapPi = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const mix = (a, b, t) => a + (b - a) * t;

export const mercatorY = (phi) => Math.asinh(Math.tan(clamp(phi, MERCATOR_SOUTH, MERCATOR_NORTH)));
export const mercatorPhi = (y) => Math.atan(Math.sinh(y));

/** Equal Earth: [width per radian of longitude, y]. */
export function equalEarth(phi) {
  const t = Math.asin(0.8660254037844386 * Math.sin(phi)), t2 = t * t, t6 = t2 * t2 * t2;
  return [1.1547005383792515 * Math.cos(t) / (1.340264 - 0.243318 * t2 + t6 * (0.006251 + 0.034164 * t2)), t * (1.340264 - 0.081106 * t2 + t6 * (0.000893 + 0.003796 * t2))];
}

/** Lon/lat → unit vector: x towards 90°E, y north, z towards 0°. */
export const unitVector = (lon, lat) => { const c = Math.cos(lat); return [c * Math.sin(lon), Math.sin(lat), c * Math.cos(lon)]; };
export const lonLat = ([x, y, z]) => [Math.atan2(x, z), Math.asin(clamp(y / Math.hypot(x, y, z), -1, 1))];

/** Position before the centre is moved to the origin. `s` = { lon, lat, flat, equal }. */
function raw(lon, lat, s) {
  const l = lon - s.lon, k = 1 - s.flat, cp = Math.cos(lat), sp = Math.sin(lat);
  let x, y, z;
  if (s.flat <= 0) { x = cp * Math.sin(l); y = sp; z = cp * Math.cos(l); } else {
    const [ex, ey] = equalEarth(lat);
    const w = mix(cp, mix(1, ex, s.equal), s.flat);
    y = mix(sp, mix(mercatorY(lat), ey, s.equal), s.flat);
    x = k < 1e-3 ? w * l : (w * Math.sin(l * k)) / k;
    z = (k < 1e-3 ? 0 : (w * (Math.cos(l * k) - 1)) / k) + cp * k;
  }
  const a = s.lat * k, c = Math.cos(a), n = Math.sin(a);
  return [x, y * c - z * n, y * n + z * c];
}

/** The offset that puts the centre at the origin: a uniform in the shaders. */
export const origin = (s) => raw(s.lon, s.lat, s);

export function surface(lon, lat, s, o = origin(s)) {
  const p = raw(lon, lat, s);
  return [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
}

/** Outward direction of the surface at a point. */
export function normal(lon, lat, s, o = origin(s)) {
  if (s.flat <= 0) { const p = raw(lon, lat, s); return p; }
  const e = 0.002, p = surface(lon, lat, s, o);
  const a = surface(lon + e, lat, s, o), b = surface(lon, lat + e, s, o);
  const u = a.map((v, i) => v - p[i]), v = b.map((q, i) => q - p[i]);
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const len = Math.hypot(...n) || 1;
  return n.map((q) => q / len);
}

/**
 * View-space ray → lon/lat of the ground it hits, or null. Works for a full globe or
 * a full map. `h`: how far above the ground, for things that float.
 */
export function unproject(rayOrigin, rayDir, s, h = 0) {
  const o = origin(s), r = 1 + h;
  if (s.flat < 0.5) {
    // Sphere with its centre at −o.
    const p = [rayOrigin[0] + o[0], rayOrigin[1] + o[1], rayOrigin[2] + o[2]];
    const b = p[0] * rayDir[0] + p[1] * rayDir[1] + p[2] * rayDir[2];
    const c = p[0] ** 2 + p[1] ** 2 + p[2] ** 2 - r * r;
    const d = b * b - c;
    if (d < 0) return null;
    const t = -b - Math.sqrt(d);
    if (t < 0) return null;
    const q = [p[0] + rayDir[0] * t, p[1] + rayDir[1] * t, p[2] + rayDir[2] * t].map((v) => v / r);
    const cs = Math.cos(s.lat), sn = Math.sin(s.lat); // undo the tilt
    const y = q[1] * cs + q[2] * sn, z = -q[1] * sn + q[2] * cs;
    return [Math.atan2(q[0], z) + s.lon, Math.asin(clamp(y, -1, 1))];
  }
  if (Math.abs(rayDir[2]) < 1e-9) return null;
  const t = (h - rayOrigin[2]) / rayDir[2];
  if (t < 0) return null;
  const x = rayOrigin[0] + rayDir[0] * t, y = rayOrigin[1] + rayDir[1] * t + o[1];
  let lat = s.equal < 0.5 ? mercatorPhi(y) : equalEarthPhi(y);
  if (!Number.isFinite(lat)) return null;
  lat = clamp(lat, -Math.PI / 2, Math.PI / 2);
  const w = s.equal < 0.5 ? 1 : equalEarth(lat)[0];
  return [s.lon + x / w, lat];
}

function equalEarthPhi(y) {
  if (Math.abs(y) > 1.3173627591574) return NaN;
  let a = -Math.PI / 2, b = Math.PI / 2;
  for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (equalEarth(m)[1] < y) a = m; else b = m; }
  return (a + b) / 2;
}

// ---------------------------------------------------------------- the pieces

/** A point of a piece (km from its centre) → unit vector in the piece's own frame. */
export function pieceUnit(xKm, yKm) {
  const x = xKm / EARTH_KM, y = yKm / EARTH_KM, r2 = x * x + y * y, k = Math.sqrt(1 - r2 / 4);
  return [x * k, y * k, 1 - r2 / 2];
}

/**
 * Where a piece lies: the matrix (columns east, north, up) that takes its own frame
 * to the globe at (lon, lat), turned by `turn`. A rotation, so area and shape stay exact.
 */
export function placement(lon, lat, turn = 0) {
  const up = unitVector(lon, lat);
  const east = [Math.cos(lon), 0, -Math.sin(lon)];
  const north = [up[1] * east[2] - up[2] * east[1], up[2] * east[0] - up[0] * east[2], up[0] * east[1] - up[1] * east[0]];
  const c = Math.cos(turn), s = Math.sin(turn);
  const e = east.map((v, i) => v * c + north[i] * s), n = north.map((v, i) => v * c - east[i] * s);
  return [...e, ...n, ...up]; // column-major, as GLSL and three.js want it
}

export const applyColumns = (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];

/** Great-circle distance in km. */
export function distanceKm(a, b) {
  const s = Math.sin((b[1] - a[1]) / 2) ** 2 + Math.cos(a[1]) * Math.cos(b[1]) * Math.sin((b[0] - a[0]) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Point on the great circle from a to b. */
export function along(a, b, t) {
  const u = unitVector(...a), v = unitVector(...b);
  const w = Math.acos(clamp(u[0] * v[0] + u[1] * v[1] + u[2] * v[2], -1, 1));
  if (w < 1e-6) return a;
  if (Math.PI - w < 1e-4) { // opposite points: any great circle will do, take the one over the pole
    const over = [0, 1, 0];
    const half = Math.sin((t <= 0.5 ? t : 1 - t) * Math.PI);
    const c = Math.cos(t * Math.PI);
    return lonLat(u.map((q, i) => q * c + over[i] * half));
  }
  const p = Math.sin((1 - t) * w) / Math.sin(w), q = Math.sin(t * w) / Math.sin(w);
  return lonLat(u.map((x, i) => x * p + v[i] * q));
}

/** How many times too large Mercator draws an area at this latitude. */
export const mercatorArea = (lat) => 1 / Math.cos(clamp(lat, MERCATOR_SOUTH, MERCATOR_NORTH)) ** 2;
