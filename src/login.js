import { HttpError, json } from './util.js';

const enc = new TextEncoder(), DAYS = 180;
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const cookie = (name, value, age, same = 'Strict') => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=${same}; Max-Age=${age}`;
export const readCookie = (req, name) => (req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1) || '';
const hmac = secret => crypto.subtle.importKey('raw', enc.encode('session:' + secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

export const googleReady = env => !!(env.GOOGLE_CLIENT_ID && env.ALLOWED_EMAIL && env.APP_TOKEN);

/** ログイン済みの印。期限と許可した宛先に署名し、宛先を変えれば以前のログインは無効になる。 */
export async function makeSession(env, now = Date.now()) {
  const until = String(now + DAYS * 864e5);
  return until + '.' + b64(await crypto.subtle.sign('HMAC', await hmac(env.APP_TOKEN), enc.encode(until + '|' + env.ALLOWED_EMAIL)));
}
export async function validSession(env, value, now = Date.now()) {
  const [until, sig] = value.split('.');
  if (!sig || !(Number(until) > now)) return false;
  try { return await crypto.subtle.verify('HMAC', await hmac(env.APP_TOKEN), unb64(sig), enc.encode(until + '|' + env.ALLOWED_EMAIL)); } catch { return false; }
}

/** Googleの署名、発行先、期限、このログイン専用の番号、許可したアカウントかを確かめる。 */
export async function verifyGoogle(token, env, nonce, keys, now = Date.now()) {
  const fail = m => { throw new HttpError(401, m); };
  const [h, p, s] = String(token).split('.');
  let head, claim;
  try { head = JSON.parse(new TextDecoder().decode(unb64(h))); claim = JSON.parse(new TextDecoder().decode(unb64(p))); } catch { fail('ログイン情報を読み取れませんでした。もう一度試してください'); }
  const jwk = head.alg === 'RS256' && keys.find(k => k.kid === head.kid);
  if (!jwk) fail('Googleの署名を確認できませんでした');
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, unb64(s), enc.encode(`${h}.${p}`))) fail('Googleの署名を確認できませんでした');
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(claim.iss) || claim.aud !== env.GOOGLE_CLIENT_ID || claim.exp * 1000 < now || !nonce || claim.nonce !== nonce) fail('ログインの有効期限が切れました。もう一度試してください');
  if (claim.email_verified !== true || String(claim.email).toLowerCase() !== env.ALLOWED_EMAIL.trim().toLowerCase()) fail('このGoogleアカウントでは使えません');
}

export async function login(req, env, url) {
  if (url.pathname === '/api/login' && req.method === 'GET') {
    const nonce = b64(crypto.getRandomValues(new Uint8Array(24)));
    const to = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: url.origin + '/', response_type: 'id_token', scope: 'openid email', nonce, prompt: 'select_account' });
    return new Response(null, { status: 302, headers: { location: to, 'cache-control': 'no-store', 'set-cookie': cookie('__Host-nonce', nonce, 600, 'Lax') } });
  }
  if (url.pathname === '/api/session' && req.method === 'POST') {
    const { token } = await req.json().catch(() => ({}));
    const keys = (await (await fetch('https://www.googleapis.com/oauth2/v3/certs', { cf: { cacheTtl: 3600 } })).json()).keys;
    await verifyGoogle(token, env, readCookie(req, '__Host-nonce'), keys);
    return json({ ok: true }, 200, { 'set-cookie': cookie('__Host-session', await makeSession(env), DAYS * 86400) });
  }
  return null;
}
