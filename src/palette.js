// One palette for the whole site: the legend of a school wall map. Water runs from
// pale shelf to deep blue, land climbs from lowland green over yellow and ochre to
// snow. The two places being compared are painted over it: the first vermilion, the
// second ultramarine, in every chart, by day and by night.
import { oklch, scale, toHex } from './colour.js';

const DAY = {
  sea: [[0.93, 0.045, 208], [0.87, 0.07, 212], [0.79, 0.095, 220], [0.7, 0.115, 230], [0.62, 0.125, 238], [0.55, 0.13, 246], [0.47, 0.13, 254]],
  land: [[0.87, 0.1, 138], [0.89, 0.1, 124], [0.92, 0.1, 108], [0.93, 0.09, 95], [0.88, 0.095, 80], [0.81, 0.095, 64], [0.79, 0.07, 48], [0.9, 0.03, 60], [0.985, 0.006, 90]],
  a: [[0.585, 0.215, 30], [0.635, 0.222, 32], [0.69, 0.2, 36], [0.76, 0.155, 42], [0.85, 0.1, 52], [0.93, 0.05, 65], [0.98, 0.015, 80]],
  b: [[0.4, 0.2, 267], [0.46, 0.205, 267], [0.54, 0.185, 266], [0.65, 0.145, 263], [0.77, 0.095, 258], [0.89, 0.045, 250], [0.97, 0.012, 240]],
  // Gold, because neither of the two places is: they must stand out from every scale.
  heat: [[0.965, 0.025, 102], [0.93, 0.085, 100], [0.86, 0.14, 93], [0.75, 0.145, 82], [0.61, 0.125, 72], [0.46, 0.095, 64], [0.33, 0.06, 58]],
  sky: [0.93, 0.03, 220], ground: [0.78, 0.045, 235], shade: [0.76, 0.075, 260], line: [0.98, 0.02, 210], none: [0.86, 0.012, 220], gain: 0.76, ink: [0.25, 0.06, 262]
};

const NIGHT = {
  sea: [[0.5, 0.075, 225], [0.44, 0.08, 232], [0.385, 0.082, 240], [0.335, 0.08, 248], [0.29, 0.075, 255], [0.255, 0.068, 260], [0.22, 0.06, 264]],
  land: [[0.5, 0.06, 165], [0.53, 0.062, 150], [0.57, 0.066, 130], [0.6, 0.068, 110], [0.6, 0.066, 85], [0.57, 0.062, 62], [0.58, 0.045, 45], [0.7, 0.02, 60], [0.84, 0.008, 90]],
  a: [[0.63, 0.21, 31], [0.68, 0.205, 33], [0.735, 0.18, 38], [0.8, 0.135, 45], [0.875, 0.085, 55], [0.94, 0.04, 65], [0.98, 0.012, 80]],
  b: [[0.64, 0.15, 258], [0.69, 0.14, 256], [0.745, 0.118, 253], [0.81, 0.088, 250], [0.88, 0.055, 246], [0.94, 0.026, 240], [0.98, 0.01, 235]],
  heat: [[0.33, 0.035, 75], [0.41, 0.065, 76], [0.51, 0.095, 79], [0.62, 0.125, 83], [0.74, 0.145, 89], [0.85, 0.135, 95], [0.95, 0.08, 102]],
  sky: [0.8, 0.05, 245], ground: [0.45, 0.06, 265], shade: [0.55, 0.08, 265], line: [0.72, 0.06, 225], none: [0.42, 0.02, 245], gain: 0.8, ink: [0.12, 0.03, 262]
};

export const PALETTES = { day: DAY, night: NIGHT };

export const colours = (name) => {
  const p = PALETTES[name];
  return {
    sea: scale(p.sea, 15), land: scale(p.land, 15), a: scale(p.a, 15), b: scale(p.b, 15), heat: scale(p.heat, 9),
    sky: oklch(...p.sky), ground: oklch(...p.ground), shade: oklch(...p.shade), line: oklch(...p.line), none: oklch(...p.none), ink: oklch(...p.ink), gain: p.gain
  };
};

export const hex = (stop) => toHex(oklch(...stop));
