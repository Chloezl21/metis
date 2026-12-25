// In-memory vessel store shared by all providers. Merges partial records by
// MMSI, keeps a short position history for trails, prunes stale vessels, and
// tracks which MMSIs changed since the last broadcast.
const TRAIL = 40;

export function createStore({ maxAgeMs = 45 * 60_000, now = () => Date.now() } = {}) {
  const vessels = new Map();
  let dirty = new Set();

  function upsert(rec) {
    if (!rec?.mmsi) return;
    const prev = vessels.get(rec.mmsi);
    const next = prev ? { ...prev } : { mmsi: rec.mmsi, trail: [] };
    const staticOnly = rec.lat === undefined;
    for (const [k, v] of Object.entries(rec)) {
      if (v === undefined || k === 'trail') continue;
      // Static data must not overwrite when or by whom the position was heard.
      if (staticOnly && prev?.lat !== undefined && (k === 'ts' || k === 'src')) continue;
      next[k] = v;
    }
    if (rec.lat !== undefined && rec.lon !== undefined) {
      const last = next.trail[next.trail.length - 1];
      if (!last || last[0] !== rec.lat || last[1] !== rec.lon) {
        next.trail = [...next.trail.slice(-(TRAIL - 1)), [rec.lat, rec.lon, rec.ts ?? now()]];
      }
      next.seen = now();
    }
    vessels.set(rec.mmsi, next);
    if (next.lat !== undefined) dirty.add(rec.mmsi);
  }

  function prune() {
    const cutoff = now() - maxAgeMs;
    let removed = 0;
    for (const [m, v] of vessels) {
      if ((v.seen ?? 0) < cutoff && (v.ts ?? 0) < cutoff) { vessels.delete(m); removed++; }
    }
    return removed;
  }

  /** Vessels with a position, as compact wire rows (no trail). */
  function rows(mmsis) {
    const out = [];
    const list = mmsis ? [...mmsis].map((m) => vessels.get(m)).filter(Boolean) : vessels.values();
    for (const v of list) {
      if (v.lat === undefined) continue;
      const { trail, seen, ...row } = v;
      out.push(row);
    }
    return out;
  }

  function takeDirty() {
    const d = dirty;
    dirty = new Set();
    return d;
  }

  return {
    upsert, prune, rows, takeDirty,
    get: (m) => vessels.get(m),
    get size() { return vessels.size; },
    countBySource() {
      const c = {};
      for (const v of vessels.values()) if (v.lat !== undefined) c[v.src] = (c[v.src] || 0) + 1;
      return c;
    },
  };
}
