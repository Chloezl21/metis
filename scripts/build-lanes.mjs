// Routes every trade flow in src/data/flows.js along the global maritime
// network (searoute-js / Eurostat MARNET) and writes src/data/lanes.json.
// Also writes a lighter copy of the network for the "Shipping network" layer.
// Run with `npm run build:lanes` after editing flows or ports.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FLOWS } from '../src/data/flows.js';
import { PORTS } from '../src/data/ports.js';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PathFinder = require('geojson-path-finder');
const marnet = require('searoute-js/data/marnet_densified.json');

const log = console.log;

// MARNET stops at the antimeridian, so a plain search sends every
// trans-Pacific voyage the long way round. Join each ±180° vertex pair with a
// zero-length connector so routes can cross the date line.
const edge = new Set();
for (const f of marnet.features)
  for (const [x, y] of f.geometry.coordinates)
    if (Math.abs(x) === 180) edge.add(y);
const graph = {
  type: 'FeatureCollection',
  features: [
    ...marnet.features,
    ...[...edge].map((y) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: [[180, y], [-180, y]] },
    })),
  ],
};
const finder = new PathFinder(graph, {
  // Great-circle-ish weight in degrees, with the connector free.
  weightFn: (a, b) => {
    if (Math.abs(a[0]) === 180 && Math.abs(b[0]) === 180 && a[1] === b[1]) return 1e-9;
    const dx = (b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180));
    return Math.hypot(dx, b[1] - a[1]);
  },
});
const vertices = [];
for (const f of marnet.features) for (const c of f.geometry.coordinates) vertices.push(c);
const nearest = (lon, lat) =>
  vertices
    .map((c) => [c, Math.hypot((c[0] - lon) * Math.cos((lat * Math.PI) / 180), c[1] - lat)])
    .sort((a, b) => a[1] - b[1])
    .slice(0, 25)
    .map(([c]) => c);
const point = (c) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: c } });
function searoute(a, b) {
  // Try nearby snap candidates until both ends sit on connected parts of the graph.
  const as = nearest(a.lon, a.lat), bs = nearest(b.lon, b.lat);
  for (let i = 0; i < as.length; i++) {
    const r = finder.findPath(point(as[i]), point(bs[Math.min(i, bs.length - 1)]));
    if (r && r.path.length > 1) return r.path;
  }
  return null;
}
const nmOf = (pts) => {
  let d = 0;
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i - 1], [x2, y2] = pts[i];
    const r = Math.PI / 180;
    const h = Math.sin(((y2 - y1) * r) / 2) ** 2 +
      Math.cos(y1 * r) * Math.cos(y2 * r) * Math.sin(((x2 - x1) * r) / 2) ** 2;
    d += 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  return d;
};
const ports = new Map(PORTS.map((p) => [p.id, p]));
const round = (n) => Math.round(n * 100) / 100;

// Douglas–Peucker in degrees, enough to keep lanes light without losing shape.
function simplify(points, tol) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let max = 0, idx = -1;
    const [x1, y1] = points[a], [x2, y2] = points[b];
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * points[i][0] - dx * points[i][1] + x2 * y1 - y2 * x1) / len;
      if (d > max) { max = d; idx = i; }
    }
    if (max > tol && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

// Split any segment that crosses the antimeridian so lanes never draw across
// the globe, and keep longitudes continuous for the globe renderer.
function unwrap(points) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    let [lon, lat] = points[i];
    const prev = out[out.length - 1][0];
    while (lon - prev > 180) lon -= 360;
    while (lon - prev < -180) lon += 360;
    out.push([lon, lat]);
  }
  return out;
}

const lanes = {};
for (const flow of FLOWS) {
  const a = ports.get(flow.from), b = ports.get(flow.to);
  if (!a || !b) throw new Error(`flow ${flow.id}: unknown port ${!a ? flow.from : flow.to}`);
  const route = searoute(a, b);
  if (!route) throw new Error(`flow ${flow.id}: no route`);
  let pts = unwrap([[a.lon, a.lat], ...route, [b.lon, b.lat]]);
  pts = simplify(pts, 0.08).map(([x, y]) => [round(x), round(y)]);
  lanes[flow.id] = { nm: Math.round(nmOf(pts)), path: pts };
  log(`${flow.id.padEnd(5)} ${a.name} → ${b.name}: ${lanes[flow.id].nm} nm, ${pts.length} pts`);
}
writeFileSync(join(root, 'src/data/lanes.json'), JSON.stringify(lanes));

const network = marnet.features
  .map((f) => unwrap(simplify(f.geometry.coordinates, 0.05)).map(([x, y]) => [round(x), round(y)]))
  .filter((l) => l.length > 1);
writeFileSync(join(root, 'public/data/network.json'), JSON.stringify(network));
log(`network: ${network.length} lines`);
