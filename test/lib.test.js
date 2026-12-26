import test from 'node:test';
import assert from 'node:assert/strict';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { planRoute, targetsFor, lossesFor } from '../src/lib/planner.js';
import { detectFormat } from '../src/lib/formats.js';
import { parseDelimited, toDelimited, fromJson, toJson, toHtml } from '../src/lib/table.js';
import { readXlsx, writeXlsx } from '../src/lib/xlsx.js';
import { tableToPdf, pdfToTable, isLatin } from '../src/lib/pdfTable.js';
import { encodeIco, fitUnder } from '../src/lib/binary.js';

const rows = [['name', 'note', 'qty'], ['Sara', 'likes "tea", a lot', '2'], ['Bilal', '', '10'], ['Very long name indeed', 'x', ''], ['Only name', '', ''], ['', '', '7'], ['007', 'end', '1.50']];
const open = (bytes) => getDocument({ data: bytes.slice(), verbosity: 0 }).promise;

test('planner finds direct and multi-step routes', () => {
  assert.deepEqual(planRoute('png', 'jpg'), ['png', 'pixels', 'jpg']);
  assert.deepEqual(planRoute('csv', 'png'), ['csv', 'table', 'pdf', 'pixels', 'png']);
  assert.equal(planRoute('pdf', 'pdf'), null);
  assert.equal(planRoute('png', 'csv'), null);
  assert.ok(targetsFor('pdf').includes('xlsx'));
  assert.ok(lossesFor(planRoute('png', 'jpg')).some((n) => n.includes('background')));
});

test('format is read from the bytes, not only the name', () => {
  assert.equal(detectFormat('wrong.jpg', new Uint8Array([0x89, 80, 78, 71])), 'png');
  assert.equal(detectFormat('a.exe', new Uint8Array([1, 2])), null);
});

test('CSV handles quotes, separators, BOM and line breaks', () => {
  assert.deepEqual(parseDelimited('\uFEFFa;b\r\n"x;\ny";2\r\n'), [['a', 'b'], ['x;\ny', '2']]);
  assert.deepEqual(parseDelimited(toDelimited(rows)), rows);
  assert.throws(() => parseDelimited('a,"b'), /quote/);
});

test('JSON and HTML', () => {
  assert.deepEqual(fromJson(toJson(rows)), rows);
  assert.deepEqual(fromJson('[{"a":1},{"b":{"c":2}}]'), [['a', 'b'], ['1', ''], ['', '{"c":2}']]);
  assert.ok(toHtml([['<script>']]).includes('&lt;script&gt;'));
});

test('Excel round trip keeps values and empty cells', () => {
  assert.deepEqual(readXlsx(writeXlsx(rows)), rows);
});

test('CSV to PDF to CSV returns the same rows across pages', async () => {
  const many = [rows[0], ...Array.from({ length: 70 }, (_, i) => [`item ${i}`, i % 3 ? 'ok value' : '', String(i)])];
  const doc = await open(await tableToPdf(many));
  assert.ok(doc.numPages > 1);
  assert.deepEqual(await pdfToTable(doc), many);
  assert.deepEqual(await pdfToTable(await open(await tableToPdf(rows))), rows);
});

test('non-Latin text is detected', async () => {
  assert.equal(await isLatin(rows), true);
  assert.equal(await isLatin([['نام']]), false);
});

test('ICO header and size fitting', async () => {
  const ico = encodeIco([{ size: 256, png: new Uint8Array(5) }]);
  assert.equal(ico.length, 27);
  const fit = await fitUnder(async (q, s) => new Uint8Array(Math.round(1000 * q * s)), 500);
  assert.ok(fit.bytes.length <= 500 && fit.quality > 0.45);
});

test('Excel files from other programs: shared strings and empty cells', async () => {
  const { zipSync, strToU8 } = await import('fflate');
  const bytes = zipSync({
    'xl/sharedStrings.xml': strToU8('<sst><si><t>name</t></si><si><r><t>Sa</t></r><r><t>ra &amp; co</t></r></si></sst>'),
    'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="1"/><c r="C1"><v>3</v></c></row><row r="2"/><row r="3"><c r="A3" t="s"><v>1</v></c></row></sheetData></worksheet>'),
  });
  assert.deepEqual(readXlsx(bytes), [['name', '', '3'], ['Sara & co', '', '']]);
});

test('table edits', async () => {
  const { setCell, dropColumn, dropRow, sortBy, matching, square } = await import('../src/lib/tableOps.js');
  const t = [['n', 'qty'], ['b', '10'], ['a', '9']];
  assert.deepEqual(sortBy(t, 1)[1], ['a', '9']);
  assert.deepEqual(setCell(t, 1, 0, 'z')[1], ['z', '10']);
  assert.deepEqual(dropColumn(t, 0), [['qty'], ['10'], ['9']]);
  assert.equal(dropRow(t, 0).length, 3);
  assert.deepEqual(matching(t, 'A'), [2]);
  assert.deepEqual(square([['a', 'b'], ['1']]), [['a', 'b'], ['1', '']]);
  assert.equal(t[1][0], 'b');
});

test('PDF pages can be reordered, rotated and removed', async () => {
  const lib = await import('pdf-lib');
  const { buildPages, mergeAll } = await import('../src/lib/pages.js');
  const doc = await lib.PDFDocument.create();
  [100, 200, 300].forEach((w) => doc.addPage([w, 400]));
  const out = await lib.PDFDocument.load(await buildPages(await doc.save(), [{ index: 2, rotate: 90 }, { index: 0, rotate: 0 }], lib));
  assert.deepEqual(out.getPages().map((p) => [p.getWidth(), p.getRotation().angle]), [[300, 90], [100, 0]]);
  await assert.rejects(buildPages(await doc.save(), [], lib), /one page/);
  assert.equal((await lib.PDFDocument.load(await mergeAll([await doc.save(), await doc.save()], lib))).getPageCount(), 6);
});

test('worker pool runs jobs in turn and can cancel them', async () => {
  const { createPool } = await import('../src/lib/pool.js');
  const fake = () => {
    const w = { terminate() {}, postMessage({ id, job, args }) { if (job === 'echo') queueMicrotask(() => w.onmessage({ data: { id, result: args } })); } };
    return w;
  };
  const pool = createPool(fake, 1);
  assert.deepEqual(await Promise.all([pool.run('echo', 1), pool.run('echo', 2)]), [1, 2]);
  const stuck = [pool.run('hang'), pool.run('hang')];
  pool.cancelAll();
  for (const p of stuck) await assert.rejects(p, /Cancelled/);
  assert.equal(await pool.run('echo', 3), 3);
});

test('an edited table can still reach every target of its PDF', () => {
  for (const to of targetsFor('pdf')) assert.ok(planRoute('table', to), to);
});
