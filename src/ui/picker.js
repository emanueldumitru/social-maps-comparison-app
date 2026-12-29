// Choosing a place: one box to type in, one list. Works with the keyboard alone.
import { h, icon, flag } from './dom.js';
import { codes, places, named, isWater, nearTable, searchTable, search, IDEAS } from '../data/places.js';
import { areaWords } from '../data/format.js';
import { state, set } from '../state.js';

let dialog, input, list, title, hint, opener = null, slot = 'a', active = -1, rows = [], table = null;
const byName = [...codes].sort((a, b) => places[a].name.localeCompare(places[b].name, 'en'));
const groups = [['Continents', byName.filter((c) => places[c].kind === 'continent')], ['Oceans and seas', byName.filter(isWater)], ['Countries and territories', byName.filter((c) => places[c].kind === 'country')]];

function build() {
  input = h('input', { type: 'text', id: 'find', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'found', 'aria-autocomplete': 'list', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'go', placeholder: 'Type a name, in any language', oninput: () => fill(input.value), onkeydown: keys });
  list = h('div', { class: 'found', id: 'found', role: 'listbox' });
  title = h('h2', { id: 'pick-title' });
  hint = h('p', { class: 'none', hidden: true });
  dialog = h('dialog', { class: 'picker', 'aria-labelledby': 'pick-title', onclick: (e) => { if (e.target === dialog) dialog.close(); } },
    h('div', { class: 'inside' },
      h('header', {}, title, h('button', { type: 'button', class: 'x', 'aria-label': 'Close', onclick: () => dialog.close() }, icon('close'))),
      h('label', { class: 'box', for: 'find' }, icon('search'), h('span', { class: 'hush' }, 'Search'), input),
      hint, list));
  list.addEventListener('pointermove', (e) => { const o = e.target.closest('[role=option]'); if (o) mark(rows.indexOf(o), false); });
  list.addEventListener('click', (e) => { const o = e.target.closest('[role=option]'); if (o) choose(o); });
  document.body.append(dialog);
}

function option(code) {
  const other = slot === 'a' ? state.b : state.a, here = slot === 'a' ? state.a : state.b, p = places[code];
  return h('div', { role: 'option', id: `o-${code}`, 'data-code': code, 'aria-selected': String(code === here), 'aria-disabled': code === other ? 'true' : null },
    flag(code), h('span', { class: 'n' }, p.name, code === other ? h('small', {}, slot === 'a' ? 'already the second place' : 'already the first place') : p.native?.[0] ? h('small', { lang: p.native[0].lang }, p.native[0].name) : null), h('span', { class: 'v' }, areaWords(p.area, state.units)));
}

function fill(query) {
  const found = query.trim() ? search(table ??= nearTable(), query) : null;
  list.textContent = ''; list.scrollTop = 0;
  if (found) list.append(...found.map(option));
  else {
    const ideas = [...IDEAS].sort(() => Math.random() - 0.5).slice(0, 4);
    list.append(h('div', { role: 'group', 'aria-label': 'Pairs worth a look' }, h('h3', {}, 'Pairs worth a look'), h('div', { class: 'ideas' }, ideas.map(([a, b]) => h('div', { role: 'option', id: `i-${a}-${b}`, 'aria-selected': 'false', 'data-a': a, 'data-b': b }, flag(a), flag(b), h('span', { class: 'n' }, `${places[a].name} and ${named(b)}`))))));
    for (const [label, all] of groups) list.append(h('div', { role: 'group', 'aria-label': label }, h('h3', {}, label), all.map(option)));
  }
  rows = [...list.querySelectorAll('[role=option]')];
  hint.hidden = !found || found.length > 0;
  hint.textContent = found?.length === 0 ? `Nothing called “${query.trim()}”. Try the English name or another spelling.` : '';
  mark(found?.length ? rows.findIndex((r) => !r.hasAttribute('aria-disabled')) : -1);
}

function mark(i, scroll = true) {
  rows[active]?.classList.remove('on');
  active = i;
  const o = rows[i];
  if (!o) { input.removeAttribute('aria-activedescendant'); return; }
  o.classList.add('on'); input.setAttribute('aria-activedescendant', o.id);
  if (scroll) o.scrollIntoView({ block: 'nearest' });
}

function keys(e) {
  const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
  if (step) { e.preventDefault(); let i = active; do { i = Math.max(0, Math.min(rows.length - 1, i + step)); } while (rows[i]?.hasAttribute('aria-disabled') && i > 0 && i < rows.length - 1); mark(i); }
  if (e.key === 'Enter' && rows[active]) { e.preventDefault(); choose(rows[active]); }
}

function choose(o) {
  if (o.hasAttribute('aria-disabled')) return;
  dialog.close();
  if (o.dataset.a) set({ a: o.dataset.a, b: o.dataset.b });
  else set({ [slot]: o.dataset.code });
  // The headline has been written anew, and its buttons with it.
  if (!opener?.isConnected) document.querySelector(`#h1 .${slot}`)?.focus({ preventScroll: true });
}

export function openPicker(which) {
  if (!dialog) build();
  slot = which; opener = document.activeElement;
  dialog.classList.toggle('a', slot === 'a'); dialog.classList.toggle('b', slot === 'b');
  title.textContent = slot === 'a' ? 'Choose the first place' : 'Choose the second place';
  input.value = '';
  fill('');
  dialog.showModal();
  input.focus();
  document.getElementById(`o-${slot === 'a' ? state.a : state.b}`)?.scrollIntoView({ block: 'center' });
  list.scrollTop = 0;
  // Until the names in other languages arrive, or if they can't, the ones on the page do.
  searchTable().then((t) => { if (t === table) return; table = t; if (input.value) fill(input.value); }).catch(() => {});
}
