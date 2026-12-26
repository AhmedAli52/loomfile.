import { FORMATS } from './formats.js';

// The format map. Every conversion is a path through this graph.
// "pixels" and "table" are in-memory forms shared by many formats.
export const EDGES = [
  ...['png', 'jpg', 'webp', 'gif', 'bmp', 'svg'].map((f) => [f, 'pixels', 'decode']),
  ...['png', 'jpg', 'webp', 'bmp', 'ico', 'pdf'].map((f) => ['pixels', f, 'encode']),
  ['pdf', 'pixels', 'render pages'],
  ['pdf', 'table', 'find the table'],
  ...['csv', 'tsv', 'json', 'xlsx'].map((f) => [f, 'table', 'parse']),
  ...['csv', 'tsv', 'json', 'xlsx', 'md', 'html', 'pdf'].map((f) => ['table', f, 'write']),
];

/** Shortest route (breadth-first search). Returns node names, or null. */
export function planRoute(from, to) {
  if (from === to && (from === 'pdf' || !FORMATS[to]?.out)) return null;
  const queue = [[from]];
  const seen = new Set();
  while (queue.length) {
    const path = queue.shift();
    for (const [a, b] of EDGES) {
      if (a !== path.at(-1) || seen.has(b)) continue;
      // A PDF made from a picture holds no text, so there is no table to find in it.
      if (b === 'table' && path.includes('pixels')) continue;
      if (b === to) return [...path, b];
      seen.add(b);
      queue.push([...path, b]);
    }
  }
  return null;
}

export const targetsFor = (from) => Object.keys(FORMATS).filter((to) => FORMATS[to].out && planRoute(from, to));

/** Plain warnings about what a route cannot keep. */
export function lossesFor(route) {
  const [from, to] = [route[0], route.at(-1)];
  const notes = [];
  if (from === 'gif') notes.push('Only the first frame of an animation is kept.');
  if (from === 'svg') notes.push('Vector shapes become pixels.');
  if (to === 'jpg') notes.push('Transparent areas are filled with your background colour.');
  if (FORMATS[to].lossy) notes.push('Some image detail is discarded.');
  if (from === 'pdf' && route[1] === 'table') notes.push('Works on PDFs with real text, not scans.');
  if (from === 'xlsx') notes.push('Only the first sheet is read; formulas give their saved values.');
  if (route.includes('pixels') && from !== 'svg' && from !== 'pdf') notes.push('Photo metadata such as location is removed.');
  return notes;
}
