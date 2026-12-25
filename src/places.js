// Chokepoints and ports: markers, labels, and their IMF PortWatch data.
import * as Cesium from 'cesium';
import { CHOKEPOINTS } from './data/chokepoints.js';
import { PORTS } from './data/ports.js';
import { dotIcon } from './icons.js';
import { haversineNm } from './geo.js';

export const PORT_COLORS = { container: '#4fe3ff', oil: '#ff8a3d', lng: '#b48cff', bulk: '#ff5470', multi: '#e9f6ff' };
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '').replace(/strait|canal|channel|passage|of|the/g, '');

/** Status colour from transits vs the same period last year. */
export function chokeColor(c) {
  if (c.yoy === null || c.yoy === undefined) return '#e9f6ff';
  if (c.yoy <= -0.25) return '#ff4d4d';
  if (c.yoy <= -0.08) return '#ffb02e';
  return '#5dff9b';
}

export function createChokepointLayer(viewer) {
  const { scene } = viewer;
  const bbs = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
  const labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
  const items = new Map();
  let live = false;
  let updated = null;

  for (const c of CHOKEPOINTS) add({ ...c, series: [] });

  function add(c) {
    const pos = Cesium.Cartesian3.fromDegrees(c.lon, c.lat, 100);
    const bb = bbs.add({
      position: pos, image: dotIcon(chokeColor(c), 20), width: 30, height: 30,
      id: { kind: 'chokepoint', id: c.id },
      disableDepthTestDistance: 0,
      scaleByDistance: new Cesium.NearFarScalar(1e5, 1.3, 2.5e7, 0.8),
    });
    const label = labels.add({
      position: pos, text: c.name, font: '600 12px "Space Grotesk", sans-serif',
      fillColor: Cesium.Color.fromCssColorString('#ffe9c7'), outlineColor: Cesium.Color.BLACK,
      outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
      pixelOffset: new Cesium.Cartesian2(0, -18), verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
      distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 9_000_000),
      id: { kind: 'chokepoint', id: c.id },
    });
    items.set(c.id, { ...c, bb, label });
  }

  async function load() {
    const res = await fetch('/api/portwatch/chokepoints');
    if (!res.ok) throw new Error(`PortWatch ${res.status}`);
    const body = await res.json();
    for (const c of body.chokepoints || []) {
      let item = items.get(c.id);
      if (!item) item = [...items.values()].find((i) => norm(i.name) === norm(c.name));
      if (item) {
        Object.assign(item, { ...c, id: item.id, oil: item.oil, lat: c.lat ?? item.lat, lon: c.lon ?? item.lon, name: c.name || item.name });
        const pos = Cesium.Cartesian3.fromDegrees(item.lon, item.lat, 100);
        item.bb.position = pos; item.label.position = pos;
        item.bb.image = dotIcon(chokeColor(item), 20);
      }
    }
    live = true;
    updated = body.updated;
    return body;
  }

  return {
    items, load,
    get live() { return live; },
    get updated() { return updated; },
    get(id) { return items.get(id); },
    setVisible(on) { bbs.show = on; labels.show = on; },
  };
}

export function createPortLayer(viewer) {
  const { scene } = viewer;
  const bbs = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
  const labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
  const all = scene.primitives.add(new Cesium.PointPrimitiveCollection());
  all.show = false;
  const items = new Map();
  let pwPorts = null;

  for (const p of PORTS) {
    const pos = Cesium.Cartesian3.fromDegrees(p.lon, p.lat, 50);
    const size = p.teu ? 10 + Math.sqrt(p.teu) * 2.2 : 12;
    items.set(p.id, {
      ...p,
      bb: bbs.add({
        position: pos, image: dotIcon(PORT_COLORS[p.kind], 12, false), width: size, height: size,
        id: { kind: 'port', id: p.id }, scaleByDistance: new Cesium.NearFarScalar(1e5, 1.2, 2.5e7, 0.6),
      }),
    });
    labels.add({
      position: pos, text: p.name, font: '500 11px Inter, sans-serif',
      fillColor: Cesium.Color.fromCssColorString('#cfe3f2'), outlineColor: Cesium.Color.BLACK,
      outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
      pixelOffset: new Cesium.Cartesian2(10, 0), horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
      distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 3_500_000),
      id: { kind: 'port', id: p.id },
    });
  }

  async function loadAll() {
    if (pwPorts) return pwPorts;
    const res = await fetch('/api/portwatch/ports');
    if (!res.ok) throw new Error(`PortWatch ${res.status}`);
    pwPorts = (await res.json()).ports || [];
    const color = Cesium.Color.fromCssColorString('#9fd6ff').withAlpha(0.8);
    for (const p of pwPorts) {
      all.add({
        position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat, 30), pixelSize: 4, color,
        outlineColor: Cesium.Color.BLACK.withAlpha(0.6), outlineWidth: 1,
        id: { kind: 'pwport', id: p.id },
        scaleByDistance: new Cesium.NearFarScalar(1e5, 1.5, 2e7, 0.7),
      });
    }
    // Link bundled ports to their PortWatch record (nearest within 40 nm).
    for (const item of items.values()) {
      let best = null, bestD = 40;
      for (const p of pwPorts) {
        const d = haversineNm(item.lat, item.lon, p.lat, p.lon);
        if (d < bestD) { best = p; bestD = d; }
      }
      if (best) item.pw = best;
    }
    return pwPorts;
  }

  return {
    items,
    get(id) { return items.get(id); },
    getPw(id) { return pwPorts?.find((p) => p.id === id); },
    get pwPorts() { return pwPorts; },
    loadAll,
    setVisible(on) { bbs.show = on; labels.show = on; },
    async setAllVisible(on) { all.show = on; if (on) await loadAll(); },
    async daily(pwId) {
      const res = await fetch(`/api/portwatch/port/${encodeURIComponent(pwId)}`);
      if (!res.ok) throw new Error(`PortWatch ${res.status}`);
      return res.json();
    },
  };
}
