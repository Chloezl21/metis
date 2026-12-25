// WebSocket client for AISStream-format feeds: AISStream.io itself (closes
// 31 Dec 2026) and Open Waters' aisstream-compatible /v0/stream. One socket per
// provider; a new subscribe message replaces the old one, so following the
// viewport never needs a reconnect.
import WebSocket from 'ws';
import { fromAisStream } from '../ais.js';

const MESSAGE_TYPES = [
  'PositionReport', 'StandardClassBPositionReport', 'ExtendedClassBPositionReport',
  'ShipStaticData', 'StaticDataReport',
];

export function createAisStreamProvider({ id, label, url, apiKey = '', boxes, store, userAgent, log = console }) {
  const status = { id, label, state: 'idle', messages: 0, error: null, boxes };
  let ws = null;
  let retry = 0;
  let timer = null;
  let stopped = false;
  let lastMessageAt = 0;

  const subscribeMessage = () =>
    JSON.stringify({
      APIKey: apiKey,
      BoundingBoxes: status.boxes.map(([s, w, n, e]) => [[s, w], [n, e]]),
      FilterMessageTypes: MESSAGE_TYPES,
    });

  function connect() {
    if (stopped) return;
    status.state = 'connecting';
    ws = new WebSocket(url, { headers: { 'User-Agent': userAgent } });
    ws.on('open', () => {
      status.state = 'live';
      status.error = null;
      ws.send(subscribeMessage());
    });
    ws.on('message', (data) => {
      lastMessageAt = Date.now();
      let env;
      try { env = JSON.parse(data.toString()); } catch { return; }
      if (env?.error) {
        status.error = String(env.error).slice(0, 200);
        log.warn(`[${id}] upstream error: ${status.error}`);
        return;
      }
      const rec = fromAisStream(env, id);
      if (rec) { store.upsert(rec); status.messages++; retry = 0; }
    });
    ws.on('unexpected-response', (_req, res) => {
      status.error = `HTTP ${res.statusCode}`;
      if (res.statusCode === 401 || res.statusCode === 403) status.state = 'rejected';
    });
    ws.on('error', (err) => {
      status.error = String(err.message || err).slice(0, 200);
    });
    ws.on('close', () => {
      ws = null;
      if (stopped || status.state === 'rejected') return;
      status.state = 'reconnecting';
      const delay = Math.min(120_000, 2_000 * 2 ** retry++);
      timer = setTimeout(connect, delay);
    });
  }

  // A silent socket is a dead socket: recycle it after two minutes.
  const watchdog = setInterval(() => {
    if (ws && status.state === 'live' && lastMessageAt && Date.now() - lastMessageAt > 120_000) {
      log.warn(`[${id}] no messages for 2 min, reconnecting`);
      ws.terminate();
    }
  }, 30_000);

  return {
    status,
    start() { stopped = false; connect(); },
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearInterval(watchdog);
      ws?.close();
    },
    /** Replace the subscribed boxes ([s, w, n, e] each). */
    setBoxes(next) {
      const same = JSON.stringify(next) === JSON.stringify(status.boxes);
      status.boxes = next;
      if (!same && ws?.readyState === WebSocket.OPEN) ws.send(subscribeMessage());
    },
  };
}
