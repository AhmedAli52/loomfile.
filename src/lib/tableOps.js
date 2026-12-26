// Edits used by the preview editor. Each returns a new table and leaves the old one alone.
export const setCell = (rows, r, c, value) => rows.map((row, y) => (y === r ? row.map((v, x) => (x === c ? value : v)) : row));
export const dropColumn = (rows, c) => (rows[0].length > 1 ? rows.map((row) => row.filter((_, x) => x !== c)) : rows);
export const dropRow = (rows, r) => (r > 0 ? rows.filter((_, y) => y !== r) : rows);

/** Sorts the body by one column. Numbers sort as numbers. */
export function sortBy([head, ...body], c, direction = 1) {
  const order = new Intl.Collator(undefined, { numeric: true });
  return [head, ...body.toSorted((a, b) => direction * order.compare(a[c] ?? '', b[c] ?? ''))];
}

/** Row numbers (in the full table) whose text contains the query. The header is not included. */
export function matching(rows, query) {
  const q = query.trim().toLowerCase();
  return rows.map((_, i) => i).slice(1).filter((i) => !q || rows[i].some((v) => v.toLowerCase().includes(q)));
}

/** Makes every row the same width, so the grid has no holes. */
export function square(rows) {
  const width = rows.reduce((max, r) => Math.max(max, r.length), 0);
  return rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
}
