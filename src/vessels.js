// Live vessels: one billboard per MMSI, coloured by category and rotated to
// course, with dead reckoning between reports so ships keep moving smoothly.
import * as Cesium from 'cesium';
import { CATEGORIES, categoryOf } from '../shared/shipTypes.js';
import { shipIcon } from './icons.js';
import { project, inBox } from './geo.js';

const MAX_DR_MIN = 15; // stop extrapolating a position after 15 minutes
const LABEL_HEIGHT_M = 350_000;
const MAX_LABELS = 200;

export function createVesselLayer(viewer) {
  const { scene } = viewer;
  const billboards = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
  const labels = scene.primitives.add(new Cesium.LabelCollection({ scene }));
  const vessels = new Map(); // mmsi -> { rec, bb, cat }
  const enabled = new Set(Object.keys(CATEGORIES).filter((k) => CATEGORIES[k].commercial));
  let visible = true;
  const scale = new Cesium.NearFarScalar(2e4, 1.1, 2.5e7, 0.32);
  const listeners = new Set();

  function iconFor(rec, cat) {
    const moving = (rec.sog ?? 0) >= 0.5 && (rec.cog ?? rec.hdg) !== undefined;
    return shipIcon(CATEGORIES[cat].color, { moving });
  }

  function place(v, now = Date.now()) {
    const { rec } = v;
    let lat = rec.lat, lon = rec.lon;
    const course = rec.cog ?? rec.hdg;
    const ageMin = (now - (rec.ts || now)) / 60_000;
    if ((rec.sog ?? 0) >= 0.5 && course !== undefined && ageMin > 0 && ageMin < MAX_DR_MIN) {
      [lat, lon] = project(lat, lon, course, (rec.sog * ageMin) / 60);
    }
    v.lat = lat; v.lon = lon;
    v.bb.position = Cesium.Cartesian3.fromDegrees(lon, lat, 5);
    v.bb.rotation = course !== undefined ? -Cesium.Math.toRadians(rec.hdg ?? course) : 0;
  }

  function upsert(rows) {
    for (const row of rows) {
      let v = vessels.get(row.mmsi);
      if (!v) {
        const bb = billboards.add({
          image: shipIcon('#fff'), scaleByDistance: scale, width: 22, height: 22,
          alignedAxis: Cesium.Cartesian3.UNIT_Z, id: { kind: 'vessel', mmsi: row.mmsi },
        });
        v = { rec: {}, bb, cat: 'other' };
        vessels.set(row.mmsi, v);
      }
      v.rec = { ...v.rec, ...row };
      const cat = categoryOf(v.rec.type);
      v.cat = cat;
      v.bb.image = iconFor(v.rec, cat);
      v.bb.show = visible && enabled.has(cat);
      place(v);
    }
    for (const fn of listeners) fn(rows);
  }

  function remove(mmsi) {
    const v = vessels.get(mmsi);
    if (!v) return;
    billboards.remove(v.bb);
    vessels.delete(mmsi);
  }

  function refreshShow() {
    for (const v of vessels.values()) v.bb.show = visible && enabled.has(v.cat);
  }

  // Dead reckoning and stale pruning, every two seconds.
  setInterval(() => {
    const now = Date.now();
    for (const [mmsi, v] of vessels) {
      if (now - (v.rec.ts || now) > 60 * 60_000) { remove(mmsi); continue; }
      if ((v.rec.sog ?? 0) >= 0.5) place(v, now);
    }
  }, 2000);

  // Name labels for the ships nearest the camera when zoomed in.
  setInterval(() => {
    labels.removeAll();
    if (!visible) return;
    const h = scene.camera.positionCartographic.height;
    if (h > LABEL_HEIGHT_M) return;
    const rect = scene.camera.computeViewRectangle();
    if (!rect) return;
    const box = [rect.south, rect.west, rect.north, rect.east].map(Cesium.Math.toDegrees);
    // One label per grid cell (about 1/18 of the view), biggest ships first,
    // so names never pile on top of each other in a busy port.
    const cell = Math.max(1e-4, (box[2] - box[0]) / 18);
    const taken = new Set();
    const candidates = [...vessels.values()]
      .filter((v) => v.bb.show && v.rec.name && inBox(v.lat, v.lon, box))
      .sort((a, b) => (b.rec.len || 0) - (a.rec.len || 0));
    let n = 0;
    for (const v of candidates) {
      if (n >= MAX_LABELS) break;
      const key = `${Math.floor(v.lat / cell)}:${Math.floor((v.lon * Math.cos((v.lat * Math.PI) / 180)) / (cell * 1.6))}`;
      if (taken.has(key)) continue;
      taken.add(key);
      labels.add({
        position: v.bb.position, text: v.rec.name, font: '600 11px Inter, sans-serif',
        fillColor: Cesium.Color.fromCssColorString('#e9f6ff'), outlineColor: Cesium.Color.BLACK,
        outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(12, -10), horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, LABEL_HEIGHT_M * 1.5),
      });
      n++;
    }
  }, 1500);

  return {
    get size() { return vessels.size; },
    get(mmsi) { return vessels.get(mmsi); },
    all() { return vessels.values(); },
    upsert,
    onUpdate(fn) { listeners.add(fn); },
    setVisible(on) { visible = on; refreshShow(); if (!on) labels.removeAll(); },
    setCategory(cat, on) { on ? enabled.add(cat) : enabled.delete(cat); refreshShow(); },
    isEnabled(cat) { return enabled.has(cat); },
    /** Search by name, MMSI or IMO. */
    search(q) {
      const s = q.trim().toUpperCase();
      if (!s) return [];
      const out = [];
      for (const v of vessels.values()) {
        const r = v.rec;
        if (r.mmsi === s || String(r.imo || '') === s || (r.name && r.name.toUpperCase().includes(s))) {
          out.push(v);
          if (out.length >= 8) break;
        }
      }
      return out;
    },
  };
}
