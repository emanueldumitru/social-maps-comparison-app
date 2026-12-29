// The sheets of the relief model. A height map stores positions in one of these
// lists: 0 is the first value, 1 the second, and 1.5 is halfway between them.

export const LAYERS = {
  /** Mountain countries, and the world as a whole. */
  high: [0, 100, 200, 350, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 6000, 8850],
  /** Hill countries. */
  mid: [0, 25, 50, 100, 150, 200, 300, 400, 500, 650, 800, 1000, 1300, 1700, 4000],
  /** Flat countries. */
  low: [0, 5, 10, 20, 30, 45, 60, 80, 100, 130, 170, 220, 300, 400, 1500],
  /** Oceans, downwards. */
  sea: [0, -50, -200, -1000, -2000, -3000, -3500, -4000, -4500, -5000, -5500, -6000, -7000, -8000, -11000]
};

export const LAYER_STEPS = 14;

/** Height in metres → position in the list (0 … 14). */
export function toLayer(h, levels) {
  const down = levels[levels.length - 1] < 0;
  const v = down ? -h : h;
  const at = (i) => (down ? -levels[i] : levels[i]);
  if (v <= at(0)) return 0;
  for (let i = 1; i < levels.length; i++) if (v < at(i)) return i - 1 + (v - at(i - 1)) / (at(i) - at(i - 1));
  return levels.length - 1;
}

/** Position in the list → height in metres. */
export function fromLayer(x, levels) {
  const i = Math.max(0, Math.min(levels.length - 2, Math.floor(x)));
  return levels[i] + (levels[i + 1] - levels[i]) * Math.min(1, x - i);
}

/** The list that shows a place best, from how high its high ground is. */
export const pickLayers = (high) => (high > 1500 ? 'high' : high > 380 ? 'mid' : 'low');
