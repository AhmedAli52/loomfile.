// Everything that does not need the page: runs inside a Web Worker.
import { PDFDocument, degrees } from 'pdf-lib';
import { FORMATS } from './formats.js';
import { parseDelimited, toDelimited, fromJson, toJson, toMarkdown, toHtml } from './table.js';
import { readXlsx, writeXlsx } from './xlsx.js';
import { isLatin, tableToPdf } from './pdfTable.js';
import { encodeBmp, encodeIco, fitUnder } from './binary.js';
import { encodeWebp } from './webp.js';
import { buildPages, mergeAll } from './pages.js';

const utf8 = new TextEncoder();
const text = (bytes) => new TextDecoder().decode(bytes);
const canvasOf = (w, h) => new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));

/** Resize, rotate, fill and greyscale. */
function edit(source, o, fill, scale = 1) {
  const turned = o.rotate % 180 !== 0;
  const w = turned ? source.height : source.width, h = turned ? source.width : source.height;
  const k = (o.maxWidth ? Math.min(1, o.maxWidth / w) : 1) * scale;
  const c = canvasOf(w * k, h * k);
  const g = c.getContext('2d');
  if (fill) { g.fillStyle = o.background; g.fillRect(0, 0, c.width, c.height); }
  g.translate(c.width / 2, c.height / 2);
  g.rotate((o.rotate * Math.PI) / 180);
  g.drawImage(source, (-source.width * k) / 2, (-source.height * k) / 2, source.width * k, source.height * k);
  if (o.grey) {
    const img = g.getImageData(0, 0, c.width, c.height), d = img.data;
    for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    g.putImageData(img, 0, 0);
  }
  return c;
}

const pixelsOf = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height);

async function canvasBytes(canvas, mime, quality) {
  const blob = await canvas.convertToBlob({ type: mime, quality });
  if (blob.type === mime) return new Uint8Array(await blob.arrayBuffer());
  // Browsers silently return PNG for a format they cannot write. Safari does this for WebP.
  if (mime === 'image/webp') return encodeWebp(pixelsOf(canvas), quality);
  throw new Error(`This browser cannot write ${mime}.`);
}

async function addImagePage(doc, source, o) {
  const page = edit(source, o);
  // JPEG is far smaller and faster for photos, but only PNG keeps transparency.
  const px = pixelsOf(page).data;
  let opaque = true;
  for (let i = 3; opaque && i < px.length; i += 4) opaque = px[i] === 255;
  const img = opaque
    ? await doc.embedJpg(await canvasBytes(page, 'image/jpeg', 0.92))
    : await doc.embedPng(await canvasBytes(page, 'image/png'));
  doc.addPage([img.width, img.height]).drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
}

async function imagesToPdf(sources, o) {
  const doc = await PDFDocument.create();
  for (const source of sources) await addImagePage(doc, source, o);
  return doc.save();
}

async function encodeImage(source, format, o, notes) {
  if (format === 'ico') {
    const images = [];
    for (const size of [16, 32, 48, 256]) {
      const c = canvasOf(size, size), edited = edit(source, o), k = size / Math.max(edited.width, edited.height);
      c.getContext('2d').drawImage(edited, (size - edited.width * k) / 2, (size - edited.height * k) / 2, edited.width * k, edited.height * k);
      images.push({ size, png: await canvasBytes(c, 'image/png') });
    }
    return encodeIco(images);
  }
  if (format === 'bmp') return encodeBmp(pixelsOf(edit(source, o)));
  const { mime, lossy } = FORMATS[format];
  const encode = (quality, scale) => canvasBytes(edit(source, o, format === 'jpg', scale), mime, quality);
  if (lossy && o.targetKb) {
    const best = await fitUnder(encode, o.targetKb * 1024);
    notes.push(`Fitted under ${o.targetKb} KB at quality ${Math.round(best.quality * 100)}%, size ${Math.round(best.scale * 100)}%.`);
    return best.bytes;
  }
  return encode(o.quality / 100, 1);
}

/** For Urdu, Arabic and other scripts: the browser shapes the text, and each page becomes a picture. */
async function pictureTablePdf(rows) {
  const font = '16px system-ui, sans-serif', line = 30, perPage = 34;
  const measure = canvasOf(1, 1).getContext('2d');
  measure.font = font;
  const widths = rows[0].map((_, i) => rows.reduce((max, r) => Math.max(max, measure.measureText(r[i] ?? '').width), 0) + 28);
  const width = Math.min(8192, Math.max(1100, widths.reduce((a, b) => a + b, 40)));
  const [head, ...body] = rows, pages = [];
  for (let start = 0; start === 0 || start < body.length; start += perPage) {
    const c = canvasOf(width, line * (perPage + 2)), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#111';
    [head, ...body.slice(start, start + perPage)].forEach((r, y) => {
      let x = 20;
      g.font = y ? font : `bold ${font}`;
      r.forEach((v, i) => { g.fillText(v.replace(/\s+/g, ' '), x, line * (y + 1)); x += widths[i] ?? 0; });
    });
    pages.push(c);
  }
  return imagesToPdf(pages, { rotate: 0 });
}

const parse = {
  csv: (b) => parseDelimited(text(b)),
  tsv: (b) => parseDelimited(text(b), '\t'),
  json: (b) => fromJson(text(b)),
  xlsx: readXlsx,
};
const write = {
  csv: (r) => utf8.encode(toDelimited(r)),
  tsv: (r) => utf8.encode(toDelimited(r, '\t')),
  json: (r) => utf8.encode(toJson(r)),
  xlsx: writeXlsx,
  md: (r) => utf8.encode(toMarkdown(r)),
  html: (r) => utf8.encode(toHtml(r)),
};

export const jobs = {
  parse({ bytes, format }) {
    const rows = parse[format](bytes);
    if (!rows.length) throw new Error('The file has no rows.');
    return { value: rows, notes: [] };
  },
  async write({ rows, format }) {
    if (format !== 'pdf') return { value: write[format](rows), notes: [] };
    if (await isLatin(rows)) return { value: await tableToPdf(rows), notes: [] };
    return { value: await pictureTablePdf(rows), notes: ['Non-Latin text: the PDF pages are pictures, so the text cannot be selected.'] };
  },
  async image({ source, format, options }) {
    const notes = [];
    return { value: await encodeImage(source, format, options, notes), notes };
  },
  async imagesPdf({ sources, options }) {
    return { value: await imagesToPdf(sources, options), notes: [] };
  },
  async merge({ buffers }) {
    return { value: await mergeAll(buffers, { PDFDocument }), notes: [] };
  },
  async pages({ bytes, plan }) {
    return { value: await buildPages(bytes, plan, { PDFDocument, degrees }), notes: [] };
  },
};
