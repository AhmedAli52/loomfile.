import { useEffect, useState } from 'react';
import { openPdf, renderPage, applyPages } from '../lib/convert.js';

const LIMIT = 100;

export default function PageEditor({ name, bytes, onSave, onSplit, onClose }) {
  const [pages, setPages] = useState(null);
  const [total, setTotal] = useState(0);
  const [dragged, setDragged] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      const doc = await openPdf(bytes);
      if (!live) return;
      setTotal(doc.numPages);
      const list = [];
      for (let n = 1; n <= Math.min(doc.numPages, LIMIT) && live; n++) {
        const image = (await renderPage(doc, n, 180)).toDataURL();
        list.push({ index: n - 1, rotate: 0, image, keep: true });
        if (live) setPages([...list]);
      }
    })().catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [bytes]);

  const change = (i, patch) => setPages((list) => list.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  function move(from, to) {
    if (to < 0 || to >= pages.length || from === null) return;
    const next = [...pages];
    next.splice(to, 0, ...next.splice(from, 1));
    setPages(next);
  }

  const chosen = (pages ?? []).filter((p) => p.keep);
  const ready = pages && pages.length === Math.min(total, LIMIT) && chosen.length > 0;
  const plan = () => chosen.map(({ index, rotate }) => ({ index, rotate }));

  async function run(action) {
    try { await action(); } catch (e) { setError(e.message); }
  }

  return (
    <dialog className="sheet" ref={(d) => d && !d.open && d.showModal()} onClose={onClose}>
      <header>
        <strong>{name}</strong>
        <span className="count">{chosen.length} of {total} pages kept. Drag to reorder.</span>
      </header>
      {total > LIMIT && <p className="problem">Only the first {LIMIT} pages can be edited. Pages after that are left out.</p>}
      {error && <p className="problem" role="alert">{error}</p>}
      <ol className="pages scroll">
        {(pages ?? []).map((p, i) => (
          <li key={p.index} className={p.keep ? '' : 'off'} draggable onDragStart={() => setDragged(i)} onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); e.stopPropagation(); move(dragged, i); setDragged(null); }}>
            <img src={p.image} alt={`Page ${p.index + 1}`} style={{ transform: `rotate(${p.rotate}deg)` }} />
            <span>Page {p.index + 1}</span>
            <div>
              <button aria-label="Move earlier" onClick={() => move(i, i - 1)}>←</button>
              <button aria-label="Rotate" onClick={() => change(i, { rotate: (p.rotate + 90) % 360 })}>↻</button>
              <button aria-label={p.keep ? 'Remove page' : 'Keep page'} onClick={() => change(i, { keep: !p.keep })}>{p.keep ? '×' : '+'}</button>
              <button aria-label="Move later" onClick={() => move(i, i + 1)}>→</button>
            </div>
          </li>
        ))}
      </ol>
      <footer>
        <button disabled={!ready} onClick={() => run(async () => onSplit(await Promise.all(plan().map(async (p) => ({ number: p.index + 1, bytes: await applyPages(bytes, [p]) })))))}>Download each page (ZIP)</button>
        <button onClick={onClose}>Cancel</button>
        <button className="primary" disabled={!ready} onClick={() => run(async () => onSave(await applyPages(bytes, plan())))}>Use these pages</button>
      </footer>
    </dialog>
  );
}
