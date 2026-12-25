// Polling providers: AISHub (worldwide, for receiver-owning members) and
// Fintraffic Digitraffic (Baltic Sea, free and open).
import { fromAisHub, fromDigitrafficLocation, fromDigitrafficVessel } from '../ais.js';

function createPoller({ id, label, intervalMs, run, log = console }) {
  const status = { id, label, state: 'idle', messages: 0, error: null, lastPoll: null };
  let timer = null;
  async function tick() {
    try {
      const n = await run();
      status.messages += n;
      status.state = 'live';
      status.error = null;
      status.lastPoll = new Date().toISOString();
    } catch (err) {
      status.state = 'error';
      status.error = String(err.message || err).slice(0, 200);
      log.warn(`[${id}] ${status.error}`);
    }
    timer = setTimeout(tick, intervalMs);
  }
  return {
    status,
    start() { tick(); },
    stop() { clearTimeout(timer); },
  };
}

async function getJson(url, headers) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(45_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return res.json();
}

export function createAisHubProvider({ username, store, userAgent, log }) {
  // AISHub allows one request per minute per account.
  const url = `https://data.aishub.net/ws.php?username=${encodeURIComponent(username)}&format=1&output=json&compress=0`;
  return createPoller({
    id: 'aishub', label: 'AISHub (worldwide)', intervalMs: 61_000, log,
    async run() {
      const body = await getJson(url, { 'User-Agent': userAgent });
      const [head, rows] = Array.isArray(body) ? body : [];
      if (head?.ERROR) throw new Error(head.ERROR_MESSAGE || 'AISHub error');
      let n = 0;
      for (const row of rows || []) {
        const rec = fromAisHub(row);
        if (rec) { store.upsert(rec); n++; }
      }
      return n;
    },
  });
}

export function createDigitrafficProvider({ store, userAgent, log }) {
  const base = 'https://meri.digitraffic.fi/api/ais/v1';
  const headers = { 'Digitraffic-User': userAgent, 'Accept-Encoding': 'gzip' };
  let staticAt = 0;
  return createPoller({
    id: 'digitraffic', label: 'Digitraffic (Baltic Sea)', intervalMs: 30_000, log,
    async run() {
      // Static data (names, types) changes slowly: refresh it every 30 minutes.
      if (Date.now() - staticAt > 30 * 60_000) {
        const vessels = await getJson(`${base}/vessels`, headers);
        for (const v of vessels || []) {
          const rec = fromDigitrafficVessel(v);
          if (rec) store.upsert(rec);
        }
        staticAt = Date.now();
      }
      const geo = await getJson(`${base}/locations`, headers);
      let n = 0;
      for (const f of geo?.features || []) {
        const rec = fromDigitrafficLocation(f);
        if (rec) { store.upsert(rec); n++; }
      }
      return n;
    },
  });
}
