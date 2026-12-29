// Where the page's own files are, and how it gets them. In a build every address carries
// the version of the files (vite.config.js works it out), so a browser can keep them for
// good and still gets the new ones after a release.
const BASE = import.meta.env?.BASE_URL ?? './', VERSION = import.meta.env?.VITE_FILES;
const shared = new Map();

export const asset = (path) => `${BASE}${path}${VERSION ? `?v=${VERSION}` : ''}`;

/** One of the page's files, as a Response. The head of the page has already asked for the largest
    ones, and two parts that want the same file share one download: Safari would fetch it twice. */
export async function file(path) {
  const started = globalThis.early?.[path];
  if (started) { delete globalThis.early[path]; return started; }
  if (!shared.has(path)) {
    const job = fetch(asset(path)).then((r) => { if (!r.ok) throw new Error(`${path}: ${r.status}`); return r.blob(); });
    shared.set(path, job); job.catch(() => shared.delete(path));
    if (shared.size > 8) shared.delete(shared.keys().next().value);
  }
  return new Response(await shared.get(path));
}
