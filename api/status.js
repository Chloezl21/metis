// Vercel: tells the browser to poll /api/vessels instead of streaming.
export default function handler(_req, res) {
  const token = process.env.OPENWATERS_TOKEN || '';
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    mode: 'poll',
    // Without a token, each browser asks Open Waters itself (it allows any
    // origin), so viewers use their own free allowance instead of sharing
    // Vercel's outbound addresses, which Open Waters would rate-limit.
    openwatersDirect: !token && !/^(0|false|no|off)$/i.test(process.env.OPENWATERS_ENABLED || ''),
    hasGlobalLive: /^(1|true|yes|on)$/i.test(process.env.OPENWATERS_GLOBAL || ''),
    maxSqDeg: Number(process.env.OPENWATERS_MAX_SQ_DEG) || (token ? 400 : 100),
    vessels: {},
    providers: [
      { id: 'openwaters', label: 'Open Waters AIS (follows your view)', state: 'idle' },
      { id: 'digitraffic', label: 'Digitraffic (Baltic Sea)', state: 'idle' },
    ],
  });
}
