// The stage: one world made of cut-out countries, and the two pieces being compared.
// It draws only when something changes, so an idle page costs no battery.
import {
  BufferAttribute, BufferGeometry, Color, CustomBlending, DataTexture, DepthFormat, DepthTexture, FloatType, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry,
  LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, NearestFilter, NoColorSpace, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PerspectiveCamera, RGBAFormat, RepeatWrapping,
  Scene, ShaderMaterial, Texture, UnsignedIntType, Vector2, Vector3, Vector4, Matrix3, WebGLRenderTarget, WebGLRenderer
} from 'three';
import { file } from '../assets.js';
import { unpack } from '../unpack.js';
import * as glsl from './shaders.js';
import { EARTH_KM, RAD, clamp, origin, placement, surface, normal, unproject, unitVector, lonLat, pieceUnit, applyColumns, wrapPi } from './projection.js';

const FOV = 22;
export const THICK = 0.0085; // of the Earth's radius: how thick a country is cut
const BEVEL = 0.0026;
const FLARE = 0.0014; // 9 km

const u = (value) => ({ value });

export class Stage {
  constructor(canvas, { lite = false } = {}) {
    this.canvas = canvas;
    this.lite = lite;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.debug.checkShaderErrors = Boolean(import.meta.env?.DEV); // the shaders' logs are for development: Firefox fills the console with harmless notes
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.autoClear = false;
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(FOV, 1, 0.01, 20);

    /** What the camera sees. Tween these; every change goes through invalidate(). */
    this.view = { lon: 12 * RAD, lat: 24 * RAD, height: 2.5, pitch: 0, flat: 0, equal: 0, sink: 0, veil: 0, x: 0, y: 0 };
    this.light = new Vector3(-0.5, 0.62, 0.72).normalize();

    this.shared = {
      uCentre: u(new Vector2()), uFlat: u(0), uEqual: u(0), uOrigin: u(new Vector3()), uTurn: u(new Matrix3()), uSink: u(0), uVeil: u(0), uSkin: u(blankTexture()), uSkinOn: u(0),
      uLight: u(this.light), uShadowMap: u(null), uShadowView: u(new Matrix4()), uShadowOn: u(1), uShadowTexel: u(1 / 2048), uSoft: u(1), uNudge: u(0.001),
      uSky: u(new Color()), uGround: u(new Color()), uShade: u(new Color()), uGain: u(1), uLightPx: u(new Vector2(-3, 3))
    };
    this.state = new DataTexture(new Float32Array(256 * 2 * 4), 256, 2, RGBAFormat, FloatType);
    this.state.minFilter = this.state.magFilter = NearestFilter;
    for (let i = 0; i < 512; i++) this.state.image.data.set([1, 0, -1, 0], i * 4);
    this.state.needsUpdate = true;

    const size = lite ? 1536 : 2048;
    this.shadow = new WebGLRenderTarget(size, size, { depthBuffer: true });
    this.shadow.depthTexture = new DepthTexture(size, size, UnsignedIntType);
    this.shadow.depthTexture.format = DepthFormat;
    this.shadow.depthTexture.minFilter = this.shadow.depthTexture.magFilter = NearestFilter;
    this.shared.uShadowTexel.value = 1 / size;
    this.sun = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.casters = [];
    this.pieces = [];
    this.dirty = true;
    this.onFrame = new Set();
  }

  // ------------------------------------------------------------------ loading

  async load() {
    const [world, land, sea] = await Promise.all([
      file('geo/world.bin').then(unpack),
      this.texture(file(`geo/land-${this.lite ? '2k' : '4k'}.webp`), true),
      this.texture(file('geo/sea-2k.webp'), true)
    ]);
    this.land = land;
    this.codes = world.header.codes;
    this.indexOf = Object.fromEntries(this.codes.map((c, i) => [c, i]));
    this.world = world;
    this.buildSea(sea);
    this.buildWorld(world, land);
    this.buildGround();
    this.setIce();
    this.invalidate();
  }

  /** A picture for the graphics card. `from` is a Response, or the promise of one. */
  async texture(from, wrap = false, mips = true) {
    const res = await from;
    if (!res.ok) throw new Error(`${res.url}: ${res.status}`);
    const image = await createImageBitmap(await res.blob(), { imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const t = new Texture(image);
    t.flipY = false;
    t.colorSpace = NoColorSpace;
    t.wrapS = wrap ? RepeatWrapping : t.wrapS;
    t.minFilter = mips ? LinearMipmapLinearFilter : LinearFilter;
    t.magFilter = LinearFilter;
    t.generateMipmaps = mips;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }

  material(vertexShader, fragmentShader, uniforms, extra = {}) {
    return new ShaderMaterial({ glslVersion: GLSL3, vertexShader, fragmentShader, uniforms: { ...this.shared, ...uniforms }, ...extra });
  }

  /** Registers a mesh that throws shadows: same vertices, drawn once more from the light. */
  cast(mesh, defines) {
    mesh.frustumCulled = false;
    mesh.userData.paint = mesh.material;
    mesh.userData.depth = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: mesh.material.vertexShader, fragmentShader: glsl.DEPTH_FRAG, uniforms: mesh.material.uniforms, ...(defines ? { defines } : {}), colorWrite: false });
    this.casters.push(mesh);
    this.scene.add(mesh);
    return mesh;
  }

  buildSea(texture) {
    // The board under the world: 170°W to 190°E, which cuts through no country.
    const cols = 180, rows = 96, pos = new Float32Array((cols + 1) * (rows + 1) * 2), idx = [];
    for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) pos.set([(-170 + (360 * x) / cols) * RAD, (-90 + (180 * y) / rows) * RAD], (y * (cols + 1) + x) * 2);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const a = y * (cols + 1) + x, b = a + cols + 1; idx.push(a, a + 1, b + 1, a, b + 1, b); }
    const g = new BufferGeometry();
    g.setAttribute('position2', new BufferAttribute(pos, 2));
    g.setIndex(new BufferAttribute(new Uint32Array(idx), 1));
    this.seaUniforms = { uSea: u(texture), uSeaRamp: u(blankRamp()), uLines: u(0.5), uLine: u(new Color()) };
    this.sea = new Mesh(g, this.material(glsl.SEA_VERT, glsl.SEA_FRAG, this.seaUniforms));
    this.sea.frustumCulled = false;
    this.sea.renderOrder = 0;
    this.scene.add(this.sea);
  }

  buildWorld(w, land) {
    const g = new BufferGeometry();
    g.setAttribute('position2', new BufferAttribute(Float32Array.from(w.ll), 2));
    g.setAttribute('side', new BufferAttribute(w.n, 2, true));
    g.setAttribute('kind', new BufferAttribute(w.kind, 1));
    g.setAttribute('country', new BufferAttribute(w.country, 1));
    g.setIndex(new BufferAttribute(w.tri, 1));
    this.worldUniforms = { uState: u(this.state), uThick: u(THICK), uBevel: u(BEVEL), uFlare: u(FLARE), uCity: u(blankTexture()), uCityOn: u(0), uCityColour: u(new Vector3(1, 0.72, 0.36)), uLand: u(land), uLandRamp: u(blankRamp()), uHeat: u(Array.from({ length: 9 }, () => new Vector3())), uSocket: u([new Vector3(), new Vector3(), new Vector3()]), uPair: u([new Vector3(), new Vector3()]), uHeatOn: u(0), uGlobal: u(1) };
    this.earth = this.cast(new Mesh(g, this.material(glsl.WORLD_VERT, glsl.WORLD_FRAG, this.worldUniforms)));
    this.earth.renderOrder = 1;
  }

  buildGround() {
    const g = new BufferGeometry();
    g.setAttribute('position2', new BufferAttribute(new Float32Array([-6, -6, 6, -6, 6, 6, -6, 6]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.groundUniforms = { uShadowInk: u(new Color()), uShadowAlpha: u(0) };
    this.ground = new Mesh(g, this.material(glsl.GROUND_VERT, glsl.GROUND_FRAG, this.groundUniforms, { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }));
    this.ground.frustumCulled = false;
    this.ground.visible = false;
    this.ground.renderOrder = 0;
    this.scene.add(this.ground);
  }

  // ------------------------------------------------------------------- pieces

  /** Loads a place as a movable piece. `slot` 0 or 1. */
  async loadPiece(code, meta) {
    const [data, heights] = await Promise.all([
      file(`geo/p/${code}.bin`).then(unpack),
      this.texture(file(`geo/h/${code}.webp`))
    ]);
    return { code, meta, data, heights };
  }

  makePiece({ code, meta, data, heights }) {
    const unit = data.header.unit / EARTH_KM;
    const xy = new Float32Array(data.xy.length);
    for (let i = 0; i < xy.length; i++) xy[i] = data.xy[i] * unit;
    const g = new BufferGeometry();
    g.setAttribute('position2', new BufferAttribute(xy, 2));
    g.setAttribute('side', new BufferAttribute(data.n, 2, true));
    g.setAttribute('kind', new BufferAttribute(data.kind, 1));
    g.setIndex(new BufferAttribute(data.tri, 1));
    const home = [meta.centre[0] * RAD, meta.centre[1] * RAD];
    const size = Math.max(meta.box[2] - meta.box[0], meta.box[3] - meta.box[1]) / EARTH_KM;
    const spread = clamp(size, 0.0005, 1);
    const uniforms = {
      uPlace: u(new Matrix3()), uHomePlace: u(new Matrix3().fromArray(placement(...home))), uLon: u(home[0]), uTable: u(0), uSpot: u(new Vector4(0, 0, 0, 1)),
      uLift: u(0), uThick: u(THICK), uBevel: u(BEVEL), uSpread: u(spread), uHideFar: u(0),
      uHeights: u(heights), uWide: u(this.land), uFlag: u(null), uHalf: u((meta.relief?.half ?? 1) / EARTH_KM), uRelief: u(1), uFlagOn: u(0), uGlow: u(0), uAlpha: u(1), uUp: u(meta.kind === 'ocean' ? -1 : 1),
      uRampOwn: u(blankRamp()), uEdge: u(new Vector3()), uFlagBox: u(new Vector4(((meta.box[0] + meta.box[2]) / 2) / EARTH_KM, ((meta.box[1] + meta.box[3]) / 2) / EARTH_KM, 1, 1))
    };
    const mesh = this.cast(new Mesh(g, this.material(glsl.PIECE_VERT, glsl.PIECE_FRAG, uniforms)));
    mesh.renderOrder = 2;
    /** Tween these. lon/lat: where on the world; x/y/turn: where on the table; lift in Earth radii. */
    const at = { lon: home[0], lat: home[1], turn: 0, lift: 0, thick: 1, table: 0, x: 0, y: 0, spin: 0, scale: 1, relief: 1, flag: 0, glow: 0 };
    return { code, meta, mesh, uniforms, at, home, size, xy, tri: data.tri, kind: data.kind, bevelKm: data.header.bevel };
  }

  setPiece(slot, piece) {
    const old = this.pieces[slot];
    if (old) this.dropPiece(old);
    this.pieces[slot] = piece;
    this.invalidate();
  }

  dropPiece(piece) {
    this.scene.remove(piece.mesh);
    this.casters = this.casters.filter((m) => m !== piece.mesh);
    piece.mesh.geometry.dispose();
    piece.mesh.userData.paint.dispose();
    piece.mesh.userData.depth.dispose();
    piece.uniforms.uHeights.value?.dispose();
    this.pieces = this.pieces.map((p) => (p === piece ? null : p));
  }

  /**
   * Many copies of one piece in a single draw call. `spots`: x, y (Earth radii) and angle.
   * Far away they use the light outline from the world mesh, or a thousand copies would be a
   * hundred million triangles.
   */
  makeCopies(piece, spots) {
    const g = new InstancedBufferGeometry(), n = spots.length;
    const heavy = (piece.tri.length / 3) * n > 1.6e6, light = heavy ? this.lightShape(piece) : null;
    if (light) {
      g.setAttribute('position2', new BufferAttribute(light.xy, 2)); g.setAttribute('side', new BufferAttribute(light.n, 2)); g.setAttribute('kind', new BufferAttribute(light.kind, 1)); g.setIndex(new BufferAttribute(light.tri, 1));
    } else for (const [name, a] of [['position2', piece.mesh.geometry.attributes.position2], ['side', piece.mesh.geometry.attributes.side], ['kind', piece.mesh.geometry.attributes.kind]]) g.setAttribute(name, a);
    if (!light) g.setIndex(piece.mesh.geometry.index);
    const copy = new InstancedBufferAttribute(new Float32Array(n * 4), 4), show = new InstancedBufferAttribute(new Float32Array(n), 1);
    spots.forEach((s, i) => copy.array.set([s.x, s.y, s.angle, 0], i * 4));
    g.setAttribute('copy', copy); g.setAttribute('show', show);
    g.instanceCount = n;
    const uniforms = { ...piece.uniforms, uLift: u(0), uHideFar: u(1), uAlpha: u(1) };
    const mesh = this.cast(new Mesh(g, this.material(glsl.PIECE_VERT, glsl.PIECE_FRAG, uniforms, { defines: { COPIES: 1 } })), { COPIES: 1 });
    mesh.renderOrder = 3;
    this.invalidate();
    return { mesh, copy, show, n };
  }

  dropCopies({ mesh }) {
    this.scene.remove(mesh);
    this.casters = this.casters.filter((m) => m !== mesh);
    // The attributes belong to the piece; only what was made here is thrown away.
    mesh.userData.paint.dispose(); mesh.userData.depth.dispose();
    this.invalidate();
  }

  /** The country's part of the world mesh, moved into the piece's own plane. */
  lightShape(piece) {
    const id = this.indexOf[piece.code]; if (id === undefined) return null;
    const { ll, n, kind, country, tri } = this.world, map = new Map(), xy = [], side = [], kinds = [], out = [];
    const m = placement(...piece.home);
    const project = (lon, lat) => { const g = unitVector(lon, lat), x = m[0] * g[0] + m[1] * g[1] + m[2] * g[2], y = m[3] * g[0] + m[4] * g[1] + m[5] * g[2], z = m[6] * g[0] + m[7] * g[1] + m[8] * g[2], k = Math.sqrt(2 / Math.max(1e-6, 1 + z)); return [x * k, y * k]; };
    for (let t = 0; t < tri.length; t++) {
      const v = tri[t]; if (country[v] !== id) continue;
      if (!map.has(v)) { map.set(v, map.size); xy.push(...project((ll[v * 2] / 150) * RAD, (ll[v * 2 + 1] / 150) * RAD)); side.push(n[v * 2] / 127, n[v * 2 + 1] / 127); kinds.push(kind[v]); }
      out.push(map.get(v));
    }
    return out.length ? { xy: Float32Array.from(xy), n: Float32Array.from(side), kind: Uint8Array.from(kinds), tri: Uint32Array.from(out) } : null;
  }

  /** Marks the hole a piece leaves: 0 none, 1 first, 2 second. */
  setSocket(code, paint, far = true) {
    const i = this.indexOf[code];
    if (i === undefined) return;
    for (const row of far ? [0, 1] : [0]) {
      const o = (row * 256 + i) * 4;
      this.state.image.data[o + 1] = paint;
      this.state.image.data[o] = paint ? 0.16 : 1;
    }
    this.state.needsUpdate = true;
    this.invalidate();
  }

  /** Antarctica has one mesh for the globe and one for the flat maps. */
  setIce() {
    const flat = this.view.flat > 0;
    if (this.iceFlat === flat || !this.indexOf) return;
    this.iceFlat = flat;
    for (const [code, on] of [['ATA', !flat], ['ATA~flat', flat]]) {
      const i = this.indexOf[code];
      const socket = this.state.image.data[(this.indexOf.ATA) * 4 + 1];
      this.state.image.data[i * 4] = on ? (socket ? 0.16 : 1) : -0.4;
      if (code !== 'ATA') this.state.image.data[i * 4 + 1] = socket;
    }
    this.state.needsUpdate = true;
  }

  // ------------------------------------------------------------------ drawing

  resize(width, height, dpr) {
    this.width = width; this.height = height;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.dpr = dpr;
    this.invalidate();
  }

  invalidate() { this.dirty = true; }

  /** Applies view and pieces to the uniforms. */
  sync() {
    const v = this.view, s = this.shared;
    v.flat = clamp(v.flat, 0, 1);
    this.setIce();
    s.uCentre.value.set(v.lon, v.lat);
    s.uFlat.value = v.flat; s.uEqual.value = v.equal;
    s.uOrigin.value.fromArray(origin(v));
    // Globe: turn by the longitude, then tilt by the latitude.
    const cl = Math.cos(v.lon), sl = Math.sin(v.lon), ca = Math.cos(v.lat), sa = Math.sin(v.lat);
    s.uTurn.value.set(cl, 0, -sl, -sl * sa, ca, -cl * sa, sl * ca, sa, cl * ca);
    s.uSink.value = v.sink; s.uVeil.value = v.veil;

    const D = v.height / (2 * Math.tan((FOV * RAD) / 2));
    this.distance = D;
    const c = this.camera;
    c.aspect = this.width / this.height;
    c.near = Math.max(D * 0.2, D - 1.2); c.far = D + 3.2 + v.sink;
    c.position.set(0, -Math.sin(v.pitch) * D, Math.cos(v.pitch) * D);
    c.up.set(0, 1, 0);
    c.lookAt(0, 0, 0);
    c.setViewOffset(this.width, this.height, -v.x, -v.y, this.width, this.height);
    c.updateMatrixWorld();

    for (const p of this.pieces) if (p) this.syncPiece(p);

    // The light sees what the camera sees, and not much more: that keeps shadows crisp.
    const hy = v.height / 2, hx = hy * c.aspect;
    const reach = Math.min(v.flat > 0 ? 3.4 : 1.12, Math.hypot(hx, hy) * 1.12);
    const depth = v.flat > 0 ? 0 : 1 - Math.sqrt(Math.max(0, 1 - Math.min(1, reach) ** 2)) * 0.6;
    const r = Math.max(reach, 0.002);
    const mid = new Vector3(0, 0, -Math.min(0.55, depth));
    this.sun.left = this.sun.bottom = -r; this.sun.right = this.sun.top = r;
    this.sun.near = 0; this.sun.far = r * 2 + 1.2;
    this.sun.position.copy(mid).addScaledVector(this.light, r + 0.6);
    this.sun.up.set(0, 1, 0);
    this.sun.lookAt(mid);
    this.sun.updateMatrixWorld(); this.sun.updateProjectionMatrix();
    s.uShadowView.value.multiplyMatrices(this.sun.projectionMatrix, this.sun.matrixWorldInverse);
    s.uSoft.value = ((this.sun.far * 0.17) / (2 * r)) / s.uShadowTexel.value;
    s.uNudge.value = Math.max(r * 0.0018, 0.00002);
  }

  syncPiece(p) {
    const { at, uniforms: q } = p;
    q.uPlace.value.fromArray(placement(at.lon, at.lat, at.turn));
    q.uLon.value = at.lon;
    q.uTable.value = at.table;
    q.uSpot.value.set(at.x, at.y, at.spin, at.scale);
    q.uLift.value = at.lift;
    // A slab as thick as the world's, but never thicker than the place is wide.
    const slab = Math.min(THICK, p.size * 0.045) * at.thick;
    q.uThick.value = slab * 1.25;
    q.uBevel.value = Math.min(BEVEL, slab * 0.45);
    q.uRelief.value = at.relief; q.uFlagOn.value = at.flag; q.uGlow.value = at.glow;
  }

  render() {
    if (!this.width) return;
    this.sync();
    const r = this.renderer;
    if (this.shared.uShadowOn.value) {
      const hidden = [];
      for (const child of this.scene.children) if (!this.casters.includes(child) && child.visible) { child.visible = false; hidden.push(child); }
      for (const m of this.casters) m.material = m.userData.depth;
      this.shared.uShadowMap.value = null;
      r.setRenderTarget(this.shadow);
      r.clear(true, true, false);
      r.render(this.scene, this.sun);
      for (const m of this.casters) m.material = m.userData.paint;
      for (const c of hidden) c.visible = true;
      r.setRenderTarget(null);
      this.shared.uShadowMap.value = this.shadow.depthTexture;
    }
    r.clear(true, true, false);
    r.render(this.scene, this.camera);
    for (const f of this.onFrame) f(this);
  }

  /** Called by the clock; draws if anything changed. */
  tick() {
    if (!this.dirty) return false;
    this.dirty = false;
    this.render();
    return true;
  }

  // ----------------------------------------------------------- screen ↔ ground

  /** View-space point → CSS pixels. */
  toScreen(p) {
    const v = new Vector3(...p).project(this.camera);
    return [((v.x + 1) / 2) * this.width, ((1 - v.y) / 2) * this.height, v.z];
  }

  /** Lon/lat (radians) at a height → { x, y, facing } in CSS pixels; facing < 0 is behind the globe. */
  where(lon, lat, h = 0) {
    const p = surface(lon, lat, this.view), n = normal(lon, lat, this.view);
    const q = p.map((v, i) => v + n[i] * h);
    q[2] -= this.view.sink;
    const [x, y] = this.toScreen(q);
    const eye = this.camera.position;
    const facing = (eye.x - q[0]) * n[0] + (eye.y - q[1]) * n[1] + (eye.z - q[2]) * n[2];
    return { x, y, facing: facing / Math.hypot(eye.x - q[0], eye.y - q[1], eye.z - q[2]) };
  }

  /** CSS pixels → a ray in view space. */
  ray(x, y) {
    const a = new Vector3((x / this.width) * 2 - 1, 1 - (y / this.height) * 2, -1).unproject(this.camera);
    const d = a.clone().sub(this.camera.position).normalize();
    return [this.camera.position.toArray(), d.toArray()];
  }

  groundAt(x, y, h = 0) { return unproject(...this.ray(x, y), this.view, h); }

  /** CSS pixels → a point on the table (Earth radii). */
  tableAt(x, y, h = 0) {
    const [o, d] = this.ray(x, y);
    const t = (h - o[2]) / d[2];
    return [o[0] + d[0] * t, o[1] + d[1] * t];
  }

  /** Is this lon/lat (or table point) on the piece? */
  hits(piece, point, onTable) {
    let qx, qy;
    if (onTable) {
      const { x, y, spin, scale } = piece.at;
      const dx = (point[0] - x) / scale, dy = (point[1] - y) / scale, c = Math.cos(spin), s = Math.sin(spin);
      qx = dx * c + dy * s; qy = -dx * s + dy * c;
    } else {
      const q = this.toPiece(piece, point);
      if (!q) return false;
      [qx, qy] = q;
    }
    const { xy, tri, kind } = piece;
    for (let i = 0; i < tri.length; i += 3) {
      const a = tri[i], b = tri[i + 1], c = tri[i + 2];
      if ((kind[a] & 3) === 0 || (kind[b] & 3) === 0 || (kind[c] & 3) === 0) continue;
      const ax = xy[a * 2] - qx, ay = xy[a * 2 + 1] - qy, bx = xy[b * 2] - qx, by = xy[b * 2 + 1] - qy, cx = xy[c * 2] - qx, cy = xy[c * 2 + 1] - qy;
      const d1 = ax * by - bx * ay, d2 = bx * cy - cx * by, d3 = cx * ay - ax * cy;
      if ((d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0)) return true;
    }
    return false;
  }

  /** Lon/lat → the piece's own plane, in Earth radii. */
  toPiece(piece, [lon, lat]) {
    const m = placement(piece.at.lon, piece.at.lat, piece.at.turn), g = unitVector(lon, lat);
    const x = m[0] * g[0] + m[1] * g[1] + m[2] * g[2], y = m[3] * g[0] + m[4] * g[1] + m[5] * g[2], z = m[6] * g[0] + m[7] * g[1] + m[8] * g[2];
    if (z < -0.98) return null;
    const k = Math.sqrt(2 / (1 + z));
    return [x * k, y * k];
  }

  /** The piece's plane (Earth radii) → lon/lat, where the piece lies now. */
  fromPiece(piece, [x, y]) {
    return lonLat(applyColumns(placement(piece.at.lon, piece.at.lat, piece.at.turn), pieceUnit(x * EARTH_KM, y * EARTH_KM)));
  }

  /** Which country lies at this lon/lat? Looks only at the triangles near it. */
  countryAt([lon, lat]) {
    if (!this.bins) this.buildBins();
    let x = (lon / RAD), y = lat / RAD;
    x = ((((x + 170) % 360) + 360) % 360) - 170;
    const { ll, tri, country } = this.world;
    const col = Math.floor((x + 170) / 4), row = Math.floor((y + 90) / 4);
    const X = x * 150, Y = y * 150;
    for (const t of this.bins[row * 90 + col] ?? []) {
      const a = tri[t], b = tri[t + 1], c = tri[t + 2];
      const ax = ll[a * 2] - X, ay = ll[a * 2 + 1] - Y, bx = ll[b * 2] - X, by = ll[b * 2 + 1] - Y, cx = ll[c * 2] - X, cy = ll[c * 2 + 1] - Y;
      const d1 = ax * by - bx * ay, d2 = bx * cy - cx * by, d3 = cx * ay - ax * cy;
      if ((d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0)) { const code = this.codes[country[a]]; return code === 'ATA~flat' ? 'ATA' : code; }
    }
    return '';
  }

  buildBins() {
    const { ll, tri, kind, country } = this.world;
    const ice = this.indexOf.ATA;
    this.bins = Array.from({ length: 90 * 45 }, () => []);
    for (let t = 0; t < tri.length; t += 3) {
      const a = tri[t], b = tri[t + 1], c = tri[t + 2];
      if (!(kind[a] & 3) || !(kind[b] & 3) || !(kind[c] & 3) || country[a] === ice) continue;
      const xs = [ll[a * 2], ll[b * 2], ll[c * 2]].map((v) => v / 150), ys = [ll[a * 2 + 1], ll[b * 2 + 1], ll[c * 2 + 1]].map((v) => v / 150);
      for (let r = Math.floor((Math.min(...ys) + 90) / 4); r <= Math.floor((Math.max(...ys) + 90) / 4); r++) {
        for (let k = Math.floor((Math.min(...xs) + 170) / 4); k <= Math.floor((Math.max(...xs) + 170) / 4); k++) this.bins[clamp(r, 0, 44) * 90 + (((k % 90) + 90) % 90)].push(t);
      }
    }
  }
}

function blankTexture() { const t = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, RGBAFormat); t.needsUpdate = true; return t; }
export const blankRamp = () => Array.from({ length: 15 }, () => new Vector3());
export { wrapPi, InstancedBufferAttribute, InstancedBufferGeometry };
