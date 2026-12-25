import { ports } from '../../server/portwatch.js';

export default async function handler(_req, res) {
  try {
    const body = await ports();
    res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
    res.status(200).json(body);
  } catch (err) {
    res.status(502).json({ error: String(err.message || err) });
  }
}
