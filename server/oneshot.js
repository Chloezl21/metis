// Stateless, request-time vessel lookups for serverless hosts (Vercel), where
// no process stays up to hold sockets or a vessel store. Each call fetches the
// free feeds for one box and returns wire rows; small module-level caches
// help while a function instance stays warm.
import { fromOpenWaters, fromDigitrafficLocation, fromDigitrafficVessel, clampBox } from './ais.js';

const BALTIC = [53.5, 9, 66, 31];
const overlaps = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const userAgent = () => `metis-maritime/0.1 (${process.env.METIS_CONTACT || 'self-hosted; set METIS_CONTACT'})`;

export async function openWatersBox(box) {
  const token = process.env.OPENWATERS_TOKEN || '';
  const global = /^(1|true|yes|on)$/i.test(process.env.OPENWATERS_GLOBAL || '');
  const maxSqDeg = Number(process.env.OPENWATERS_MAX_SQ_DEG) || (token ? 400 : 100);
  const qs = new URLSearchParams({ kind: 'vessel' });
  if (!global) qs.append('bbox', clampBox(box, maxSqDeg).map((x) => x.toFixed(3)).join(','));
  const headers = { 'User-Agent': userAgent(), Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const base = process.env.OPENWATERS_BASE || 'https://ais.openwaters.io';
  const res = await fetch(`${base}/v1/vessels?${qs}`, { headers, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Open Waters HTTP ${res.status}`);
  const body = await res.json();
  return (body.features || []).map(fromOpenWaters).filter(Boolean);
}

let dtStatic = { at: 0, byMmsi: new Map() };
let dtLocations = { at: 0, rows: [] };
export async function digitraffic() {
  const base = 'https://meri.digitraffic.fi/api/ais/v1';
  const headers = { 'Digitraffic-User': userAgent() };
  const now = Date.now();
  if (now - dtStatic.at > 30 * 60_000) {
    const res = await fetch(`${base}/vessels`, { headers, signal: AbortSignal.timeout(20_000) });
    if (res.ok) {
      const byMmsi = new Map();
      for (const v of await res.json()) { const r = fromDigitrafficVessel(v); if (r) byMmsi.set(r.mmsi, r); }
      dtStatic = { at: now, byMmsi };
    }
  }
  if (now - dtLocations.at > 25_000) {
    const res = await fetch(`${base}/locations`, { headers, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Digitraffic HTTP ${res.status}`);
    const geo = await res.json();
    const rows = [];
    for (const f of geo.features || []) {
      const loc = fromDigitrafficLocation(f);
      if (!loc) continue;
      const st = dtStatic.byMmsi.get(loc.mmsi);
      rows.push(st ? { ...st, ...loc } : loc);
    }
    dtLocations = { at: now, rows };
  }
  return dtLocations.rows;
}

/** Vessels in [s, w, n, e] from every free feed that covers it. */
export async function vesselsInBox(box, sources = null) {
  const want = (id) => !sources || sources.includes(id);
  const providers = [];
  const jobs = [];
  if (want('openwaters') && !/^(0|false|no|off)$/i.test(process.env.OPENWATERS_ENABLED || '')) {
    jobs.push(openWatersBox(box).then(
      (rows) => { providers.push({ id: 'openwaters', label: 'Open Waters AIS (follows your view)', state: 'live', count: rows.length }); return rows; },
      (err) => { providers.push({ id: 'openwaters', label: 'Open Waters AIS (follows your view)', state: 'error', error: err.message }); return []; },
    ));
  }
  if (want('digitraffic') && !/^(0|false|no|off)$/i.test(process.env.DIGITRAFFIC_ENABLED || '')) {
    jobs.push(
      (overlaps(box, BALTIC) ? digitraffic() : Promise.resolve([])).then(
        (rows) => { providers.push({ id: 'digitraffic', label: 'Digitraffic (Baltic Sea)', state: 'live', count: rows.length }); return rows; },
        (err) => { providers.push({ id: 'digitraffic', label: 'Digitraffic (Baltic Sea)', state: 'error', error: err.message }); return []; },
      ),
    );
  }
  const rows = (await Promise.all(jobs)).flat();
  // Open Waters may relay the same ship Digitraffic reports: keep the newest.
  const byMmsi = new Map();
  for (const r of rows) { const p = byMmsi.get(r.mmsi); if (!p || (r.ts || 0) > (p.ts || 0)) byMmsi.set(r.mmsi, r); }
  return { rows: [...byMmsi.values()], providers };
}
