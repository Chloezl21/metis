// Canvas-drawn vessel glyphs, one per category colour. Cached data URLs.
const cache = new Map();

export function shipIcon(color, { moving = true, hollow = false } = {}) {
  const key = `${color}|${moving}|${hollow}`;
  if (cache.has(key)) return cache.get(key);
  const s = 32, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  g.lineJoin = 'round';
  g.beginPath();
  if (moving) {
    // Pointed hull, bow up (north); the billboard is rotated to the course.
    g.moveTo(16, 2); g.lineTo(25, 26); g.lineTo(16, 21); g.lineTo(7, 26); g.closePath();
  } else {
    g.arc(16, 16, 6.5, 0, Math.PI * 2);
  }
  if (hollow) {
    g.lineWidth = 2.4; g.strokeStyle = color; g.globalAlpha = 0.85; g.stroke();
  } else {
    g.fillStyle = color; g.fill();
    g.lineWidth = 1.6; g.strokeStyle = 'rgba(2,8,14,0.9)'; g.stroke();
  }
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}

export function ringIcon(color = '#ffffff') {
  const key = `ring|${color}`;
  if (cache.has(key)) return cache.get(key);
  const s = 64, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  g.strokeStyle = color; g.lineWidth = 2.5;
  g.beginPath(); g.arc(32, 32, 22, 0, Math.PI * 2); g.stroke();
  // Corner brackets, a targeting reticle.
  g.lineWidth = 3;
  for (const [x, y, dx, dy] of [[4, 4, 1, 1], [60, 4, -1, 1], [4, 60, 1, -1], [60, 60, -1, -1]]) {
    g.beginPath(); g.moveTo(x, y + dy * 10); g.lineTo(x, y); g.lineTo(x + dx * 10, y); g.stroke();
  }
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}

export function dotIcon(color, size = 16, glow = true) {
  const key = `dot|${color}|${size}|${glow}`;
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size * 2;
  const g = c.getContext('2d');
  if (glow) {
    const grd = g.createRadialGradient(size, size, 0, size, size, size);
    grd.addColorStop(0, color); grd.addColorStop(0.35, color); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(0, 0, size * 2, size * 2);
  } else {
    g.fillStyle = color; g.beginPath(); g.arc(size, size, size * 0.6, 0, Math.PI * 2); g.fill();
  }
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}
