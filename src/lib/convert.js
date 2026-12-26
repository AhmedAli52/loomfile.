// The page side: plans each step and hands the heavy work to background workers.
import * as pdfjs from 'pdfjs-dist';
import PdfWorker from 'pdfjs-dist/build/pdf.worker.mjs?worker&inline';
import JobWorker from './worker.js?worker&inline';
import { FORMATS } from './formats.js';
import { createPool } from './pool.js';
import { pdfToTable } from './pdfTable.js';

const MAX_SIDE = 8192;
const MAX_PAGES = 40; // every page is held in memory

pdfjs.GlobalWorkerOptions.workerPort = new PdfWorker();
export const pool = createPool(() => new JobWorker(), Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)));

function canvasOf(width, height) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  return c;
}

/** Decoding stays on the page: only an <img> can read SVG, and it applies photo rotation data. */
async function decode(bytes, format) {
  const url = URL.createObjectURL(new Blob([bytes], { type: FORMATS[format].mime }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth || 1024, h = img.naturalHeight || 1024;
    const k = Math.min(1, MAX_SIDE / Math.max(w, h));
    const c = canvasOf(w * k, h * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await createImageBitmap(c);
  } catch {
    throw new Error('This image could not be read. It may be damaged.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

// pdf.js takes ownership of what it is given, so it gets a copy.
export const openPdf = (bytes) => pdfjs.getDocument({ data: bytes.slice() }).promise;

export async function renderPage(doc, n, maxSide) {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(2, maxSide / Math.max(base.width, base.height)) });
  const c = canvasOf(viewport.width, viewport.height);
  await page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport }).promise;
  return c;
}

async function renderPdf(bytes, notes, progress) {
  const doc = await openPdf(bytes);
  const count = Math.min(doc.numPages, MAX_PAGES);
  if (doc.numPages > MAX_PAGES) notes.push(`Only the first ${MAX_PAGES} pages were converted.`);
  const pages = [];
  for (let n = 1; n <= count; n++) {
    pages.push(await createImageBitmap(await renderPage(doc, n, MAX_SIDE)));
    progress(n / count);
  }
  return pages;
}

async function tableFromPdf(bytes, notes) {
  const rows = await pdfToTable(await openPdf(bytes));
  if (rows.skipped) notes.push(`${rows.skipped} line(s) outside the table were left out. Check the result.`);
  return rows;
}

async function step(value, from, to, action, o, notes, progress) {
  const work = async (job, args, transfer) => {
    const done = await pool.run(job, args, transfer);
    notes.push(...done.notes);
    return done.value;
  };
  if (action === 'decode') return [await decode(value, from)];
  if (action === 'render pages') return renderPdf(value, notes, progress);
  if (action === 'find the table') return tableFromPdf(value, notes);
  if (action === 'parse') return work('parse', { bytes: value, format: from });
  if (action === 'write') return work('write', { rows: value, format: to });
  if (to === 'pdf') return work('imagesPdf', { sources: value, options: o }, value);
  const out = [];
  for (const source of value) {
    out.push(await work('image', { source, format: to, options: o }, [source]));
    progress(out.length / value.length);
  }
  return out;
}

/** The rows of a data file or PDF, for the preview editor. */
export async function loadTable(bytes, format) {
  const notes = [];
  if (format === 'pdf') return tableFromPdf(bytes, notes);
  return (await pool.run('parse', { bytes, format })).value;
}

export const applyPages = async (bytes, plan) => (await pool.run('pages', { bytes, plan })).value;
export const mergePdfs = async (buffers) => new Blob([(await pool.run('merge', { buffers })).value], { type: 'application/pdf' });

/** Returns { files: [{ name, blob }], notes }. `input` is file bytes, or rows when the route starts at "table". */
export async function runRoute(input, route, edges, name, options, progress = () => {}) {
  let value = input;
  const notes = [];
  const steps = route.length - 1;
  for (let i = 0; i < steps; i++) {
    const [from, to] = [route[i], route[i + 1]];
    const action = edges.find(([a, b]) => a === from && b === to)[2];
    value = await step(value, from, to, action, options, notes, (part) => progress((i + part) / steps));
    progress((i + 1) / steps);
  }
  const format = route.at(-1);
  const parts = Array.isArray(value) ? value : [value];
  const stem = name.replace(/\.[^.]+$/, '');
  return {
    notes,
    files: parts.map((part, i) => ({
      name: `${stem}${parts.length > 1 ? `-page-${i + 1}` : ''}.${format}`,
      blob: new Blob([part], { type: FORMATS[format].mime }),
    })),
  };
}
