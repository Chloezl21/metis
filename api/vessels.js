// Vercel: GET /api/vessels?bbox=s,w,n,e[&sources=digitraffic] returns the ships
// the feeds see there.
import { vesselsInBox } from '../server/oneshot.js';

export default async function handler(req, res) {
  const box = String(req.query.bbox || '').split(',').map(Number);
  if (box.length !== 4 || box.some((v) => !Number.isFinite(v))) return res.status(400).json({ error: 'bbox=s,w,n,e required' });
  try {
    const sources = req.query.sources ? String(req.query.sources).split(',') : null;
    const out = await vesselsInBox(box, sources);
    // Viewers looking at the same area share one upstream call for 20 s.
    res.setHeader('Cache-Control', 'public, s-maxage=20, stale-while-revalidate=40');
    res.status(200).json(out);
  } catch (err) {
    res.status(502).json({ error: String(err.message || err) });
  }
}
