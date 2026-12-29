// Where the page's own files are. In a build every address carries the version of the
// files (vite.config.js works it out), so a browser can keep them for good and still
// gets the new ones after a release.
const BASE = import.meta.env?.BASE_URL ?? './', VERSION = import.meta.env?.VITE_FILES;

export const asset = (path) => `${BASE}${path}${VERSION ? `?v=${VERSION}` : ''}`;
