// Names pinned to the pieces, the scale bar, and the name under the pointer.
import { h, icon } from './dom.js';
import { places } from '../data/places.js';
import { times } from '../data/format.js';
import { EARTH_KM } from '../stage/projection.js';
import { state } from '../state.js';

const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

export function createLabels(root, stage, director) {
  const tags = ['a', 'b'].map((side, slot) => {
    const name = h('span'), note = h('small');
    const turn = h('span', { class: 'turn', title: 'Drag to turn' }, icon('turn'));
    const el = h('div', { class: `tag ${side}` }, name, note, turn, h('i'));
    let from = null;
    turn.addEventListener('pointerdown', (e) => { turn.setPointerCapture(e.pointerId); from = e.clientX; e.stopPropagation(); });
    turn.addEventListener('pointermove', (e) => { if (from === null) return; director.rotate(slot, (from - e.clientX) * 0.012); from = e.clientX; });
    for (const type of ['pointerup', 'pointercancel']) turn.addEventListener(type, () => { from = null; });
    root.append(el);
    return { el, name, note, turn };
  });
  const ruler = h('div', { class: 'ruler' }, h('span'), h('i')); root.append(ruler);
  const hover = h('div', { class: 'hover' }, h('span'), h('small')); root.append(hover);

  function place() {
    if (!director.codes[0]) return;
    const spots = [0, 1].map((slot) => director.spot(slot));
    const rise = director.mode === 'rise', fill = director.mode === 'fill';
    const boxes = [];
    for (const slot of [director.guest, 1 - director.guest]) {
      const { el, name, note, turn } = tags[slot], s = spots[slot], code = director.codes[slot];
      if (!s) continue;
      if (name.textContent !== places[code].name) name.textContent = places[code].name;
      const f = director.mode === 'map' ? director.stretch(slot) : 1;
      const text = rise ? director.notes?.[slot] ?? '' : f > 1.04 ? `${stage.width < 900 ? '' : 'drawn '}${times(f)}× too large` : '';
      if (note.textContent !== text) note.textContent = text;
      turn.hidden = !(director.mode === 'table' || (director.mode === 'globe' && !director.busy && director.touched)) || s.size < 26;
      const w = el.offsetWidth, tall = el.offsetHeight;
      // Above the piece; the stem reaches down when the piece is small or another tag is in the way.
      let lift = Math.min(s.h * 0.5, 260) + 12;
      if (!fill && slot === 1 - director.guest && s.h > 240) lift = s.h * 0.5 - tall - 8;
      let x = s.x - w / 2, y = s.y - lift - tall;
      if (rise) y = s.y - 16 - tall;
      const r = director.region;
      x = Math.max(r.x + 4, Math.min(r.x + r.w - w - 4, x)); y = Math.max(r.y + 4, Math.min(r.y + r.h - tall - 4, y));
      for (const o of boxes) if (x < o.x + o.w + 6 && x + w + 6 > o.x && y < o.y + o.h + 6 && y + tall + 6 > o.y) y = o.y - tall - 8 > r.y ? o.y - tall - 8 : o.y + o.h + 8;
      boxes.push({ x, y, w, h: tall });
      const stem = Math.max(0, s.y - y - tall - (s.size < 40 || rise ? 0 : s.h * 0.5));
      el.style.setProperty('--stem', `${Math.min(stem, 90)}px`);
      el.style.setProperty('--at', `${Math.round(Math.max(9, Math.min(w - 9, s.x - x)))}px`); // the stem points at the piece, also where the edge of the screen pushed the name aside
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      const seen = s.facing > (rise ? -0.12 : 0.06) && !(fill && slot === director.guest);
      el.style.opacity = seen ? 1 : 0;
    }
    const flat = director.mode === 'table' || fill;
    ruler.classList.toggle('on', flat && !director.busy);
    if (flat) {
      const perKm = stage.height / stage.view.height / EARTH_KM, k = state.units === 'mi' ? 1.609344 : 1;
      const step = STEPS.findLast((v) => v * k * perKm < 150) ?? 1;
      ruler.firstChild.textContent = `${step.toLocaleString('en')} ${state.units === 'mi' ? 'mi' : 'km'}`;
      ruler.lastChild.style.width = `${step * k * perKm}px`;
      const r = director.region; ruler.style.left = `${r.x + 12}px`; ruler.style.top = `${r.y + r.h - 40}px`;
    }
  }
  stage.onFrame.add(place);
  return {
    place,
    hover(text, sub, x, y) {
      hover.classList.toggle('on', Boolean(text));
      if (!text) return;
      hover.firstChild.textContent = text; hover.lastChild.textContent = sub ?? '';
      hover.style.transform = `translate(${Math.min(stage.width - hover.offsetWidth - 8, x + 16)}px, ${Math.max(8, y - hover.offsetHeight - 12)}px)`;
    }
  };
}
