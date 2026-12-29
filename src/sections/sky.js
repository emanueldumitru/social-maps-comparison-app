// Two skies on one canvas, painted from what the weather service reports: where the
// sun and the moon stand, how much of the sky is cloud, what falls from it.
import { oklch, toHex, luminance } from '../colour.js';

const VERT = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;

const FRAG = `#version 300 es
precision highp float;
uniform float uTime;
uniform vec4 uRect[2];
uniform vec3 uTop[2], uMid[2], uLow[2], uGlow[2], uLit[2], uDark[2];
uniform vec4 uSun[2];   // x, y, disc, glow
uniform vec4 uMoon[2];  // x, y, lit part (signed: waxing > 0), brightness
uniform vec4 uAir[2];   // cloud, rain, snow, fog
uniform vec4 uMove[2];  // wind across the picture, storm, stars, seed
out vec4 frag;

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y); }
float fbm(vec2 p) { float s = 0., a = .5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6); for (int i = 0; i < 5; i++) { s += a * noise(p); p = m * p + 3.7; a *= .5; } return s; }

vec3 paint(int i, vec2 q, float wide) {
  float day = uSun[i].w, y = q.y;
  vec2 at = vec2(q.x * wide, y);
  vec3 c = mix(uLow[i], uMid[i], smoothstep(.02, .42, y));
  c = mix(c, uTop[i], smoothstep(.3, 1., y));
  vec2 toSun = at - vec2(uSun[i].x * wide, uSun[i].y);
  float ds = length(toSun);
  // Near the horizon the light spreads sideways.
  float low = length(toSun * vec2(.45, 1.6));
  c += uGlow[i] * (exp(-low * 3.4) * .5 + exp(-ds * 9.) * .4);

  float n = 0., cover = uAir[i].x, cloud = 0., lit = 0.;
  if (cover > .02) {
    float t = uTime * .006;
    vec2 g = vec2((q.x - .5) * wide, 1.) / (y * .85 + .2);
    g = g * vec2(1.05, 1.5) + vec2(uMove[i].w * 7. - t * uMove[i].x, t * .35);
    n = fbm(g + .35 * fbm(g * 1.7 + 4.));
    float th = mix(.86, .06, pow(cover, .82));
    cloud = smoothstep(th, th + .2, n) * smoothstep(0., .1, y + .03);
    vec2 s = normalize(vec2(uSun[i].x - q.x, .55)) * .16;
    lit = clamp(.55 + (n - fbm(g + s + .35 * fbm(g * 1.7 + 4.))) * 3.4, 0., 1.);
  }
  float open = 1. - cloud;

  if (uMove[i].z > .01) { // stars
    vec2 g = at * 62., id = floor(g), f = fract(g) - .5;
    float r = hash(id + uMove[i].w * 91.);
    if (r > .84) {
      vec2 o = (vec2(hash(id + 7.), hash(id + 13.)) - .5) * .7;
      float size = mix(.05, .13, pow(hash(id + 3.), 6.)), k = smoothstep(size, 0., length(f - o));
      c += vec3(.92, .95, 1.) * k * (.35 + .65 * hash(id + 5.)) * (.86 + .14 * sin(uTime * (1. + 2. * r) + r * 40.)) * uMove[i].z * open * smoothstep(.04, .4, y);
    }
  }
  if (uMoon[i].w > .01) {
    float r = .042; vec2 d = (at - vec2(uMoon[i].x * wide, uMoon[i].y)) / r;
    float disc = smoothstep(1., .94, length(d));
    c += vec3(.75, .8, .95) * exp(-length(d) * .55) * .22 * abs(uMoon[i].z) * uMoon[i].w * open;
    if (disc > 0.) {
      float edge = sqrt(max(0., 1. - d.y * d.y)) * (1. - 2. * abs(uMoon[i].z)), side = uMoon[i].z > 0. ? d.x : -d.x;
      float on = smoothstep(edge - .07, edge + .07, side);
      float seas = .86 + .14 * noise(d * 2.3 + 11.);
      vec3 m = mix(c + .025, vec3(.97, .96, .9) * seas, on);
      c = mix(c, m, disc * uMoon[i].w * mix(.12, 1., open));
    }
  }
  if (uSun[i].z > .01) {
    float disc = smoothstep(.045, .038, ds);
    c = mix(c, vec3(1., .985, .93), disc * uSun[i].z * mix(.1, 1., open * open));
  }

  if (cloud > 0.) {
    vec3 k = mix(uDark[i], uLit[i], lit);
    k += uGlow[i] * exp(-low * 3.) * .35;
    c = mix(c, k, cloud * mix(.8, .97, cover));
  }
  float flash = uMove[i].y * smoothstep(.9, 1., noise(vec2(uTime * .55, uMove[i].w))) * .16; // slow and soft
  c += flash * vec3(.8, .85, 1.) * (.4 + cloud);

  if (uAir[i].w > .01) { float f = uAir[i].w * smoothstep(.95, .0, y - .12 * fbm(vec2(at.x * 1.6 - uTime * .02, y * 3.))); c = mix(c, mix(uDark[i], uLit[i], .6), f * .86); }

  if (uAir[i].y > .01) { // rain
    float slant = uMove[i].x * .07;
    for (int k = 0; k < 3; k++) {
      float z = 1. + float(k) * .7;
      vec2 g = vec2((at.x + y * slant) * 58. * z, y * 2.6 * z);
      float col = floor(g.x), r = hash(vec2(col, float(k) + uMove[i].w));
      float f = fract(g.y + uTime * (1.7 + r) + r * 13.);
      float streak = smoothstep(.0, .12, f) * smoothstep(.34, .3, f) * smoothstep(.5, .0, abs(fract(g.x) - .5) * 3.4);
      c += streak * step(1. - uAir[i].y * .62, hash(vec2(col, 3. + float(k)))) * mix(.1, .22, day) / z;
    }
  }
  if (uAir[i].z > .01) { // snow
    for (int k = 0; k < 4; k++) {
      float z = 7. + float(k) * 5.;
      vec2 g = vec2(at.x + y * uMove[i].x * .05, y) * z;
      g.y += uTime * (.55 + .12 * float(k)); g.x += sin(uTime * .5 + g.y * .6 + float(k)) * .25;
      vec2 id = floor(g), f = fract(g) - .5;
      float r = hash(id + float(k) * 17.);
      vec2 o = (vec2(hash(id + 2.), hash(id + 9.)) - .5) * .6;
      c = mix(c, vec3(1.), smoothstep(.1, .03, length(f - o)) * step(1. - uAir[i].z * .8, r) * .85);
    }
  }
  return c;
}

void main() {
  for (int i = 0; i < 2; i++) {
    vec2 q = (gl_FragCoord.xy - uRect[i].xy) / uRect[i].zw;
    if (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) continue;
    vec3 c = paint(i, q, uRect[i].z / uRect[i].w);
    c += (hash(gl_FragCoord.xy) - .5) / 255.;
    frag = vec4(c, 1.); return;
  }
  frag = vec4(0.);
}`;

// Sky colours by the height of the sun: top, middle, horizon, glow, cloud in light, cloud in shade.
const HOURS = [
  [-18, [0.165, 0.045, 266], [0.205, 0.055, 262], [0.27, 0.055, 254], [0.2, 0, 60], [0.36, 0.03, 262], [0.24, 0.03, 264]],
  [-9, [0.2, 0.06, 266], [0.28, 0.075, 260], [0.42, 0.07, 250], [0.25, 0.08, 50], [0.44, 0.035, 262], [0.29, 0.035, 264]],
  [-4, [0.29, 0.08, 262], [0.45, 0.08, 250], [0.74, 0.115, 62], [0.5, 0.15, 45], [0.68, 0.075, 40], [0.4, 0.05, 280]],
  [0, [0.42, 0.095, 254], [0.62, 0.075, 238], [0.85, 0.12, 74], [0.62, 0.16, 55], [0.86, 0.075, 58], [0.54, 0.045, 270]],
  [6, [0.55, 0.115, 250], [0.74, 0.08, 236], [0.92, 0.065, 92], [0.55, 0.1, 80], [0.965, 0.03, 85], [0.7, 0.03, 255]],
  [20, [0.6, 0.13, 249], [0.76, 0.09, 237], [0.91, 0.04, 225], [0.45, 0.05, 90], [0.985, 0.01, 95], [0.78, 0.022, 250]],
  [50, [0.575, 0.14, 251], [0.725, 0.11, 242], [0.885, 0.05, 228], [0.4, 0.04, 95], [0.99, 0.006, 95], [0.8, 0.02, 248]]
];
const GREY = { top: 0.72, mid: 0.8, low: 0.86 }, RAD = Math.PI / 180;
const srgb = (c) => { const h = toHex(oklch(...c)); return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); };
const between = (a, b, t) => { let d = b[2] - a[2]; if (d > 180) d -= 360; if (d < -180) d += 360; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + d * t]; };

/** The colours of a sky. `cloud` 0…1 takes the blue out of it. */
export function tones(height, cloud) {
  const i = Math.max(0, Math.min(HOURS.length - 2, HOURS.findLastIndex((h) => h[0] <= height))), a = HOURS[i], b = HOURS[i + 1], t = Math.max(0, Math.min(1, (height - a[0]) / (b[0] - a[0])));
  const [top, mid, low, glow, lit, dark] = [1, 2, 3, 4, 5, 6].map((k) => between(a[k], b[k], t)), k = Math.max(0, cloud - 0.45) / 0.55;
  const dull = (c, l) => [c[0] * (1 - k * 0.5) + c[0] * l * k * 0.5 + 0.02 * k, c[1] * (1 - 0.72 * k), c[2]];
  return { top: dull(top, GREY.top + 0.3), mid: dull(mid, GREY.mid + 0.2), low: dull(low, GREY.low), glow: [glow[0] * (1 - 0.75 * k), glow[1], glow[2]], lit: [lit[0] * (1 - 0.1 * k), lit[1] * (1 - 0.6 * k), lit[2]], dark: [dark[0] * (1 - 0.12 * k), dark[1], dark[2]] };
}
/** Is dark or light writing easier to read on this sky, in its upper half? */
export function writing(t, cloud) {
  const l = [t.top, t.mid, t.mid].map((c) => luminance(oklch(...c))), sky = (l[0] + l[1] + l[2]) / 3, mist = (luminance(oklch(...t.lit)) + luminance(oklch(...t.dark))) / 2, y = sky * (1 - cloud * 0.8) + mist * cloud * 0.8;
  return 1.05 / (y + 0.05) > (y + 0.05) / 0.062 ? 'light' : 'dark';
}

export function createSky(canvas, { still = false } = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const build = (type, source) => { const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const program = gl.createProgram();
  gl.attachShader(program, build(gl.VERTEX_SHADER, VERT)); gl.attachShader(program, build(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, 'p'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const where = (n) => gl.getUniformLocation(program, n), uTime = where('uTime');
  let scale = 1, frame = 0, last = 0, clock = 20, ready = [false, false];

  /** `room`: the part of the sky beside the writing, where the sun and the moon may stand. */
  function set(slot, { sun, moon, room, cloud, rain, snow, fog, wind, storm, seed }) {
    const { height } = sun;
    const t = tones(height, cloud), one = (n, ...v) => gl[`uniform${v.length}f`](where(`${n}[${slot}]`), ...v);
    for (const [n, c] of [['uTop', t.top], ['uMid', t.mid], ['uLow', t.low], ['uGlow', t.glow], ['uLit', t.lit], ['uDark', t.dark]]) one(n, ...srgb(c).map((v) => (n === 'uGlow' ? v * Math.max(0, Math.min(1, (height + 14) / 12)) : v)));
    // East on the left, west on the right, and straight up in the middle.
    const x = (o) => room.from + (room.to - room.from) * (0.5 + 0.5 * Math.cos(o.height * RAD) * Math.sin(o.side * RAD)), y = (o) => 0.03 + (o.height / 90) * (room.top - 0.03);
    one('uSun', x(sun), y(sun), height > -2 ? 1 : 0, Math.max(0, Math.min(1, (height + 8) / 14)));
    one('uMoon', x(moon), y(moon), moon.waxing ? moon.full : -moon.full, moon.height > -2 ? Math.max(0.25, Math.min(1, (6 - height) / 14)) : 0);
    one('uAir', cloud, rain, snow, fog);
    one('uMove', wind, storm ? 1 : 0, Math.max(0, Math.min(1, (-height - 5) / 9)), seed);
    ready[slot] = true;
  }
  function layout(rects, dpr) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    scale = Math.min(1, dpr) * Math.min(1, Math.sqrt(900_000 / Math.max(1, w * h))) * (dpr > 1 ? 1.15 : 1); // soft things need few pixels
    canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
    rects.forEach((r, i) => gl.uniform4f(where(`uRect[${i}]`), r.x * scale, (h - r.y - r.h) * scale, r.w * scale, r.h * scale));
  }
  function draw() { gl.uniform1f(uTime, clock); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  const loop = (now) => { frame = requestAnimationFrame(loop); if (now - last < 32) return; clock += Math.min(0.1, (now - last) / 1000); last = now; draw(); };
  return {
    set, layout, draw,
    get ready() { return ready[0] && ready[1]; },
    start() { if (still) draw(); else if (!frame) { last = performance.now(); frame = requestAnimationFrame(loop); } },
    stop() { cancelAnimationFrame(frame); frame = 0; }
  };
}
