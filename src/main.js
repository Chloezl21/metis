// Metis: a live 3D globe of world shipping, ports, chokepoints and trade flows.
import * as Cesium from 'cesium';
import './style.css';
import { createGlobe, BASEMAPS, MODES } from './globe.js';
import { createVesselLayer } from './vessels.js';
import { createSimulation } from './simulation.js';
import { createFlowLayer, createNetworkLayer } from './flows.js';
import { createChokepointLayer, createPortLayer } from './places.js';
import { connectFeeds } from './feeds.js';
import { makeLane, haversineNm, inBox } from './geo.js';
import { CATEGORIES, categoryOf } from '../shared/shipTypes.js';
import { FLOWS, COMMODITIES } from './data/flows.js';
import { PORTS } from './data/ports.js';
import LANES from './data/lanes.json';
import { esc, vesselCard, simCard, chokeCard, portCard, flowCard, inspectCard } from './cards.js';
import { ringIcon } from './icons.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(`metis:${k}`)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`metis:${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};

// ---------- globe and layers ----------
const { viewer, setBasemap, setSeamarks, setMode } = createGlobe('globe');
const { scene, camera } = viewer;
const portsById = new Map(PORTS.map((p) => [p.id, p]));
const lanes = new Map(Object.entries(LANES).map(([id, l]) => [id, makeLane(l.path)]));

const flowLayer = createFlowLayer(viewer, FLOWS, lanes);
const networkLayer = createNetworkLayer(viewer);
const chokepoints = createChokepointLayer(viewer);
const portLayer = createPortLayer(viewer);
const vessels = createVesselLayer(viewer);
const sim = createSimulation(viewer, FLOWS, lanes);
sim.setVisible(false); // turned on once we know whether a worldwide feed exists

// Which chokepoints each flow passes (lane within 80 nm).
const flowChokes = new Map();
for (const f of FLOWS) {
  const lane = lanes.get(f.id);
  flowChokes.set(f.id, [...chokepoints.items.values()].filter((c) =>
    lane.pts.some(([lon, lat]) => haversineNm(lat, lon, c.lat, c.lon) < 80)));
}

// ---------- layer panel ----------
const LAYERS = [
  { id: 'vessels', label: 'Live ships (AIS)', on: true, set: (on) => vessels.setVisible(on) },
  { id: 'sim', label: 'Simulated traffic', on: false, set: (on) => sim.setVisible(on) },
  { id: 'flows', label: 'Trade flows', on: true, set: (on) => flowLayer.setVisible(on) },
  { id: 'chokepoints', label: 'Chokepoints (PortWatch)', on: true, set: (on) => chokepoints.setVisible(on) },
  { id: 'ports', label: 'Major ports', on: true, set: (on) => portLayer.setVisible(on) },
  { id: 'allports', label: 'All ports (PortWatch)', on: false, set: (on) => portLayer.setAllVisible(on).catch(() => toast('PortWatch ports could not be loaded.')) },
  { id: 'network', label: 'Shipping network', on: false, set: (on) => networkLayer.setVisible(on) },
  { id: 'coverage', label: 'Live coverage box', on: true, set: (on) => { coverage.show = on; } },
  { id: 'seamarks', label: 'Nautical seamarks', on: false, set: (on) => setSeamarks(on) },
];
const layerState = store.get('layers', {});
function renderLayers() {
  $('layer-list').innerHTML = LAYERS.map((l) => `
    <label class="toggle"><input type="checkbox" id="layer-${l.id}" ${l.on ? 'checked' : ''}/>
    <span>${esc(l.label)}</span><em id="count-${l.id}"></em></label>`).join('');
  for (const l of LAYERS) {
    $(`layer-${l.id}`).addEventListener('change', (e) => {
      l.on = e.target.checked;
      l.set(l.on);
      layerState[l.id] = l.on;
      store.set('layers', layerState);
    });
  }
}
function setLayer(id, on) {
  const l = LAYERS.find((x) => x.id === id);
  if (!l) return;
  l.on = on;
  l.set(on);
  const box = $(`layer-${id}`);
  if (box) box.checked = on;
}

$('type-chips').innerHTML = Object.entries(CATEGORIES).map(([k, c]) => `
  <button class="chip" data-cat="${k}" aria-pressed="${c.commercial}" style="--c:${c.color}">${esc(c.label)}</button>`).join('');
$('type-chips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  const on = b.getAttribute('aria-pressed') !== 'true';
  b.setAttribute('aria-pressed', on);
  vessels.setCategory(b.dataset.cat, on);
  sim.setCategory(b.dataset.cat, on);
});
$('flow-chips').innerHTML = Object.entries(COMMODITIES).map(([k, c]) => `
  <button class="chip" data-com="${k}" aria-pressed="true" style="--c:${c.color}">${esc(c.label)}</button>`).join('');
$('flow-chips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-com]');
  if (!b) return;
  const on = b.getAttribute('aria-pressed') !== 'true';
  b.setAttribute('aria-pressed', on);
  flowLayer.setCommodity(b.dataset.com, on);
  sim.setCommodity(b.dataset.com, on);
});

function segmented(el, options, current, onPick) {
  el.innerHTML = Object.entries(options).map(([k, v]) =>
    `<button data-k="${k}" aria-pressed="${k === current}">${esc(typeof v === 'string' ? v : v.label)}</button>`).join('');
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    el.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b));
    onPick(b.dataset.k);
  });
}
let basemap = store.get('basemap', 'dark');
let mode = 'normal';
segmented($('basemaps'), BASEMAPS, basemap, (k) => { basemap = k; setBasemap(k); store.set('basemap', k); });
segmented($('modes'), MODES, mode, (k) => { mode = k; setMode(k); document.body.dataset.mode = k; });
setBasemap(basemap);

// ---------- live coverage box ----------
const coverage = viewer.entities.add({
  rectangle: {
    coordinates: Cesium.Rectangle.fromDegrees(0, 0, 0.001, 0.001),
    fill: false, outline: true, outlineColor: Cesium.Color.fromCssColorString('#5dff9b').withAlpha(0.7),
    height: 0,
  },
  show: false,
});
const BALTIC = [53.5, 9, 66, 31]; // Digitraffic coverage, approximately
let liveBoxes = [];
let hasGlobalLive = false;
let coverageBox = null;
let portwatchError = false;

// ---------- feeds ----------
let feedStatus = null;
function onStatus(s) {
    const first = !feedStatus;
    feedStatus = s;
    hasGlobalLive = s.hasGlobalLive;
    if (first) {
      const simOn = layerState.sim ?? !hasGlobalLive;
      setLayer('sim', simOn);
      if (!hasGlobalLive && simOn) toast('No worldwide AIS feed configured: the lanes show simulated traffic (hollow icons). Live ships appear where your view has free coverage.');
    }
    // Hide simulated ships only where a free regional feed is actually delivering.
    const delivering = (id) => s.providers.some((p) => p.id === id && p.state === 'live' && (s.vessels?.[id] || 0) > 0);
    liveBoxes = delivering('digitraffic') ? [BALTIC] : [];
    if (coverageBox && delivering('openwaters')) liveBoxes.push(coverageBox);
    sim.setLiveBoxes(hasGlobalLive ? [] : liveBoxes);
    renderStatus();
}
connectFeeds(viewer, vessels, {
  onStatus,
  onOffline() {
    feedStatus = { offline: true, providers: [], vessels: {} };
    setLayer('sim', layerState.sim ?? true);
    toast('Running without the Metis server: simulated traffic only. Start it with `npm run dev` for live ships and PortWatch data.');
    renderStatus();
  },
  onViewportBox(box) {
    coverageBox = box;
    if (box) {
      coverage.rectangle.coordinates = Cesium.Rectangle.fromDegrees(box[1], box[0], box[3], box[2]);
      coverage.show = LAYERS.find((l) => l.id === 'coverage').on;
    } else {
      coverage.show = false;
    }
    if (feedStatus && !feedStatus.offline) onStatus(feedStatus);
  },
});

chokepoints.load()
  .then(() => { renderStatus(); if (!selected) renderInspect(); })
  .catch(() => { portwatchError = true; renderStatus(); });

// ---------- selection ----------
let selected = null; // { kind, id }
let tracking = false;
let bridge = false;
const overlay = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
const ring = overlay.add({ image: ringIcon('#ffffff'), width: 44, height: 44, show: false, disableDepthTestDistance: Number.POSITIVE_INFINITY });
const trail = scene.primitives.add(new Cesium.PolylineCollection());
const trackEntity = viewer.entities.add({
  position: new Cesium.CallbackProperty(() => selectedPosition(), false),
  point: { pixelSize: 1, color: Cesium.Color.TRANSPARENT },
});

function selectedPosition() {
  const p = selectedLatLon();
  return p ? Cesium.Cartesian3.fromDegrees(p[1], p[0], 5) : undefined;
}
function selectedLatLon() {
  if (!selected) return null;
  if (selected.kind === 'vessel') { const v = vessels.get(selected.id); return v ? [v.lat, v.lon] : null; }
  if (selected.kind === 'sim') { const s = sim.get(selected.id); return s ? [s.lat, s.lon] : null; }
  if (selected.kind === 'chokepoint') { const c = chokepoints.get(selected.id); return c ? [c.lat, c.lon] : null; }
  if (selected.kind === 'port') { const p = portLayer.get(selected.id); return p ? [p.lat, p.lon] : null; }
  if (selected.kind === 'pwport') { const p = portLayer.getPw(selected.id); return p ? [p.lat, p.lon] : null; }
  return null;
}

function select(sel, { fly = false } = {}) {
  selected = sel;
  setTracking(false);
  setBridge(false);
  trail.removeAll();
  flowLayer.highlight(sel?.kind === 'flow' ? sel.id : null);
  if (!sel) { ring.show = false; renderInspect(); updateHash(); return; }
  if (sel.kind === 'vessel') loadTrail(sel.id);
  if ((sel.kind === 'port' || sel.kind === 'pwport')) loadPortDaily(sel);
  renderCard();
  const p = selectedLatLon();
  if (fly && p) {
    const height = sel.kind === 'chokepoint' ? 900_000 : sel.kind.includes('port') ? 250_000 : 60_000;
    camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(p[1], p[0], height), duration: 1.8 });
  }
  if (fly && sel.kind === 'flow') {
    const lane = lanes.get(sel.id);
    const lons = lane.pts.map((x) => x[0]), lats = lane.pts.map((x) => x[1]);
    camera.flyTo({ destination: Cesium.Rectangle.fromDegrees(Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)), duration: 1.8 });
  }
  updateHash();
}

async function loadTrail(mmsi) {
  try {
    const res = await fetch(`/api/vessel/${mmsi}`);
    if (!res.ok || selected?.id !== mmsi) return;
    const v = await res.json();
    if (v.trail?.length > 1) {
      trail.add({
        positions: Cesium.Cartesian3.fromDegreesArrayHeights(v.trail.flatMap(([lat, lon]) => [lon, lat, 5])),
        width: 2.5,
        material: Cesium.Material.fromType('PolylineGlow', { color: Cesium.Color.fromCssColorString('#ffffff').withAlpha(0.8), glowPower: 0.2 }),
      });
    }
  } catch { /* no server */ }
}

const portDaily = new Map();
async function loadPortDaily(sel) {
  const pwId = sel.kind === 'pwport' ? sel.id : portLayer.get(sel.id)?.pw?.id;
  if (!pwId) {
    // Bundled port not yet linked: load the PortWatch ports database first.
    if (sel.kind === 'port' && !portLayer.pwPorts) {
      try { await portLayer.loadAll(); } catch { return; }
      if (selected === sel) { renderCard(); loadPortDaily(sel); }
    }
    return;
  }
  if (portDaily.has(pwId)) return;
  portDaily.set(pwId, 'loading');
  try {
    portDaily.set(pwId, await portLayer.daily(pwId));
  } catch {
    portDaily.delete(pwId);
  }
  if (selected === sel) renderCard();
}

function near(lat, lon, nm) {
  let live = 0, simN = 0;
  for (const v of vessels.all()) if (v.bb.show && haversineNm(lat, lon, v.lat, v.lon) < nm) live++;
  if (sim.visible) for (const s of sim.ships) if (s.bb.show && haversineNm(lat, lon, s.lat, s.lon) < nm) simN++;
  return { live, simN };
}

// Rewrite the card only when its content changed, never mid-click, and keep
// the panel's scroll position.
let pointerInCard = false;
$('card').addEventListener('pointerdown', () => { pointerInCard = true; });
addEventListener('pointerup', () => setTimeout(() => { pointerInCard = false; }, 0));
const cardEl = { set innerHTML(html) { setCard(html); } };
function setCard(html) {
  const el = $('card');
  if (el.dataset.html === html || pointerInCard) return;
  const panel = $('context');
  const top = el.dataset.key === cardKey() ? panel.scrollTop : 0;
  el.dataset.html = html;
  el.dataset.key = cardKey();
  el.innerHTML = html;
  panel.scrollTop = top;
}
const cardKey = () => (selected ? `${selected.kind}:${selected.id}` : 'inspect');

function renderCard() {
  const card = cardEl;
  if (!selected) return;
  const { kind, id } = selected;
  if (kind === 'vessel') {
    const v = vessels.get(id);
    if (!v) { card.innerHTML = '<p class="muted">This ship is no longer reporting.</p>'; return; }
    const src = feedStatus?.providers?.find((p) => p.id === v.rec.src)?.label || v.rec.src;
    card.innerHTML = vesselCard({ ...v.rec, lat: v.lat, lon: v.lon, cat: v.cat }, { srcLabel: `via ${src}`, tracking, bridge });
  } else if (kind === 'sim') {
    card.innerHTML = simCard(sim.get(id), portsById);
  } else if (kind === 'chokepoint') {
    const c = chokepoints.get(id);
    const n = near(c.lat, c.lon, 60);
    card.innerHTML = chokeCard(c, {
      liveNear: n.live, simNear: n.simN, ports: portsById,
      flowsThrough: FLOWS.filter((f) => flowChokes.get(f.id).some((k) => k.id === id)),
    });
  } else if (kind === 'port' || kind === 'pwport') {
    const p = kind === 'port' ? portLayer.get(id) : portLayer.getPw(id);
    const pwId = kind === 'pwport' ? id : p.pw?.id;
    const d = portDaily.get(pwId);
    card.innerHTML = portCard(p, {
      daily: d === 'loading' ? null : d, loading: d === 'loading', liveNear: near(p.lat, p.lon, 20).live, ports: portsById,
      flowsHere: kind === 'port' ? FLOWS.filter((f) => f.from === id || f.to === id) : [],
    });
  } else if (kind === 'flow') {
    const flow = FLOWS.find((f) => f.id === id);
    card.innerHTML = flowCard(flow, {
      lane: lanes.get(id), ports: portsById, chokes: flowChokes.get(id),
      simCount: sim.visible ? sim.ships.filter((s) => s.flow.id === id).length : 0,
    });
  }
}

function viewBox() {
  const rect = camera.computeViewRectangle();
  if (!rect) return [-90, -180, 90, 180];
  return [rect.south, rect.west, rect.north, rect.east].map(Cesium.Math.toDegrees);
}
function heightLabel() {
  const h = camera.positionCartographic.height;
  return h > 1e6 ? `${Math.round(h / 1000).toLocaleString()} km altitude` : `${Math.round(h / 1000)} km altitude`;
}
function renderInspect() {
  if (selected) return;
  const box = viewBox();
  const counts = {};
  for (const v of vessels.all()) if (v.bb.show && inBox(v.lat, v.lon, box)) counts[v.cat] = (counts[v.cat] || 0) + 1;
  let simCount = 0;
  if (sim.visible) for (const s of sim.ships) if (s.bb.show && inBox(s.lat, s.lon, box)) simCount++;
  setCard(inspectCard({
    counts, simCount, totalLive: vessels.size, height: heightLabel(),
    chokes: [...chokepoints.items.values()],
  }));
}

// Card buttons.
$('card').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.act === 'close') select(null);
  if (b.dataset.act === 'track') setTracking(!tracking);
  if (b.dataset.act === 'bridge') setBridge(!bridge);
  if (b.dataset.choke) select({ kind: 'chokepoint', id: b.dataset.choke }, { fly: true });
  if (b.dataset.flow) select({ kind: 'flow', id: b.dataset.flow }, { fly: true });
});

function setTracking(on) {
  tracking = on && Boolean(selected);
  viewer.trackedEntity = tracking ? trackEntity : undefined;
  if (tracking) setBridge(false, false);
  if (selected?.kind === 'vessel') renderCard();
}
function setBridge(on, rerender = true) {
  bridge = on && selected?.kind === 'vessel';
  if (bridge) { viewer.trackedEntity = undefined; tracking = false; }
  if (!bridge && rerender && selected?.kind === 'vessel') {
    const p = selectedLatLon();
    if (on === false && p && rerender) camera.setView({ destination: Cesium.Cartesian3.fromDegrees(p[1], p[0], 40_000) });
  }
  if (rerender && selected?.kind === 'vessel') renderCard();
}

// Bridge view: the camera stands on the selected ship's bridge, looking ahead.
scene.preRender.addEventListener(() => {
  const p = selectedLatLon();
  if (p) {
    ring.position = Cesium.Cartesian3.fromDegrees(p[1], p[0], 10);
    ring.show = selected.kind !== 'flow';
  }
  if (bridge && selected?.kind === 'vessel') {
    const v = vessels.get(selected.id);
    if (!v) return;
    const course = v.rec.hdg ?? v.rec.cog ?? 0;
    camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(v.lon, v.lat, 30 + (v.rec.len || 100) * 0.15),
      orientation: { heading: Cesium.Math.toRadians(course), pitch: Cesium.Math.toRadians(-4), roll: 0 },
    });
  }
});

// Picking.
const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas);
handler.setInputAction((click) => {
  const picked = scene.pick(click.position);
  const id = picked?.id;
  if (!id || typeof id !== 'object' || !id.kind) return select(null);
  if (id.kind === 'vessel') select({ kind: 'vessel', id: id.mmsi });
  else if (id.kind === 'sim') select({ kind: 'sim', id: id.idx });
  else select({ kind: id.kind, id: id.id });
}, Cesium.ScreenSpaceEventType.LEFT_CLICK);
handler.setInputAction((move) => {
  const picked = scene.pick(move.endPosition);
  scene.canvas.style.cursor = picked?.id?.kind ? 'pointer' : '';
}, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (bridge) setBridge(false); else select(null); }
});

// Keep the card fresh.
setInterval(() => (selected ? renderCard() : renderInspect()), 3000);
camera.moveEnd.addEventListener(() => { if (!selected) renderInspect(); updateHash(); });

// ---------- search ----------
const results = $('results');
let hits = [];
$('q').addEventListener('input', () => {
  const q = $('q').value.trim();
  hits = [];
  if (q.length >= 2) {
    const m = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (m) hits.push({ label: `Go to ${m[1]}, ${m[2]}`, kind: 'Coordinates', go: () => camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(+m[2], +m[1], 200_000) }) });
    const s = q.toLowerCase();
    for (const v of vessels.search(q)) hits.push({ label: v.rec.name || v.rec.mmsi, kind: `Ship · ${v.rec.mmsi}`, go: () => select({ kind: 'vessel', id: v.rec.mmsi }, { fly: true }) });
    for (const c of chokepoints.items.values()) if (c.name.toLowerCase().includes(s)) hits.push({ label: c.name, kind: 'Chokepoint', go: () => select({ kind: 'chokepoint', id: c.id }, { fly: true }) });
    for (const p of portLayer.items.values()) if (p.name.toLowerCase().includes(s)) hits.push({ label: p.name, kind: `Port · ${p.country}`, go: () => select({ kind: 'port', id: p.id }, { fly: true }) });
    for (const p of portLayer.pwPorts || []) {
      if (hits.length > 14) break;
      if (p.name?.toLowerCase().includes(s) && ![...portLayer.items.values()].some((b) => b.pw?.id === p.id)) {
        hits.push({ label: p.name, kind: `Port · ${p.country || ''}`, go: () => select({ kind: 'pwport', id: p.id }, { fly: true }) });
      }
    }
  }
  hits = hits.slice(0, 12);
  results.innerHTML = hits.map((h, i) => `<li><button type="button" data-i="${i}"><b>${esc(h.label)}</b><span>${esc(h.kind)}</span></button></li>`).join('');
  results.hidden = !hits.length;
});
results.addEventListener('click', (e) => {
  const b = e.target.closest('[data-i]');
  if (!b) return;
  hits[+b.dataset.i].go();
  results.hidden = true;
});
$('search').addEventListener('submit', (e) => {
  e.preventDefault();
  if (hits[0]) { hits[0].go(); results.hidden = true; }
});
// Load the PortWatch port list in the background so search can find any port.
setTimeout(() => portLayer.loadAll().catch(() => {}), 4000);

// ---------- status bar ----------
function renderStatus() {
  const s = feedStatus;
  const badge = (state, label, detail) => `<span class="feed ${state}"><i></i>${esc(label)}${detail ? ` <em>${esc(detail)}</em>` : ''}</span>`;
  const parts = [];
  if (!s) parts.push(badge('idle', 'Connecting…'));
  else if (s.offline) parts.push(badge('error', 'Server offline', 'simulated traffic only'));
  else {
    for (const p of s.providers) {
      const n = s.vessels?.[p.id] || 0;
      parts.push(badge(p.state === 'live' ? 'live' : p.state === 'rejected' || p.state === 'error' ? 'error' : 'idle', p.label, p.state === 'live' ? `${n.toLocaleString()} ships` : p.error || p.state));
    }
    if (!s.providers.length) parts.push(badge('error', 'No AIS provider enabled'));
  }
  if (sim.visible) parts.push(badge('sim', 'Simulated', `${sim.size.toLocaleString()} ships`));
  parts.push(chokepoints.live ? badge('live', 'IMF PortWatch', 'chokepoints') : badge(portwatchError ? 'error' : 'idle', 'IMF PortWatch', portwatchError ? 'unreachable' : 'loading'));
  $('feeds').innerHTML = parts.join('');
  const c = $('count-vessels');
  if (c) c.textContent = vessels.size ? vessels.size.toLocaleString() : '';
  const cs = $('count-sim');
  if (cs) cs.textContent = sim.visible ? sim.size.toLocaleString() : '';
}
setInterval(renderStatus, 5000);

// ---------- clock and HUD ----------
setInterval(() => {
  $('clock').textContent = `${new Date().toISOString().slice(11, 19)} UTC`;
  if (mode !== 'normal') {
    const c = camera.positionCartographic;
    $('hud').innerHTML = `<div class="reticle"></div><pre>${[
      `LAT ${Cesium.Math.toDegrees(c.latitude).toFixed(4)}`,
      `LON ${Cesium.Math.toDegrees(c.longitude).toFixed(4)}`,
      `ALT ${Math.round(c.height).toLocaleString()} M`,
      `HDG ${Math.round(Cesium.Math.toDegrees(camera.heading))}°`,
      `AIS ${vessels.size.toLocaleString()} CONTACTS`,
      `MODE ${MODES[mode].toUpperCase()}`,
    ].join('\n')}</pre>`;
  } else {
    $('hud').innerHTML = '';
  }
}, 500);

// ---------- share links ----------
function updateHash() {
  const c = camera.positionCartographic;
  const v = [Cesium.Math.toDegrees(c.longitude), Cesium.Math.toDegrees(c.latitude), c.height, Cesium.Math.toDegrees(camera.heading), Cesium.Math.toDegrees(camera.pitch)]
    .map((x, i) => x.toFixed(i < 2 ? 4 : 0)).join(',');
  const params = new URLSearchParams({ v });
  if (selected && selected.kind !== 'sim') params.set('sel', `${selected.kind}:${selected.id}`);
  history.replaceState(null, '', `#${params}`);
}
function restoreHash() {
  const params = new URLSearchParams(location.hash.slice(1));
  const v = params.get('v')?.split(',').map(Number);
  if (v?.length === 5 && v.every(Number.isFinite)) {
    camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(v[0], v[1], v[2]),
      orientation: { heading: Cesium.Math.toRadians(v[3]), pitch: Cesium.Math.toRadians(v[4]), roll: 0 },
    });
  }
  const sel = params.get('sel');
  if (sel) {
    const [kind, id] = sel.split(':');
    if (kind === 'vessel') {
      // The ship may not have arrived yet: wait for it.
      const wait = setInterval(() => { if (vessels.get(id)) { clearInterval(wait); select({ kind, id }); } }, 1000);
      setTimeout(() => clearInterval(wait), 60_000);
    } else if (['chokepoint', 'port', 'flow'].includes(kind)) {
      select({ kind, id });
    }
  }
}
$('share').addEventListener('click', async () => {
  updateHash();
  try { await navigator.clipboard.writeText(location.href); toast('Share link copied.'); } catch { toast(location.href); }
});

// ---------- credits ----------
$('credits-btn').addEventListener('click', () => {
  $('credits-body').innerHTML = `
  <ul>
    <li><b>Live ships:</b> AIS position reports via <a href="https://openwaters.io" target="_blank" rel="noopener">Open Waters AIS</a> (and its sources), <a href="https://www.digitraffic.fi/en/marine-traffic/" target="_blank" rel="noopener">Fintraffic Digitraffic</a> (CC BY 4.0), and, when configured, <a href="https://www.aishub.net" target="_blank" rel="noopener">AISHub</a> or AISStream.io. Not for navigation.</li>
    <li><b>Chokepoints and ports:</b> Sources: UN Global Platform; <a href="https://portwatch.imf.org" target="_blank" rel="noopener">IMF PortWatch</a> (Arslanalp, Koepke &amp; Verschuur, 2021).</li>
    <li><b>Oil flows:</b> U.S. Energy Information Administration, World Oil Transit Chokepoints (2023 figures).</li>
    <li><b>Sea routes:</b> Eurostat MARNET maritime network, via searoute-js (MIT).</li>
    <li><b>Port throughput:</b> approximate 2023 figures from public port statistics.</li>
    <li><b>Maps:</b> Esri World Imagery, World Dark Gray and Ocean basemaps (Esri, Vantor, Earthstar Geographics, GEBCO, NOAA, HERE, Garmin, © OpenStreetMap contributors); seamarks © <a href="https://www.openseamap.org" target="_blank" rel="noopener">OpenSeaMap</a> contributors.</li>
    <li><b>Globe:</b> <a href="https://cesium.com/platform/cesiumjs/" target="_blank" rel="noopener">CesiumJS</a> (Apache 2.0).</li>
    <li><b>Inspired by</b> <a href="https://github.com/bilawalsidhu/gods-eye-view" target="_blank" rel="noopener">God's Eye View</a> by Bilawal Sidhu (MIT). Metis is an independent project.</li>
  </ul>`;
  $('credits').showModal();
});

// ---------- toast ----------
let toastTimer = null;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 7000);
}

// ---------- boot ----------
renderLayers();
for (const l of LAYERS) {
  if (l.id === 'sim') continue; // decided once the feed status is known
  if (layerState[l.id] !== undefined) l.on = layerState[l.id];
  const box = $(`layer-${l.id}`);
  if (box) box.checked = l.on;
  l.set(l.on);
}
coverage.show = false;
restoreHash();
renderStatus();
renderInspect();
