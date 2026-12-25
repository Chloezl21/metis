# Metis

**A live 3D globe of world shipping: commercial ships, ports, chokepoints and seaborne trade flows.**

Metis takes the idea behind [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view) (a browser globe that fuses public signals) and points it at the sea. Instead of one region, it watches the whole planet's maritime traffic and the trade that moves on it.

![Metis](docs/screenshot.jpg)

## What it does

- **Live ships (AIS).** Every commercial vessel your feeds can see, coloured by type (cargo, tanker, passenger, fishing, tug and service, high-speed craft), rotated to its heading, moving smoothly between reports. Pleasure craft and military vessels are hidden by default; one click shows them.
- **Click to track.** A ship's card shows its name, flag, MMSI, IMO, type, status, speed, course, destination, ETA, size and draught. **Track** locks the camera on it with its recent trail; **Bridge view** puts you on its bridge looking ahead.
- **Chokepoint watch.** All 28 chokepoints that IMF PortWatch monitors (Suez, Panama, Hormuz, Malacca, Bab el-Mandeb, Bosporus…), with daily transit counts for the last 120 days, the tanker share, cargo tonnage, and the change against the same period last year. Markers turn amber or red when traffic drops, so disruptions stand out.
- **Trade flows.** 41 of the world's major seaborne flows (containers, crude oil, LNG, iron ore, coal, grain and soy) routed along real sea lanes, with particles streaming from exporter to importer. Click a flow for its distance, sailing time and the chokepoints it depends on.
- **Ports.** 68 major container, oil, LNG and bulk ports, plus PortWatch's world ports database, with daily port calls and import/export tonnage.
- **Sensor looks.** NVG, FLIR, CRT and Noir post-processing with a tactical HUD.
- **Search** ships by name, MMSI or IMO, any port or strait, or `lat, lon`.
- **Share links** keep the camera and the selected ship, port, flow or chokepoint.

## Quick start

Needs Node.js 20 or newer.

```bash
npm install
npm run dev          # http://localhost:5173
```

For production:

```bash
npm run build
npm start            # http://localhost:8080
```

### Deploy to Vercel

The repo deploys to Vercel as is: `vercel.json` builds the app and serves the `api/` folder as serverless functions.

1. In Vercel, **Add New → Project**, import this GitHub repository, and keep the detected settings.
2. Optional: under **Settings → Environment Variables**, add `METIS_CONTACT` and any feed keys from `.env.example`.
3. Deploy. Every push to `main` redeploys; every pull request gets its own preview link.

On Vercel no server process stays running, so Metis switches to polling: each browser asks Open Waters for its own view every 30 seconds (Open Waters allows this from any website, and each viewer uses their own free allowance), and the functions in `api/` fetch Digitraffic and IMF PortWatch with CDN caching. The streaming-only feeds (AISStream websocket, AISHub, and ship trails) need the long-running Node server, so run `npm start` on a host such as Render, Railway, Fly.io or a VPS if you add those.

Or with Docker: `docker build -t metis . && docker run -p 8080:8080 --env-file .env metis`.

No account or key is needed to start. Copy `.env.example` to `.env` to add feeds.

## Live ships: what you get for free, and what costs money

There is no free, worldwide, real-time AIS feed after **31 December 2026**, when AISStream.io (the one God's Eye View uses) shuts down. Metis is built around that fact:

| Feed | Coverage | Cost | Setting |
| --- | --- | --- | --- |
| [Open Waters AIS](https://openwaters.io/api/ais/) | Follows your view: about 10°×10° anonymously, 20°×20° with a free token, worldwide on the paid World plan | Free (personal use); World plan about €199/month | on by default; `OPENWATERS_TOKEN`, `OPENWATERS_GLOBAL=1` |
| [Fintraffic Digitraffic](https://www.digitraffic.fi/en/marine-traffic/) | Whole Baltic Sea | Free, CC BY 4.0 | on by default |
| [AISHub](https://www.aishub.net) | Worldwide (terrestrial) | Free if you run an AIS receiver and share it | `AISHUB_USERNAME` |
| AISStream.io | Worldwide | Free, no new keys, **ends 31 Dec 2026** | `AISSTREAM_API_KEY` |

The green box on the globe shows where the free Open Waters feed is looking (Metis polls it every 30 seconds). Zoom into any coastline and it moves there. Part of Open Waters' worldwide coverage is relayed from AISHub and AISStream, so expect it to thin out in places after AISStream closes.

**Simulated traffic.** When no worldwide feed is configured, Metis fills the 41 trade lanes with about 4,600 simulated ships at realistic speeds, so the global picture isn't empty. They are drawn as hollow outlines, their cards say SIMULATED, and they hide wherever a free feed is delivering real ships. Turn them off in the Layers panel, and they turn off by themselves once you add a worldwide feed.

For satellite AIS (open ocean, far from coastal receivers), the options are commercial: Spire / Kpler, Datalastic, VesselFinder, and others. A new feed is one file in `server/providers/` that calls `store.upsert()`.

## Trade and chokepoint data

- **IMF PortWatch** (portwatch.imf.org): daily ship transits and estimated cargo tonnage per chokepoint, port calls and import/export estimates per port, from satellite AIS. Fetched by the server and cached (3 hours for chokepoints, 24 hours for the port list). If PortWatch is unreachable, Metis falls back to the bundled positions.
- **Trade flows** in `src/data/flows.js` are curated: which ports, which commodity, and a rounded public volume estimate for context. They are routed along the Eurostat MARNET maritime network by `npm run build:lanes`. Edit the list and rerun it to add your own.
- **Oil flows** per chokepoint are U.S. EIA figures for 2023.

## Configuration

See `.env.example`. The main settings:

- `METIS_CONTACT`: a URL or email for the User-Agent header, which Open Waters asks for.
- `OPENWATERS_TOKEN`, `OPENWATERS_GLOBAL`: a token and, on a World plan, worldwide coverage.
- `AISHUB_USERNAME`, `AISSTREAM_API_KEY`: worldwide feeds.
- `DIGITRAFFIC_ENABLED`, `OPENWATERS_ENABLED`: turn the free feeds off.
- `HOST=0.0.0.0`: serve on your network.

Keys stay on the server. The browser never sees them.

## How it fits together

```
server/
  index.js                 HTTP server, Vite in dev, vessel stream (SSE), PortWatch proxy
  store.js                 one vessel store, merged by MMSI, with trails
  ais.js                   message normalizers for each feed
  providers/               AISStream-format websockets, AISHub, Digitraffic
  portwatch.js             IMF PortWatch queries with caching
  oneshot.js               stateless lookups used by the Vercel functions
api/                       Vercel serverless functions (status, vessels, PortWatch)
shared/shipTypes.js        AIS ship types and categories
src/
  main.js                  app wiring, selection, search, share links
  globe.js                 Cesium viewer, basemaps, sensor-look shaders
  vessels.js               live ship layer with dead reckoning
  simulation.js            simulated traffic on the trade lanes
  flows.js                 trade-flow and shipping-network layers
  places.js                chokepoints and ports
  cards.js                 context-panel cards
  data/                    ports, chokepoints, flows, routed lanes
dev/mock-upstreams.mjs     fake AIS stream and PortWatch for offline development
```

Run the tests with `npm test`. To develop with no network at all:

```bash
node dev/mock-upstreams.mjs &
OPENWATERS_BASE=http://127.0.0.1:9002 PORTWATCH_BASE=http://127.0.0.1:9002 npm run dev
```

The Offline basemap uses Natural Earth imagery bundled with Cesium.

## Data sources and terms

- AIS positions: Open Waters AIS and its sources, Fintraffic Digitraffic (CC BY 4.0), AISHub, AISStream.io. Not for navigation.
- Chokepoints and ports: Sources: UN Global Platform; IMF PortWatch ([terms](https://www.imf.org/external/terms.htm)).
- Oil flows: U.S. Energy Information Administration, World Oil Transit Chokepoints.
- Sea routes: Eurostat MARNET via [searoute-js](https://github.com/johnx25bd/searoute) (MIT).
- Basemaps: Esri World Imagery, World Dark Gray and Ocean; OpenSeaMap seamarks; Natural Earth II via Cesium.
- Globe: CesiumJS (Apache 2.0).

Personal and non-commercial use of the free feeds is fine. Commercial use needs the providers' paid plans; check each one's terms.

## Credits

Inspired by [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view) by Bilawal Sidhu (MIT). Metis is an independent project and is not affiliated with God's Eye View. Its code is new, and it uses none of God's Eye View's name, branding or assets.

MIT licensed. See `LICENSE`.
