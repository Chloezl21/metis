// Normalizers that turn each provider's message shape into one vessel record:
// { mmsi, lat, lon, sog, cog, hdg, nav, name, type, imo, call, dest, eta,
//   draught, len, beam, ts, src }
// Every field except mmsi/lat/lon/ts/src is optional.

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const text = (v) => {
  if (v === null || v === undefined) return undefined;
  const s = String(v).replace(/@+$/g, '').replace(/\s+/g, ' ').trim();
  return s ? s : undefined;
};

export function validPosition(lat, lon) {
  return (
    Number.isFinite(lat) && Number.isFinite(lon) &&
    Math.abs(lat) <= 90 && Math.abs(lon) <= 180 &&
    !(lat === 0 && lon === 0) && lat !== 91 && lon !== 181
  );
}

export function validMmsi(m) {
  return /^\d{9}$/.test(String(m ?? ''));
}

const cleanCourse = (c) => (c === undefined || c >= 360 ? undefined : c);
const cleanHeading = (h) => (h === undefined || h === 511 || h >= 360 ? undefined : h);
const cleanSpeed = (s) => (s === undefined || s >= 102.2 ? undefined : s);

/**
 * AISStream-format envelope (also used by Open Waters /v0/stream).
 * Returns a partial record, or null if the frame has nothing usable.
 */
export function fromAisStream(env, src = 'aisstream') {
  if (!env || typeof env !== 'object') return null;
  const meta = env.MetaData || env.Metadata || {};
  const type = env.MessageType;
  const body = (env.Message && type && env.Message[type]) || {};
  const mmsi = String(meta.MMSI ?? body.UserID ?? '').trim();
  if (!validMmsi(mmsi)) return null;
  const ts = Date.parse(meta.time_utc?.replace(' +0000 UTC', 'Z').replace(/\.\d+/, '')) || Date.now();
  const rec = { mmsi, ts, src };
  const name = text(meta.ShipName ?? body.Name);
  if (name) rec.name = name;

  if (
    type === 'PositionReport' ||
    type === 'StandardClassBPositionReport' ||
    type === 'ExtendedClassBPositionReport'
  ) {
    const lat = num(body.Latitude ?? meta.latitude);
    const lon = num(body.Longitude ?? meta.longitude);
    if (!validPosition(lat, lon)) return null;
    Object.assign(rec, {
      lat, lon,
      sog: cleanSpeed(num(body.Sog)),
      cog: cleanCourse(num(body.Cog)),
      hdg: cleanHeading(num(body.TrueHeading)),
    });
    if (num(body.NavigationalStatus) !== undefined) rec.nav = num(body.NavigationalStatus);
    if (type === 'ExtendedClassBPositionReport' && num(body.Type)) rec.type = num(body.Type);
    return rec;
  }
  if (type === 'ShipStaticData') {
    const dim = body.Dimension || {};
    const eta = body.Eta || {};
    Object.assign(rec, {
      type: num(body.Type),
      imo: num(body.ImoNumber) || undefined,
      call: text(body.CallSign),
      dest: text(body.Destination),
      draught: num(body.MaximumStaticDraught) || undefined,
      len: (num(dim.A) || 0) + (num(dim.B) || 0) || undefined,
      beam: (num(dim.C) || 0) + (num(dim.D) || 0) || undefined,
    });
    if (eta.Month && eta.Day) {
      rec.eta = `${String(eta.Month).padStart(2, '0')}-${String(eta.Day).padStart(2, '0')} ${String(eta.Hour ?? 0).padStart(2, '0')}:${String(eta.Minute ?? 0).padStart(2, '0')} UTC`;
    }
    return rec;
  }
  if (type === 'StaticDataReport') {
    const a = body.ReportA || {}, b = body.ReportB || {};
    if (a.Valid && text(a.Name)) rec.name = text(a.Name);
    if (b.Valid) {
      if (num(b.ShipType)) rec.type = num(b.ShipType);
      if (text(b.CallSign)) rec.call = text(b.CallSign);
    }
    return rec;
  }
  return null;
}

/** One row of the AISHub JSON web service (format=1, human-readable units). */
export function fromAisHub(row) {
  if (!row) return null;
  const mmsi = String(row.MMSI ?? '').padStart(9, '0');
  const lat = num(row.LATITUDE), lon = num(row.LONGITUDE);
  if (!validMmsi(mmsi) || !validPosition(lat, lon)) return null;
  const a = num(row.A) || 0, b = num(row.B) || 0, c = num(row.C) || 0, d = num(row.D) || 0;
  return {
    mmsi, lat, lon, src: 'aishub',
    ts: (num(row.TIME) ? Date.parse(String(row.TIME).replace(' GMT', 'Z').replace(' ', 'T')) : NaN) || Date.now(),
    sog: cleanSpeed(num(row.SOG)),
    cog: cleanCourse(num(row.COG)),
    hdg: cleanHeading(num(row.HEADING)),
    nav: num(row.NAVSTAT),
    name: text(row.NAME),
    type: num(row.TYPE) || undefined,
    imo: num(row.IMO) || undefined,
    call: text(row.CALLSIGN),
    dest: text(row.DEST),
    eta: text(row.ETA),
    draught: num(row.DRAUGHT) || undefined,
    len: a + b || undefined,
    beam: c + d || undefined,
  };
}

/** One GeoJSON feature from Digitraffic /api/ais/v1/locations. */
export function fromDigitrafficLocation(f) {
  const p = f?.properties || {};
  const [lon, lat] = f?.geometry?.coordinates || [];
  const mmsi = String(p.mmsi ?? f?.mmsi ?? '');
  if (!validMmsi(mmsi) || !validPosition(lat, lon)) return null;
  return {
    mmsi, lat, lon, src: 'digitraffic',
    ts: num(p.timestampExternal) || Date.now(),
    sog: cleanSpeed(num(p.sog)),
    cog: cleanCourse(num(p.cog)),
    hdg: cleanHeading(num(p.heading)),
    nav: num(p.navStat),
  };
}

/** One row from Digitraffic /api/ais/v1/vessels (static data). */
export function fromDigitrafficVessel(v) {
  const mmsi = String(v?.mmsi ?? '');
  if (!validMmsi(mmsi)) return null;
  const r = v.referencePointA, s = v.referencePointB, t = v.referencePointC, u = v.referencePointD;
  return {
    mmsi,
    ts: num(v.timestamp) || Date.now(),
    name: text(v.name),
    type: num(v.shipType) || undefined,
    imo: num(v.imo) || undefined,
    call: text(v.callSign),
    dest: text(v.destination),
    draught: num(v.draught) ? num(v.draught) / 10 : undefined,
    len: (num(r) || 0) + (num(s) || 0) || undefined,
    beam: (num(t) || 0) + (num(u) || 0) || undefined,
  };
}

/** Clamp a [south, west, north, east] box to a maximum area in square degrees. */
export function clampBox([s, w, n, e], maxSqDeg) {
  const cx = (w + e) / 2, cy = (s + n) / 2;
  let dx = Math.abs(e - w), dy = Math.abs(n - s);
  const area = dx * dy;
  if (area > maxSqDeg) {
    const k = Math.sqrt(maxSqDeg / area);
    dx *= k; dy *= k;
  }
  return [
    Math.max(-90, cy - dy / 2), Math.max(-180, cx - dx / 2),
    Math.min(90, cy + dy / 2), Math.min(180, cx + dx / 2),
  ];
}

/** One GeoJSON feature from Open Waters AIS GET /v1/vessels. */
export function fromOpenWaters(f) {
  const p = f?.properties || {};
  const [lon, lat] = f?.geometry?.coordinates || [];
  const mmsi = String(p.mmsi ?? f?.id ?? '').padStart(9, '0');
  if (p.kind && p.kind !== 'vessel') return null; // skip aids to navigation, base stations
  if (!validMmsi(mmsi) || !validPosition(lat, lon)) return null;
  return {
    mmsi, lat, lon, src: 'openwaters',
    ts: Date.parse(p.seen) || Date.now(),
    sog: cleanSpeed(num(p.sog)),
    cog: cleanCourse(num(p.cog)),
    hdg: cleanHeading(num(p.heading)),
    nav: num(p.nav_status),
    name: text(p.name),
    type: num(p.type) || undefined,
    imo: num(p.imo) || undefined,
    call: text(p.callsign),
    dest: text(p.destination),
    eta: text(p.eta) ? `${text(p.eta)} UTC` : undefined,
    draught: num(p.draught) || undefined,
    len: num(p.length) || undefined,
    beam: num(p.beam) || undefined,
    via: text(p.source),
  };
}
