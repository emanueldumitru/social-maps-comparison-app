// The figures that travel with the code. A set is stored as { code: [firstYear, v, v, null, …] }.
import fs from 'node:fs';
import zlib from 'node:zlib';

export function packSeed(store, { sets, docs }) {
  const out = { sets: {}, docs: {} };
  for (const { id } of sets) {
    const s = store.source(id); if (!s?.fetched) continue;
    const rows = {};
    for (const { place } of store.latest(id)) { const list = store.series(id, place), first = list[0].year, line = [first]; for (const { year, value } of list) line[year - first + 1] = value; rows[place] = Array.from(line, (v) => v ?? null); }
    out.sets[id] = { updated: s.updated, fetched: s.fetched, rows };
  }
  for (const id of Object.keys(docs)) if (id !== 'quakes') { const d = store.doc(id); if (d) out.docs[id] = d; }
  return out;
}

/** Fills an empty store, and after a release brings what is newer in the seed than in the store. */
export function plantSeed(store, file) {
  const seed = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)));
  let planted = 0;
  for (const [id, set] of Object.entries(seed.sets)) {
    if ((store.source(id)?.fetched ?? 0) >= set.fetched) continue;
    const rows = Object.entries(set.rows).flatMap(([place, [first, ...values]]) => values.map((v, i) => [place, first + i, v]).filter((r) => r[2] !== null));
    store.save(id, rows, set.updated, set.fetched); planted++;
  }
  for (const [id, doc] of Object.entries(seed.docs)) if ((store.doc(id)?.fetched ?? 0) < doc.fetched) { store.setDoc(id, doc.body, doc.fetched); store.save(`doc:${id}`, [], null, doc.fetched); planted++; }
  return planted;
}
