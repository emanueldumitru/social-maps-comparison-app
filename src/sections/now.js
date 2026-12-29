// Right now: the two places at this very moment, under their own skies.
import { h, rich, flag } from '../ui/dom.js';
import { places, named, isWater } from '../data/places.js';
import { loadNow, loadQuakes } from '../data/live.js';
import { skyline } from '../data/shape.js';
import { skyAt } from '../data/sun.js';
import { num, temperature, speed, ago } from '../data/format.js';
import { createSky, tones, writing } from './sky.js';
import { state } from '../state.js';
import { A, B } from './words.js';

const WORDS = { 0: 'Clear sky', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Light showers', 81: 'Showers', 82: 'Violent showers', 85: 'Snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with hail' };
const RAIN = { 51: 0.2, 53: 0.35, 55: 0.5, 56: 0.3, 57: 0.5, 61: 0.4, 63: 0.65, 65: 1, 66: 0.5, 67: 0.8, 80: 0.45, 81: 0.7, 82: 1, 95: 0.85, 96: 1, 99: 1 };
const SNOW = { 71: 0.35, 73: 0.6, 75: 1, 77: 0.3, 85: 0.55, 86: 1 };
const FROM = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const air = (v) => (v <= 20 ? 'Good' : v <= 40 ? 'Fair' : v <= 60 ? 'Moderate' : v <= 80 ? 'Poor' : v <= 100 ? 'Very poor' : 'Extremely poor');

const spotOf = (code) => places[code].city?.at ?? places[code].at;
/** Minutes ahead of UTC, from the time zone; at sea from the longitude. */
function offset(code, t = Date.now()) {
  const tz = places[code].city?.tz;
  if (!tz) return Math.round(spotOf(code)[0] / 15) * 60;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(t).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(t / 60e3) * 60e3) / 60e3);
}
const local = (code, t) => new Date(t + offset(code, t) * 60e3);
const hhmm = (d) => `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
const spotName = (code) => (isWater(code) ? `the middle of ${named(code)}` : places[code].city.name);

function part(sun, hour) {
  if (sun.height > 0) return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
  if (sun.height > -6) return hour < 12 ? 'dawn' : 'dusk';
  return hour >= 17 && hour < 22 ? 'evening' : hour >= 5 && hour < 12 ? 'early morning' : 'night';
}

export function createNow({ stage, reduced }) {
  const canvas = h('canvas', { class: 'skies', 'aria-hidden': 'true' });
  const title = h('h2', { id: 'now-h' }), lead = h('p', { class: 'lead' });
  const halves = ['a', 'b'].map((side) => {
    const clock = h('time', { class: 'clock' }), city = h('h3'), words = h('p', { class: 'words' }), land = h('svg', { class: 'land', preserveAspectRatio: 'none', 'aria-hidden': 'true' }), facts = h('dl', { class: 'ground' });
    return { el: h('div', { class: `half ${side}` }, h('div', { class: 'air' }, city, clock, words), land, facts), clock, city, words, land, facts };
  });
  const pair = h('div', { class: 'pair' }, canvas, halves.map((x) => x.el));
  const el = h('section', { class: 'sheet now', id: 'now', 'aria-labelledby': 'now-h' }, h('div', { class: 'wrap' }, title, lead), pair);
  let sky = null, data = {}, turn = 0, visible = false, timer = 0;
  try { sky = createSky(canvas, { still: reduced }); } catch (error) { console.warn(error); }
  if (!sky) pair.classList.add('plain');

  /** The sun and the moon stand beside the writing, never behind it. In parts of the sky's width and height. */
  const range = document.createRange(), extent = (node) => { range.selectNodeContents(node); return range.getBoundingClientRect(); };
  const room = ({ el: half, city, clock, words, facts }) => {
    const b = half.getBoundingClientRect(), high = Math.max(1, facts.getBoundingClientRect().top - b.top), gap = high * 0.08, to = b.width - gap;
    return { from: Math.min(to, Math.max(extent(clock).right, extent(words).right) - b.left + gap) / b.width, to: to / b.width, top: 1 - (extent(city).bottom - b.top + gap) / high };
  };

  const layout = () => {
    if (!sky) return;
    const o = pair.getBoundingClientRect();
    sky.layout(halves.map(({ el: half, facts }) => { const b = half.getBoundingClientRect(); return { x: b.left - o.left, y: b.top - o.top, w: b.width, h: facts.getBoundingClientRect().top - b.top + 2 }; }), window.devicePixelRatio || 1);
    if (sky.ready) sky.draw();
  };
  new ResizeObserver(() => { if (halves[0].clock.textContent) moment(); layout(); }).observe(pair);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && sky?.ready) sky.start(); else sky?.stop(); }).observe(pair);

  function moment() {
    const t = Date.now(), codes = [state.a, state.b], at = codes.map((c) => skyAt(spotOf(c), t)), times = codes.map((c) => local(c, t)), parts = codes.map((c, i) => part(at[i].sun, times[i].getUTCHours()));
    codes.forEach((code, i) => {
      const w = data[code], x = halves[i], cloud = w ? w.cloud / 100 : 0.25, { sun, moon } = at[i];
      x.clock.textContent = hhmm(times[i]); x.clock.setAttribute('datetime', new Date(t).toISOString());
      sky?.set(i, { sun, moon, room: room(x), cloud, rain: RAIN[w?.code] ?? 0, snow: SNOW[w?.code] ?? 0, fog: w?.code === 45 || w?.code === 48 ? 1 : 0, wind: Math.max(-1, Math.min(1, ((w?.wind ?? 8) / 45) * (w && w.from < 180 ? -1 : 1))), storm: w?.code >= 95, seed: (code.charCodeAt(0) * 7 + code.charCodeAt(1) * 3 + code.charCodeAt(2)) % 97 / 97 });
      const c = tones(sun.height, cloud);
      x.el.classList.toggle('bright', writing(c, cloud) === 'dark');
      x.el.style.setProperty('--dim', String(Math.max(0.7, Math.min(1, 0.76 + (sun.height + 8) / 50))));
    });
    const apart = (offset(codes[1], t) - offset(codes[0], t)) / 60, n = (v) => (Number.isInteger(v) ? String(v) : String(v).replace(/\.5$/, '½').replace('.25', '¼').replace('.75', '¾'));
    const years = times.map((x) => x.getUTCFullYear()), first = years[0] > years[1] ? 0 : 1, name = (i) => (i ? B : A)(spotName(codes[i]));
    if (years[0] !== years[1]) title.replaceChildren(`It’s already ${years[first]} in `, name(first), ` and still ${years[1 - first]} in `, name(1 - first)); // New Year's Eve
    else title.replaceChildren(...(parts[0] === parts[1] ? [`Right now it’s ${parts[0]} in both `, A(spotName(codes[0])), ' and ', B(spotName(codes[1]))] : [`Right now it’s ${parts[0]} in `, A(spotName(codes[0])), ` and ${parts[1]} in `, B(spotName(codes[1]))]));
    const day = Math.round((Date.UTC(times[1].getUTCFullYear(), times[1].getUTCMonth(), times[1].getUTCDate()) - Date.UTC(times[0].getUTCFullYear(), times[0].getUTCMonth(), times[0].getUTCDate())) / 864e5);
    const start = (s) => s[0].toUpperCase() + s.slice(1);
    lead.textContent = `${apart === 0 ? 'Both clocks show the same time' : `${start(spotName(codes[1]))} is ${Math.abs(apart) < 1 ? `${Math.abs(apart) * 60} minutes` : `${n(Math.abs(apart))} ${Math.abs(apart) === 1 ? 'hour' : 'hours'}`} ${apart > 0 ? 'ahead' : 'behind'}${day ? `, already on ${day > 0 ? 'the next day' : 'the day before'}`.replace('already on the day before', 'still on the day before') : ''}`}. The skies below are drawn from the weather reported ${data.at ? ago(data.at) : 'by the hour'} and from where the sun and moon stand.`;
    if (visible && sky) sky.start();
    if (sky?.ready && !visible) sky.draw();
  }

  const row = (name, value) => (value ? [h('div', {}, h('dt', {}, name), h('dd', {}, value))] : []);
  function describe() {
    [state.a, state.b].forEach((code, i) => {
      const w = data[code], x = halves[i], p = places[code], u = state.units;
      x.city.replaceChildren(flag(code), isWater(code) ? p.name : p.city.standIn ? `${p.city.name[0].toUpperCase()}${p.city.name.slice(1)}` : p.city.name, h('span', {}, isWater(code) ? 'the middle' : p.city.standIn ? (p.kind === 'continent' ? `standing in for ${named(code)}` : p.name) : `capital of ${named(code)}`));
      if (!w) { x.words.textContent = data.failed ? 'The weather service can’t be reached right now.' : 'Asking for the weather …'; x.facts.replaceChildren(); return; }
      x.words.replaceChildren(...rich(`**${temperature(w.temp, u)}** ${WORDS[w.code] ?? ''}`));
      const quake = data.quakes?.[code];
      x.facts.replaceChildren(...[
        row('Feels like', temperature(w.feels, u)),
        row('Today', `${temperature(w.low, u)} to ${temperature(w.high, u)}`),
        row('Wind', w.wind < 2 ? 'Calm' : `${speed(w.wind, u)} from the ${FROM[Math.round(w.from / 45) % 8]}`),
        w.waves !== null ? row('Waves', u === 'mi' ? `${num(w.waves * 3.28084)} ft` : `${num(w.waves, 1)} m`) : [],
        w.water !== null ? row('Water', temperature(w.water, u)) : [],
        w.sunrise?.endsWith('00:00') && w.sunset?.endsWith('00:00') ? row('Daylight', skyAt(spotOf(code)).sun.height > 0 ? 'all day long' : 'none today') : row('Daylight', `${w.sunrise.slice(11)} to ${w.sunset.slice(11)}`),
        w.air !== null ? row('Air quality', `${air(w.air)} (EU index ${num(w.air)})`) : [],
        quake ? row('Last quake', `magnitude ${num(quake.mag, 1)}, ${ago(quake.time)}`) : []
      ].flat());
    });
  }

  async function ground() {
    const mine = turn;
    await Promise.all([state.a, state.b].map(async (code, i) => {
      const s = await skyline(code).catch(() => null), svg = halves[i].land;
      if (!s || mine !== turn) return;
      const n = s.heights.length, high = Math.max(...s.heights.map((v) => Math.abs(v ?? 0)), 60);
      svg.setAttribute('viewBox', `0 0 ${n - 1} 100`);
      // An ocean has no skyline: a long swell instead.
      const y = (v, k) => (s.down ? 70 - 9 * Math.sin(k / n * 25) - 5 * Math.sin(k / n * 61 + 1) : 97 - ((v ?? 0) / high) * 92);
      svg.replaceChildren(h('path', { d: `${s.heights.map((v, k) => `${k ? 'L' : 'M'}${k} ${y(v, k).toFixed(1)}`).join('')}V101H0Z` }));
    }));
  }

  /** The latest earthquake of the week inside each place. */
  async function quakes() {
    const { list } = await loadQuakes(), out = {};
    for (const code of [state.a, state.b]) out[code] = list.find((q) => { const c = stage?.world ? stage.countryAt([q.lon * Math.PI / 180, q.lat * Math.PI / 180]) : ''; return c && (c === code || places[code].members?.includes(c)); });
    return out;
  }

  async function draw(changed) {
    if (changed && !['a', 'b', 'all'].some((k) => changed.has(k))) { describe(); moment(); return; }
    const mine = ++turn; data = {};
    describe(); moment(); ground(); layout();
    clearInterval(timer); timer = setInterval(moment, 15e3);
    try {
      const [w, q] = await Promise.all([loadNow([state.a, state.b]), quakes().catch(() => ({}))]);
      if (mine !== turn) return;
      data = { ...w, quakes: q, at: Math.min(...Object.values(w).map((x) => x.fetched)) };
      if (!Object.keys(w).length) throw new Error('empty');
    } catch { if (mine === turn) data = { failed: true }; }
    if (mine === turn) { describe(); moment(); }
  }
  return { el, draw, name: 'Now' };
}
