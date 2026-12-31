// Kakao login for the Vercel site: swaps the one-time code for a token and returns the member id and nickname.
// Keys are Vercel environment variables (Project > Settings > Environment Variables), never in git:
//   KAKAO_SECRET (required), KAKAO_REST_KEY (optional, overrides the public key below)
// Nothing about the member is stored here.
module.exports = async function handler(req, res) {
  // The REST API key is public (it is the client_id in the login address and sits in config.js), so only the secret has to be an environment variable.
  const PUBLIC_KEY = '86b76e01376212a2ca72e6aa1ba62fab';
  const key = process.env.KAKAO_REST_KEY || PUBLIC_KEY, secret = process.env.KAKAO_SECRET;
  res.setHeader('Cache-Control', 'no-store');
  // GET: only says whether the keys are set, so the app knows whether to show the login button
  if (req.method === 'GET') return res.status(200).json({ ok: true, ready: !!(key && secret) });
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method' });
  if (!key || !secret) return res.status(200).json({ ok: false, error: 'not_configured' });
  let body = req.body;
  try { if (typeof body === 'string') body = JSON.parse(body); } catch { body = null; }
  const code = body && String(body.code || ''), redirect = body && String(body.redirect_uri || '');
  if (!code || !redirect) return res.status(200).json({ ok: false, error: 'bad_request' });
  // only this site's own address may be used as the redirect
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  let rh = ''; try { rh = new URL(redirect).host; } catch {}
  if (!rh || rh !== host) return res.status(200).json({ ok: false, error: 'redirect' });
  try {
    const tok = await fetch('https://kauth.kakao.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: new URLSearchParams({ grant_type: 'authorization_code', client_id: key, client_secret: secret, redirect_uri: redirect, code }),
    }).then((r) => r.json());
    if (!tok.access_token) return res.status(200).json({ ok: false, error: tok.error || 'token' });
    const me = await fetch('https://kapi.kakao.com/v2/user/me', { headers: { Authorization: 'Bearer ' + tok.access_token } }).then((r) => r.json());
    if (!me.id) return res.status(200).json({ ok: false, error: 'user' });
    const prof = (me.kakao_account && me.kakao_account.profile) || {};
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ ok: true, id: String(me.id), nick: prof.nickname || '' });
  } catch (e) {
    return res.status(200).json({ ok: false, error: 'network' });
  }
};
