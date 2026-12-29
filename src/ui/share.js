// Passing a comparison on: a link, or a picture drawn from the same relief at any size.
import { h, icon } from './dom.js';
import { named } from '../data/places.js';
import { areaWords } from '../data/format.js';
import { places } from '../data/places.js';
import { relation, sentence } from './headline.js';
import { state, address } from '../state.js';

export const SIZES = { wide: ['Wide', 1920, 1080], square: ['Square', 1080, 1080], tall: ['Tall', 1080, 1920] };
const MARK = [['M8 17 22 9l21 2 13 9.5-1.5 22-12 12.5-22 .5L8 46z', '--b'], ['m23 27 10-5 10.5 3.3 3.3 9-6.6 8.2-11.500-.5L22 36z', '--a']];

/** Draws the poster: the sea, the pieces, the sentence. Works for any size. */
export async function poster(director, W, H) {
  const css = getComputedStyle(document.documentElement), ink = (name) => css.getPropertyValue(name).trim(), font = (weight, px) => `${weight} ${px}px Geologica, sans-serif`;
  const [lead, strong, tail] = relation(state.a, state.b), A = named(state.a, true), B = named(state.b), all = `${A}${lead}${strong}${tail}${B}0123456789 km²mi`;
  await Promise.all([300, 450, 650, 800].map((w) => document.fonts.load(font(w, 60), all)));
  const wide = W / H > 1.3, tall = W / H < 0.8, m = Math.round(Math.min(W, H) * (tall ? 0.075 : 0.085)), room = wide ? W * 0.46 : W - m * 2;
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = canvas.getContext('2d');
  g.textBaseline = 'alphabetic';

  // The words, as large as they fit.
  const line2 = [[lead, 300], [strong, 800], [tail, 300]].filter(([t]) => t);
  const wrap = (text, weight, px, max) => { g.font = font(weight, px); g.letterSpacing = `${-px * 0.04}px`; const out = ['']; for (const word of text.split(' ')) { const next = `${out.at(-1)} ${word}`.trim(); if (g.measureText(next).width <= max || !out.at(-1)) out[out.length - 1] = next; else out.push(word); } return out; };
  const measure = (px) => { let w = 0; for (const [t, weight] of line2) { g.font = font(weight, px); g.letterSpacing = `${-px * 0.035}px`; w += g.measureText(t).width; } return w; };
  let px = Math.round(Math.min(W, H) * (wide ? 0.125 : tall ? 0.128 : 0.108)), a, b;
  for (; px > 24; px -= 2) { a = wrap(A, 800, px, room); b = wrap(B, 800, px, room); const widest = (lines) => { g.font = font(800, px); g.letterSpacing = `${-px * 0.04}px`; return Math.max(...lines.map((t) => g.measureText(t).width)); }; if (measure(px) <= room && widest(a) <= room && widest(b) <= room && a.length + b.length <= 4) break; }
  const step = px * 1.03, rows = a.length + 1 + b.length, small = Math.round(Math.min(W, H) * (wide ? 0.028 : 0.031)), block = rows * step + small * 2.3;
  const foot = H - m * (tall ? 1.9 : 1), top = wide ? (H - block) / 2 - m * 0.15 : tall ? m * 2.6 : m * 0.9;

  // The sea, then the relief.
  const region = wide ? { x: room + m * 1.2, y: m * 0.7, w: W - room - m * 1.9, h: H - m * 1.4 } : { x: m * 0.7, y: top + block + small * 0.6, w: W - m * 1.4, h: foot - top - block - small * 3 };
  const cx = region.x + region.w / 2, cy = region.y + region.h / 2, sea = g.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(W, H) * 0.62);
  sea.addColorStop(0, ink('--sea-1')); sea.addColorStop(0.6, ink('--sea-2')); sea.addColorStop(1, ink('--sea-3'));
  g.fillStyle = sea; g.fillRect(0, 0, W, H);
  g.drawImage(director.picture(W, H, region), 0, 0);

  let y = top + px * 0.8;
  const write = (lines, colour) => { for (const t of lines) { g.font = font(800, px); g.letterSpacing = `${-px * 0.04}px`; g.fillStyle = ink(colour); g.fillText(t, m, y); y += step; } };
  write(a, '--a-text');
  let x = m; for (const [t, weight] of line2) { g.font = font(weight, px); g.letterSpacing = `${-px * 0.035}px`; g.fillStyle = ink('--ink'); g.fillText(t, x, y); x += g.measureText(t).width; } y += step;
  write(b, '--b-text');
  g.letterSpacing = '0px'; g.font = font(450, small); g.fillStyle = ink('--ink-2');
  g.fillText(`${areaWords(places[state.a].area, state.units)} and ${areaWords(places[state.b].area, state.units)}, at one scale`, m, y + small * 0.35);

  // Who made it.
  const s = small * 1.5;
  g.save(); g.translate(m, foot - s * 0.86); g.scale(s / 64, s / 64); for (const [d, colour] of MARK) { g.fillStyle = ink(colour); g.fill(new Path2D(d)); } g.restore();
  g.font = font(800, small); g.letterSpacing = `${-small * 0.03}px`; g.fillStyle = ink('--ink'); g.fillText('Terra Scale', m + s * 1.2, foot - small * 0.12);
  const host = location.host; g.letterSpacing = '0px'; g.font = font(450, small * 0.86); g.fillStyle = ink('--ink-2');
  if (!/^(localhost|127\.)/.test(host) && !wide) { g.textAlign = 'right'; g.fillText(host, W - m, foot - small * 0.12); g.textAlign = 'left'; }
  return canvas;
}

export function createShare({ director, busy }) {
  let size = innerWidth < 700 ? 'tall' : 'wide', canvas = null, turn = 0;
  const frame = h('div', { class: 'shot' }), said = h('p', { class: 'said', role: 'status' });
  const kinds = h('div', { class: 'switch', role: 'group', 'aria-label': 'Shape of the picture' }, Object.entries(SIZES).map(([k, [name]]) => h('button', { type: 'button', 'data-k': k, onclick: () => { size = k; draw(); } }, name)));
  const save = h('button', { type: 'button', class: 'button', autofocus: true, onclick: keep }, icon('download'), 'Save the picture');
  const copy = h('button', { type: 'button', class: 'button plain', onclick: link }, icon('link'), 'Copy the link');
  const send = h('button', { type: 'button', class: 'button plain', hidden: true, onclick: pass }, icon('share'), 'Send it on');
  const dialog = h('dialog', { class: 'share', 'aria-labelledby': 'share-title', onclick: (e) => { if (e.target === dialog) dialog.close(); } }, h('div', { class: 'inside' },
    h('header', {}, h('h2', { id: 'share-title' }, 'Share this comparison'), h('button', { type: 'button', class: 'x', 'aria-label': 'Close', onclick: () => dialog.close() }, icon('close'))),
    kinds, frame, h('div', { class: 'acts' }, save, copy, send), said));
  document.body.append(dialog);

  const name = () => `${sentence(state.a, state.b)}.png`.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, '-');
  const blob = () => new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('no picture'))), 'image/png'));
  async function draw() {
    const mine = ++turn, [, W, H] = SIZES[size];
    for (const b of kinds.children) b.setAttribute('aria-pressed', String(b.dataset.k === size));
    frame.style.setProperty('--ratio', `${W} / ${H}`); frame.dataset.size = size; said.textContent = '';
    if (!director() || busy()) { frame.classList.add('empty'); said.textContent = 'One moment, the pieces are still moving.'; setTimeout(() => { if (mine === turn && dialog.open) draw(); }, 350); return; }
    const next = await poster(director(), W, H);
    if (mine !== turn) return;
    canvas = next; canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', `Picture: ${sentence(state.a, state.b)}`);
    frame.classList.remove('empty'); frame.replaceChildren(canvas);
    try { send.hidden = !navigator.canShare?.({ files: [new File([new Blob(['x'], { type: 'image/png' })], 'x.png', { type: 'image/png' })] }); } catch { send.hidden = true; }
  }
  async function keep() { const url = URL.createObjectURL(await blob()); h('a', { href: url, download: name() }).click(); setTimeout(() => URL.revokeObjectURL(url), 5000); said.textContent = 'Saved to your downloads.'; }
  async function link() { try { await navigator.clipboard.writeText(address(true)); said.textContent = 'Link copied.'; } catch { said.replaceChildren('Copy it from here: ', h('a', { href: address(true) }, address(true))); } }
  async function pass() { try { await navigator.share({ files: [new File([await blob()], name(), { type: 'image/png' })], title: 'Terra Scale', text: `${sentence(state.a, state.b)}. ${address(true)}` }); } catch (error) { if (error.name !== 'AbortError') said.textContent = 'Your device did not take it. Save the picture instead.'; } }

  return { open() { dialog.showModal(); draw(); } };
}
