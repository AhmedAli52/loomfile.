/** A table is an array of rows of strings. The first row is the header. */
export function parseDelimited(text, delimiter) {
  const src = text.replace(/^\uFEFF/, '');
  const sep = delimiter ?? sniff(src);
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      rows.push([...row, cell]); row = []; cell = '';
    } else cell += c;
  }
  if (quoted) throw new Error('The file has a quote that is never closed.');
  if (cell !== '' || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

function sniff(text) {
  const first = text.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
  return [',', ';', '\t', '|'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
}

export const toDelimited = (rows, sep = ',') => rows
  .map((r) => r.map((v) => (v.includes(sep) || /["\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)).join(sep))
  .join('\n') + '\n';

export function fromJson(text) {
  const data = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!Array.isArray(data) || !data.length) throw new Error('JSON must be a non-empty list of rows.');
  if (data.every(Array.isArray)) return data.map((r) => r.map(show));
  if (!data.every((r) => r && typeof r === 'object' && !Array.isArray(r))) throw new Error('Every JSON row must be an object.');
  const keys = [...new Set(data.flatMap(Object.keys))];
  return [keys, ...data.map((r) => keys.map((k) => show(r[k])))];
}
const show = (v) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export const toJson = ([head, ...body]) =>
  JSON.stringify(body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? '']))), null, 2);

export const toMarkdown = ([head, ...body]) => {
  const line = (r) => `| ${head.map((_, i) => (r[i] ?? '').replaceAll('|', '\\|').replace(/\r?\n/g, ' ')).join(' | ')} |`;
  return [line(head), `|${head.map(() => ' --- ').join('|')}|`, ...body.map(line)].join('\n') + '\n';
};

export const escapeXml = (v) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export const toHtml = ([head, ...body]) => {
  const tr = (r, tag) => `<tr>${head.map((_, i) => `<${tag} dir="auto">${escapeXml(r[i] ?? '')}</${tag}>`).join('')}</tr>`;
  return `<!DOCTYPE html><meta charset="utf-8"><style>table{border-collapse:collapse;font:14px system-ui}td,th{border:1px solid #ccc;padding:6px 10px}</style><table>${tr(head, 'th')}${body.map((r) => tr(r, 'td')).join('')}</table>\n`;
};
