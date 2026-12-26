/** Builds a new PDF from chosen pages. `plan` is [{ index, rotate }] in the wanted order. */
export async function buildPages(bytes, plan, { PDFDocument, degrees }) {
  if (!plan.length) throw new Error('Keep at least one page.');
  const source = await PDFDocument.load(bytes);
  const out = await PDFDocument.create();
  const copies = await out.copyPages(source, plan.map((p) => p.index));
  copies.forEach((page, i) => {
    page.setRotation(degrees((page.getRotation().angle + plan[i].rotate) % 360));
    out.addPage(page);
  });
  return out.save();
}

export async function mergeAll(buffers, { PDFDocument }) {
  const out = await PDFDocument.create();
  for (const bytes of buffers) {
    const source = await PDFDocument.load(bytes);
    (await out.copyPages(source, source.getPageIndices())).forEach((p) => out.addPage(p));
  }
  return out.save();
}
