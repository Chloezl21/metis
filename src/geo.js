// Small geodesy helpers shared by the trade-flow, simulation and vessel layers.
const R_NM = 3440.065;
const rad = Math.PI / 180;

export function haversineNm(lat1, lon1, lat2, lon2) {
  const h = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearing(lat1, lon1, lat2, lon2) {
  const y = Math.sin((lon2 - lon1) * rad) * Math.cos(lat2 * rad);
  const x = Math.cos(lat1 * rad) * Math.sin(lat2 * rad) -
    Math.sin(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos((lon2 - lon1) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

/** Move a point `nm` nautical miles along `course` degrees. */
export function project(lat, lon, course, nm) {
  const d = nm / R_NM, b = course * rad, p1 = lat * rad, l1 = lon * rad;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [p2 / rad, ((l2 / rad + 540) % 360) - 180];
}

/**
 * Densify a [lon, lat] path along great circles so no segment is longer than
 * `maxNm`; long chords would otherwise cut through the globe.
 */
export function densify(path, maxNm = 60) {
  const out = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const [lo1, la1] = path[i - 1], [lo2, la2] = path[i];
    const d = haversineNm(la1, lo1, la2, lo2);
    const n = Math.ceil(d / maxNm);
    for (let k = 1; k <= n; k++) {
      const f = k / n;
      out.push(slerp(la1, lo1, la2, lo2, f, d));
    }
  }
  return out;
}

function slerp(la1, lo1, la2, lo2, f, dNm) {
  const d = dNm / R_NM;
  if (d < 1e-9) return [lo2, la2];
  const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
  const p1 = la1 * rad, p2 = la2 * rad, l1 = lo1 * rad, l2 = lo2 * rad;
  const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
  const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
  const z = A * Math.sin(p1) + B * Math.sin(p2);
  let lon = Math.atan2(y, x) / rad;
  // Keep longitude continuous with the previous vertex (paths may run past ±180).
  while (lon - lo1 > 180) lon -= 360;
  while (lon - lo1 < -180) lon += 360;
  return [lon, Math.atan2(z, Math.hypot(x, y)) / rad];
}

/** A lane: densified points with cumulative distance, sampled by distance. */
export function makeLane(path) {
  const pts = densify(path, 40);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + haversineNm(pts[i - 1][1], pts[i - 1][0], pts[i][1], pts[i][0]));
  }
  const length = cum[cum.length - 1];
  return {
    pts, cum, length,
    /** [lon, lat, course] at distance s (nm) from the start. */
    at(s, reverse = false) {
      s = Math.max(0, Math.min(length, reverse ? length - s : s));
      let lo = 0, hi = cum.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= s) lo = mid; else hi = mid;
      }
      const seg = cum[hi] - cum[lo] || 1;
      const f = (s - cum[lo]) / seg;
      const [x1, y1] = pts[lo], [x2, y2] = pts[hi];
      const lon = x1 + (x2 - x1) * f, lat = y1 + (y2 - y1) * f;
      let c = bearing(y1, x1, y2, x2);
      if (reverse) c = (c + 180) % 360;
      return [((lon + 540) % 360) - 180, lat, c];
    },
  };
}

/** Is [lat, lon] inside a [s, w, n, e] box? */
export function inBox(lat, lon, [s, w, n, e]) {
  return lat >= s && lat <= n && (w <= e ? lon >= w && lon <= e : lon >= w || lon <= e);
}

export function clampBox([s, w, n, e], maxSqDeg) {
  const cx = (w + e) / 2, cy = (s + n) / 2;
  let dx = Math.abs(e - w), dy = Math.abs(n - s);
  const area = dx * dy;
  if (area > maxSqDeg) { const k = Math.sqrt(maxSqDeg / area); dx *= k; dy *= k; }
  return [Math.max(-90, cy - dy / 2), Math.max(-180, cx - dx / 2), Math.min(90, cy + dy / 2), Math.min(180, cx + dx / 2)];
}
