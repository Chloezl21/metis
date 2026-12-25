// Metis server: serves the app, runs the AIS providers into one vessel store,
// streams vessels to browsers over Server-Sent Events, and proxies IMF
// PortWatch with a cache. `node server/index.js --dev` mounts Vite for hot
// reload; without it, the built app in dist/ is served.
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore } from './store.js';
import { clampBox } from './ais.js';
import { createAisStreamProvider } from './providers/aisstreamCompat.js';
import { createAisHubProvider, createDigitrafficProvider } from './providers/polling.js';
import { createOpenWatersProvider } from './providers/openwaters.js';
import * as portwatch from './portwatch.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(join(root, '.env')); } catch { /* no .env: defaults */ }

const DEV = process.argv.includes('--dev');
const env = process.env;
const PORT = Number(env.PORT) || (DEV ? 5173 : 8080);
const HOST = env.HOST || '127.0.0.1';
const on = (v, dflt) => (v === undefined || v === '' ? dflt : !/^(0|false|no|off)$/i.test(v));
const USER_AGENT = `metis-maritime/0.1 (${env.METIS_CONTACT || 'self-hosted; set METIS_CONTACT'})`;

// ---------- vessel providers ----------
const store = createStore({ maxAgeMs: (Number(env.VESSEL_MAX_AGE_MIN) || 45) * 60_000 });
const providers = [];
const GLOBAL = [[-90, -180, 90, 180]];

let openWaters = null;
const owToken = env.OPENWATERS_TOKEN || '';
const owGlobal = on(env.OPENWATERS_GLOBAL, false);
const owMaxSqDeg = Number(env.OPENWATERS_MAX_SQ_DEG) || (owToken ? 400 : 100);
if (on(env.OPENWATERS_ENABLED, true)) {
  openWaters = createOpenWatersProvider({
    token: owToken, global: owGlobal, store, userAgent: USER_AGENT,
    boxes: owGlobal ? GLOBAL : [clampBox([35.5, -6.5, 37, -4.5], owMaxSqDeg)], // Gibraltar until a viewer reports a view
    base: env.OPENWATERS_BASE || undefined,
  });
  providers.push(openWaters);
}
if (env.AISSTREAM_API_KEY) {
  providers.push(createAisStreamProvider({
    id: 'aisstream', label: 'AISStream.io (worldwide, ends 31 Dec 2026)',
    url: 'wss://stream.aisstream.io/v0/stream', apiKey: env.AISSTREAM_API_KEY,
    boxes: GLOBAL, store, userAgent: USER_AGENT,
  }));
}
if (env.AISHUB_USERNAME) {
  providers.push(createAisHubProvider({ username: env.AISHUB_USERNAME, store, userAgent: USER_AGENT }));
}
if (on(env.DIGITRAFFIC_ENABLED, true)) {
  providers.push(createDigitrafficProvider({ store, userAgent: USER_AGENT }));
}
for (const p of providers) p.start();
setInterval(() => store.prune(), 60_000).unref();

const hasGlobalLive = Boolean(env.AISSTREAM_API_KEY || env.AISHUB_USERNAME || owGlobal);

// ---------- SSE fan-out ----------
const clients = new Set();
setInterval(() => {
  const dirty = store.takeDirty();
  if (!dirty.size || !clients.size) return;
  const payload = `event: delta\ndata: ${JSON.stringify(store.rows(dirty))}\n\n`;
  for (const res of clients) res.write(payload);
}, 2_000).unref();
setInterval(() => {
  const payload = `event: status\ndata: ${JSON.stringify(statusBody())}\n\n`;
  for (const res of clients) res.write(payload);
}, 10_000).unref();

function statusBody() {
  return {
    hasGlobalLive,
    vessels: store.countBySource(),
    providers: providers.map((p) => ({ ...p.status })),
  };
}

// ---------- HTTP ----------
const json = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};
const readBody = (req) =>
  new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 10_000) req.destroy(); });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });

let viewportTimer = null;
async function api(req, res, url) {
  const path = url.pathname;
  if (path === '/api/status') return json(res, 200, statusBody());

  if (path === '/api/vessels/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
    });
    res.write(`event: status\ndata: ${JSON.stringify(statusBody())}\n\n`);
    res.write(`event: snapshot\ndata: ${JSON.stringify(store.rows())}\n\n`);
    clients.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
    req.on('close', () => { clients.delete(res); clearInterval(ping); });
    return;
  }

  if (path === '/api/viewport' && req.method === 'POST') {
    // The most recent viewer's view steers the Open Waters subscription.
    let box;
    try { box = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad json' }); }
    const vals = [box.s, box.w, box.n, box.e].map(Number);
    if (vals.some((v) => !Number.isFinite(v))) return json(res, 400, { error: 'bad box' });
    if (openWaters && !owGlobal) {
      clearTimeout(viewportTimer);
      viewportTimer = setTimeout(() => openWaters.setBoxes([clampBox(vals, owMaxSqDeg)]), 1500);
    }
    return json(res, 200, { ok: true, maxSqDeg: owGlobal ? null : owMaxSqDeg });
  }

  const vm = path.match(/^\/api\/vessel\/(\d{9})$/);
  if (vm) {
    const v = store.get(vm[1]);
    return v ? json(res, 200, v) : json(res, 404, { error: 'not tracked' });
  }

  try {
    if (path === '/api/portwatch/chokepoints') return json(res, 200, await portwatch.chokepoints());
    if (path === '/api/portwatch/ports') return json(res, 200, await portwatch.ports());
    const pm = path.match(/^\/api\/portwatch\/port\/(port\d+)$/);
    if (pm) return json(res, 200, await portwatch.portDaily(pm[1]));
  } catch (err) {
    return json(res, 502, { error: String(err.message || err) });
  }
  return json(res, 404, { error: 'not found' });
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.ktx2': 'image/ktx2', '.woff2': 'font/woff2',
};
function serveStatic(req, res, url) {
  const dist = join(root, 'dist');
  let file = normalize(join(dist, decodeURIComponent(url.pathname)));
  if (!file.startsWith(dist)) { res.writeHead(403); return res.end(); }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
  if (!existsSync(file)) { res.writeHead(500); return res.end('Run `npm run build` first, or use `npm run dev`.'); }
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
  createReadStream(file).pipe(res);
}

let vite = null;
if (DEV) {
  const { createServer } = await import('vite');
  vite = await createServer({ root, server: { middlewareMode: true }, appType: 'spa' });
}

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      api(req, res, url).catch((err) => json(res, 500, { error: String(err.message || err) }));
    } else if (vite) {
      vite.middlewares(req, res);
    } else {
      serveStatic(req, res, url);
    }
  })
  .listen(PORT, HOST, () => {
    console.log(`\n  Metis running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}\n`);
    console.log(`  Live vessel providers: ${providers.map((p) => p.status.label).join(', ') || 'none'}`);
    if (!hasGlobalLive) console.log('  No worldwide AIS feed configured: the globe adds simulated traffic (see README).');
  });

export { store };
