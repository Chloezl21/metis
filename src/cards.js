// HTML for the context panel. Every value that came from a feed is escaped.
import { CATEGORIES, typeLabel, NAV_STATUS } from '../shared/shipTypes.js';
import { COMMODITIES } from './data/flows.js';
import { flagOf } from './flags.js';
import { chokeColor, PORT_COLORS } from './places.js';

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => (Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d }) : '—');
const pct = (x) => (Number.isFinite(x) ? `${x > 0 ? '+' : ''}${Math.round(x * 100)}%` : '—');
const ll = (lat, lon) => `${Math.abs(lat).toFixed(3)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(3)}°${lon >= 0 ? 'E' : 'W'}`;
export function ago(ts) {
  if (!ts) return '—';
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 90) return `${Math.round(s)} s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}
const row = (k, v) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`;

/** Inline SVG sparkline; series is an array of numbers. */
export function spark(series, { color = '#4fe3ff', series2 = null, color2 = '#ff8a3d', h = 56 } = {}) {
  const vals = series.filter(Number.isFinite);
  if (vals.length < 2) return '<p class="muted">No recent daily data.</p>';
  const w = 300, max = Math.max(...vals, ...(series2 || []).filter(Number.isFinite)) || 1;
  const path = (s) => s.map((v, i) => `${i ? 'L' : 'M'}${((i / (s.length - 1)) * w).toFixed(1)},${(h - (v / max) * (h - 4) - 2).toFixed(1)}`).join('');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Daily trend">
    <path d="${path(series)} L${w},${h} L0,${h} Z" fill="${color}" opacity="0.12"/>
    <path d="${path(series)}" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke"/>
    ${series2 ? `<path d="${path(series2)}" fill="none" stroke="${color2}" stroke-width="1.3" vector-effect="non-scaling-stroke"/>` : ''}
  </svg>`;
}

const bars = (rows) =>
  `<div class="bars">${rows.map(([label, v, max, color]) => `
    <div class="bar"><span>${esc(label)}</span><i style="--w:${max ? Math.max(2, (v / max) * 100) : 0}%;--c:${color}"></i><b>${fmt(v)}</b></div>`).join('')}</div>`;

export function vesselCard(rec, { srcLabel, tracking, bridge }) {
  const cat = CATEGORIES[rec.cat] || CATEGORIES.other;
  const size = rec.len ? `${fmt(rec.len)} × ${fmt(rec.beam)} m` : '—';
  return `
  <div class="kicker" style="--c:${cat.color}">${esc(cat.label)} · <span class="live">LIVE</span> ${esc(srcLabel)}</div>
  <h3>${esc(rec.name || 'Unnamed vessel')}</h3>
  <p class="sub">${esc(flagOf(rec.mmsi) || '')} · MMSI ${esc(rec.mmsi)}${rec.imo ? ` · IMO ${esc(rec.imo)}` : ''}${rec.call ? ` · ${esc(rec.call)}` : ''}</p>
  <dl class="grid">
    ${row('Type', esc(typeLabel(rec.type)))}
    ${row('Status', esc(NAV_STATUS[rec.nav] ?? '—'))}
    ${row('Speed', rec.sog !== undefined ? `${fmt(rec.sog, 1)} kn` : '—')}
    ${row('Course', rec.cog !== undefined ? `${fmt(rec.cog)}°` : '—')}
    ${row('Heading', rec.hdg !== undefined ? `${fmt(rec.hdg)}°` : '—')}
    ${row('Destination', esc(rec.dest || '—'))}
    ${row('ETA', esc(rec.eta || '—'))}
    ${row('Size', size)}
    ${row('Draught', rec.draught ? `${fmt(rec.draught, 1)} m` : '—')}
    ${row('Last report', esc(ago(rec.ts)))}
  </dl>
  <p class="pos">${ll(rec.lat, rec.lon)}</p>
  <div class="btns">
    <button data-act="track" aria-pressed="${tracking}">${tracking ? 'Stop tracking' : 'Track'}</button>
    <button data-act="bridge" aria-pressed="${bridge}">${bridge ? 'Leave bridge view' : 'Bridge view'}</button>
    <button data-act="close">Close</button>
  </div>
  <p class="links">Look up: <a href="https://www.marinetraffic.com/en/ais/details/ships/mmsi:${esc(rec.mmsi)}" target="_blank" rel="noopener">MarineTraffic</a> · <a href="https://www.vesselfinder.com/vessels/details/${esc(rec.mmsi)}" target="_blank" rel="noopener">VesselFinder</a>${rec.imo ? ` · <a href="https://www.equasis.org/" target="_blank" rel="noopener">Equasis</a>` : ''}</p>
  <p class="note">Position is extrapolated from the last report at its speed and course. Not for navigation.</p>`;
}

export function simCard(ship, ports) {
  const cat = CATEGORIES[ship.cat];
  const from = ports.get(ship.reverse ? ship.flow.to : ship.flow.from);
  const to = ports.get(ship.reverse ? ship.flow.from : ship.flow.to);
  const left = ship.lane.length - ship.s;
  return `
  <div class="kicker" style="--c:${cat.color}">${esc(cat.label)} · <span class="sim">SIMULATED</span></div>
  <h3>Simulated ${esc(COMMODITIES[ship.flow.commodity].label.toLowerCase())} carrier</h3>
  <p class="sub">${esc(from?.name)} → ${esc(to?.name)}</p>
  <dl class="grid">
    ${row('Speed', `${fmt(ship.sog, 1)} kn`)}
    ${row('Course', `${fmt(ship.cog)}°`)}
    ${row('Distance to go', `${fmt(left)} nm`)}
    ${row('Days to go', fmt(left / ship.sog / 24, 1))}
  </dl>
  <p class="pos">${ll(ship.lat, ship.lon)}</p>
  <div class="btns"><button data-act="close">Close</button></div>
  <p class="note">This is not a real ship. Metis fills the trade lanes with simulated traffic when no worldwide AIS feed is configured. Add an AIS feed in <code>.env</code> to see real ships everywhere (README, “Live ships”).</p>`;
}

export function chokeCard(c, { liveNear, simNear, flowsThrough, ports }) {
  const s = c.series || [];
  const color = chokeColor(c);
  const mix = c.mix && Object.values(c.mix).some(Boolean)
    ? bars([
      ['Container', c.mix.container, c.yearlyAvg, '#4fe3ff'], ['Dry bulk', c.mix.dryBulk, c.yearlyAvg, '#ff5470'],
      ['General cargo', c.mix.generalCargo, c.yearlyAvg, '#9aa4b1'], ['Ro-ro', c.mix.roro, c.yearlyAvg, '#7dff8a'],
      ['Tanker', c.mix.tanker, c.yearlyAvg, '#ff8a3d'],
    ]) : '';
  return `
  <div class="kicker" style="--c:${color}">Maritime chokepoint${c.series?.length ? ' · <span class="live">PORTWATCH</span>' : ''}</div>
  <h3>${esc(c.name)}</h3>
  ${c.series?.length ? `
  <div class="big">
    <div><b>${fmt(c.avg7, 0)}</b><span>ships/day, 7-day avg</span></div>
    <div><b style="color:${color}">${pct(c.yoy)}</b><span>30 days vs a year ago</span></div>
  </div>
  <h4>Daily transits, last ${s.length} days <small><i style="--c:#4fe3ff"></i>all <i style="--c:#ff8a3d"></i>tankers</small></h4>
  ${spark(s.map((d) => d.n), { series2: s.map((d) => d.tanker) })}
  <p class="muted">Latest day ${esc(c.latest?.d)}: ${fmt(c.latest?.n)} ships, about ${fmt((c.latest?.cap || 0) / 1e6, 1)} Mt of cargo.</p>
  ` : '<p class="muted">Live transit counts load from IMF PortWatch when the Metis server can reach it.</p>'}
  ${mix ? `<h4>Typical traffic mix (yearly average, 2019–2024)</h4>${mix}` : ''}
  ${c.industries?.length ? `<p class="muted">Top goods: ${c.industries.map(esc).join(', ')}</p>` : ''}
  ${c.oil ? `<p class="muted">Oil flow: about ${fmt(c.oil, 1)} million barrels/day (EIA, 2023).</p>` : ''}
  <h4>Within 60 nm now</h4>
  <p>${fmt(liveNear)} live ships${simNear ? ` · ${fmt(simNear)} simulated` : ''}</p>
  ${flowsThrough.length ? `<h4>Trade flows through here</h4><ul class="flows">${flowsThrough.map((f) => `<li><button data-flow="${esc(f.id)}"><i style="--c:${COMMODITIES[f.commodity].color}"></i>${esc(ports.get(f.from)?.name)} → ${esc(ports.get(f.to)?.name)}</button></li>`).join('')}</ul>` : ''}
  <div class="btns"><button data-act="close">Close</button></div>`;
}

export function portCard(p, { daily, liveNear, flowsHere, ports, loading }) {
  const pw = p.pw || (p.iso3 ? p : null);
  const series = daily?.series || [];
  const sum = (k) => series.slice(-30).reduce((a, d) => a + (d[k] || 0), 0);
  return `
  <div class="kicker" style="--c:${PORT_COLORS[p.kind] || '#9fd6ff'}">Port${p.kind ? ` · ${esc(p.kind === 'multi' ? 'multi-purpose' : p.kind)}` : ''}</div>
  <h3>${esc(p.name)}</h3>
  <p class="sub">${esc(p.country || '')}</p>
  ${p.teu ? `<div class="big"><div><b>${fmt(p.teu, 1)}M</b><span>TEU a year (approx., 2023)</span></div></div>` : ''}
  ${series.length ? `
    <h4>Port calls per day, last ${series.length} days</h4>${spark(series.map((d) => d.calls))}
    <dl class="grid">
      ${row('Calls, 30 days', fmt(sum('calls')))}
      ${row('Imports, 30 days', `${fmt(sum('imp') / 1e6, 2)} Mt`)}
      ${row('Exports, 30 days', `${fmt(sum('exp') / 1e6, 2)} Mt`)}
    </dl>` : loading ? '<p class="muted">Loading PortWatch port calls…</p>' : pw ? '' : '<p class="muted">Port-call data loads from IMF PortWatch when the server can reach it.</p>'}
  ${pw?.industries?.length ? `<p class="muted">Top goods: ${pw.industries.map(esc).join(', ')}</p>` : ''}
  <h4>Within 20 nm now</h4><p>${fmt(liveNear)} live ships</p>
  ${flowsHere.length ? `<h4>Trade flows</h4><ul class="flows">${flowsHere.map((f) => `<li><button data-flow="${esc(f.id)}"><i style="--c:${COMMODITIES[f.commodity].color}"></i>${esc(ports.get(f.from)?.name)} → ${esc(ports.get(f.to)?.name)}</button></li>`).join('')}</ul>` : ''}
  <div class="btns"><button data-act="close">Close</button></div>`;
}

export function flowCard(flow, { lane, ports, chokes, simCount }) {
  const c = COMMODITIES[flow.commodity];
  const days = (lane.length / 14 / 24);
  return `
  <div class="kicker" style="--c:${c.color}">Trade flow · ${esc(c.label)}</div>
  <h3>${esc(ports.get(flow.from)?.name)} → ${esc(ports.get(flow.to)?.name)}</h3>
  <p class="sub">${esc(flow.volume)}</p>
  <div class="big">
    <div><b>${fmt(lane.length)}</b><span>nautical miles by sea</span></div>
    <div><b>${fmt(days, 0)}</b><span>days at 14 knots</span></div>
  </div>
  ${chokes.length ? `<h4>Passes through</h4><ul class="flows">${chokes.map((k) => `<li><button data-choke="${esc(k.id)}"><i style="--c:${chokeColor(k)}"></i>${esc(k.name)}</button></li>`).join('')}</ul>` : ''}
  ${simCount ? `<p class="muted">${fmt(simCount)} simulated ships on this lane.</p>` : ''}
  <p class="note">Routes follow the global maritime network (Eurostat MARNET). Volumes are rounded public estimates, shown for context.</p>
  <div class="btns"><button data-act="close">Close</button></div>`;
}

export function inspectCard({ counts, simCount, chokes, totalLive, height }) {
  const max = Math.max(1, ...Object.values(counts));
  const catRows = Object.entries(CATEGORIES)
    .filter(([k]) => counts[k])
    .map(([k, c]) => [c.label, counts[k], max, c.color]);
  const watch = chokes
    .filter((c) => Number.isFinite(c.yoy))
    .sort((a, b) => a.yoy - b.yoy);
  return `
  <div class="kicker">In view · ${height}</div>
  <h3>${fmt(Object.values(counts).reduce((a, b) => a + b, 0))} live ships</h3>
  <p class="sub">${fmt(totalLive)} tracked worldwide${simCount ? ` · ${fmt(simCount)} simulated in view` : ''}</p>
  ${catRows.length ? bars(catRows) : '<p class="muted">No live ships in this view yet. Zoom into a coastline: the free Open Waters feed follows your view.</p>'}
  <h4>Chokepoint watch <small>30 days vs a year ago</small></h4>
  ${watch.length ? `<ul class="watch">${watch.map((c) => `
    <li><button data-choke="${esc(c.id)}"><span>${esc(c.name)}</span><i style="--c:${chokeColor(c)};--w:${Math.min(100, Math.abs(c.yoy) * 100)}%"></i><b style="color:${chokeColor(c)}">${pct(c.yoy)}</b></button></li>`).join('')}</ul>`
    : `<ul class="watch">${chokes.map((c) => `<li><button data-choke="${esc(c.id)}"><span>${esc(c.name)}</span></button></li>`).join('')}</ul><p class="muted">Transit trends appear when IMF PortWatch data loads.</p>`}`;
}
