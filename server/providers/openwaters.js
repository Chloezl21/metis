// Open Waters AIS (https://openwaters.io/api/ais/) through its REST endpoint
// GET /v1/vessels: last known positions in the boxes Metis asks for. Free
// without a token for up to 100 square degrees; a token raises the cap, and a
// token with no area claim (World plan) may ask for the whole planet.
import { fromOpenWaters } from '../ais.js';

export function createOpenWatersProvider({ token = '', global = false, boxes, store, userAgent, intervalMs = 30_000, base = 'https://ais.openwaters.io', log = console }) {
  const status = {
    id: 'openwaters',
    label: global ? 'Open Waters AIS (worldwide)' : 'Open Waters AIS (follows your view)',
    state: 'idle', messages: 0, error: null, boxes, lastPoll: null, truncated: false,
  };
  let timer = null;
  let inFlight = false;

  async function poll() {
    if (inFlight) return;
    inFlight = true;
    try {
      const qs = new URLSearchParams({ kind: 'vessel' });
      if (!global) for (const [s, w, n, e] of status.boxes) qs.append('bbox', [s, w, n, e].map((x) => x.toFixed(3)).join(','));
      const headers = { 'User-Agent': userAgent, Accept: 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${base}/v1/vessels?${qs}`, { headers, signal: AbortSignal.timeout(45_000) });
      if (res.status === 401 || res.status === 403) { status.state = 'rejected'; throw new Error(`HTTP ${res.status}: token refused`); }
      if (res.status === 429) throw new Error('rate limited, slowing down');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      let n = 0;
      for (const f of body.features || []) {
        const rec = fromOpenWaters(f);
        if (rec) { store.upsert(rec); n++; }
      }
      status.messages += n;
      status.truncated = Boolean(body.truncated);
      status.state = 'live';
      status.error = null;
      status.lastPoll = new Date().toISOString();
    } catch (err) {
      if (status.state !== 'rejected') status.state = 'error';
      status.error = String(err.message || err).slice(0, 200);
      log.warn(`[openwaters] ${status.error}`);
    } finally {
      inFlight = false;
    }
  }

  function schedule() {
    timer = setTimeout(async () => { await poll(); schedule(); }, status.state === 'error' ? intervalMs * 2 : intervalMs);
  }

  return {
    status,
    start() { poll().then(schedule); },
    stop() { clearTimeout(timer); },
    setBoxes(next) {
      const changed = JSON.stringify(next) !== JSON.stringify(status.boxes);
      status.boxes = next;
      if (changed) poll(); // fetch the new view right away
    },
  };
}
