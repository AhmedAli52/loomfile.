export const FORMATS = {
  png: { label: 'PNG', kind: 'image', mime: 'image/png', in: true, out: true },
  jpg: { label: 'JPG', kind: 'image', mime: 'image/jpeg', in: true, out: true, lossy: true },
  webp: { label: 'WebP', kind: 'image', mime: 'image/webp', in: true, out: true, lossy: true },
  gif: { label: 'GIF', kind: 'image', mime: 'image/gif', in: true },
  bmp: { label: 'BMP', kind: 'image', mime: 'image/bmp', in: true, out: true },
  svg: { label: 'SVG', kind: 'image', mime: 'image/svg+xml', in: true },
  ico: { label: 'ICO', kind: 'image', mime: 'image/x-icon', out: true },
  pdf: { label: 'PDF', kind: 'document', mime: 'application/pdf', in: true, out: true },
  csv: { label: 'CSV', kind: 'data', mime: 'text/csv', in: true, out: true },
  tsv: { label: 'TSV', kind: 'data', mime: 'text/tab-separated-values', in: true, out: true },
  json: { label: 'JSON', kind: 'data', mime: 'application/json', in: true, out: true },
  xlsx: { label: 'Excel', kind: 'data', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', in: true, out: true },
  md: { label: 'Markdown', kind: 'data', mime: 'text/markdown', out: true },
  html: { label: 'HTML', kind: 'data', mime: 'text/html', out: true },
};

/** Reads the first bytes, so a wrongly named file is still handled correctly. */
export function detectFormat(name, bytes) {
  const head = String.fromCharCode(...bytes.slice(0, 12));
  if (head.startsWith('\x89PNG')) return 'png';
  if (head.startsWith('\xff\xd8\xff')) return 'jpg';
  if (head.startsWith('GIF8')) return 'gif';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'webp';
  if (head.startsWith('%PDF')) return 'pdf';
  if (head.startsWith('BM') && /\.bmp$/i.test(name)) return 'bmp';
  const ext = name.toLowerCase().split('.').pop().replace('jpeg', 'jpg');
  return ['svg', 'csv', 'tsv', 'json', 'xlsx', 'bmp'].includes(ext) ? ext : null;
}
