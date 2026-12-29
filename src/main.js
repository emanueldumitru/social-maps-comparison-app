import './style/base.css';
import './style/picker.css';
import './style/sections.css';
import './style/share.css';
import gsap from 'gsap';
import { colours } from './palette.js';
import { toHex } from './colour.js';
import { asset, file } from './assets.js';
import { places, index, named, flags, farParts, isCountry } from './data/places.js';
import { state, set, watch, surprise } from './state.js';
import { h, icon, flag } from './ui/dom.js';
import { openPicker } from './ui/picker.js';
import { drawHeadline, fact, sentence } from './ui/headline.js';
import { createLabels } from './ui/labels.js';
import { listen } from './ui/gestures.js';
import { createColumns } from './ui/columns.js';
import { createOverlays } from './ui/overlays.js';
import { createShare } from './ui/share.js';
import { mountSections } from './sections/index.js';

const $ = (id) => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.style.setProperty('--flags', `url("${new URL(asset('flags.webp'), document.baseURI).href}")`);
document.documentElement.style.setProperty('--cols', flags.cols);

const VIEWS = [['globe', 'Globe'], ['map', 'Flat map'], ['table', 'Side by side'], ['fill', 'Fill'], ['rise', 'Columns']];
const canvas = $('stage');
let stage, director, labels, columns, overlays, fit = null, columnText = null;

// ------------------------------------------------------------------- the words

function draw() {
  $('top').dataset.view = state.mode;
  drawHeadline($('h1'));
  $('fact').replaceChildren(...fact({ fit, metric: columnText }));
  document.title = `${sentence(state.a, state.b)} · Terra Scale`;
  canvas.setAttribute('aria-label', `${sentence(state.a, state.b)}. Relief model of the world.`);
  $('duo').replaceChildren(...['a', 'b'].map((s) => h('button', { type: 'button', class: s, 'data-pick': s, 'aria-haspopup': 'dialog', title: `Change ${named(state[s])}` }, flag(state[s]), h('span', {}, places[state[s]].name))));
  for (const b of $('dock').children) { const on = b.dataset.view === state.mode; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; }
  extras();
  tighten();
}

const phone = matchMedia('(max-width: 560px)'), short = matchMedia('(max-height: 620px)'), low = matchMedia('(max-height: 500px) and (min-aspect-ratio: 1/1)');
/** Where the picture needs the room, the words close up (.tight in base.css): on a phone outside the globe,
    on a low screen, and wherever they would run into the buttons. Two long names on a sideways phone, or
    letters enlarged by the reader, can still be too much: then the first screen grows by what is missing. */
function tighten() {
  const hero = $('top'), box = (id) => $(id).getBoundingClientRect();
  const over = (space) => { const say = box('say'); return Math.round(say.bottom - (say.width < innerWidth * 0.7 ? box('dock').top - 8 : box('side').top - space)); };
  hero.style.minHeight = '';
  hero.classList.toggle('tight', low.matches || (phone.matches && (state.mode !== 'globe' || short.matches)));
  if (over(120) > 0) hero.classList.add('tight');
  if (over(80) > 0) hero.style.minHeight = `${hero.offsetHeight + over(80)}px`;
}

/** Controls that belong to one view only. */
function extras() {
  const box = $('extra'), out = [];
  if (state.mode === 'map') {
    const sw = (equal, text) => h('button', { type: 'button', 'aria-pressed': String(state.equal === equal), onclick: () => set({ equal }) }, text);
    out.push(h('div', { class: 'switch', role: 'group', 'aria-label': 'Projection' }, sw(false, 'Mercator'), sw(true, 'Equal Earth')));
  }
  if (state.mode === 'table' || state.mode === 'fill') {
    ['a', 'b'].forEach((side, slot) => {
      const code = state[side], what = farParts(code);
      if (!what || (state.mode === 'fill' && director && slot === director.guest)) return;
      const input = h('input', { type: 'checkbox', onchange: (e) => { director.setFar(slot, e.target.checked); if (state.mode === 'fill') startFill(); } });
      input.checked = director?.far[slot] ?? false;
      out.push(h('label', { class: 'check' }, input, `With ${what}`));
    });
  }
  if (state.mode === 'rise' && columns) out.push(columns.select());
  box.replaceChildren(...out);
}

function region() {
  tighten();
  const [s, say, dock, bar, side] = ['stage', 'say', 'dock', 'bar', 'side'].map((id) => $(id).getBoundingClientRect());
  const wide = say.width < s.width * 0.7, flat = state.mode === 'table' || state.mode === 'fill';
  const x = wide ? Math.max(say.right - s.left + 12, s.width * 0.36) : 8, y = wide ? (s.height < 500 ? bar.height : Math.max(12, bar.height * 0.35)) : say.bottom - s.top + (flat ? 12 : 4);
  $('top').style.setProperty('--words', `${wide ? say.right - s.left : say.bottom - s.top}px`);
  // Pieces on the table keep clear of the buttons on the right; a globe may pass behind them.
  return { x, y, w: s.width - x - (!wide ? 8 : flat ? s.right - side.left + 12 : s.width * 0.02), h: Math.max(120, (wide ? dock : side).top - s.top - y - 10) };
}

function size() {
  if (!stage) return;
  const r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, stage.lite ? 1.75 : 2);
  stage.resize(Math.round(r.width), Math.round(r.height), dpr);
  const px = 2.5 * dpr;
  stage.shared.uLightPx.value.set(-px * 0.63, px * 0.78);
  director.setRegion(region());
}

// ------------------------------------------------------------------- the stage

const put = (list, colours_) => colours_.forEach((c, i) => list[i].fromArray(c));
let city = null;
function paint() {
  const night = state.theme === 'night', p = colours(state.theme);
  document.querySelector('meta[name=theme-color]').content = night ? '#12233b' : '#cdebf2';
  document.documentElement.style.setProperty('--heat', `linear-gradient(90deg, ${p.heat.map(toHex).join(', ')})`);
  if (!stage?.world) return;
  const s = stage.shared, w = stage.worldUniforms;
  s.uSky.value.fromArray(p.sky).multiplyScalar(0.62); s.uGround.value.fromArray(p.ground).multiplyScalar(0.5); s.uShade.value.fromArray(p.shade); s.uGain.value = p.gain;
  put(stage.seaUniforms.uSeaRamp.value, p.sea); stage.seaUniforms.uLine.value.fromArray(p.line); stage.seaUniforms.uLines.value = night ? 0.3 : 0.35;
  put(w.uLandRamp.value, p.land); put(w.uHeat.value, p.heat);
  w.uSocket.value[0].fromArray(p.none); w.uSocket.value[1].fromArray(p.a[8]); w.uSocket.value[2].fromArray(p.b[8]); w.uPair.value[0].fromArray(p.a[2]); w.uPair.value[1].fromArray(p.b[3]);
  stage.groundUniforms.uShadowInk.value.fromArray(p.ink); stage.groundUniforms.uShadowAlpha.value = night ? 0.5 : 0.3;
  gsap.killTweensOf(w.uCityOn); w.uCityOn.value = 0; // also when the lights are just coming on
  if (night) {
    city ??= stage.texture(file('geo/city-4k.webp'), true);
    city.then((t) => { if (state.theme !== 'night') return; w.uCity.value = t; gsap.to(w.uCityOn, { value: 1, duration: 0.8, onUpdate: () => stage.invalidate() }); }, () => { city = null; });
  }
  director.setPaint(p);
  stage.invalidate();
}

let filling = '';
async function startFill() {
  // A change of the pieces asks for it, and so does the view when it has come to rest: once is enough.
  const key = [state.a, state.b, ...director.far].join();
  if (filling === key) return;
  filling = key;
  try { await fillUp(); } finally { if (filling === key) filling = ''; }
}
async function fillUp() {
  fit = null; $('fact').replaceChildren(...fact({ fit }));
  const small = director.guest, far = director.far[1 - small], farSmall = director.far[small];
  const ratio = director.shownArea(1 - small) / director.shownArea(small);
  if (ratio > 1500) { fit = { count: Infinity, ratio, far, many: true }; $('fact').replaceChildren(`${named(small ? state.b : state.a, true)} fits so many times that single copies would be smaller than a pixel.`); return; }
  const result = await director.fill();
  if (!result) return;
  fit = { count: result.spots.length, ratio: result.ratio, far, farSmall };
  $('fact').replaceChildren(...fact({ fit }));
}

async function start() {
  const lite = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4;
  // The 3D engine is a file of its own, so that the words don't wait for it.
  try {
    const [{ Stage }, { Director }] = await Promise.all([import('./stage/stage.js'), import('./stage/director.js')]);
    stage = new Stage(canvas, { lite }); director = new Director(stage, { index, places, reduced });
  } catch { stage = undefined; document.documentElement.classList.add('no-stage'); return; }
  labels = createLabels($('tags'), stage, director);
  columns = createColumns({ director, onText: (nodes) => { columnText = nodes; if (state.mode === 'rise') $('fact').replaceChildren(...nodes); } });
  overlays = createOverlays({ stage, root: $('tags'), buttons: $('layers'), note: $('note'), reduced });
  window.terra = { stage, director, state, set }; // for tests, and for the curious
  await Promise.all([stage.load(), document.fonts?.ready]);
  director.mode = 'globe';
  paint(); size();
  // In the next frame: measuring may change the very sizes that are being reported.
  const soon = (job) => { let due = 0; return () => { due ||= requestAnimationFrame(() => { due = 0; job(); }); }; };
  new ResizeObserver(soon(size)).observe(canvas); new ResizeObserver(soon(() => director.setRegion(region()))).observe($('say'));
  gsap.ticker.add(() => stage.tick());
  listen(canvas, stage, director, { onTap: tap, onHover: point });
  director.addEventListener('settled', () => { if (state.mode === 'fill' && !fit) startFill(); });
  await director.show(state.a, state.b, { intro: state.mode === 'globe' });
  canvas.classList.add('ready');
  if (state.mode !== 'globe') { director.enter(state.mode, { quick: true }); extras(); if (state.mode === 'rise') columns.raise(); }
  window.ready = true;
}

// Under the pointer: whose country is this?
let hovered = '';
function point(at) {
  const code = at && !director.busy && director.mode !== 'table' && director.mode !== 'fill' ? under(...at) : '';
  const slot = at && !director.busy ? director.pick(...at) : null;
  canvas.classList.toggle('pointing', Boolean(code) && slot === null && !state_has(code));
  const shown = slot === null && code && !state_has(code) ? code : '';
  if (shown !== hovered) { glow(hovered, 0); glow(shown, 1); hovered = shown; }
  const quake = at && !director.busy && slot === null ? overlays?.under(...at) : null;
  if (quake) labels.hover(...quake, ...at); else if (state.mode === 'rise' && code && !director.busy) labels.hover(places[code].name, columns.value(code), ...at);
  else if (!shown) labels.hover(null); else labels.hover(places[shown].name, 'Click to compare', ...at);
}
const state_has = (code) => code === state.a || code === state.b;
const under = (x, y) => { const g = stage.groundAt(x, y, 0.008); return g ? stage.countryAt(g) : ''; };
function glow(code, on) { const i = stage.indexOf[code]; if (!i) return; for (const row of [0, 1]) stage.state.image.data[(row * 256 + i) * 4 + 3] = on; stage.state.needsUpdate = true; stage.invalidate(); }
function tap(x, y) {
  if (director.mode === 'table' || director.mode === 'fill' || director.pick(x, y) !== null) return;
  const code = under(x, y);
  if (!code || state_has(code) || !isCountry(code)) return;
  point(null);
  set({ b: code });
}

// ---------------------------------------------------------------- the controls

$('dock').append(...VIEWS.map(([view, text]) => h('button', { type: 'button', role: 'radio', 'data-view': view, onclick: () => set({ mode: view }) }, icon(view), text)));
$('dock').addEventListener('keydown', (e) => {
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
  e.preventDefault();
  const i = VIEWS.findIndex(([v]) => v === state.mode), next = (i + d + VIEWS.length) % VIEWS.length;
  set({ mode: VIEWS[next][0] }); $('dock').children[next].focus();
});
$('zoom').append(
  h('button', { type: 'button', 'aria-label': 'Zoom in', title: 'Zoom in', onclick: () => director?.zoomTo(0.68) }, icon('plus')),
  h('button', { type: 'button', 'aria-label': 'Zoom out', title: 'Zoom out', onclick: () => director?.zoomTo(1.47) }, icon('minus')),
  h('button', { type: 'button', 'aria-label': 'Back to the start', title: 'Back to the start', onclick: () => { director?.reset(); if (state.mode === 'fill') startFill(); } }, icon('reset')));
$('quick').append(
  h('button', { type: 'button', class: 'button', 'aria-label': 'Show me another pair', onclick: () => { const [a, b] = surprise(); set({ a, b }); } }, icon('dice'), h('span', {}, 'Show me another pair')),
  h('button', { type: 'button', class: 'button plain', 'aria-label': 'Swap the two places', onclick: () => set({ a: state.b, b: state.a }) }, icon('swap'), h('span', {}, 'Swap')));
const units = h('button', { type: 'button', onclick: () => set({ units: state.units === 'km' ? 'mi' : 'km' }) });
const theme = h('button', { type: 'button', onclick: () => set({ theme: state.theme === 'day' ? 'night' : 'day' }) });
let share = null;
const pass = h('button', { type: 'button', class: 'pass', 'aria-haspopup': 'dialog', onclick: () => { share ??= createShare({ director: () => director, busy: () => Boolean(director?.busy) }); share.open(); } }, icon('share'), h('span', {}, 'Share'));
$('tools').append(pass, units, theme);
function toolbar() {
  const mi = state.units === 'mi', night = state.theme === 'night';
  units.textContent = mi ? 'mi' : 'km'; units.setAttribute('aria-label', `Units: ${mi ? 'miles' : 'kilometres'}. Switch to ${mi ? 'kilometres' : 'miles'}`); units.title = mi ? 'Switch to kilometres' : 'Switch to miles';
  theme.replaceChildren(icon(night ? 'sun' : 'moon')); theme.setAttribute('aria-label', night ? 'Switch to day' : 'Switch to night'); theme.title = night ? 'Day' : 'Night';
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (b) openPicker(b.dataset.pick); });
if (import.meta.env.DEV) window.gsap = gsap;
new IntersectionObserver(([e]) => $('bar').classList.toggle('on', !e.isIntersecting), { rootMargin: '-90px 0px 0px' }).observe($('h1'));
const solid = () => $('bar').classList.toggle('solid', scrollY > 28);
addEventListener('scroll', solid, { passive: true }); solid();

watch((s, changed) => {
  const pair = changed.has('a') || changed.has('b'), mode = changed.has('mode');
  if (pair || mode) { fit = null; columnText = null; }
  if (mode && s.equal) state.equal = false;
  if (changed.has('units') || changed.has('theme')) toolbar();
  draw();
  // The words may have grown or shrunk: the pieces travel to where there is room now.
  if (director?.region && (pair || mode)) director.region = region();
  if (pair) director?.show(s.a, s.b).then((done) => { extras(); if (done && s.mode === 'rise') columns.raise(); });
  if (mode) { director?.enter(s.mode); if (s.mode === 'rise') columns?.raise(); else columns?.stop(); }
  if ((changed.has('metric') || changed.has('units')) && s.mode === 'rise') columns?.raise();
  if (changed.has('equal')) director?.setProjection(s.equal);
  if (changed.has('theme')) paint();
  if (changed.has('units')) stage?.invalidate();
});

addEventListener('resize', tighten);
toolbar();
draw();
start().finally(() => mountSections($('sections'), $('jump'), { stage, reduced }));
