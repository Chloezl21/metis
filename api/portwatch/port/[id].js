import { portDaily } from '../../../server/portwatch.js';

export default async function handler(req, res) {
  try {
    const body = await portDaily(String(req.query.id || ''));
    res.setHeader('Cache-Control', 'public, s-maxage=21600, stale-while-revalidate=86400');
    res.status(200).json(body);
  } catch (err) {
    res.status(/bad port id/.test(err.message) ? 400 : 502).json({ error: String(err.message || err) });
  }
}
