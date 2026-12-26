import { useEffect, useRef, useState } from 'react';
import { zipSync } from 'fflate';
import { FORMATS, detectFormat } from '../lib/formats.js';
import { EDGES, planRoute, targetsFor, lossesFor } from '../lib/planner.js';
import { runRoute, mergePdfs, loadTable, pool } from '../lib/convert.js';
import { square } from '../lib/tableOps.js';
import TableEditor from './TableEditor.jsx';
import PageEditor from './PageEditor.jsx';
import RouteMap from './RouteMap.jsx';
import Picker from './Picker.jsx';

const DEFAULTS = { quality: 85, maxWidth: 0, rotate: 0, grey: false, background: '#ffffff', targetKb: 0 };
const PREFERRED = { image: 'webp', data: 'xlsx', document: 'png' };
const MAX_BYTES = 100 * 1024 * 1024;
// An edited table is already in memory, so its route starts at "table".
const routeOf = (item) => planRoute(item.rows ? 'table' : item.from, item.to);
const shownRoute = (item) => (item.rows ? [item.from, ...routeOf(item)] : routeOf(item));
const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
const stored = () => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('loomfile')) }; } catch { return DEFAULTS; } };

function save(blob, name) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function samples() {
  const c = Object.assign(document.createElement('canvas'), { width: 900, height: 600 });
  const g = c.getContext('2d'), grad = g.createLinearGradient(0, 0, 900, 600);
  grad.addColorStop(0, '#ff7a59'); grad.addColorStop(1, '#5b4bdb');
  g.fillStyle = grad; g.fillRect(0, 0, 900, 600);
  g.fillStyle = '#fff'; g.font = 'bold 72px system-ui'; g.fillText('Sample photo', 60, 320);
  const png = await new Promise((done) => c.toBlob(done));
  const csv = 'Item,City,Qty,Price\nNotebook,Peshawar,12,250\nBackpack,Kohat,3,3200\nDesk lamp,Lahore,5,1800\n';
  return [new File([png], 'sample-photo.png'), new File([csv], 'sample-orders.csv')];
}

export default function App() {
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const [options, setOptions] = useState(stored);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState('');
  const picker = useRef(null);
  const [editing, setEditing] = useState(null); // { id, kind, rows }
  const [progress, setProgress] = useState(0);
  const cancelled = useRef(false);

  useEffect(() => { localStorage.setItem('loomfile', JSON.stringify(options)); }, [options]);

  const patch = (id, change) => setItems((list) => list.map((i) => (i.id === id ? { ...i, ...change } : i)));

  async function add(files) {
    setProblem('');
    const next = [], refused = [];
    for (const file of files) {
      if (file.size > MAX_BYTES) { refused.push(`${file.name} is over 100 MB`); continue; }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const from = detectFormat(file.name, bytes);
      if (!from) { refused.push(`${file.name} is not a supported type`); continue; }
      const targets = targetsFor(from);
      const preferred = PREFERRED[FORMATS[from].kind];
      next.push({ id: crypto.randomUUID(), name: file.name, bytes, from, targets, to: targets.includes(preferred) && preferred !== from ? preferred : targets[0] });
    }
    setItems((list) => [...list, ...next]);
    if (next.length) setSelected(next[0].id);
    if (refused.length) setProblem(`${refused.join('. ')}.`);
  }

  useEffect(() => {
    const paste = (e) => e.clipboardData.files.length && add([...e.clipboardData.files]);
    const stay = (e) => e.preventDefault(); // a file dropped beside the box must not replace the page
    addEventListener('paste', paste);
    addEventListener('dragover', stay);
    addEventListener('drop', stay);
    return () => { removeEventListener('paste', paste); removeEventListener('dragover', stay); removeEventListener('drop', stay); };
  }, []);

  async function convertAll() {
    setBusy(true);
    setProblem('');
    setProgress(0);
    cancelled.current = false;
    const queue = [...items];
    const parts = new Map(items.map((i) => [i.id, 0]));
    const report = (id, part) => {
      parts.set(id, part);
      setProgress([...parts.values()].reduce((a, b) => a + b, 0) / parts.size);
      patch(id, { part });
    };
    items.forEach((i) => patch(i.id, { state: 'waiting', part: 0, error: '', result: null }));
    // Several files run at once, one per background worker.
    await Promise.all(Array.from({ length: pool.size }, async () => {
      for (let item = queue.shift(); item && !cancelled.current; item = queue.shift()) {
        const id = item.id;
        patch(id, { state: 'working' });
        try {
          const result = await runRoute(item.rows ?? item.bytes, routeOf(item), EDGES, item.name, options, (p) => report(id, p));
          patch(id, cancelled.current ? { state: '', part: 0 } : { state: 'done', result });
        } catch (e) {
          patch(id, cancelled.current ? { state: '', part: 0 } : { state: 'failed', error: e.message });
        }
        report(id, 1);
      }
    }));
    if (cancelled.current) setItems((list) => list.map((i) => (i.state === 'waiting' ? { ...i, state: '' } : i)));
    setBusy(false);
  }

  function cancel() {
    cancelled.current = true;
    pool.cancelAll();
  }

  async function editTable(item) {
    setProblem('');
    try {
      const rows = item.rows ?? square(await loadTable(item.bytes, item.from));
      setEditing({ id: item.id, kind: 'table', rows });
    } catch (e) { setProblem(`${item.name}: ${e.message}`); }
  }

  async function downloadPages(item, pages) {
    const stem = item.name.replace(/\.[^.]+$/, '');
    const entries = Object.fromEntries(pages.map((p) => [`${stem}-page-${p.number}.pdf`, p.bytes]));
    save(new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' }), `${stem}-pages.zip`);
  }

  async function combine() {
    setBusy(true);
    setProblem('');
    try {
      const parts = [];
      for (const item of items) {
        if (item.from === 'pdf' && !item.rows) parts.push(item.bytes);
        else {
          const { files } = await runRoute(item.rows ?? item.bytes, routeOf({ ...item, to: 'pdf' }), EDGES, item.name, options);
          parts.push(new Uint8Array(await files[0].blob.arrayBuffer()));
        }
      }
      save(await mergePdfs(parts), 'combined.pdf');
    } catch (e) { setProblem(e.message); }
    setBusy(false);
  }

  async function zipAll() {
    const entries = {};
    for (const [n, file] of items.flatMap((i) => i.result?.files ?? []).entries()) {
      const name = entries[file.name] ? `${n}-${file.name}` : file.name;
      entries[name] = new Uint8Array(await file.blob.arrayBuffer());
    }
    save(new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' }), 'loomfile.zip');
  }

  const current = items.find((i) => i.id === selected);
  const route = current ? shownRoute(current) : null;
  const target = editing && items.find((i) => i.id === editing.id);
  const done = items.filter((i) => i.result);
  const set = (key) => (e) => setOptions((o) => ({ ...o, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'color' ? e.target.value : +e.target.value }));

  return (
    <div className="shell">
      <header>
        <div className="brand"><i />Loomfile</div>
        <span className="badge" title="A Content-Security-Policy on this page blocks its network requests.">Uploads blocked by your browser</span>
      </header>

      <section className="intro">
        <h1>Change a file’s format. <em>Keep it on your device.</em></h1>
        <p>Images, PDFs and spreadsheets. Loomfile finds the route between two formats and shows it to you before you convert.</p>
      </section>

      <div className="bench">
        <div className="work">
          <div className={`drop${over ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]); }}>
            <strong>Drop files here</strong>
            <span>PNG, JPG, WebP, GIF, BMP, SVG, PDF, CSV, TSV, JSON, Excel. Or paste.</span>
            <div>
              <button className="primary" onClick={() => picker.current.click()}>Choose files</button>
              <button onClick={async () => add(await samples())}>Try with samples</button>
            </div>
            <input ref={picker} type="file" multiple hidden onChange={(e) => { add([...e.target.files]); e.target.value = ''; }} />
          </div>
          {problem && <p className="problem" role="alert">{problem}</p>}

          <ul className="files">
            {items.map((item) => (
              <li key={item.id} className={item.id === selected ? 'on' : ''} onClick={() => setSelected(item.id)}>
                <div className="row">
                  <span className="tag">{FORMATS[item.from].label}</span>
                  <span className="name">{item.name}<small>{size(item.bytes.length)}</small></span>
                  <Picker label={`Convert ${item.name} to`} value={item.to} onChange={(to) => patch(item.id, { to, result: null, state: '', error: '' })}
                    choices={item.targets.map((t) => [t, `to ${FORMATS[t].label}`, FORMATS[t].kind])} />
                  <button className="x" aria-label={`Remove ${item.name}`} onClick={(e) => { e.stopPropagation(); setItems((l) => l.filter((i) => i.id !== item.id)); }}>×</button>
                </div>
                <div className="tools">
                  {(FORMATS[item.from].kind === 'data' || item.from === 'pdf') && <button disabled={busy} onClick={() => editTable(item)}>{item.rows ? 'Edit table (changed)' : 'Preview and edit table'}</button>}
                  {item.from === 'pdf' && <button disabled={busy} onClick={() => setEditing({ id: item.id, kind: 'pages' })}>Arrange pages</button>}
                </div>
                {item.state === 'working' && <progress max="1" value={item.part ?? 0} aria-label={`Converting ${item.name}`} />}
                {item.state === 'waiting' && <p className="count">Waiting…</p>}
                {item.error && <p className="problem">{item.error}</p>}
                {item.result && (
                  <div className="out">
                    {item.result.files.map((f) => (
                      <button key={f.name} onClick={() => save(f.blob, f.name)}>↓ {f.name} <small>{size(f.blob.size)}</small></button>
                    ))}
                    {item.result.files.length === 1 && FORMATS[item.from].kind === FORMATS[item.to].kind && <span className="delta">{Math.round((item.result.files[0].blob.size / item.bytes.length - 1) * 100)}% size change</span>}
                    {item.result.notes.map((n, i) => <p key={i}>{n}</p>)}
                  </div>
                )}
              </li>
            ))}
          </ul>

          {items.length > 0 && (
            <div className="actions">
              <button className="primary" disabled={busy} onClick={convertAll}>{busy ? 'Working…' : `Convert ${items.length} file${items.length > 1 ? 's' : ''}`}</button>
              {done.length > 0 && <button onClick={zipAll}>Download all as ZIP</button>}
              {items.length > 1 && items.every((i) => i.targets.includes('pdf') || i.from === 'pdf') && <button disabled={busy} onClick={combine}>Combine into one PDF</button>}
              {busy ? <button onClick={cancel}>Cancel</button> : <button onClick={() => setItems([])}>Clear</button>}
            </div>
          )}
          {busy && <progress max="1" value={progress} aria-label="All files" />}
        </div>

        <aside>
          <div className="card">
            <h2>Route</h2>
            <p className="steps">{route ? route.map((n) => FORMATS[n]?.label ?? (n === 'table' ? 'Table' : 'Pixels')).join('  →  ') : 'Add a file to see its path through the loom.'}</p>
            <RouteMap route={route} />
            {route && <ul className="notes">{lossesFor(route).map((n) => <li key={n}>{n}</li>)}</ul>}
          </div>
          <div className="card settings">
            <h2>Image settings</h2>
            <label>Quality <b>{options.quality}%</b><input type="range" min="30" max="100" value={options.quality} onChange={set('quality')} /></label>
            <label>Keep under (KB, JPG and WebP)<input type="number" min="0" placeholder="No limit" value={options.targetKb || ''} onChange={set('targetKb')} /></label>
            <label>Maximum width (px)<input type="number" min="0" placeholder="Original" value={options.maxWidth || ''} onChange={set('maxWidth')} /></label>
            <div className="field">Rotate<Picker label="Rotate" value={options.rotate} onChange={(rotate) => setOptions((o) => ({ ...o, rotate }))} choices={[0, 90, 180, 270].map((d) => [d, `${d}°`])} /></div>
            <label className="inline"><input type="checkbox" checked={options.grey} onChange={set('grey')} /> Black and white</label>
            <label className="inline"><input type="color" value={options.background} onChange={set('background')} /> Background for JPG</label>
          </div>
        </aside>
      </div>

      {target && editing.kind === 'table' && (
        <TableEditor name={target.name} initial={editing.rows} onClose={() => setEditing(null)}
          onSave={(rows) => { patch(target.id, { rows, result: null, state: '', error: '' }); setSelected(target.id); setEditing(null); }} />
      )}
      {target && editing.kind === 'pages' && (
        <PageEditor name={target.name} bytes={target.bytes} onClose={() => setEditing(null)} onSplit={(pages) => downloadPages(target, pages)}
          onSave={(bytes) => { patch(target.id, { bytes, rows: null, result: null, state: '', error: '' }); setEditing(null); }} />
      )}

      <footer>Built by Ahmed Ali · <span>React, pdf.js, pdf-lib. One HTML file that works offline.</span></footer>
    </div>
  );
}
