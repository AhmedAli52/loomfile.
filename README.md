# Loomfile

Convert images, PDFs and data files in the browser. Files are never uploaded: a Content-Security-Policy blocks the page's network requests.

## What it converts
| From | To |
|---|---|
| PNG, JPG, WebP, GIF, BMP, SVG | PNG, JPG, WebP, BMP, ICO, PDF |
| PDF | PNG, JPG, WebP, BMP, ICO, CSV, TSV, JSON, Excel, Markdown, HTML |
| CSV, TSV, JSON, Excel | CSV, TSV, JSON, Excel, Markdown, HTML, PDF, and images of the PDF |

Also: batch conversion, ZIP download, combine into one PDF, resize, rotate, black and white, and "keep under N KB".

## How it works
- Heavy work runs in a pool of Web Workers, so the page stays responsive and a batch can be cancelled.
- Tables can be previewed and edited before converting. PDF pages can be reordered, rotated, removed or split.
- `src/lib/planner.js`: formats are a graph. A breadth-first search finds the route, for example CSV → table → PDF → pixels → PNG.
- `src/lib/pdfTable.js`: rebuilds table columns from text positions.
- `src/lib/binary.js`: writes BMP and ICO by hand, and binary-searches image quality to meet a size limit.
- The route map on screen is drawn from the same graph the converter runs.

## Run
```bash
npm install
npm test        # engine tests
npm run build   # one self-contained file: docs/index.html (open it directly)
```

WebP is written by the browser where it can, and by a built-in libwebp WebAssembly encoder (`@jsquash/webp`, Apache-2.0) in Safari.

## Limits
- PDF to data needs real text and a simple table, not a scan. Tested on its own PDFs and on tables printed by Chrome. Merged cells and wrapped text will not come through correctly.
- Excel: first sheet only; dates appear as numbers.
- Animated images: first frame only.
- Non-Latin text in table PDFs is drawn as a picture.
