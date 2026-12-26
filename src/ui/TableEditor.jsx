import { useState } from 'react';
import { setCell, dropColumn, dropRow, sortBy, matching } from '../lib/tableOps.js';

const SHOWN = 200;

export default function TableEditor({ name, initial, onSave, onClose }) {
  const [rows, setRows] = useState(initial);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState(null);
  const found = matching(rows, query);

  function sortColumn(c) {
    const direction = sort?.c === c ? -sort.direction : 1;
    setSort({ c, direction });
    setRows(sortBy(rows, c, direction));
  }

  return (
    <dialog className="sheet" ref={(d) => d && !d.open && d.showModal()} onClose={onClose}>
      <header>
        <strong>{name}</strong>
        <input type="search" placeholder="Filter rows" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className="count">{found.length} of {rows.length - 1} rows, {rows[0].length} columns</span>
      </header>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th />
              {rows[0].map((v, c) => (
                <th key={c}>
                  <input dir="auto" aria-label={`Column ${c + 1} name`} value={v} onChange={(e) => setRows(setCell(rows, 0, c, e.target.value))} />
                  <button aria-label={`Sort by ${v}`} onClick={() => sortColumn(c)}>{sort?.c === c ? (sort.direction > 0 ? '▲' : '▼') : '↕'}</button>
                  <button aria-label={`Delete column ${v}`} disabled={rows[0].length === 1} onClick={() => { setSort(null); setRows(dropColumn(rows, c)); }}>×</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {found.slice(0, SHOWN).map((r) => (
              <tr key={r}>
                <th><button aria-label={`Delete row ${r}`} onClick={() => setRows(dropRow(rows, r))}>×</button></th>
                {rows[r].map((v, c) => <td key={c}><input dir="auto" aria-label={`Row ${r}, column ${c + 1}`} value={v} onChange={(e) => setRows(setCell(rows, r, c, e.target.value))} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {found.length > SHOWN && <p className="count">Showing the first {SHOWN}. Filter to reach the others. All rows are converted.</p>}
      <footer>
        {query && <button onClick={() => { setRows([rows[0], ...found.map((i) => rows[i])]); setQuery(''); }}>Keep only these rows</button>}
        <button onClick={() => setRows(initial)}>Undo all changes</button>
        <button onClick={onClose}>Cancel</button>
        <button className="primary" onClick={() => onSave(rows)}>Use this table</button>
      </footer>
    </dialog>
  );
}
