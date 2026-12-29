// One SQLite file with four small tables. node:sqlite is built into Node, so there
// is nothing to install.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS source (
  id TEXT PRIMARY KEY,        -- a set of figures, e.g. 'wb:SP.POP.TOTL'
  updated TEXT,               -- the date the publisher gives
  fetched INTEGER,            -- when it was last fetched (ms)
  tried INTEGER,              -- when a fetch was last tried
  error TEXT                  -- why the last try failed, or null
) STRICT;
CREATE TABLE IF NOT EXISTS value (
  source TEXT NOT NULL, place TEXT NOT NULL, year INTEGER NOT NULL, value REAL NOT NULL,
  PRIMARY KEY (source, place, year)
) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS doc (
  id TEXT PRIMARY KEY,        -- one answer from an API, e.g. 'weather:ROU'
  body TEXT NOT NULL, fetched INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS file (
  id TEXT PRIMARY KEY, body BLOB NOT NULL, type TEXT NOT NULL, fetched INTEGER NOT NULL
) STRICT;
`;

export function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'terra-scale.db');
  let db;
  try { db = new DatabaseSync(file); db.exec(SCHEMA); } catch (error) {
    // A damaged file is only a cache: put it aside and start again from the seed.
    try { db?.close(); } catch { /* already closed */ }
    fs.renameSync(file, `${file}.broken-${Date.now()}`);
    db = new DatabaseSync(file); db.exec(SCHEMA);
    console.warn(`terra-scale: the database could not be read and was started again (${error.message})`);
  }
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000;');
  const q = {
    source: db.prepare('SELECT * FROM source WHERE id = ?'),
    sources: db.prepare('SELECT * FROM source'),
    good: db.prepare(`INSERT INTO source (id, updated, fetched, tried, error) VALUES (?1, ?2, ?3, ?3, NULL) ON CONFLICT (id) DO UPDATE SET updated = ?2, fetched = ?3, tried = ?3, error = NULL`),
    bad: db.prepare(`INSERT INTO source (id, tried, error) VALUES (?1, ?2, ?3) ON CONFLICT (id) DO UPDATE SET tried = ?2, error = ?3`),
    clear: db.prepare('DELETE FROM value WHERE source = ?'),
    put: db.prepare('INSERT OR REPLACE INTO value (source, place, year, value) VALUES (?, ?, ?, ?)'),
    latest: db.prepare('SELECT v.place, v.year, v.value FROM value v JOIN (SELECT place, max(year) AS year FROM value WHERE source = ?1 GROUP BY place) m ON m.place = v.place AND m.year = v.year WHERE v.source = ?1'),
    series: db.prepare('SELECT year, value FROM value WHERE source = ? AND place = ? ORDER BY year'),
    count: db.prepare('SELECT count(*) AS n FROM value WHERE source = ?'),
    doc: db.prepare('SELECT body, fetched FROM doc WHERE id = ?'),
    setDoc: db.prepare('INSERT OR REPLACE INTO doc (id, body, fetched) VALUES (?, ?, ?)'),
    file: db.prepare('SELECT body, type, fetched FROM file WHERE id = ?'),
    setFile: db.prepare('INSERT OR REPLACE INTO file (id, body, type, fetched) VALUES (?, ?, ?, ?)')
  };
  return {
    source: (id) => q.source.get(id) ?? null,
    sources: () => q.sources.all(),
    failed: (id, message, now = Date.now()) => { q.bad.run(id, now, String(message).slice(0, 300)); },
    /** Replaces a set of figures in one go: readers see the old ones or the new ones. */
    save(id, rows, updated = null, now = Date.now()) {
      db.exec('BEGIN IMMEDIATE');
      try { q.clear.run(id); for (const [place, year, value] of rows) q.put.run(id, place, year, value); q.good.run(id, updated, now); db.exec('COMMIT'); } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    count: (id) => q.count.get(id).n,
    latest: (id) => q.latest.all(id),
    series: (id, place) => q.series.all(id, place),
    doc(id) { const r = q.doc.get(id); return r ? { body: JSON.parse(r.body), fetched: r.fetched } : null; },
    setDoc: (id, body, now = Date.now()) => { q.setDoc.run(id, JSON.stringify(body), now); },
    file: (id) => q.file.get(id) ?? null,
    setFile: (id, body, type, now = Date.now()) => { q.setFile.run(id, body, type, now); },
    close: () => db.close()
  };
}
