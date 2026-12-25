// Trade-flow layer: glowing lanes coloured by commodity with particles that
// stream from exporter to importer, plus the global shipping network.
import * as Cesium from 'cesium';
import { COMMODITIES } from './data/flows.js';
import { densify } from './geo.js';

export function createFlowLayer(viewer, flows, lanes) {
  const { scene } = viewer;
  const lines = scene.primitives.add(new Cesium.PolylineCollection());
  const points = scene.primitives.add(new Cesium.PointPrimitiveCollection());
  const enabled = new Set(Object.keys(COMMODITIES));
  let visible = true;
  const items = [];

  for (const flow of flows) {
    const lane = lanes.get(flow.id);
    if (!lane) continue;
    const color = Cesium.Color.fromCssColorString(COMMODITIES[flow.commodity].color);
    const positions = Cesium.Cartesian3.fromDegreesArrayHeights(lane.pts.flatMap(([x, y]) => [x, y, 2000]));
    const line = lines.add({
      positions,
      width: 1.5 + flow.weight * 0.45,
      material: Cesium.Material.fromType('PolylineGlow', { color: color.withAlpha(0.55), glowPower: 0.18, taperPower: 1 }),
      id: { kind: 'flow', id: flow.id },
    });
    // Particle count scales with weight; each travels the lane in ~40-90 s.
    const particles = [];
    const count = 3 + flow.weight * 2;
    for (let i = 0; i < count; i++) {
      particles.push(points.add({
        pixelSize: 3 + flow.weight * 0.35, color: color.withAlpha(0.95),
        outlineColor: color.withAlpha(0.35), outlineWidth: 3,
        scaleByDistance: new Cesium.NearFarScalar(1e5, 1.4, 2.5e7, 0.8),
        id: { kind: 'flow', id: flow.id },
      }));
    }
    items.push({ flow, lane, line, particles, period: 40 + (lane.length / 12000) * 50 });
  }

  const t0 = performance.now();
  scene.preRender.addEventListener(() => {
    if (!visible) return;
    const t = (performance.now() - t0) / 1000;
    for (const it of items) {
      if (!it.line.show) continue;
      const n = it.particles.length;
      it.particles.forEach((p, i) => {
        const f = ((t / it.period) + i / n) % 1;
        const [lon, lat] = it.lane.at(f * it.lane.length);
        p.position = Cesium.Cartesian3.fromDegrees(lon, lat, 3000);
      });
    }
  });

  function refresh() {
    for (const it of items) {
      const on = visible && enabled.has(it.flow.commodity);
      it.line.show = on;
      for (const p of it.particles) p.show = on;
    }
  }

  return {
    items,
    setVisible(on) { visible = on; refresh(); },
    setCommodity(c, on) { on ? enabled.add(c) : enabled.delete(c); refresh(); },
    highlight(id) {
      for (const it of items) {
        it.line.width = (1.5 + it.flow.weight * 0.45) * (it.flow.id === id ? 2.5 : 1);
      }
    },
  };
}

export function createNetworkLayer(viewer) {
  const lines = new Cesium.PolylineCollection();
  lines.show = false;
  viewer.scene.primitives.add(lines);
  let loaded = false;
  return {
    async setVisible(on) {
      lines.show = on;
      if (!on || loaded) return;
      loaded = true;
      const res = await fetch('/data/network.json');
      const network = await res.json();
      const color = Cesium.Color.fromCssColorString('#5fa8c8').withAlpha(0.35);
      const material = Cesium.Material.fromType('Color', { color });
      for (const path of network) {
        lines.add({
          positions: Cesium.Cartesian3.fromDegreesArrayHeights(densify(path, 150).flatMap(([x, y]) => [x, y, 500])),
          width: 1, material,
        });
      }
    },
  };
}
