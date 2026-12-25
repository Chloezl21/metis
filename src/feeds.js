// Browser side of the live vessel feed: Server-Sent Events from the Metis
// server, plus reporting the current view so the server can steer
// viewport-limited providers (Open Waters without a worldwide plan).
import * as Cesium from 'cesium';
import { clampBox } from './geo.js';
import { fromOpenWaters } from '../server/ais.js';

const BALTIC = [53.5, 9, 66, 31];
const overlaps = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

export function connectFeeds(viewer, vessels, { onStatus, onOffline, onViewportBox }) {
  let source = null;
  let lastStatus = null;
  let retry = 0;

  function open() {
    source = new EventSource('/api/vessels/stream');
    source.addEventListener('snapshot', (e) => { retry = 0; vessels.upsert(JSON.parse(e.data)); });
    source.addEventListener('delta', (e) => vessels.upsert(JSON.parse(e.data)));
    source.addEventListener('status', (e) => { lastStatus = JSON.parse(e.data); onStatus(lastStatus); });
    source.onerror = () => {
      source.close();
      if (retry++ > 2 && !lastStatus) { onOffline(); return; }
      setTimeout(open, Math.min(30_000, 2000 * retry));
    };
  }

  // Serverless hosts (Vercel) keep no process running, so there the browser
  // polls /api/vessels for its own view every 30 seconds instead of streaming.
  let pollMode = false;
  let pollTimer = null;
  let currentBox = null;
  async function poll() {
    clearTimeout(pollTimer);
    if (currentBox) {
      const b = clampBox([currentBox.s, currentBox.w, currentBox.n, currentBox.e], maxSqDeg)
        .map((x, i) => (i < 2 ? Math.ceil(x * 10) : Math.floor(x * 10)) / 10) // rounded inward: shared cache, never over the area cap
        .map((x) => x.toFixed(1));
      const box = b.map(Number);
      const jobs = [];
      const direct = lastStatus?.openwatersDirect;
      if (direct) {
        jobs.push(fetch(`https://ais.openwaters.io/v1/vessels?kind=vessel&bbox=${b.join(',')}`)
          .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
          .then((body) => {
            const rows = (body.features || []).map(fromOpenWaters).filter(Boolean);
            return { rows, providers: [{ id: 'openwaters', state: 'live', count: rows.length }] };
          })
          .catch((err) => ({ rows: [], providers: [{ id: 'openwaters', state: 'error', error: err.message }] })));
      }
      if (!direct || overlaps(box, BALTIC)) {
        jobs.push(fetch(`/api/vessels?bbox=${b.join(',')}${direct ? '&sources=digitraffic' : ''}`)
          .then((r) => r.json())
          .catch(() => ({ rows: [], providers: [] })));
      }
      try {
        const results = await Promise.all(jobs);
        const rows = results.flatMap((x) => x.rows || []);
        const reported = results.flatMap((x) => x.providers || []);
        vessels.upsert(rows);
        const counts = { ...(lastStatus.vessels || {}) };
        for (const p of reported) counts[p.id] = p.count || 0;
        lastStatus = { ...lastStatus, vessels: counts, providers: lastStatus.providers.map((p) => ({ ...p, ...reported.find((q) => q.id === p.id) })) };
        onStatus(lastStatus);
      } catch { /* try again next round */ }
    }
    pollTimer = setTimeout(poll, 30_000);
  }

  // Probe first: a static deployment has no /api and runs offline.
  fetch('/api/status')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((s) => {
      lastStatus = s;
      if (s.mode === 'poll') { pollMode = true; maxSqDeg = s.maxSqDeg || 100; }
      onStatus(s);
      if (!pollMode) open();
      else reportView();
    })
    .catch(() => onOffline());

  let maxSqDeg = 100;
  function reportView() {
    const rect = viewer.camera.computeViewRectangle();
    if (!rect) return;
    const box = { s: rect.south, w: rect.west, n: rect.north, e: rect.east };
    for (const k in box) box[k] = Cesium.Math.toDegrees(box[k]);
    if (box.w > box.e) { box.w = -180; box.e = 180; } // view spans the antimeridian
    if (pollMode) {
      currentBox = box;
      onViewportBox(lastStatus?.hasGlobalLive ? null : clampBox([box.s, box.w, box.n, box.e], maxSqDeg));
      poll();
      return;
    }
    fetch('/api/viewport', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(box) })
      .then((r) => r.json())
      .then((res) => {
        if (res.maxSqDeg) maxSqDeg = res.maxSqDeg;
        onViewportBox(res.maxSqDeg === null ? null : clampBox([box.s, box.w, box.n, box.e], maxSqDeg));
      })
      .catch(() => {});
  }
  viewer.camera.moveEnd.addEventListener(reportView);
  setTimeout(reportView, 1500);

  return { get status() { return lastStatus; } };
}
