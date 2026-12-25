// Offline stand-ins for the AIS stream and IMF PortWatch, for development and
// tests without network access. Not real data.
//   node dev/mock-upstreams.mjs
//   OPENWATERS_BASE=http://127.0.0.1:9002 PORTWATCH_BASE=http://127.0.0.1:9002 npm run dev
// (The websocket on :9001 mimics AISStream for AISSTREAM-style providers.)
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { CHOKEPOINTS } from '../src/data/chokepoints.js';

let seed = 7;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const TYPES = [70, 71, 79, 80, 84, 60, 30, 52, 37];
const NAMES = ['NORTHERN STAR', 'PACIFIC DAWN', 'OCEAN TRADER', 'SEA FALCON', 'BLUE HORIZON', 'GOLDEN WAVE', 'CORAL BAY', 'IRON DUKE'];

const wss = new WebSocketServer({ port: 9001 });
wss.on('connection', (ws) => {
  let box = null;
  const ships = [];
  ws.on('message', (m) => {
    const sub = JSON.parse(m.toString());
    const [[a, b], [c, d]] = sub.BoundingBoxes[0];
    box = [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
    ships.length = 0;
    for (let i = 0; i < 250; i++) {
      ships.push({
        mmsi: String(200000000 + Math.floor(rand() * 599999999)),
        lat: box[0] + rand() * (box[2] - box[0]), lon: box[1] + rand() * (box[3] - box[1]),
        sog: rand() < 0.3 ? 0 : 8 + rand() * 12, cog: rand() * 360, type: TYPES[i % TYPES.length],
        name: `${NAMES[i % NAMES.length]} ${i}`,
      });
    }
    for (const s of ships) {
      ws.send(JSON.stringify({ MessageType: 'ShipStaticData', MetaData: { MMSI: s.mmsi, ShipName: s.name, time_utc: new Date().toISOString() },
        Message: { ShipStaticData: { Type: s.type, ImoNumber: 9000000 + (Number(s.mmsi) % 999999), Destination: 'SGSIN', CallSign: 'MOCK', Dimension: { A: 150, B: 40, C: 16, D: 16 }, MaximumStaticDraught: 10.5, Eta: { Month: 12, Day: 28, Hour: 8, Minute: 30 } } } }));
    }
  });
  const timer = setInterval(() => {
    for (const s of ships) {
      s.lat += (s.sog / 3600) * Math.cos((s.cog * Math.PI) / 180) / 60 * 3;
      s.lon += (s.sog / 3600) * Math.sin((s.cog * Math.PI) / 180) / 60 * 3;
      ws.send(JSON.stringify({ MessageType: 'PositionReport', MetaData: { MMSI: s.mmsi, ShipName: s.name, time_utc: new Date().toISOString() },
        Message: { PositionReport: { Latitude: s.lat, Longitude: s.lon, Sog: s.sog, Cog: s.cog, TrueHeading: Math.round(s.cog), NavigationalStatus: s.sog ? 0 : 1 } } }));
    }
  }, 3000);
  ws.on('close', () => clearInterval(timer));
});

const DAY = 86_400_000;
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/v1/vessels') {
    // Open Waters-style answer: ships scattered in the first requested box.
    const [s0, w0, n0, e0] = (url.searchParams.get('bbox') || '0,0,1,1').split(',').map(Number);
    const features = [];
    for (let i = 0; i < 300; i++) {
      const mmsi = 300000000 + i;
      features.push({ type: 'Feature', id: mmsi, geometry: { type: 'Point', coordinates: [w0 + rand() * (e0 - w0), s0 + rand() * (n0 - s0)] },
        properties: { kind: 'vessel', mmsi, name: `${NAMES[i % NAMES.length]} ${i}`, type: TYPES[i % TYPES.length], sog: rand() < 0.3 ? 0 : 8 + rand() * 12,
          cog: rand() * 360, heading: Math.round(rand() * 359), nav_status: 0, seen: new Date().toISOString(), length: 180, beam: 30, destination: 'MOCK' } });
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ type: 'FeatureCollection', features }));
  }
  const svc = url.pathname.split('/')[1];
  const where = url.searchParams.get('where') || '';
  let attrs = [];
  if (svc === 'PortWatch_chokepoints_database') {
    attrs = CHOKEPOINTS.map((c, i) => ({ portid: c.id, portname: c.name, lat: c.lat, lon: c.lon, vessel_count_total: 15000 + i * 900,
      vessel_count_container: 4000 + i * 100, vessel_count_dry_bulk: 5000, vessel_count_general_cargo: 2500, vessel_count_roro: 600, vessel_count_tanker: 3000 + i * 50,
      industry_top1: 'Mineral fuels', industry_top2: 'Machinery', industry_top3: 'Iron and steel' }));
  } else if (svc === 'Daily_Chokepoints_Data') {
    const lastYear = where.includes('AND');
    for (const [i, c] of CHOKEPOINTS.entries()) {
      for (let d = lastYear ? 37 : 120; d > 0; d--) {
        const base = 20 + i * 3;
        const drop = !lastYear && (c.name.startsWith('Bab') || c.name.startsWith('Suez')) ? 0.45 : !lastYear && c.name.startsWith('Panama') ? 0.85 : 1;
        attrs.push({ date: Date.now() - d * DAY - (lastYear ? 365 * DAY : 0), portid: c.id, portname: c.name,
          n_total: Math.round(base * drop * (0.85 + rand() * 0.3)), n_tanker: Math.round(base * 0.3 * drop), n_container: Math.round(base * 0.25 * drop), n_dry_bulk: 5, n_cargo: 10, capacity: 2.5e6 * drop });
      }
    }
  } else if (svc === 'PortWatch_ports_database') {
    attrs = [{ portid: 'port1114', portname: 'Singapore', country: 'Singapore', ISO3: 'SGP', lat: 1.26, lon: 103.83, vessel_count_total: 60000, industry_top1: 'Mineral fuels', industry_top2: 'Machinery' },
      { portid: 'port1188', portname: 'Shanghai', country: 'China', ISO3: 'CHN', lat: 31.35, lon: 121.6, vessel_count_total: 50000 }];
  } else if (svc === 'Daily_Ports_Data') {
    for (let d = 90; d > 0; d--) attrs.push({ date: Date.now() - d * DAY, portid: 'port1114', portcalls: 150 + Math.round(rand() * 60), import: 9e5 + rand() * 3e5, export: 7e5 + rand() * 2e5 });
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ features: attrs.map((a) => ({ attributes: a })) }));
}).listen(9002, () => console.log('mock AIS ws://127.0.0.1:9001 · mock PortWatch http://127.0.0.1:9002'));
