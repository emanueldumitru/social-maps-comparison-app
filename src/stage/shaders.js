// GLSL for the relief model. Everything on the stage goes through surface(), which
// bends one world between a globe, Mercator and Equal Earth; projection.js holds
// the same maths for the CPU.

export const COMMON = /* glsl */ `
#define PI 3.141592653589793
uniform vec2 uCentre;
uniform float uFlat, uEqual;
uniform vec3 uOrigin;
uniform mat3 uTurn;
uniform float uSink;

float mercatorY(float p) { p = clamp(p, -1.3962634, 1.4660766); return log(tan(PI * .25 + p * .5)); }

vec2 equalEarth(float p) {
  float t = asin(.8660254 * sin(p)), t2 = t * t, t6 = t2 * t2 * t2;
  return vec2(1.1547005 * cos(t) / (1.340264 - .243318 * t2 + t6 * (.006251 + .034164 * t2)),
              t * (1.340264 - .081106 * t2 + t6 * (.000893 + .003796 * t2)));
}

vec3 surface(vec2 ll) {
  float l = ll.x - uCentre.x, p = ll.y, k = 1. - uFlat;
  float cp = cos(p), sp = sin(p);
  vec2 ee = equalEarth(p);
  float w = mix(cp, mix(1., ee.x, uEqual), uFlat);
  float y = mix(sp, mix(mercatorY(p), ee.y, uEqual), uFlat);
  bool thin = k < 1e-3;
  float x = thin ? w * l : w * sin(l * k) / k;
  float z = (thin ? 0. : w * (cos(l * k) - 1.) / k) + cp * k;
  float a = uCentre.y * k, c = cos(a), s = sin(a);
  return vec3(x, y * c - z * s, y * s + z * c) - uOrigin;
}

vec3 onGlobe(vec3 g) { return uTurn * g; }
`;

export const TERRAIN = /* glsl */ `
// Bilinear B-spline: sheets keep soft, cut-out edges however close the camera comes.
float smoothTap(sampler2D map, vec2 uv, vec2 size) {
  vec2 p = uv * size - .5, f = fract(p), i = p - f;
  vec2 w0 = (1. - f) * (1. - f) * (1. - f) / 6., w1 = (4. - 6. * f * f + 3. * f * f * f) / 6.;
  vec2 w3 = f * f * f / 6., w2 = 1. - w0 - w1 - w3;
  vec2 s0 = w0 + w1, s1 = w2 + w3;
  vec2 a = (i - .5 + w1 / s0) / size, b = (i + 1.5 + w3 / s1) / size;
  return mix(mix(textureLod(map, b, 0.).r, textureLod(map, vec2(a.x, b.y), 0.).r, s0.x),
             mix(textureLod(map, vec2(b.x, a.y), 0.).r, textureLod(map, a, 0.).r, s0.x), s0.y);
}

// Height as a position in the list of layers. dx/dy: how the coordinates run across the screen.
float layerAt(sampler2D map, vec2 uv, vec2 dx, vec2 dy) {
  vec2 size = vec2(textureSize(map, 0));
  float lod = .5 * log2(max(dot(dx * size, dx * size), dot(dy * size, dy * size)) + 1e-9);
  return 14. * (lod > .1 ? textureGrad(map, uv, dx, dy).r : smoothTap(map, uv, size));
}

// A sheet edge, as wide as one pixel.
float stair(float l, float w) { float b = floor(l); return b + smoothstep(1. - clamp(w, .03, 1.), 1., l - b); }

vec3 ramp(vec3 colours[15], float l) { float i = clamp(floor(l), 0., 13.); return mix(colours[int(i)], colours[int(i) + 1], clamp(l - i, 0., 1.)); }

vec2 geoUv(vec3 g) { g = normalize(g); return vec2(atan(g.x, g.z) / (2. * PI) + .5, asin(clamp(g.y, -1., 1.)) / PI + .5); }
vec2 seam(vec2 d) { d.x -= floor(d.x + .5); return d; }

/**
 * The stack of sheets. x: the sheet (with its soft edge), y: how much shadow the
 * sheets above throw here, z: how much this edge catches the light.
 * "sheet" is the light's direction on the screen, in pixels.
 */
vec3 stack(sampler2D map, vec2 uv, vec2 dx, vec2 dy, vec2 light, float up) {
  float l = layerAt(map, uv, dx, dy);
  vec2 g = vec2(dFdx(l), dFdy(l));
  float w = length(g) * 1.3;
  float here = stair(l, w);
  vec2 d = dx * light.x + dy * light.y;
  float a = stair(layerAt(map, uv + d * .45, dx, dy), w), b = stair(layerAt(map, uv + d, dx, dy), w);
  float shade = clamp((a - here) * up, 0., 1.) * .5 + clamp((b - here) * up, 0., 1.) * .5;
  float edge = clamp((here - a) * up, 0., 1.);
  // Where sheets are thinner than a pixel, let them melt into a slope.
  float fade = 1. - smoothstep(.55, 1.6, w);
  return vec3(here, shade * mix(.55, 1., fade), edge * fade);
}
`;

export const LIGHT = /* glsl */ `
uniform vec3 uLight;
uniform sampler2D uShadowMap;
uniform mat4 uShadowView;
uniform float uShadowOn, uShadowTexel, uSoft, uNudge;
uniform vec3 uSky, uGround, uShade;
uniform float uGain, uVeil;
uniform sampler2D uSkin;
uniform float uSkinOn;

/** Yesterday's Earth from orbit. Where the satellite saw nothing (polar night) the relief stays. */
vec4 skin(vec2 uv, vec2 dx, vec2 dy) {
  vec3 k = textureGrad(uSkin, uv, dx, dy).rgb, wide = textureLod(uSkin, uv, 4.).rgb;
  float seen = smoothstep(.02, .1, max(wide.r, max(wide.g, wide.b)));
  return vec4(pow(k, vec3(1.9)) * 1.15, seen * uSkinOn);
}

vec3 toScreen(vec3 c) { c = max(c, 0.); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

/** 1 in the light, 0 in the shadow of something else. The farther the caster, the softer. */
float lit(vec3 p, vec3 n) {
  if (uShadowOn < .5) return 1.;
  vec4 q = uShadowView * vec4(p + n * uNudge, 1.);
  vec3 s = q.xyz * .5 + .5;
  if (s.x < 0. || s.y < 0. || s.x > 1. || s.y > 1. || s.z > 1.) return 1.;
  float turn = hash(gl_FragCoord.xy) * 6.2831853, c = cos(turn), r = sin(turn);
  mat2 m = mat2(c, r, -r, c);
  // How far above is the caster?
  float gap = 0., hits = 0.;
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 2.399963, d = sqrt((float(i) + .5) / 6.) * 9. * uShadowTexel;
    float z = texture(uShadowMap, s.xy + m * (vec2(cos(a), sin(a)) * d)).r;
    if (z < s.z - .0004) { gap += s.z - z; hits += 1.; }
  }
  if (hits < .5) return 1.;
  float wide = clamp(gap / hits * uSoft, 1.1, 18.) * uShadowTexel;
  float sum = 0.;
  for (int i = 0; i < 14; i++) {
    float a = float(i) * 2.399963, d = sqrt((float(i) + .5) / 14.) * wide;
    sum += step(s.z - .0004, texture(uShadowMap, s.xy + m * (vec2(cos(a), sin(a)) * d)).r);
  }
  return sum / 14.;
}

/** A matt, painted sheet under a soft window light. */
vec3 paint(vec3 albedo, vec3 n, vec3 p, float shade) {
  float key = max((dot(n, uLight) + .28) / 1.28, 0.); // wrapped: no side falls into the dark
  float sun = lit(p, n);
  float up = n.y * .5 + .5;
  vec3 ambient = mix(uGround, uSky, up);
  vec3 light = ambient + vec3(1.06, 1., .93) * key * sun * uGain * (1. - .62 * shade);
  vec3 c = albedo * light;
  c = mix(c, c * uShade, (1. - sun) * .35 + shade * .3);
  // The faint gleam of varnish.
  vec3 h = normalize(uLight + vec3(0., 0., 1.));
  c += .05 * pow(max(dot(n, h), 0.), 40.) * sun;
  return c;
}
`;

// ------------------------------------------------------------------ the world

export const WORLD_VERT = /* glsl */ `
${COMMON}
in vec2 position2;   // lon, lat in units of 1/150°
in vec2 side;        // outward direction, east and north
in float kind;       // 0 foot of the wall, 1 rim, 2 top; +4 remote part
in float country;
uniform sampler2D uState;  // per country: height, paint, heat, hover
uniform float uThick, uBevel, uFlare;
out vec3 vGeo, vPos, vNormal;
out float vRim;
flat out vec4 vState;
flat out float vCountry;
void main() {
  vec2 ll = position2 * (PI / 27000.);
  float far = step(3.5, kind), k = kind - far * 4.;
  vec4 st = texelFetch(uState, ivec2(int(country + .5), int(far)), 0);
  float cp = cos(ll.y);
  vGeo = vec3(cp * sin(ll.x), sin(ll.y), cp * cos(ll.x));
  vec3 p, n, e, t;
  if (uFlat <= 0.) {
    p = onGlobe(vGeo); n = p; p -= uOrigin;
    e = onGlobe(vec3(cos(ll.x), 0., -sin(ll.x)));
    t = cross(n, e);
  } else {
    float s = .002;
    p = surface(ll);
    e = normalize(surface(ll + vec2(s, 0.)) - p); t = normalize(surface(ll + vec2(0., s)) - p);
    n = normalize(cross(e, t));
  }
  float top = uThick * st.x;
  float h = k < .5 ? 0. : k < 1.5 ? max(top - uBevel * min(1., st.x), top * .35) : top;
  vec3 out3 = e * side.x + t * side.y;
  // The foot of the wall leans out, so that neighbours meet in a groove and no
  // water shows between them.
  vPos = p + n * h + out3 * (k < .5 ? uFlare : 0.);
  vNormal = normalize(k < .5 ? out3 + n * .35 : k < 1.5 ? out3 * .8 + n : n);
  vRim = k < .5 ? -1. : k < 1.5 ? 0. : 1.;
  vState = st; vCountry = country;
  vPos.z -= uSink;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
  if (st.x < -.2) gl_Position = vec4(2., 2., 2., 1.); // switched off
}
`;

export const WORLD_FRAG = /* glsl */ `
${COMMON}
${TERRAIN}
${LIGHT}
in vec3 vGeo, vPos, vNormal;
in float vRim;
flat in vec4 vState;
flat in float vCountry;
uniform sampler2D uLand;
uniform vec3 uLandRamp[15];
uniform vec3 uHeat[9];
uniform vec3 uSocket[3];
uniform vec3 uPair[2];
uniform vec2 uLightPx;
uniform float uHeatOn, uGlobal;
uniform sampler2D uCity;
uniform float uCityOn;
uniform vec3 uCityColour;
out vec4 frag;
void main() {
  vec2 uv = geoUv(vGeo), dx = seam(dFdx(uv)), dy = seam(dFdy(uv));
  vec3 s = stack(uLand, uv, dx, dy, uLightPx, 1.);
  vec3 c = ramp(uLandRamp, s.x);
  float shade = s.y;
  c *= 1. + s.z * .16;
  if (uSkinOn > 0.) { vec4 k = skin(uv, dx, dy); c = mix(c, k.rgb, k.a); shade *= 1. - k.a * .8; }
  if (uHeatOn > 0.) {
    float v = clamp(vState.z, 0., 1.) * 8.; int i = int(min(floor(v), 7.));
    vec3 h = vState.z < -.5 ? uSocket[0] : mix(uHeat[i], uHeat[i + 1], v - float(i));
    if (vState.y > .5 && vState.y < 2.5) h = vState.y > 1.5 ? uPair[1] : uPair[0];
    c = mix(c, h * (.93 + .1 * s.x / 14.), uHeatOn);
    shade *= 1. - .55 * uHeatOn;
  }
  float wall = clamp(-vRim, 0., 1.);
  c *= mix(1., .72, wall);
  if (vState.y > .5 && uHeatOn < .5) {
    // An empty socket: the piece has been lifted out.
    vec3 k = vState.y > 1.5 ? uSocket[2] : uSocket[1];
    float in_ = smoothstep(0., .8, clamp(vRim, 0., 1.));
    c = mix(k * .62, k, in_);
    shade = 0.;
  }
  c = mix(c, c * 1.12 + .05, vState.w);
  vec3 seen = paint(c, normalize(vNormal), vPos, shade);
  if (uCityOn > 0. && vState.y < .5) { float t = textureGrad(uCity, uv, dx, dy).r; seen += uCityColour * (t * t * 1.5 + t * .12) * uCityOn * (1. - uHeatOn) * clamp(vRim + .4, 0., 1.); }
  frag = vec4(toScreen(seen), 1.) * (1. - uVeil);
}
`;

// -------------------------------------------------------------------- the sea

export const SEA_VERT = /* glsl */ `
${COMMON}
in vec2 position2;
out vec3 vGeo, vPos, vNormal;
out vec2 vMap;
void main() {
  vec2 ll = position2;
  float cp = cos(ll.y);
  vGeo = vec3(cp * sin(ll.x), sin(ll.y), cp * cos(ll.x));
  if (uFlat <= 0.) { vNormal = onGlobe(vGeo); vPos = vNormal - uOrigin; }
  else {
    float s = .003; vec2 q = vec2(ll.x, clamp(ll.y, -1.5678, 1.5678));
    vPos = surface(q);
    float dir = q.y > 0. ? -1. : 1.;
    vec3 n = cross(surface(q + vec2(s, 0.)) - vPos, surface(q + vec2(0., s * dir)) - vPos) * dir;
    vNormal = length(n) > 1e-9 ? normalize(n) : vec3(0., 0., 1.);
  }
  vPos.z -= uSink;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}
`;

export const SEA_FRAG = /* glsl */ `
${COMMON}
${TERRAIN}
${LIGHT}
in vec3 vGeo, vPos, vNormal;
uniform sampler2D uSea;
uniform vec3 uSeaRamp[15];
uniform vec2 uLightPx;
uniform float uLines;
uniform vec3 uLine;
out vec4 frag;
float line(float v, float every) { float q = abs(fract(v / every - .5) - .5) * every, w = fwidth(v); return w > every * .3 ? 0. : 1. - smoothstep(0., 1.2, q / w); }
void main() {
  vec2 uv = geoUv(vGeo), dx = seam(dFdx(uv)), dy = seam(dFdy(uv));
  vec3 s = stack(uSea, uv, dx, dy, uLightPx, -1.);
  vec3 c = ramp(uSeaRamp, s.x) * (1. + s.z * .1);
  if (uLines > 0.) {
    vec2 deg = vec2(uv.x * 360., uv.y * 180.);
    vec2 w = vec2(length(vec2(dx.x, dy.x)) * 360., length(vec2(dx.y, dy.y)) * 180.);
    vec2 q = abs(fract(deg / 15. - .5) - .5) * 15.;
    float g = max(1. - smoothstep(0., 1.1, q.x / max(w.x, 1e-5)), 1. - smoothstep(0., 1.1, q.y / max(w.y, 1e-5)));
    c = mix(c, uLine, g * uLines);
  }
  vec3 n = normalize(vNormal);
  if (uSkinOn > 0.) { vec4 k = skin(uv, dx, dy); c = mix(c, k.rgb, k.a); s.y *= 1. - k.a; }
  frag = vec4(toScreen(paint(c, n, vPos, s.y * .8)), 1.) * (1. - uVeil);
}
`;

// ----------------------------------------------------------------- the pieces

export const PIECE_VERT = /* glsl */ `
${COMMON}
in vec2 position2;  // km / Earth radius, in the piece's own plane
in vec2 side;
in float kind;
#ifdef COPIES
in vec4 copy;       // x, y, turn, lift
in float show;
#endif
uniform mat3 uPlace;      // the piece's frame → the globe
uniform float uLon;       // longitude it lies at, to unwrap around
uniform float uTable;     // 0 on the world … 1 on the table
uniform vec4 uSpot;       // on the table: x, y, turn, scale
uniform float uLift, uThick, uBevel, uSpread, uHideFar;
out vec2 vXY;
out vec3 vPos, vNormal, vHome;
out float vRim;

vec3 unit(vec2 q) { float r = dot(q, q); return vec3(q * sqrt(max(1. - r * .25, 0.)), 1. - r * .5); }
vec3 world(vec2 q) {
  vec3 g = uPlace * unit(q);
  if (uFlat <= 0.) return onGlobe(g) - uOrigin;
  float lon = atan(g.x, g.z); lon -= uLon; lon = uLon + lon - 2. * PI * floor(lon / (2. * PI) + .5);
  return surface(vec2(lon, asin(clamp(g.y, -1., 1.))));
}
void main() {
  float far = step(3.5, kind), k = kind - far * 4.;
  vec2 q = position2;
  float lift = uLift;
#ifdef COPIES
  float ca = cos(copy.z), sa = sin(copy.z);
  mat2 turn = mat2(ca, sa, -sa, ca);
  vec2 qs = q * show;
  vec3 p = vec3(turn * qs + copy.xy, 0.);
  vec3 n = vec3(0., 0., 1.), e = vec3(turn[0], 0.), t = vec3(turn[1], 0.);
  lift += copy.w;
#else
  float s = max(uSpread * .02, 1e-5);
  vec3 p, n, e, t;
  if (uTable < 1.) {
    p = world(q); e = normalize(world(q + vec2(s, 0.)) - p); t = normalize(world(q + vec2(0., s)) - p); n = normalize(cross(e, t));
  }
  if (uTable > 0.) {
    float c = cos(uSpot.z), a = sin(uSpot.z); mat2 turn = mat2(c, a, -a, c);
    vec3 p2 = vec3(turn * q * uSpot.w + uSpot.xy, 0.);
    if (uTable >= 1.) { p = p2; n = vec3(0., 0., 1.); e = vec3(turn[0], 0.); t = vec3(turn[1], 0.); }
    else { p = mix(p, p2, uTable); n = normalize(mix(n, vec3(0., 0., 1.), uTable)); e = normalize(mix(e, vec3(turn[0], 0.), uTable)); t = normalize(mix(t, vec3(turn[1], 0.), uTable)); }
  }
#endif
  float h = lift + (k < .5 ? 0. : k < 1.5 ? uThick - uBevel : uThick);
  vec3 out3 = e * side.x + t * side.y;
  vNormal = normalize(k < .5 ? out3 : k < 1.5 ? out3 * .8 + n : n);
  vPos = p + n * h;
  vRim = k < .5 ? -1. : k < 1.5 ? 0. : 1.;
  vXY = q; vHome = unit(q);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
  if (far * uHideFar > .5) gl_Position = vec4(2., 2., 2., 1.);
}
`;

export const PIECE_FRAG = /* glsl */ `
${COMMON}
${TERRAIN}
${LIGHT}
in vec2 vXY;
in vec3 vPos, vNormal, vHome;
in float vRim;
uniform sampler2D uHeights, uWide, uFlag;
uniform mat3 uHomePlace;   // the piece's frame → where it comes from
uniform float uHalf;       // half width of its height map
uniform float uRelief, uFlagOn, uGlow, uAlpha, uUp;
uniform vec3 uRampOwn[15];
uniform vec3 uEdge;
uniform vec2 uLightPx;
uniform vec4 uFlagBox;
out vec4 frag;
void main() {
  vec2 uv = vXY / (2. * uHalf) + .5, dx = dFdx(uv), dy = dFdy(uv);
  vec3 s;
  if (max(abs(uv.x - .5), abs(uv.y - .5)) < .499) s = stack(uHeights, uv, dx, dy, uLightPx, uUp);
  else { // parts beyond the height map (Alaska, French Guiana) use the world's
    vec2 g = geoUv(uHomePlace * vHome); s = stack(uWide, g, seam(dFdx(g)), seam(dFdy(g)), uLightPx, uUp);
  }
  s.x *= uRelief; s.yz *= uRelief;
  vec3 c = ramp(uRampOwn, s.x) * (1. + s.z * .14);
  if (uFlagOn > 0.) {
    vec2 f = (vXY - uFlagBox.xy) / uFlagBox.zw + .5;
    vec3 flag = texture(uFlag, clamp(f, .002, .998)).rgb;
    flag = pow(flag, vec3(2.2));
    c = mix(c, flag * (.86 + .02 * s.x), uFlagOn);
  }
  float rim = clamp(1. - abs(vRim), 0., 1.);
  c = mix(c, uEdge, max(smoothstep(.45, 1., rim), step(vRim, -.001)) * .85);
  c *= mix(1., .7, clamp(-vRim, 0., 1.));
  vec3 n = normalize(vNormal);
  frag = vec4(toScreen(paint(c, n, vPos, s.y) + uGlow * c), 1.) * uAlpha;
}
`;

/** Depth only, seen from the light. */
export const DEPTH_FRAG = /* glsl */ `
out vec4 frag;
void main() { frag = vec4(1.); }
`;

/** The table top: invisible but for the shadows that fall on it. */
export const GROUND_VERT = /* glsl */ `
in vec2 position2;
out vec3 vPos;
void main() { vPos = vec3(position2, 0.); gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.); }
`;
export const GROUND_FRAG = /* glsl */ `
${LIGHT}
in vec3 vPos;
uniform vec3 uShadowInk;
uniform float uShadowAlpha;
out vec4 frag;
void main() { float a = (1. - lit(vPos, vec3(0., 0., 1.))) * uShadowAlpha; if (a < .004) discard; frag = vec4(toScreen(uShadowInk) * a, a); }
`;
