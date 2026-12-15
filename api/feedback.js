// VAJRA GP feedback storage — Vercel KV / Upstash Redis (REST, no dependencies)
// Env vars are injected automatically when the database is connected to the project.
const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(cmd) {
  const r = await fetch(REDIS_URL, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + REDIS_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd)
  });
  const d = await r.json();
  return d.result;
}

export default async function handler(req, res) {
  if (!REDIS_URL || !REDIS_TOKEN) return res.status(503).json({ error: 'storage not connected' });
  try {
    if (req.method === 'GET') {
      const [count, sum, recent] = await Promise.all([
        redis(['GET', 'vajra:fb:count']),
        redis(['GET', 'vajra:fb:sum']),
        redis(['LRANGE', 'vajra:fb:recent', 0, 9])
      ]);
      const c = parseInt(count) || 0;
      const s = parseFloat(sum) || 0;
      return res.status(200).json({
        count: c,
        average: c ? +(s / c).toFixed(1) : 0,
        recent: (recent || []).map(x => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean)
      });
    }
    if (req.method === 'POST') {
      const b = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const rating = Math.max(1, Math.min(5, parseInt(b.rating) || 0));
      if (!rating) return res.status(400).json({ error: 'rating required' });
      const entry = JSON.stringify({
        name: String(b.player || 'Player').slice(0, 24),
        rating,
        text: String(b.feedback || '').slice(0, 500),
        mode: String(b.mode || '').slice(0, 40),
        at: new Date().toISOString()
      });
      await redis(['INCR', 'vajra:fb:count']);
      await redis(['INCRBYFLOAT', 'vajra:fb:sum', rating]);
      await redis(['LPUSH', 'vajra:fb:recent', entry]);
      await redis(['LTRIM', 'vajra:fb:recent', 0, 49]);
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: 'storage error' });
  }
}
