// IMF PortWatch (portwatch.imf.org) through its public ArcGIS feature services:
// daily transit counts and estimated trade volume for 28 chokepoints, a world
// ports database, and daily port calls / import / export estimates per port.
// Sources: UN Global Platform; IMF PortWatch. Terms: imf.org/external/terms.htm
const BASE = process.env.PORTWATCH_BASE || 'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services';
const DAY = 86_400_000;

const cache = new Map();
async function cached(key, ttlMs, load) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  try {
    const value = await load();
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch (err) {
    if (hit) return { ...hit.value, stale: true }; // serve stale on failure
    throw err;
  }
}

const isoDay = (t) => new Date(t).toISOString().slice(0, 10);

async function query(service, params) {
  const rows = [];
  for (let offset = 0; offset < 50_000; ) {
    const qs = new URLSearchParams({
      where: '1=1', outFields: '*', returnGeometry: 'false', f: 'json',
      resultOffset: String(offset), resultRecordCount: '2000', ...params,
    });
    const res = await fetch(`${BASE}/${service}/FeatureServer/0/query?${qs}`, {
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) throw new Error(`PortWatch ${service}: HTTP ${res.status}`);
    const body = await res.json();
    if (body.error) throw new Error(`PortWatch ${service}: ${body.error.message || 'query error'}`);
    const page = (body.features || []).map((f) => f.attributes);
    rows.push(...page);
    if (!body.exceededTransferLimit || !page.length) break;
    offset += page.length;
  }
  return rows;
}

const dayOf = (v) => (typeof v === 'number' ? isoDay(v) : String(v).slice(0, 10));
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

/** Chokepoints with locations, long-run averages and recent daily series. */
export function chokepoints() {
  return cached('chokepoints', 3 * 3600_000, async () => {
    const now = Date.now();
    const [db, recent, lastYear] = await Promise.all([
      query('PortWatch_chokepoints_database', {}),
      query('Daily_Chokepoints_Data', {
        where: `date >= DATE '${isoDay(now - 120 * DAY)}'`,
        outFields: 'date,portid,portname,n_total,n_tanker,n_container,n_dry_bulk,n_cargo,capacity,capacity_tanker',
        orderByFields: 'date ASC',
      }),
      query('Daily_Chokepoints_Data', {
        where: `date >= DATE '${isoDay(now - 365 * DAY - 30 * DAY)}' AND date < DATE '${isoDay(now - 365 * DAY + 7 * DAY)}'`,
        outFields: 'date,portid,n_total',
      }),
    ]);
    const byId = new Map();
    for (const c of db) {
      byId.set(c.portid, {
        id: c.portid, name: c.portname, lat: c.lat, lon: c.lon,
        yearlyAvg: c.vessel_count_total,
        mix: {
          container: c.vessel_count_container, dryBulk: c.vessel_count_dry_bulk,
          generalCargo: c.vessel_count_general_cargo, roro: c.vessel_count_roro,
          tanker: c.vessel_count_tanker,
        },
        industries: [c.industry_top1, c.industry_top2, c.industry_top3].filter(Boolean),
        series: [],
      });
    }
    for (const r of recent) {
      const c = byId.get(r.portid);
      if (!c) continue;
      c.series.push({
        d: dayOf(r.date), n: r.n_total, tanker: r.n_tanker, container: r.n_container,
        bulk: r.n_dry_bulk, cap: Math.round(r.capacity || 0),
      });
    }
    const ly = new Map();
    for (const r of lastYear) {
      if (!ly.has(r.portid)) ly.set(r.portid, []);
      ly.get(r.portid).push(r.n_total);
    }
    for (const c of byId.values()) {
      const last = c.series.slice(-7).map((s) => s.n);
      const prev30 = c.series.slice(-30).map((s) => s.n);
      c.latest = c.series[c.series.length - 1] || null;
      c.avg7 = avg(last);
      c.avg30 = avg(prev30);
      c.avgLastYear = avg(ly.get(c.id) || []);
      c.yoy = c.avg30 && c.avgLastYear ? c.avg30 / c.avgLastYear - 1 : null;
    }
    return { updated: new Date().toISOString(), chokepoints: [...byId.values()] };
  });
}

/** World ports database (location, country, traffic mix). */
export function ports() {
  return cached('ports', 24 * 3600_000, async () => {
    const rows = await query('PortWatch_ports_database', {});
    return {
      updated: new Date().toISOString(),
      ports: rows
        .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .map((p) => ({
          id: p.portid, name: p.portname, country: p.countrynoaccents || p.country,
          iso3: p.ISO3, lat: p.lat, lon: p.lon,
          vessels: p.vessel_count_total, container: p.vessel_count_container,
          tanker: p.vessel_count_tanker, bulk: p.vessel_count_dry_bulk,
          industries: [p.industry_top1, p.industry_top2, p.industry_top3].filter(Boolean),
          shareImport: p.share_country_maritime_import, shareExport: p.share_country_maritime_export,
        })),
    };
  });
}

/** Last 90 days of port calls and estimated import/export tonnage for one port. */
export function portDaily(portid) {
  if (!/^port\d{1,6}$/.test(portid)) return Promise.reject(new Error('bad port id'));
  return cached(`port:${portid}`, 6 * 3600_000, async () => {
    const rows = await query('Daily_Ports_Data', {
      where: `portid = '${portid}' AND date >= DATE '${isoDay(Date.now() - 90 * DAY)}'`,
      outFields: 'date,portid,portname,portcalls,import,export',
      orderByFields: 'date ASC',
    });
    return {
      id: portid,
      series: rows.map((r) => ({ d: dayOf(r.date), calls: r.portcalls, imp: r.import, exp: r.export })),
    };
  });
}
