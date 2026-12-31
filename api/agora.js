// Agora: passes requests on to the jupick-agora function (Supabase), so the app talks to its own address.
// No keys here: the function does its own checks. Posts live in the jupick_* tables of that project.
const AGORA = 'https://ososygbkgnhfeoexvghg.supabase.co/functions/v1/jupick-agora';
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const q = new URLSearchParams();
      const s = String((req.query && req.query.s) || ''), post = String((req.query && req.query.post) || '');
      if (s) q.set('s', s);
      if (/^\d+$/.test(post)) q.set('post', post);
      // x-region: run the function next to the database (Seoul) instead of near this server
      const r = await fetch(AGORA + (q.toString() ? '?' + q : ''), { headers: { 'x-region': 'ap-northeast-2' } });
      return res.status(r.status).json(await r.json());
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method' });
    let body = req.body;
    try { if (typeof body === 'string') body = JSON.parse(body); } catch { body = null; }
    // sessions are only made at login (api/kakao.js), never from the browser
    if (!body || body.action === 'session') return res.status(400).json({ ok: false, error: 'bad_request' });
    const r = await fetch(AGORA, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-region': 'ap-northeast-2' }, body: JSON.stringify(body) });
    return res.status(r.status).json(await r.json());
  } catch (e) {
    return res.status(502).json({ ok: false, error: 'network' });
  }
};
