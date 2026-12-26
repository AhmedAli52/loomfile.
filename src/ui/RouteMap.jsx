import { FORMATS } from '../lib/formats.js';
import { EDGES } from '../lib/planner.js';

const IN = Object.keys(FORMATS).filter((f) => FORMATS[f].in);
const OUT = Object.keys(FORMATS).filter((f) => FORMATS[f].out);
const HUBS = { pixels: 150, table: 370 };
const HEIGHT = 520;
const spread = (list, i) => 30 + i * ((HEIGHT - 60) / (list.length - 1));

/** Where a node sits. A format can appear on the left (read) and on the right (written). */
function place(node, side) {
  if (node in HUBS) return { x: 300, y: HUBS[node] };
  const list = side === 'in' ? IN : OUT;
  return { x: side === 'in' ? 60 : 540, y: spread(list, list.indexOf(node)) };
}
const curve = (a, b) => `M${a.x},${a.y} C${(a.x + b.x) / 2},${a.y} ${(a.x + b.x) / 2},${b.y} ${b.x},${b.y}`;
const segment = (from, to, first) => curve(place(from, first ? 'in' : 'out'), place(to, 'out'));

export default function RouteMap({ route }) {
  const lit = route ? route.slice(0, -1).map((from, i) => segment(from, route[i + 1], i === 0)) : [];
  const used = (node, side) => route && (side === 'in' ? route[0] === node : side === 'out' ? route.indexOf(node) > 0 : route.includes(node));
  const chip = (node, side, label) => {
    const p = place(node, side);
    return (
      <g key={side + node} className={`node${used(node, side) ? ' lit' : ''}${side === 'hub' ? ' hub' : ''}`}>
        <rect x={p.x - 42} y={p.y - 14} width="84" height="28" rx="14" />
        <text x={p.x} y={p.y + 4}>{label}</text>
      </g>
    );
  };
  return (
    <svg className="map" viewBox={`0 0 600 ${HEIGHT}`} role="img" aria-label={route ? `Route: ${route.join(', then ')}` : 'Map of every possible conversion'}>
      {EDGES.map(([a, b]) => <path key={a + b} className="thread" d={curve(place(a, a === 'table' || a === 'pixels' ? 'hub' : 'in'), place(b, 'out'))} />)}
      {lit.map((d, i) => <path key={d} className="thread active" style={{ animationDelay: `${i * 0.15}s` }} d={d} />)}
      {IN.map((f) => chip(f, 'in', FORMATS[f].label))}
      {OUT.map((f) => chip(f, 'out', FORMATS[f].label))}
      {chip('pixels', 'hub', 'Pixels')}
      {chip('table', 'hub', 'Table')}
    </svg>
  );
}
