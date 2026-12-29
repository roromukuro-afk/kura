const enc = new TextEncoder();
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };

export async function vapid(env) {
  const row = await env.DB.prepare("SELECT value FROM kv WHERE key='vapid'").first();
  if (row) return JSON.parse(row.value);
  const pair = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
  const v = { key: await crypto.subtle.exportKey('jwk', pair.privateKey), pub: b64(await crypto.subtle.exportKey('raw', pair.publicKey)) };
  await env.DB.prepare("INSERT OR IGNORE INTO kv VALUES ('vapid',?)").bind(JSON.stringify(v)).run();
  return JSON.parse((await env.DB.prepare("SELECT value FROM kv WHERE key='vapid'").first()).value);
}
export async function vapidHeader(v, endpoint, now = Date.now()) {
  const key = await crypto.subtle.importKey('jwk', v.key, ALG, false, ['sign']);
  const data = [{ typ: 'JWT', alg: 'ES256' }, { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'https://github.com/roromukuro-afk/kura' }].map(x => b64(enc.encode(JSON.stringify(x)))).join('.');
  return `vapid t=${data}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(data)))}, k=${v.pub}`;
}
/** 通知の中身は送らず「知らせがある」とだけ伝える。題名は端末がログイン済みの状態で取りに来る。 */
export async function notify(env, title, conv) {
  await env.DB.prepare('INSERT INTO notices (title,conv,created) VALUES (?,?,?)').bind(title.slice(0, 120), conv, Date.now()).run();
  const subs = (await env.DB.prepare('SELECT endpoint FROM push_subs LIMIT 10').all()).results;
  if (!subs.length) return;
  const v = await vapid(env);
  await Promise.all(subs.map(async ({ endpoint }) => {
    try {
      const r = await fetch(endpoint, { method: 'POST', headers: { authorization: await vapidHeader(v, endpoint), ttl: '86400', urgency: 'normal' } });
      if (r.status === 404 || r.status === 410) await env.DB.prepare('DELETE FROM push_subs WHERE endpoint=?').bind(endpoint).run();
      else if (!r.ok) console.warn('push', r.status, (await r.text()).slice(0, 200));
    } catch (e) { console.warn('push', e.message); }
  }));
}
