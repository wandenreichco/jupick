// Kakao login for the Vercel site: swaps the one-time code for a token and returns the member id.
// The Kakao profile (name, picture) is never read: the name shown is a nickname the person chooses in the app.
// Keys are Vercel environment variables (Project > Settings > Environment Variables), never in git:
//   KAKAO_SECRET (required), KAKAO_REST_KEY (optional, overrides the public key below)
// Nothing about the member is stored here.
const AGORA = 'https://ososygbkgnhfeoexvghg.supabase.co/functions/v1/jupick-agora';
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
    const me = await fetch('https://kapi.kakao.com/v1/user/access_token_info', { headers: { Authorization: 'Bearer ' + tok.access_token } }).then((r) => r.json());
    if (!me.id) return res.status(200).json({ ok: false, error: 'user' });
    res.setHeader('Cache-Control', 'no-store');
    // Agora session: the agora function checks the Kakao token itself and signs its own session.
    // The Kakao token never goes to the browser. If this fails, login still succeeds without it.
    let session = '', nick = '';
    try {
      const s = await fetch(AGORA, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-region': 'ap-northeast-2' }, body: JSON.stringify({ action: 'session', kakao_token: tok.access_token }) }).then((r) => r.json());
      if (s && s.ok && s.session) { session = s.session; nick = String(s.nick || ''); }
    } catch {}
    return res.status(200).json({ ok: true, id: String(me.id), nick, session });
  } catch (e) {
    return res.status(200).json({ ok: false, error: 'network' });
  }
};
