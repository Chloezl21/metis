import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromAisStream, fromAisHub, fromDigitrafficLocation, fromDigitrafficVessel, clampBox } from '../server/ais.js';
import { createStore } from '../server/store.js';
import { categoryOf } from '../shared/shipTypes.js';

test('AISStream position report', () => {
  const rec = fromAisStream({
    MessageType: 'PositionReport',
    MetaData: { MMSI: 636019825, ShipName: 'MSC TEST   ', latitude: 1.2, longitude: 103.8, time_utc: '2026-12-20 10:00:00.123456 +0000 UTC' },
    Message: { PositionReport: { Latitude: 1.25, Longitude: 103.85, Sog: 14.2, Cog: 271.5, TrueHeading: 511, NavigationalStatus: 0 } },
  });
  assert.equal(rec.mmsi, '636019825');
  assert.equal(rec.name, 'MSC TEST');
  assert.equal(rec.lat, 1.25);
  assert.equal(rec.hdg, undefined, '511 means heading not available');
  assert.equal(rec.cog, 271.5);
  assert.equal(rec.ts, Date.parse('2026-12-20T10:00:00Z'));
});

test('AISStream static data gives type, size and ETA', () => {
  const rec = fromAisStream({
    MessageType: 'ShipStaticData',
    MetaData: { MMSI: '538009999' },
    Message: { ShipStaticData: { Type: 84, ImoNumber: 9876543, CallSign: 'V7AB1', Destination: 'NLRTM@@@@', MaximumStaticDraught: 11.2, Dimension: { A: 250, B: 45, C: 20, D: 26 }, Eta: { Month: 12, Day: 24, Hour: 6, Minute: 0 } } },
  });
  assert.equal(rec.type, 84);
  assert.equal(rec.len, 295);
  assert.equal(rec.beam, 46);
  assert.equal(rec.dest, 'NLRTM');
  assert.equal(rec.eta, '12-24 06:00 UTC');
  assert.equal(rec.lat, undefined);
});

test('rejects bad positions and MMSIs', () => {
  const env = (lat, lon, mmsi = 123456789) => ({ MessageType: 'PositionReport', MetaData: { MMSI: mmsi }, Message: { PositionReport: { Latitude: lat, Longitude: lon } } });
  assert.equal(fromAisStream(env(91, 181)), null);
  assert.equal(fromAisStream(env(0, 0)), null);
  assert.equal(fromAisStream(env(10, 10, 12345)), null);
});

test('AISHub row', () => {
  const rec = fromAisHub({ MMSI: 244660000, TIME: '2026-12-20 10:00:00 GMT', LONGITUDE: 4.1, LATITUDE: 51.9, COG: 360, SOG: 0, HEADING: 511, NAVSTAT: 5, IMO: 0, NAME: 'TUG', TYPE: 52, A: 20, B: 10, C: 5, D: 5 });
  assert.equal(rec.mmsi, '244660000');
  assert.equal(rec.cog, undefined);
  assert.equal(rec.imo, undefined);
  assert.equal(rec.len, 30);
});

test('Digitraffic location and vessel', () => {
  const loc = fromDigitrafficLocation({ mmsi: 230145000, geometry: { coordinates: [24.9, 60.1] }, properties: { mmsi: 230145000, sog: 12.3, cog: 90, heading: 91, navStat: 0, timestampExternal: 1766224800000 } });
  assert.deepEqual([loc.lat, loc.lon, loc.hdg], [60.1, 24.9, 91]);
  const v = fromDigitrafficVessel({ mmsi: 230145000, name: 'FINNLADY', shipType: 60, draught: 68, referencePointA: 150, referencePointB: 68, referencePointC: 15, referencePointD: 15 });
  assert.equal(v.draught, 6.8);
  assert.equal(v.len, 218);
});

test('store merges static and position data and keeps a trail', () => {
  let t = 1000;
  const store = createStore({ now: () => t, maxAgeMs: 5000 });
  store.upsert({ mmsi: '111111111', name: 'A', type: 70, ts: 900, src: 'x' });
  assert.equal(store.rows().length, 0, 'no position yet');
  store.upsert({ mmsi: '111111111', lat: 1, lon: 2, ts: 1000, src: 'x' });
  store.upsert({ mmsi: '111111111', lat: 1.1, lon: 2.1, ts: 1100, src: 'x' });
  store.upsert({ mmsi: '111111111', name: 'A2', ts: 5, src: 'static' });
  const [row] = store.rows();
  assert.equal(row.name, 'A2');
  assert.equal(row.type, 70);
  assert.equal(row.ts, 1100, 'static data does not overwrite report time');
  assert.equal(row.src, 'x');
  assert.equal(store.get('111111111').trail.length, 2);
  assert.equal(store.takeDirty().size, 1);
  t = 10_000;
  assert.equal(store.prune(), 1);
});

test('clampBox keeps the centre and caps the area', () => {
  const [s, w, n, e] = clampBox([0, 0, 40, 40], 100);
  assert.ok(Math.abs((n - s) * (e - w) - 100) < 1e-9);
  assert.equal((s + n) / 2, 20);
});

test('ship categories', () => {
  assert.equal(categoryOf(71), 'cargo');
  assert.equal(categoryOf(84), 'tanker');
  assert.equal(categoryOf(37), 'pleasure');
  assert.equal(categoryOf(52), 'service');
  assert.equal(categoryOf(undefined), 'other');
});

test('Open Waters feature', async () => {
  const { fromOpenWaters } = await import('../server/ais.js');
  const rec = fromOpenWaters({ geometry: { coordinates: [1.70, 51.93] }, id: 566950000, properties: { beam: 46, cog: 97, destination: 'GBLGP', draught: 13.5, eta: '12-21 06:00', heading: 354, imo: 9597496, kind: 'vessel', length: 328, mmsi: 566950000, name: 'APL BOSTON', nav_status: 1, seen: '2026-12-20T19:47:47Z', sog: 0, source: 'aishub', type: 71 } });
  assert.equal(rec.name, 'APL BOSTON');
  assert.equal(rec.len, 328);
  assert.equal(rec.ts, Date.parse('2026-12-20T19:47:47Z'));
  assert.equal(rec.eta, '12-21 06:00 UTC');
  assert.equal(fromOpenWaters({ geometry: { coordinates: [1, 51] }, properties: { mmsi: 992351000, kind: 'aton' } }), null);
});
