import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import { escapeXml } from './table.js';

const unxml = (s) => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, e) => (e[0] === '#'
  ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1))
  : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()]));
const textOf = (xml) => unxml([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
const column = (ref) => [...ref.match(/^[A-Z]+/)[0]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const letters = (i) => (i < 26 ? '' : letters(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

export function readXlsx(bytes) {
  const zip = unzipSync(bytes);
  const read = (p) => (zip[p] ? strFromU8(zip[p]) : '');
  const sheet = Object.keys(zip).filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/.test(p)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))[0];
  if (!sheet) throw new Error('No worksheet found in this Excel file.');
  const shared = [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const rows = [...read(sheet).matchAll(/<row[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map(([, body = '']) => {
    const row = [];
    for (const [, attrs, inner = ''] of body.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attrs.match(/r="([A-Z]+\d+)"/)?.[1];
      const type = attrs.match(/t="(\w+)"/)?.[1];
      const value = unxml(inner.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '');
      row[ref ? column(ref) : row.length] = type === 's' ? shared[+value] : type === 'inlineStr' ? textOf(inner) : value;
    }
    return Array.from(row, (v) => v ?? '');
  });
  const width = Math.max(0, ...rows.map((r) => r.length));
  return rows.filter((r) => r.some(Boolean)).map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
}

export function writeXlsx(rows) {
  const xml = (body) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${body}`);
  const ns = 'http://schemas.openxmlformats.org';
  // Plain numbers are stored as numbers so Excel can add them up. "007" and long IDs stay text.
  const numeric = (v) => /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) && v.replace(/\D/g, '').length <= 15;
  const data = rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => (numeric(v) ? `<c r="${letters(x)}${y + 1}"><v>${v}</v></c>` : `<c r="${letters(x)}${y + 1}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(v)}</t></is></c>`)).join('')}</row>`).join('');
  return zipSync({
    '[Content_Types].xml': xml(`<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`),
    '_rels/.rels': xml(`<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': xml(`<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': xml(`<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    'xl/worksheets/sheet1.xml': xml(`<worksheet xmlns="${ns}/spreadsheetml/2006/main"><sheetData>${data}</sheetData></worksheet>`),
  });
}
