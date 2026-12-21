// Vercel server endpoint. Supabase secret keys stay on the server.
const STORE = 'default';
const cookieName = 'payroll_access';
function reply(res, status, data) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json(data);
}
function tokenFrom(req) {
  const item = (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(cookieName + '='));
  try { return item ? decodeURIComponent(item.slice(cookieName.length + 1)) : ''; } catch { return ''; }
}
function cookie(res, token, age) {
  res.setHeader('Set-Cookie', cookieName + '=' + encodeURIComponent(token) + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age + (process.env.NODE_ENV === 'production' ? '; Secure' : ''));
}
module.exports = async function handler(req, res) {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const publicKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const allowed = (process.env.PAYROLL_ALLOWED_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!url || !publicKey || !secret || !allowed.length) return reply(res, 503, { error: 'not_configured' });
  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(req.method)) return reply(res, 405, { error: 'method_not_allowed' });
  if (req.method !== 'GET') {
    try {
      if (new URL(req.headers.origin).host !== req.headers.host) return reply(res, 403, { error: 'origin' });
    } catch { return reply(res, 403, { error: 'origin' }); }
  }
  const authHeaders = { apikey: publicKey, 'Content-Type': 'application/json' };
  const dbHeaders = { apikey: secret, 'Content-Type': 'application/json',
    ...(secret.startsWith('eyJ') ? { Authorization: 'Bearer ' + secret } : {}) };
  try {
    if (req.method === 'DELETE') { cookie(res, '', 0); return reply(res, 200, { ok: true }); }
    if (req.method === 'POST') {
      const { email, password } = req.body || {};
      if (typeof email !== 'string' || typeof password !== 'string' || !allowed.includes(email.trim().toLowerCase()))
        return reply(res, 401, { error: 'login_failed' });
      const auth = await fetch(url + '/auth/v1/token?grant_type=password', {
        method: 'POST', headers: authHeaders, body: JSON.stringify({ email: email.trim(), password })
      });
      const result = await auth.json();
      if (!auth.ok || !result.access_token) return reply(res, 401, { error: 'login_failed' });
      cookie(res, result.access_token, Math.min(Number(result.expires_in) || 3600, 3600));
      return reply(res, 200, { ok: true });
    }
    const token = tokenFrom(req);
    if (!token) return reply(res, 401, { error: 'login_required' });
    const userResponse = await fetch(url + '/auth/v1/user', { headers: { apikey: publicKey, Authorization: 'Bearer ' + token } });
    if (!userResponse.ok) return reply(res, 401, { error: 'login_required' });
    const user = await userResponse.json();
    if (!user.email_confirmed_at || !allowed.includes(String(user.email || '').toLowerCase()))
      return reply(res, 403, { error: 'forbidden' });
    const table = url + '/rest/v1/payroll_app_state';
    if (req.method === 'GET') {
      const result = await fetch(table + '?store_id=eq.' + STORE + '&select=state,revision,updated_at', { headers: dbHeaders });
      if (!result.ok) return reply(res, 503, { error: 'database_unavailable' });
      const rows = await result.json();
      return reply(res, 200, { record: rows[0] || null });
    }
    const { state, revision } = req.body || {};
    if (!state || typeof state !== 'object' || Array.isArray(state) || !Number.isSafeInteger(revision) || revision < 0)
      return reply(res, 400, { error: 'invalid_state' });
    const headers = { ...dbHeaders, Prefer: 'return=representation' };
    const result = revision === 0
      ? await fetch(table, { method: 'POST', headers, body: JSON.stringify({ store_id: STORE, state, revision: 1 }) })
      : await fetch(table + '?store_id=eq.' + STORE + '&revision=eq.' + revision, {
          method: 'PATCH', headers, body: JSON.stringify({ state, revision: revision + 1, updated_at: new Date().toISOString() })
        });
    if (result.status === 409) return reply(res, 409, { error: 'conflict' });
    if (!result.ok) return reply(res, 503, { error: 'database_unavailable' });
    const rows = await result.json();
    if (!rows.length) return reply(res, 409, { error: 'conflict' });
    return reply(res, 200, { record: rows[0] });
  } catch { return reply(res, 503, { error: 'service_unavailable' }); }
};
