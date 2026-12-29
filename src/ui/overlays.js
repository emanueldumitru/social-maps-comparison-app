// What can be laid over the world: yesterday's satellite picture and this week's
// earthquakes.
import gsap from 'gsap';
import { h, icon } from './dom.js';
import { earthUrl, loadQuakes } from '../data/live.js';
import { ago, num } from '../data/format.js';
import { RAD } from '../stage/projection.js';

export function createOverlays({ stage, root, buttons, note, reduced }) {
  const canvas = h('canvas', { class: 'quakes' }), ctx = canvas.getContext('2d');
  root.prepend(canvas);
  let skin = null, skinDay = '', quakes = null, shown = [], grow = { k: 0 };
  const on = { satellite: false, quakes: false };

  const button = (key, name, text) => h('button', { type: 'button', 'aria-pressed': 'false', 'aria-label': text, title: text, 'data-layer': key, onclick: () => toggle(key) }, icon(name));
  const bs = { satellite: button('satellite', 'satellite', 'Satellite picture of yesterday'), quakes: button('quakes', 'quake', 'Earthquakes of this week') };
  buttons.append(bs.satellite, bs.quakes);

  async function toggle(key) {
    on[key] = !on[key];
    bs[key].setAttribute('aria-pressed', String(on[key]));
    try { await (key === 'satellite' ? satellite() : tremors()); } catch {
      on[key] = false; bs[key].setAttribute('aria-pressed', 'false');
      say(key === 'satellite' ? 'The satellite picture can’t be reached right now.' : 'The earthquake feed can’t be reached right now.');
      return;
    }
    say();
  }

  async function satellite() {
    if (on.satellite && !skin) {
      bs.satellite.setAttribute('aria-busy', 'true');
      try {
        const head = await fetch(earthUrl());
        if (!head.ok) throw new Error(String(head.status));
        skinDay = head.headers.get('x-day') ?? '';
        const url = URL.createObjectURL(await head.blob());
        skin = await stage.texture(url, true); URL.revokeObjectURL(url);
        stage.shared.uSkin.value = skin;
      } finally { bs.satellite.removeAttribute('aria-busy'); }
    }
    gsap.to(stage.shared.uSkinOn, { value: on.satellite ? 1 : 0, duration: reduced ? 0.001 : 0.7, ease: 'power1.inOut', onUpdate: () => stage.invalidate() });
  }

  async function tremors() {
    if (on.quakes) quakes = (await loadQuakes()).list;
    gsap.to(grow, { k: on.quakes ? 1 : 0, duration: reduced ? 0.001 : 0.6, ease: 'power2.out', onUpdate: () => stage.invalidate() });
  }

  function say(problem) {
    const parts = [];
    if (problem) parts.push(problem);
    if (on.satellite && skinDay) parts.push(`Satellite: NASA, ${new Date(`${skinDay}T12:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}`);
    if (on.quakes && quakes) parts.push(`${num(quakes.length)} earthquakes this week above magnitude 4.5, today above 2.5`);
    note.replaceChildren(...parts.map((p) => h('span', {}, p)));
  }

  const radius = (mag) => 2.6 + Math.max(0, mag - 2) ** 2 * 0.95;
  function draw() {
    const { width, height, dpr } = stage;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) { canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, width, height);
    shown = [];
    if (!quakes || grow.k < 0.01 || stage.view.veil > 0.5) return;
    const night = document.documentElement.dataset.theme === 'night', ink = night ? '255,250,235' : '24,30,62', halo = night ? '12,20,44' : '255,255,255';
    for (const q of [...quakes].reverse()) {
      const p = stage.where(q.lon * RAD, q.lat * RAD, 0.012);
      if (p.facing < 0.05 || p.x < -30 || p.y < -30 || p.x > width + 30 || p.y > height + 30) continue;
      const r = radius(q.mag) * grow.k, a = Math.min(1, p.facing * 3);
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fillStyle = `rgba(${ink},${0.16 * a})`; ctx.fill();
      ctx.lineWidth = 3.4; ctx.strokeStyle = `rgba(${halo},${0.75 * a})`; ctx.stroke();
      ctx.lineWidth = 1.7; ctx.strokeStyle = `rgba(${ink},${a})`; ctx.stroke();
      ctx.beginPath(); ctx.arc(p.x, p.y, 1.5, 0, 7); ctx.fillStyle = `rgba(${ink},${a})`; ctx.fill();
      shown.push({ q, x: p.x, y: p.y, r });
    }
  }
  stage.onFrame.add(draw);

  /** The earthquake under the pointer, as two lines of text. */
  function under(x, y) {
    let best = null, d = Infinity;
    for (const s of shown) { const e = Math.hypot(s.x - x, s.y - y); if (e < Math.max(12, s.r) && e < d) { best = s.q; d = e; } }
    return best ? [`Magnitude ${num(best.mag, 1)}`, `${best.place ?? ''}${best.place ? ', ' : ''}${ago(best.time)}, ${num(best.depth)} km deep`] : null;
  }
  return { under, on };
}
