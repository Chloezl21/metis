import { chokepoints } from '../../server/portwatch.js';

export default async function handler(_req, res) {
  try {
    const body = await chokepoints();
    res.setHeader('Cache-Control', 'public, s-maxage=10800, stale-while-revalidate=86400');
    res.status(200).json(body);
  } catch (err) {
    res.status(502).json({ error: String(err.message || err) });
  }
}
