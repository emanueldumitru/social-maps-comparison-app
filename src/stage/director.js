// Moves things on the stage: which view is open, where the two pieces lie, how the
// camera follows, and what a finger or a mouse does to them.
import gsap from 'gsap';
import { EARTH_KM, RAD, clamp, wrapPi, along, distanceKm, mercatorArea } from './projection.js';
import { THICK } from './stage.js';

const HOVER = 0.016; // how high a piece hangs while it is held, in Earth radii
const GLOBE = 1.76; // how tall the whole globe looks at the distance of its nearest point
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

export class Director extends EventTarget {
  constructor(stage, { index, places, reduced = false }) {
    super();
    this.stage = stage;
    this.index = index;
    this.places = places;
    this.reduced = reduced;
    this.mode = 'globe';
    this.codes = [null, null];
    this.far = [false, false]; // are Alaska, French Guiana … on the table too?
    this.region = { x: 0, y: 0, w: 1, h: 1 };
    this.paint = null;
    this.rise = null;
    this.busy = 0;
    this.touched = false;
    this.load = 0;
    this.limits = [0.05, 3.4];
    this.flight = null;
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  get pieces() { return this.stage.pieces; }
  /** The smaller place travels, the larger one receives it. */
  get guest() { const [a, b] = this.codes; return this.places[a].area <= this.places[b].area ? 0 : 1; }
  time(s) { return this.reduced ? 0.001 : s; }

  // ------------------------------------------------------------------ framing

  /** The part of the canvas that is free of text, in CSS pixels. */
  setRegion(region) {
    this.region = region;
    if (!this.pieces[0] || this.busy) return;
    if (!this.touched) Object.assign(this.stage.view, this.frame()); else Object.assign(this.stage.view, this.shift());
    this.stage.invalidate();
  }

  shift() { const r = this.region, s = this.stage; return { x: r.x + r.w / 2 - s.width / 2, y: r.y + r.h / 2 - s.height / 2 }; }

  /** How tall the view must be (Earth radii) for w × h to fill `part` of the free area. */
  need(w, h, part) { const r = this.region; return Math.max(h / (part * r.h), w / (part * r.w)) * this.stage.height; }

  box(slot) {
    const m = this.index[this.codes[slot]], b = (this.far[slot] ? m.full : m.box).map((v) => v / EARTH_KM);
    return { w: b[2] - b[0], h: b[3] - b[1], cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, x0: b[0], y0: b[1], x1: b[2], y1: b[3] };
  }

  /** The view that suits the mode and the pair. */
  frame(mode = this.mode) {
    const { index, codes } = this, shift = this.shift();
    const host = codes[1 - this.guest], home = index[host].centre.map((v) => v * RAD);
    const whole = this.need(GLOBE, GLOBE, 0.97);
    this.whole = whole;
    if (mode === 'globe' || mode === 'rise') {
      const m = index[host], size = Math.max(m.box[2] - m.box[0], m.box[3] - m.box[1]) / EARTH_KM;
      this.limits = [0.04, whole * 1.4];
      if (mode === 'rise') {
        // Look at the middle of the two, from far enough south to see the columns from the side.
        const [p, q] = codes.map((c) => index[c].centre.map((v) => v * RAD)), apart = distanceKm(p, q) / EARTH_KM, [lon, lat] = apart > 2.6 ? home : along(p, q, 0.5);
        return { lon, lat: clamp(lat - Math.max(8, 40 - (apart / RAD) * 0.42) * RAD, -45 * RAD, 48 * RAD), height: whole * 1.12, pitch: 0, flat: 0, veil: 0, sink: 0, ...shift };
      }
      const near = this.need(size, size, 0.5), height = Math.min(whole, Math.max(near, this.need(0.34, 0.34, 1)));
      // A globe too large for its place runs off the page on the right, not into the words.
      const over = (GLOBE / 2 / height) * this.stage.height - this.region.w / 2;
      if (this.region.x > 200 && over > 0) shift.x += Math.min(over + 4, this.region.w * 0.14);
      const close = 1 - smooth(0.35, 1, height / whole);
      // Look a little from the south, so that the thickness of the pieces shows.
      const lat = clamp(home[1] - 7 * RAD * (1 - close), -78 * RAD, 78 * RAD);
      return { lon: home[0], lat, height, pitch: (6 + 20 * close) * RAD, flat: 0, veil: 0, sink: 0, ...shift };
    }
    if (mode === 'map') {
      const width = 2 * Math.PI, tall = 3.9;
      const fit = this.need(width, tall, 1.0);
      const [p, q] = codes.map((c) => index[c].centre);
      // Wide screens take the whole map; narrow ones the part with both places.
      let height = fit, lon = 10, lat = 26;
      if (fit > tall * 1.7) {
        const apart = Math.abs(p[0] - q[0]);
        height = clamp(this.need((apart + 60) * RAD, 1, 0.92), tall * 1.02, fit);
        lon = clamp((p[0] + q[0]) / 2, -150, 170); lat = clamp((p[1] + q[1]) / 2, -30, 45);
      }
      this.limits = [0.25, fit * 1.15];
      return { lon: lon * RAD, lat: lat * RAD, height, pitch: 0, flat: 1, veil: 0, sink: 0, ...shift };
    }
    // On the table.
    const spot = this.spots(mode);
    this.limits = [spot.height * 0.12, spot.height * 2.6];
    return { height: spot.height, pitch: 13 * RAD, veil: 1, ...shift };
  }

  /** Where the pieces lie on the table: next to each other, or the large one alone. */
  spots(mode = this.mode) {
    const a = this.box(0), b = this.box(1);
    if (mode === 'fill') {
      const h = 1 - this.guest, box = this.box(h);
      const at = [{}, {}];
      at[h] = { x: -box.cx, y: -box.cy, spin: 0 };
      at[1 - h] = { x: -this.box(1 - h).cx, y: -this.box(1 - h).cy, spin: 0 };
      return { at, height: this.need(box.w, box.h * 1.04, 0.9) };
    }
    const gap = Math.max(a.w, b.w, a.h, b.h) * 0.09;
    const side = { w: a.w + b.w + gap, h: Math.max(a.h, b.h) }, pile = { w: Math.max(a.w, b.w), h: a.h + b.h + gap };
    const hs = this.need(side.w, side.h, 0.92), hp = this.need(pile.w, pile.h, 0.9);
    const at = hs <= hp * 1.12
      ? [{ x: -side.w / 2 - a.x0, y: -a.cy, spin: 0 }, { x: side.w / 2 - b.x1, y: -b.cy, spin: 0 }]
      : [{ x: -a.cx, y: pile.h / 2 - a.y1, spin: 0 }, { x: -b.cx, y: -pile.h / 2 - b.y0, spin: 0 }];
    return { at, height: Math.min(hs, hp) };
  }

  // --------------------------------------------------------------- the pieces

  top(piece) { return (piece ? piece.uniforms.uThick.value : THICK) + 0.0002; }

  /** How high a piece rests where it lies: at home in its socket, on the other piece, or on the world. */
  rest(slot) {
    const p = this.pieces[slot], other = this.pieces[1 - slot];
    const onTable = p.at.table > 0.5;
    if (onTable) {
      const d = Math.hypot(p.at.x - other.at.x, p.at.y - other.at.y);
      const lower = this.guest === slot;
      return lower && d < (p.size + other.size) * 0.62 ? this.top(other) : 0;
    }
    if (this.atHome(slot)) return 0;
    const d = distanceKm([p.at.lon, p.at.lat], [other.at.lon, other.at.lat]) / EARTH_KM;
    const near = d < (p.size + other.size) * 0.62;
    if (near && this.guest === slot) return this.top(other) + other.at.lift;
    return THICK * 1.05;
  }

  atHome(slot) { const p = this.pieces[slot]; return distanceKm([p.at.lon, p.at.lat], p.home) < Math.max(1, p.size * 160) && Math.abs(wrapPi(p.at.turn)) < 0.02; }

  land(slot, duration = 0.42) {
    const p = this.pieces[slot];
    gsap.to(p.at, { lift: this.rest(slot), duration: this.time(duration), ease: 'power2.in', overwrite: 'auto', onUpdate: () => this.stage.invalidate(), onComplete: () => this.emit('rest', { slot }) });
  }

  setPaint(paint) {
    this.paint = paint;
    for (const slot of [0, 1]) if (this.pieces[slot]) this.dress(slot);
  }

  dress(slot) {
    const p = this.pieces[slot], ramp = slot ? this.paint.b : this.paint.a;
    ramp.forEach((c, i) => p.uniforms.uRampOwn.value[i].fromArray(c));
    p.uniforms.uEdge.value.fromArray(ramp[3]);
    this.stage.invalidate();
  }

  // --------------------------------------------------------------- the choices

  /** Puts a pair on the stage. Resolves when the pieces are there (not when they have landed). */
  async show(a, b, { intro = false } = {}) {
    const turn = ++this.load;
    const before = this.codes;
    const next = [a, b];
    // A swap keeps both pieces, only their roles change.
    const swap = before[0] === b && before[1] === a;
    const loaded = swap ? [] : await Promise.all(next.map((code, slot) => (before[slot] === code && this.pieces[slot] ? null : this.stage.loadPiece(code, this.index[code]))));
    if (turn !== this.load) return false; // the visitor has already chosen something else
    this.stop();
    if (this.copies) this.clearCopies();
    for (const c of before) if (c && !next.includes(c)) this.stage.setSocket(c, 0);
    this.codes = next;
    if (swap) this.stage.pieces.reverse();
    else loaded.forEach((data, slot) => { if (data) this.stage.setPiece(slot, this.stage.makePiece(data)); });
    this.far = this.far.map((v, i) => (before[i] === next[i] ? v : false));
    this.sockets();
    for (const slot of [0, 1]) { this.dress(slot); this.pieces[slot].uniforms.uAlpha.value = 1; }
    this.touched = false;
    const fresh = loaded.map(Boolean);
    this.emit('pair', { codes: next });
    if (this.mode === 'globe') this.travel({ fresh, intro });
    else this.enter(this.mode, { fresh, quick: true });
    return true;
  }

  sockets() {
    const [a, b] = this.codes;
    for (const [i, c] of [a, b].entries()) if (this.places[c].kind === 'country') this.stage.setSocket(c, i + 1);
    // A continent or an ocean is a group: what belongs to it steps back a little.
    this.stage.state.needsUpdate = true;
  }

  /** The small place leaves home, crosses the world and lands on the large one. */
  travel({ fresh = [true, true], intro = false } = {}) {
    const { stage } = this, g = this.guest, guest = this.pieces[g], host = this.pieces[1 - g];
    const target = this.frame('globe');
    for (const p of [guest, host]) { p.at.table = 0; p.at.thick = 1; p.uniforms.uHideFar.value = 0; }
    Object.assign(host.at, { lon: host.home[0], lat: host.home[1], turn: 0, lift: 0 });
    if (fresh[g]) Object.assign(guest.at, { lon: guest.home[0], lat: guest.home[1], turn: 0, lift: 0 });
    const from = [guest.at.lon, guest.at.lat], to = host.home;
    const far = distanceKm(from, to) / (Math.PI * EARTH_KM);
    const t = gsap.timeline({ onUpdate: () => stage.invalidate(), onComplete: () => { this.busy = 0; this.flight = null; this.emit('rest', { slot: g }); this.emit('settled'); } });
    this.busy = 1; this.flight = t;
    const v = stage.view, start = { lon: v.lon, lat: v.lat, height: v.height };
    if (intro) {
      Object.assign(v, target, { lon: from[0] - 0.5, lat: clamp(from[1] - 0.1, -1.2, 1.2), height: Math.max(target.height, this.whole * 0.98) });
      Object.assign(start, { lon: v.lon, lat: v.lat, height: v.height });
    }
    const lead = this.time(intro ? 0.9 : fresh[g] ? 0.7 : 0.25), air = this.time(1.15 + 1.5 * Math.sqrt(far));
    // First look at where it starts …
    const look = { k: 0 };
    const mid = Math.max(target.height, Math.min(this.whole, Math.max(start.height, target.height) * (0.8 + far)));
    if (fresh[g] || intro) {
      const dl = wrapPi(from[0] - start.lon);
      t.to(look, { k: 1, duration: lead, ease: 'power2.inOut', onUpdate: () => { v.lon = start.lon + dl * look.k; v.lat = lerp(start.lat, from[1] * 0.9, look.k); v.height = lerp(start.height, mid, look.k); } }, 0);
    }
    t.to(v, { pitch: target.pitch, flat: 0, equal: 0, veil: 0, sink: 0, x: target.x, y: target.y, duration: lead + air, ease: 'power2.inOut' }, 0);
    t.to(guest.at, { lift: 0.03 + 0.05 * far, duration: this.time(0.55), ease: 'power3.out' }, lead * 0.72);
    // … then follow it across.
    const path = { k: 0 };
    let eye = null;
    t.to(path, {
      k: 1, duration: air, ease: 'power2.inOut',
      onStart: () => { eye = [v.lon, v.lat, v.height]; },
      onUpdate: () => {
        const k = path.k, [lon, lat] = along(from, to, k);
        guest.at.lon = guest.at.lon + wrapPi(lon - guest.at.lon); guest.at.lat = lat;
        guest.at.turn = 0;
        guest.at.lift = 0.03 + 0.05 * far + 0.16 * far * Math.sin(Math.PI * k);
        if (!eye) return;
        const e = along([eye[0], eye[1]], [target.lon, target.lat], smooth(0, 1, k));
        v.lon = v.lon + wrapPi(e[0] - v.lon); v.lat = e[1];
        v.height = lerp(eye[2], target.height, smooth(0.35, 1, k)) + far * 0.5 * this.whole * Math.sin(Math.PI * k) * (1 - target.height / this.whole);
      }
    }, lead + this.time(0.18));
    t.to(guest.at, { lift: this.top(host), duration: this.time(0.34), ease: 'power2.in' }, '>-0.02');
    t.add(() => this.emit('landed', { slot: g }));
    return t;
  }

  /** Opens one of the views. */
  enter(mode, { quick = false } = {}) {
    const old = this.mode;
    this.stop();
    this.mode = mode;
    this.touched = false;
    this.emit('mode', { mode, old });
    const { stage } = this, v = stage.view, [pa, pb] = this.pieces;
    if (old === 'fill') this.clearCopies();
    if (old === 'rise' && mode !== 'rise') this.lower();
    if (mode === 'globe') {
      const g = this.guest;
      stage.earth.visible = stage.sea.visible = true;
      if (old === 'map' || old === 'rise') { for (const p of [pa, pb]) p.uniforms.uAlpha.value = 1; return this.travel({ fresh: [false, false] }); }
      const target = this.frame('globe'), host = this.pieces[1 - g], guest = this.pieces[g];
      // Back from the table: land straight where they belong.
      Object.assign(host.at, { lon: host.home[0], lat: host.home[1], turn: 0 });
      Object.assign(guest.at, { lon: host.home[0], lat: host.home[1], turn: 0 });
      Object.assign(v, { lon: target.lon, lat: target.lat, flat: 0, equal: 0 });
      return this.play((t) => {
        for (const [p, lift] of [[host, 0], [guest, this.top(host)]]) { t.to(p.at, { table: 0, scale: 1, duration: this.time(1.1), ease: 'power2.inOut' }, 0); t.to(p.at, { lift: Math.max(lift, 0.03), duration: this.time(0.6), ease: 'power2.out' }, 0); t.to(p.at, { lift, duration: this.time(0.4), ease: 'power2.in' }, this.time(0.95)); }
        t.to(v, { height: target.height, pitch: target.pitch, x: target.x, y: target.y, veil: 0, sink: 0, duration: this.time(1.1), ease: 'power2.inOut' }, 0);
        t.add(() => { stage.ground.visible = false; for (const p of [pa, pb]) p.uniforms.uHideFar.value = 0; });
      });
    }
    if (mode === 'map') {
      const target = this.frame('map');
      stage.earth.visible = stage.sea.visible = true; stage.ground.visible = false;
      return this.play((t) => {
        if (v.veil > 0.5) Object.assign(v, { lon: target.lon, lat: target.lat });
        for (const slot of [0, 1]) this.homeward(t, slot, 0);
        t.to(v, { lon: v.lon + wrapPi(target.lon - v.lon), lat: target.lat, duration: this.time(1.5), ease: 'power2.inOut' }, 0);
        t.to(v, { flat: 1, equal: 0, duration: this.time(1.7), ease: 'power2.inOut' }, this.time(0.15));
        t.to(v, { height: target.height, pitch: 0, x: target.x, y: target.y, veil: 0, sink: 0, duration: this.time(1.7), ease: 'power2.inOut' }, 0);
      });
    }
    if (mode === 'rise') {
      const target = this.frame('rise');
      stage.earth.visible = stage.sea.visible = true; stage.ground.visible = false;
      return this.play((t) => {
        for (const slot of [0, 1]) this.homeward(t, slot, 0, 0.3);
        t.to(v, { lon: v.lon + wrapPi(target.lon - v.lon), lat: target.lat, flat: 0, equal: 0, veil: 0, sink: 0, height: target.height, pitch: 0, x: target.x, y: target.y, duration: this.time(1.4), ease: 'power2.inOut' }, 0);
      });
    }
    // The table: the world melts away, the pieces come down flat.
    const target = this.frame(mode), { at } = this.spots(mode);
    stage.ground.visible = true;
    return this.play((t) => {
      const hide = 1 - this.guest;
      for (const slot of [0, 1]) {
        const p = this.pieces[slot];
        p.uniforms.uHideFar.value = this.far[slot] ? 0 : 1;
        p.uniforms.uAlpha.value = 1;
        const d = this.time(quick ? 0.7 : 1.15);
        if (p.at.table < 0.01) Object.assign(p.at, at[slot]);
        t.to(p.at, { ...at[slot], table: 1, turn: 0, scale: mode === 'fill' && slot !== hide ? 0.001 : 1, duration: d, ease: 'power2.inOut' }, 0);
        t.to(p.at, { lift: 0.05, duration: d * 0.5, ease: 'power2.out' }, 0);
        t.to(p.at, { lift: 0, duration: d * 0.45, ease: 'power2.in' }, d * 0.62);
      }
      t.to(v, { height: target.height, pitch: target.pitch, x: target.x, y: target.y, sink: 0.25, duration: this.time(1.15), ease: 'power2.inOut' }, 0);
      t.to(v, { veil: 1, duration: this.time(0.75), ease: 'power1.inOut' }, 0);
      t.add(() => { stage.earth.visible = stage.sea.visible = false; });
    });
  }

  /**
   * A still of what lies on the stage, in any size: the view is composed anew for it,
   * drawn, and put back before the browser shows the next frame.
   */
  picture(width, height, region) {
    const { stage, pieces, mode } = this, v = stage.view, pair = pieces.slice(0, 2);
    const keep = { view: { ...v }, at: pair.map((p) => ({ ...p.at })), region: this.region, limits: this.limits, whole: this.whole, size: [stage.width, stage.height, stage.dpr] };
    const share = v.height * keep.region.h / stage.height; // how much of the world the free part showed
    stage.resize(width, height, 1); this.region = region;
    if (mode === 'table' && !this.touched) { const { at } = this.spots(mode); pair.forEach((p, i) => Object.assign(p.at, at[i])); }
    if (mode === 'table' && this.touched) {
      // Keep what the visitor laid out, and look at all of it.
      const b = pair.map((p) => { const r = p.size / 2; return [p.at.x, p.at.y, r]; }), x0 = Math.min(...b.map(([x, , r]) => x - r)), x1 = Math.max(...b.map(([x, , r]) => x + r)), y0 = Math.min(...b.map(([, y, r]) => y - r)), y1 = Math.max(...b.map(([, y, r]) => y + r));
      for (const p of pair) { p.at.x -= (x0 + x1) / 2; p.at.y -= (y0 + y1) / 2; }
      Object.assign(v, this.shift(), { height: this.need(x1 - x0, y1 - y0, 0.96) });
    } else if (this.touched) Object.assign(v, this.shift(), { height: share * height / region.h });
    else Object.assign(v, this.frame(mode));
    stage.render();
    const out = Object.assign(document.createElement('canvas'), { width, height });
    out.getContext('2d').drawImage(stage.canvas, 0, 0);
    Object.assign(v, keep.view); pair.forEach((p, i) => Object.assign(p.at, keep.at[i]));
    this.region = keep.region; this.limits = keep.limits; this.whole = keep.whole;
    stage.resize(...keep.size); stage.render();
    return out;
  }

  play(build) {
    const t = gsap.timeline({ onUpdate: () => this.stage.invalidate(), onComplete: () => { this.busy = 0; this.flight = null; this.stage.invalidate(); this.emit('settled'); } });
    this.busy = 1; this.flight = t;
    build(t);
    return t;
  }

  /** Lets go of whatever is moving. Pieces and camera stay where they are. */
  stop() { this.flight?.kill(); this.flight = null; this.glide?.kill(); this.busy = 0; for (const p of this.pieces) if (p) gsap.killTweensOf(p.at); gsap.killTweensOf(this.stage.view); }

  homeward(t, slot, at, pace = 1) {
    const p = this.pieces[slot], from = [p.at.lon, p.at.lat], k = { v: 0 };
    p.uniforms.uHideFar.value = 0; p.uniforms.uAlpha.value = 1;
    if (p.at.table > 0) t.to(p.at, { table: 0, scale: 1, duration: this.time(0.9 * pace), ease: 'power2.inOut' }, at);
    if (this.atHome(slot) && p.at.lift < 0.001) return;
    const d = this.time(pace * (0.9 + 0.9 * (distanceKm(from, p.home) / (Math.PI * EARTH_KM))));
    t.to(p.at, { lift: 0.04, duration: d * 0.35, ease: 'power2.out' }, at);
    t.to(k, { v: 1, duration: d, ease: 'power2.inOut', onUpdate: () => { const [lon, lat] = along(from, p.home, k.v); p.at.lon += wrapPi(lon - p.at.lon); p.at.lat = lat; p.at.turn *= 1 - k.v; } }, at);
    t.to(p.at, { lift: 0, duration: this.time(0.3 * pace), ease: 'power2.in' }, at + d);
  }

  sendHome(slot) { this.stop(); return this.play((t) => this.homeward(t, slot, 0)); }

  /** Back to the view the mode opened with. */
  reset() {
    this.touched = false;
    if (this.mode === 'globe') return this.travel({ fresh: [false, false] });
    return this.enter(this.mode, { quick: true });
  }

  setProjection(equal) {
    this.play((t) => t.to(this.stage.view, { equal: equal ? 1 : 0, duration: this.time(1.2), ease: 'power2.inOut' }));
    this.emit('projection', { equal });
  }

  setFar(slot, on) {
    this.far[slot] = on;
    if (this.mode === 'table' || this.mode === 'fill') this.enter(this.mode, { quick: true });
  }

  /** How many times too large the flat map draws a piece where it lies now. */
  stretch(slot) { const v = this.stage.view; return v.flat > 0.99 && v.equal < 0.01 ? mercatorArea(this.pieces[slot].at.lat) : 1; }

  // ------------------------------------------------------------- the columns

  /**
   * Lets every country rise with a number. \`values\`: code → 0…1 for the height,
   * \`heat\`: code → 0…1 for the colour; places without a figure stay flat and grey.
   */
  raise(values, heat) {
    const { stage } = this, data = stage.state.image.data, rows = [], first = stage.worldUniforms.uHeatOn.value < 0.5;
    this.rise?.kill(); this.fall?.kill();
    // The two places go home first, then they grow out of their own sockets.
    const wait = first && !this.reduced ? 0.3 : 0;
    for (const [code, i] of Object.entries(stage.indexOf)) {
      if (code === '' || code.includes('~')) continue;
      const v = values[code], late = this.codes.includes(code) ? wait : 0;
      for (const row of [0, 1]) { const o = (row * 256 + i) * 4; data[o + 2] = v === undefined ? -1 : heat[code]; rows.push([o, data[o] < 0 ? 1 : data[o], v === undefined ? 0.35 : 0.5 + v * 34, late]); }
    }
    const k = { t: 0 }, on = stage.worldUniforms.uHeatOn.value, ease = gsap.parseEase('power2.inOut'), hide = () => this.pieces.forEach((p) => { if (p) p.mesh.visible = false; });
    if (!first) hide();
    this.rise = gsap.to(k, {
      t: 1 + wait, duration: this.time(1.3 * (1 + wait)), ease: 'none',
      onUpdate: () => {
        for (const [o, from, to, late] of rows) data[o] = from + (to - from) * ease(clamp(k.t - late, 0, 1));
        if (k.t >= wait) hide();
        stage.worldUniforms.uHeatOn.value = on + (1 - on) * clamp(k.t * 2, 0, 1); stage.state.needsUpdate = true; stage.invalidate();
      }
    });
  }

  /** How high the column of a place stands, in Earth radii. */
  column(code) { const i = this.stage.indexOf[code]; return i === undefined ? 0.02 : Math.max(0.02, this.stage.state.image.data[i * 4] * THICK); }

  lower() {
    const { stage } = this, data = stage.state.image.data;
    this.rise?.kill();
    const rows = [];
    for (const [code, i] of Object.entries(stage.indexOf)) {
      if (code.includes('~')) continue;
      const socket = this.codes.includes(code);
      for (const row of [0, 1]) { const o = (row * 256 + i) * 4; rows.push([o, data[o], socket ? 0.16 : 1]); }
    }
    this.pieces.forEach((p) => { p.mesh.visible = true; p.uniforms.uAlpha.value = 1; });
    const k = { v: 0 };
    this.fall = gsap.to(k, { v: 1, duration: this.time(0.8), ease: 'power2.inOut', onUpdate: () => { for (const [o, from, to] of rows) data[o] = from + (to - from) * k.v; stage.worldUniforms.uHeatOn.value = 1 - k.v; stage.state.needsUpdate = true; stage.invalidate(); } });
  }

  /**
   * Packs the large place with whole copies of the small one and drops them in, one
   * after the other. `onCount` hears every landing.
   */
  async fill(onCount) {
    const { stage } = this, g = this.guest, guest = this.pieces[g], host = this.pieces[1 - g], turn = this.load;
    const shape = (p) => ({ xy: p.xy, tri: p.tri, kind: p.kind });
    const key = `${this.codes.join()}${this.far.join()}`;
    const ratio = this.shownArea(1 - g) / this.shownArea(g);
    this.fillKey = key;
    this.packer ??= new Worker(new URL('./pack.worker.js', import.meta.url), { type: 'module' });
    const result = await new Promise((resolve, reject) => {
      this.packer.onmessage = (e) => { if (e.data.id === key) resolve(e.data); };
      this.packer.onerror = reject;
      this.packer.postMessage({ id: key, host: shape(host), guest: shape(guest), options: { ratio, far: this.far[1 - g] } });
    });
    if (turn !== this.load || this.mode !== 'fill' || this.fillKey !== key) return null;
    this.clearCopies();
    const h = host.at, n = result.spots.length;
    // The host lies off-centre on the table, so its copies do too.
    const copies = stage.makeCopies(guest, result.spots.map((s) => ({ x: s.x + h.x, y: s.y + h.y, angle: s.angle })));
    this.copies = copies;
    const base = this.top(host), drop = this.time(0.5), all = this.time(clamp(0.7 + n * 0.11, 1, 5.5)), last = Math.max(0.001, all - drop);
    let seen = 0;
    const k = { t: 0 };
    this.busy = 1;
    this.flight = gsap.to(k, {
      t: all, duration: all, ease: 'none',
      onUpdate: () => {
        let landed = 0;
        for (let i = 0; i < n; i++) {
          const f = clamp((k.t - (i / n) * last) / drop, 0, 1);
          copies.show.array[i] = smooth(0, 0.35, f);
          copies.copy.array[i * 4 + 3] = base + 0.1 * (1 - f * f) * Math.min(1, stage.view.height);
          if (f >= 0.98) landed++;
        }
        copies.show.needsUpdate = copies.copy.needsUpdate = true;
        if (landed !== seen) { seen = landed; onCount?.(landed, n); }
        stage.invalidate();
      },
      onComplete: () => { this.busy = 0; this.flight = null; onCount?.(n, n); this.emit('settled'); }
    });
    return { ...result, ratio };
  }

  /** Area of what lies on the table, in km²: without the far parts unless they are switched on. */
  shownArea(slot) { const c = this.codes[slot]; return this.places[c].area * (this.far[slot] ? 1 : this.index[c].main); }

  clearCopies() { if (!this.copies) return; this.stage.dropCopies(this.copies); this.copies = null; }

  // ------------------------------------------------------------------- hands

  zoom(factor, x, y) {
    const v = this.stage.view, h = clamp(v.height * factor, ...this.limits);
    this.stop(); this.touched = true;
    const flat = this.mode === 'map', table = this.mode === 'table' || this.mode === 'fill';
    // Keep what is under the pointer under the pointer.
    const before = x === undefined ? null : table ? this.stage.tableAt(x, y) : this.stage.groundAt(x, y);
    v.height = h;
    if (!table && !flat) v.pitch = (6 + 20 * (1 - smooth(0.35, 1, h / this.whole))) * RAD;
    if (before && !table) {
      this.stage.sync();
      const after = this.stage.groundAt(x, y);
      if (after) { v.lon -= wrapPi(after[0] - before[0]); v.lat = clamp(v.lat - (after[1] - before[1]), -1.45, 1.45); }
    }
    this.stage.invalidate();
    this.emit('touch');
  }

  zoomTo(factor) {
    const v = this.stage.view, h = clamp(v.height * factor, ...this.limits);
    this.touched = true;
    gsap.to(v, { height: h, duration: this.time(0.45), ease: 'power2.out', overwrite: 'auto', onUpdate: () => { if (this.mode === 'globe') v.pitch = (6 + 20 * (1 - smooth(0.35, 1, v.height / this.whole))) * RAD; this.stage.invalidate(); } });
    this.emit('touch');
  }

  /** What lies under the pointer: 0 or 1 for a piece, or null. */
  pick(x, y) {
    if (this.mode === 'rise' || !this.pieces[0] || !this.pieces[1]) return null;
    const table = this.mode === 'table';
    if (this.mode === 'fill') return null;
    const g = this.guest;
    for (const slot of [g, 1 - g]) {
      const p = this.pieces[slot], h = p.at.lift + p.uniforms.uThick.value;
      const point = table ? this.stage.tableAt(x, y, h) : this.stage.groundAt(x, y, h);
      if (point && this.stage.hits(p, point, table)) return slot;
      // Small places get a finger's width of tolerance.
      const c = this.spot(slot);
      if (c && c.size < 30 && Math.hypot(c.x - x, c.y - y) < 22) return slot;
    }
    return null;
  }

  /** Screen position and size of a piece. */
  spot(slot) {
    const p = this.pieces[slot]; if (!p) return null;
    const s = this.stage, h = p.at.lift + p.uniforms.uThick.value;
    const scale = s.height / s.view.height;
    if (p.at.table > 0.5) {
      const b = this.box(slot), c = Math.cos(p.at.spin), n = Math.sin(p.at.spin);
      const [x, y] = s.toScreen([p.at.x + b.cx * c - b.cy * n, p.at.y + b.cx * n + b.cy * c, h]);
      return { x, y, size: Math.max(b.w, b.h) * scale, w: b.w * scale, h: b.h * scale, facing: 1 };
    }
    const q = this.mode === 'rise' && this.rise ? s.where(...p.home, this.column(p.code)) : s.where(p.at.lon, p.at.lat, h);
    const m = this.index[p.code], grow = Math.sqrt(this.stretch(slot));
    return { ...q, size: p.size * scale * grow, w: ((m.box[2] - m.box[0]) / EARTH_KM) * scale * grow, h: ((m.box[3] - m.box[1]) / EARTH_KM) * scale * grow };
  }

  grab(slot, x, y) {
    this.stop(); this.touched = true;
    const p = this.pieces[slot], table = this.mode === 'table', h = HOVER + p.uniforms.uThick.value;
    const point = table ? this.stage.tableAt(x, y, h) : this.stage.groundAt(x, y, h);
    this.held = { slot, table, h, grip: table ? [point[0] - p.at.x, point[1] - p.at.y] : point ? this.stage.toPiece(p, point) ?? [0, 0] : [0, 0] };
    const over = this.guest === slot ? this.top(this.pieces[1 - slot]) : 0;
    gsap.to(p.at, { lift: over + HOVER, duration: this.time(0.22), ease: 'power2.out', overwrite: 'auto', onUpdate: () => this.stage.invalidate() });
    this.emit('grab', { slot });
  }

  drag(x, y) {
    const { held, stage } = this; if (!held) return;
    const p = this.pieces[held.slot];
    if (held.table) {
      const [tx, ty] = stage.tableAt(x, y, held.h);
      p.at.x = tx - held.grip[0]; p.at.y = ty - held.grip[1];
    } else {
      const goal = stage.groundAt(x, y, held.h);
      if (goal) for (let i = 0; i < 4; i++) {
        const now = stage.fromPiece(p, held.grip);
        p.at.lon += wrapPi(goal[0] - now[0]); p.at.lat = clamp(p.at.lat + goal[1] - now[1], -89 * RAD, 89 * RAD);
      }
      held.pointer = [x, y];
      this.edge();
    }
    stage.invalidate();
    this.emit('drag', { slot: held.slot });
  }

  /** Near the edge of the globe the world turns along, so one drag can cross it. */
  edge() {
    if (this.edging) return;
    const turn = () => {
      const { held, stage } = this;
      if (!held?.pointer || held.table) { gsap.ticker.remove(turn); this.edging = false; return; }
      const v = stage.view, r = this.region, cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      const reach = Math.min(Math.min(r.w, r.h) / 2, (stage.height / v.height) * 0.86);
      const dx = (held.pointer[0] - cx) / reach, dy = (held.pointer[1] - cy) / reach, d = Math.hypot(dx, dy);
      const limit = this.mode === 'map' ? 0.98 : 0.74;
      if (d < limit) return;
      const push = Math.min(0.5, d - limit) * 0.05 * Math.min(1.4, v.height);
      v.lon += (dx / d) * push / Math.max(0.3, Math.cos(v.lat)); v.lat = clamp(v.lat - (dy / d) * push, -1.35, 1.35);
      stage.sync();
      this.drag(...held.pointer);
    };
    this.edging = true;
    gsap.ticker.add(turn);
  }

  release() {
    const { held } = this; if (!held) return;
    this.held = null;
    const p = this.pieces[held.slot];
    if (!held.table && this.nearHome(held.slot)) {
      this.play((t) => { t.to(p.at, { lon: p.at.lon + wrapPi(p.home[0] - p.at.lon), lat: p.home[1], turn: 0, duration: this.time(0.25), ease: 'power2.out' }); t.to(p.at, { lift: 0, duration: this.time(0.25), ease: 'power2.in' }); });
    } else this.land(held.slot);
    this.emit('drop', { slot: held.slot });
  }

  nearHome(slot) { const p = this.pieces[slot]; return distanceKm([p.at.lon, p.at.lat], p.home) < Math.max(25, p.size * EARTH_KM * 0.16) && Math.abs(wrapPi(p.at.turn)) < 0.2; }

  rotate(slot, angle) {
    const p = this.pieces[slot]; this.touched = true;
    if (p.at.table > 0.5) p.at.spin += angle; else p.at.turn += angle;
    this.stage.invalidate();
    this.emit('drag', { slot });
  }

  nudge(slot, dx, dy) {
    const p = this.pieces[slot], step = this.stage.view.height * 0.03; this.touched = true;
    if (p.at.table > 0.5) { p.at.x += dx * step; p.at.y += dy * step; } else { p.at.lon += (dx * step) / Math.max(0.2, Math.cos(p.at.lat)); p.at.lat = clamp(p.at.lat + dy * step, -1.5, 1.5); }
    p.at.lift = this.rest(slot);
    this.stage.invalidate();
    this.emit('drag', { slot });
  }

  // turning the world itself
  hold(x, y) { this.stop(); this.touched = true; const g = this.stage.groundAt(x, y); this.world = { g, x, y, lon: 0, lat: 0, t: performance.now() }; }

  spin(x, y) {
    const { world, stage } = this; if (!world) return;
    const v = stage.view, lon = v.lon, lat = v.lat, top = this.mode === 'map' ? 1.2 : 1.45;
    const ground = world.g && stage.groundAt(x, y);
    if (ground) {
      for (let i = 0; i < 3; i++) { const g = stage.groundAt(x, y); if (!g) break; v.lon -= wrapPi(g[0] - world.g[0]); v.lat = clamp(v.lat - (g[1] - world.g[1]), -top, top); stage.sync(); }
    } else {
      const k = v.height / stage.height;
      v.lon -= (x - world.x) * k; v.lat = clamp(v.lat + (y - world.y) * k, -top, top);
      world.g = null;
    }
    if (this.mode === 'map') v.lon = clamp(v.lon, -170 * RAD, 190 * RAD);
    const now = performance.now(), dt = Math.max(8, now - world.t), f = 0.35;
    world.lon = lerp(world.lon, (v.lon - lon) / dt, f); world.lat = lerp(world.lat, (v.lat - lat) / dt, f);
    world.x = x; world.y = y; world.t = now;
    stage.invalidate();
    this.emit('touch');
  }

  letGo() {
    const { world, stage } = this; if (!world) return;
    this.world = null;
    if (this.reduced || performance.now() - world.t > 90) return;
    const v = stage.view, throw_ = 380;
    this.glide = gsap.to(v, { lon: v.lon + world.lon * throw_, lat: clamp(v.lat + world.lat * throw_, -1.3, 1.3), duration: 0.9, ease: 'power3.out', onUpdate: () => stage.invalidate() });
  }
}
