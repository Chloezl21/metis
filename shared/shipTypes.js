// AIS ship type codes (ITU-R M.1371) grouped into the categories Metis
// filters and colours by. Shared by the server and the browser.
export const CATEGORIES = {
  cargo: { label: 'Cargo', color: '#4fe3ff', commercial: true },
  tanker: { label: 'Tanker', color: '#ff8a3d', commercial: true },
  passenger: { label: 'Passenger', color: '#7dff8a', commercial: true },
  fishing: { label: 'Fishing', color: '#ffd84f', commercial: true },
  service: { label: 'Tug & service', color: '#c79bff', commercial: true },
  highspeed: { label: 'High-speed craft', color: '#ff7ad9', commercial: true },
  other: { label: 'Other / unknown', color: '#b9c3cf', commercial: true },
  pleasure: { label: 'Pleasure & sailing', color: '#8fa1b3', commercial: false },
  military: { label: 'Military & law enforcement', color: '#ff4d4d', commercial: false },
};

/** Map an AIS numeric ship type to a Metis category. */
export function categoryOf(type) {
  const t = Number(type);
  if (!Number.isFinite(t) || t <= 0) return 'other';
  if (t >= 70 && t <= 79) return 'cargo';
  if (t >= 80 && t <= 89) return 'tanker';
  if (t >= 60 && t <= 69) return 'passenger';
  if (t === 30) return 'fishing';
  if (t >= 40 && t <= 49) return 'highspeed';
  if (t === 36 || t === 37) return 'pleasure';
  if (t === 35 || t === 55) return 'military';
  if ([31, 32, 33, 34, 50, 51, 52, 53, 54, 58].includes(t)) return 'service';
  return 'other';
}

/** Human-readable AIS ship type. */
export function typeLabel(type) {
  const t = Number(type);
  const named = {
    30: 'Fishing', 31: 'Towing', 32: 'Towing (large)', 33: 'Dredging / underwater ops',
    34: 'Diving ops', 35: 'Military ops', 36: 'Sailing', 37: 'Pleasure craft',
    50: 'Pilot vessel', 51: 'Search and rescue', 52: 'Tug', 53: 'Port tender',
    54: 'Anti-pollution', 55: 'Law enforcement', 58: 'Medical transport',
  };
  if (named[t]) return named[t];
  if (t >= 40 && t <= 49) return 'High-speed craft';
  if (t >= 60 && t <= 69) return 'Passenger';
  if (t >= 70 && t <= 79) return 'Cargo';
  if (t >= 80 && t <= 89) return 'Tanker';
  if (t >= 90 && t <= 99) return 'Other';
  return 'Unknown';
}

export const NAV_STATUS = [
  'Under way using engine', 'At anchor', 'Not under command', 'Restricted manoeuvrability',
  'Constrained by draught', 'Moored', 'Aground', 'Engaged in fishing', 'Under way sailing',
  'Reserved (HSC)', 'Reserved (WIG)', 'Power-driven vessel towing astern',
  'Power-driven vessel pushing ahead', 'Reserved', 'AIS-SART / MOB / EPIRB', 'Undefined',
];

/** First three digits of an MMSI identify the flag state (MID). */
export function midOf(mmsi) {
  const s = String(mmsi || '');
  return s.length === 9 ? s.slice(0, 3) : null;
}
