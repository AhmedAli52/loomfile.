import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const SIZE = 10, LINE = 18, PAD = 8, MARGIN = 36, GAP = 16;

/** True when the built-in PDF font can write every character. */
export async function isLatin(rows) {
  const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
  try { rows.forEach((r) => r.forEach((v) => font.encodeText(v.replace(/\s+/g, ' ')))); return true; } catch { return false; }
}

/** Selectable-text table. The page grows to fit the widest row, so no value is cut or wrapped. */
export async function tableToPdf(rows) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const clean = rows.map((r) => r.map((v) => v.replace(/\s+/g, ' ').trim()));
  const count = Math.max(...clean.map((r) => r.length));
  const widths = Array.from({ length: count }, (_, i) =>
    Math.max(12, ...clean.map((r, y) => (y ? font : bold).widthOfTextAtSize(r[i] ?? '', SIZE))) + GAP);
  const pageW = Math.max(842, widths.reduce((a, b) => a + b, 0) + MARGIN * 2);
  const pageH = 595;
  const perPage = Math.floor((pageH - MARGIN * 2) / LINE) - 1;
  const [head, ...body] = clean;
  for (let start = 0; start === 0 || start < body.length; start += perPage) {
    const page = doc.addPage([pageW, pageH]);
    [head, ...body.slice(start, start + perPage)].forEach((row, y) => {
      const top = pageH - MARGIN - y * LINE;
      if (!y) page.drawRectangle({ x: MARGIN - PAD, y: top - 5, width: pageW - (MARGIN - PAD) * 2, height: LINE, color: rgb(0.92, 0.93, 0.96) });
      let x = MARGIN;
      row.forEach((v, i) => {
        if (v) page.drawText(v, { x, y: top, size: SIZE, font: y ? font : bold });
        x += widths[i];
      });
    });
  }
  return doc.save();
}

/** Rebuilds rows and columns from where the text sits. `doc` is an open pdf.js document. */
export async function pdfToTable(doc) {
  const lines = [];
  let header = '';
  for (let n = 1; n <= doc.numPages; n++) {
    const { items } = await (await doc.getPage(n)).getTextContent();
    const cells = items.filter((i) => i.str.trim())
      .map((i) => ({ text: i.str, x: i.transform[4], y: i.transform[5], end: i.transform[4] + i.width }))
      .sort((a, b) => b.y - a.y || a.x - b.x);
    const page = [];
    for (const cell of cells) {
      if (page.length && Math.abs(page.at(-1).y - cell.y) < 3) page.at(-1).cells.push(cell);
      else page.push({ y: cell.y, cells: [cell] });
    }
    for (const line of page) {
      line.cells.sort((a, b) => a.x - b.x);
      line.cells = line.cells.reduce((out, c) => {
        const last = out.at(-1);
        if (last && c.x - last.end < 7) { last.text += (c.x - last.end > 1 ? ' ' : '') + c.text; last.end = c.end; }
        else out.push({ ...c });
        return out;
      }, []);
    }
    const signature = (l) => l.cells.map((c) => c.text.trim()).join('\u0001');
    if (n === 1 && page.length) header = signature(page[0]);
    page.forEach((l, i) => { l.page = n; l.repeat = n > 1 && i === 0 && signature(l) === header; });
    lines.push(...page);
  }
  if (!lines.length) throw new Error('No text in this PDF. It is probably a scan.');

  // The table is the biggest block of evenly spaced lines on each page. Titles, page headers
  // and footers sit further away, so they fall into other blocks and are left out.
  const gaps = lines.slice(1).map((l, i) => (l.page === lines[i].page ? lines[i].y - l.y : 0)).filter((g) => g > 0).sort((a, b) => a - b);
  const step = gaps[Math.floor(gaps.length / 2)] ?? 0;
  const blocks = [];
  for (const l of lines) {
    const block = blocks.at(-1), last = block?.at(-1);
    if (last && last.page === l.page && last.y - l.y <= step * 1.8) block.push(l);
    else blocks.push([l]);
  }
  const best = new Map();
  for (const b of blocks) if (!best.has(b[0].page) || b.length > best.get(b[0].page).length) best.set(b[0].page, b);
  // A header row has several cells, so single lines above it are dates or titles.
  const table = [...best.values()].flatMap((b) => b.slice(Math.max(0, b.findIndex((l) => l.cells.length > 1))));
  const skipped = lines.length - table.length;
  const kept = table.filter((l) => !l.repeat);

  // Columns are the horizontal bands covered by cells.
  const spans = kept.filter((l) => l.cells.length > 1).flatMap((l) => l.cells).sort((a, b) => a.x - b.x);
  if (!spans.length) throw new Error('No table found in this PDF.');
  const bands = [];
  for (const s of spans) {
    const last = bands.at(-1);
    if (last && s.x <= last.end + 2) last.end = Math.max(last.end, s.end);
    else bands.push({ x: s.x, end: s.end });
  }

  const rows = kept.map((l) => {
    const row = bands.map(() => '');
    for (const c of l.cells) {
      let i = bands.findLastIndex((b) => c.x >= b.x - 2);
      if (i < 0) i = 0;
      row[i] = row[i] ? `${row[i]} ${c.text.trim()}` : c.text.trim();
    }
    return row;
  });
  Object.defineProperty(rows, 'skipped', { value: skipped });
  return rows;
}
