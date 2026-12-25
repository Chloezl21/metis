// Simulated traffic: when no worldwide AIS feed is configured, ships sail the
// major trade lanes at realistic speeds so the global picture is populated.
// Every simulated ship is drawn hollow and labelled SIMULATED in its card.
import * as Cesium from 'cesium';
import { CATEGORIES } from '../shared/shipTypes.js';
import { shipIcon } from './icons.js';
import { inBox } from './geo.js';

const CATEGORY_OF = { container: 'cargo', ironore: 'cargo', coal: 'cargo', grain: 'cargo', crude: 'tanker', lng: 'tanker' };
const SPEED = { container: [16, 21], crude: [11, 14], lng: [16, 19], ironore: [11, 13.5], coal: [10.5, 13], grain: [11, 13.5] };
const SHIPS_PER_WEIGHT = 22;

// Deterministic pseudo-random numbers so every viewer sees the same fleet.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function createSimulation(viewer, flows, lanes) {
  const { scene } = viewer;
  const billboards = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
  const scale = new Cesium.NearFarScalar(2e4, 1.0, 2.5e7, 0.3);
  const ships = [];
  const rand = rng(20261220);
  let visible = true;
  let liveBoxes = [];
  const enabledCats = new Set(['cargo', 'tanker']);
  const enabledFlows = new Set(flows.map((f) => f.commodity));
  let warp = 1;
  let last = performance.now();

  for (const flow of flows) {
    const lane = lanes.get(flow.id);
    if (!lane) continue;
    const n = Math.round(flow.weight * SHIPS_PER_WEIGHT);
    const cat = CATEGORY_OF[flow.commodity] || 'cargo';
    const [lo, hi] = SPEED[flow.commodity] || [12, 15];
    for (let i = 0; i < n; i++) {
      const ship = {
        id: ships.length, flow, lane, cat,
        s: rand() * lane.length,
        sog: lo + rand() * (hi - lo),
        reverse: rand() < 0.5,
        // A small sideways offset so ships don't sit on one line.
        offset: (rand() - 0.5) * 0.35,
      };
      ship.bb = billboards.add({
        image: shipIcon(CATEGORIES[cat].color, { hollow: true }), scaleByDistance: scale,
        width: 20, height: 20, alignedAxis: Cesium.Cartesian3.UNIT_Z, id: { kind: 'sim', idx: ship.id },
      });
      ships.push(ship);
    }
  }

  function place(ship) {
    const [lon, lat, course] = ship.lane.at(ship.s, ship.reverse);
    // Offset perpendicular to the course.
    const perp = ((course + 90) * Math.PI) / 180;
    ship.lat = lat + ship.offset * Math.cos(perp);
    ship.lon = lon + (ship.offset * Math.sin(perp)) / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    ship.cog = course;
    ship.bb.position = Cesium.Cartesian3.fromDegrees(ship.lon, ship.lat, 5);
    ship.bb.rotation = -Cesium.Math.toRadians(course);
    ship.bb.show = visible && enabledCats.has(ship.cat) && enabledFlows.has(ship.flow.commodity) &&
      !liveBoxes.some((b) => inBox(ship.lat, ship.lon, b));
  }

  function step() {
    const now = performance.now();
    const dtH = ((now - last) / 3_600_000) * warp;
    last = now;
    for (const ship of ships) {
      ship.s += ship.sog * dtH;
      if (ship.s > ship.lane.length) { ship.s -= ship.lane.length; }
      place(ship);
    }
  }
  ships.forEach(place);
  setInterval(step, 1000);

  return {
    ships,
    get(idx) { return ships[idx]; },
    get size() { return ships.length; },
    setVisible(on) { visible = on; ships.forEach(place); },
    get visible() { return visible; },
    setCategory(cat, on) { on ? enabledCats.add(cat) : enabledCats.delete(cat); ships.forEach(place); },
    setCommodity(c, on) { on ? enabledFlows.add(c) : enabledFlows.delete(c); ships.forEach(place); },
    /** Boxes ([s, w, n, e]) where live AIS is available: simulated ships hide there. */
    setLiveBoxes(boxes) { liveBoxes = boxes; ships.forEach(place); },
    setWarp(x) { warp = x; },
  };
}
