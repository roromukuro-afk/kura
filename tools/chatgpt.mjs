// 自分のChatGPTの契約で、KuraからGPTを使うための入り口。鍵は使わず、本人がOpenAIの画面で許可する。
// 決まり: https://developers.openai.com/siwc/token-sharing-open-source.md
// 使い方: node tools/chatgpt.mjs login   許可の画面を開く
//         node tools/chatgpt.mjs models  使えるモデルを見る
//         node tools/chatgpt.mjs ask モデル "質問"
// 受け取った券は、プロジェクトの外の ~/.kura/chatgpt.json にだけ置き、画面にも記録にも出さない
import { spawn } from 'node:child_process';
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';

const AUTH = 'https://auth.openai.com/api/accounts/', API = 'https://api.openai.com/v1', SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct', USE = 'chatgpt.tokens.use.direct';
const DIR = join(homedir(), '.kura'), FILE = join(DIR, 'chatgpt.json'), PORT = 1455, BACK = `http://127.0.0.1:${PORT}/auth/callback`;
const read = () => { try { return JSON.parse(readFileSync(FILE, 'utf8')); } catch { return {}; } };
const write = o => { mkdirSync(DIR, { recursive: true, mode: 0o700 }); writeFileSync(FILE + '.new', JSON.stringify(o, null, 1), { mode: 0o600 }); renameSync(FILE + '.new', FILE); };
const b64 = b => Buffer.from(b).toString('base64url'), part = (t, i) => JSON.parse(Buffer.from(t.split('.')[i], 'base64url'));
const form = async o => { const r = await fetch(AUTH + 'oauth/token', { method: 'POST', body: new URLSearchParams(o) }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`券をもらえませんでした(${r.status} ${typeof j.error === 'string' ? j.error : j.error?.code || ''})`); return j; };

/** OpenAIが出した本物の身分の印かを確かめる。 */
async function checkId(token, client, nonce) {
  const head = part(token, 0), body = part(token, 1), { keys } = await (await fetch('https://auth.openai.com/.well-known/jwks.json')).json(), jwk = keys.find(k => k.kid === head.kid), [a, b, sig] = token.split('.');
  if (head.alg !== 'RS256' || !jwk || !verify('RSA-SHA256', Buffer.from(`${a}.${b}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(sig, 'base64url'))) throw new Error('身分の印の署名が正しくありません');
  if (body.iss !== 'https://auth.openai.com' || ![].concat(body.aud).includes(client) || body.exp * 1000 < Date.now() || (nonce && body.nonce !== nonce)) throw new Error('身分の印の中身が合いません');
  return body;
}
const keep = (old, j, more = {}) => ({ ...old, ...more, access_token: j.access_token, refresh_token: j.refresh_token || old.refresh_token, id_token: j.id_token || old.id_token, scopes: (j.scope || '').split(' ').filter(Boolean).length ? j.scope.split(' ') : old.scopes, until: Date.now() + (j.expires_in || 3600) * 1000 });

/** 使える券を返す。1時間で切れるので、切れる前に新しくする。 */
export async function token() {
  let c = read(); if (!c.refresh_token) throw new Error('まだつないでいません。node tools/chatgpt.mjs login');
  if (c.until < Date.now() + 120e3) { c = keep(c, await form({ grant_type: 'refresh_token', refresh_token: c.refresh_token, client_id: c.client_id })); write(c); }
  return c.access_token;
}
function login() {
  const had = read(), host = had.host || 'urn:uuid:' + randomUUID(); if (!had.host) write({ ...had, host }); let now = null;
  const page = (res, title, text, link = '') => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Kura</title><body style="font:18px/1.8 system-ui;max-width:560px;margin:12vh auto;padding:0 20px"><h1 style="font-size:24px">${title}</h1><p>${text}</p>${link}`); };
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, BACK);
    try {
      if (u.pathname === '/') return page(res, 'KuraとChatGPTをつなぐ', 'ボタンを押すと、OpenAIの画面が開きます。ログインして、許可を押してください。<br>KuraがChatGPTの中の会話を見ることはありません。使った分は、あなたのChatGPTの契約の上限に数えられます。', '<p><a href="/start" style="display:inline-block;background:#111;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none">ChatGPTで続ける</a>');
      if (u.pathname === '/start') {
        now = { state: b64(randomBytes(24)), nonce: b64(randomBytes(24)), secret: b64(randomBytes(48)) };
        const q = new URLSearchParams({ client_id: had.client_id || 'dynamic_agent_client', ...(!had.client_id && { agent_name_hint: 'Kura' }), ext_agent_host_id: host, response_type: 'code', redirect_uri: BACK, scope: SCOPE, resource: API, ...(had.client_id && had.id_token && { id_token_hint: had.id_token }), state: now.state, nonce: now.nonce, code_challenge_method: 'S256', code_challenge: b64(createHash('sha256').update(now.secret).digest()) });
        res.writeHead(302, { location: `${AUTH}authorize?${q}`, 'cache-control': 'no-store' }); return res.end();
      }
      if (u.pathname !== '/auth/callback') { res.writeHead(404); return res.end(); }
      const g = k => u.searchParams.get(k), my = now; if (!my || g('state') !== my.state) throw new Error('この画面の返事ではありません。最初からやり直してください'); now = null;
      if (g('error')) throw new Error(g('error') === 'access_denied' ? '許可されませんでした' : 'OpenAIから断られました: ' + g('error').slice(0, 80));
      const client = had.client_id || g('client_id'); if (!/^oaiapp_/.test(client || '') || (g('client_id') && g('client_id') !== client)) throw new Error('登録の番号を受け取れませんでした');
      const j = await form({ grant_type: 'authorization_code', client_id: client, code: g('code'), code_verifier: my.secret, redirect_uri: BACK, resource: API }), me = await checkId(j.id_token, client, my.nonce);
      write(keep({ host }, j, { client_id: client, subject: me.sub })); const ok = (j.scope || '').split(' ').includes(USE);
      page(res, ok ? 'つながりました' : 'ログインはできました', ok ? 'この画面は閉じてください。続きはKuraの側で進めます。' : 'ただ、ChatGPTの契約を使う許可が付いていません。最初の画面からもう一度押して、許可してください。', ok ? '' : '<p><a href="/">最初の画面へ</a>');
      console.log(ok ? 'つながりました' : '契約を使う許可がありません'); if (ok) setTimeout(() => process.exit(0), 800);
    } catch (e) { console.log('だめでした:', e.message); page(res, 'つながりませんでした', e.message.replace(/[<>&]/g, ''), '<p><a href="/">最初の画面へ</a>'); }
  });
  server.listen(PORT, '127.0.0.1', () => { const url = `http://127.0.0.1:${PORT}/`; console.log('開きました:', url); if (!process.env.QUIET) spawn(process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open', [had.id_token ? url + 'start' : url], { detached: true, stdio: 'ignore' }).unref(); });
}
export const models = async () => { const r = await fetch(API + '/models', { headers: { authorization: 'Bearer ' + await token() } }), t = await r.text(); if (!r.ok) throw new Error(`${r.status} ${t.slice(0, 400)}`); return JSON.parse(t).models || JSON.parse(t).data; };
/** 1回聞く。最後まで受け取れたときだけ成功とする。 */
export async function ask(model, input, more = {}) {
  const r = await fetch(API + '/responses', { method: 'POST', headers: { authorization: 'Bearer ' + await token(), 'content-type': 'application/json' }, body: JSON.stringify({ model, input: typeof input === 'string' ? [{ role: 'user', content: input }] : input, store: false, stream: true, ...more }) });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 500)}`); let buf = '', text = '', end = null; const dec = new TextDecoder();
  for await (const c of r.body) { buf += dec.decode(c, { stream: true }); let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l.startsWith('data:')) continue; const d = l.slice(5).trim(); if (d === '[DONE]') continue; const e = JSON.parse(d); if (e.type === 'response.output_text.delta') text += e.delta; else if (['response.completed', 'response.failed', 'response.incomplete', 'error'].includes(e.type)) end = e; } }
  if (end?.type !== 'response.completed') throw new Error('最後まで返りませんでした: ' + JSON.stringify(end?.response?.error || end?.response?.incomplete_details || end || '').slice(0, 400)); return { text, usage: end.response.usage };
}
if (process.argv[1]?.endsWith('chatgpt.mjs')) {
  const [, , how, a, b] = process.argv;
  if (how === 'login') login(); else if (how === 'models') console.log((await models()).map(m => `${m.slug || m.id}\t${m.display_name || ''}\t${m.visibility || ''}`).join('\n')); else if (how === 'ask') { const t = Date.now(), r = await ask(a, b); console.log(r.text, `\n(${((Date.now() - t) / 1000).toFixed(1)}秒 ${JSON.stringify(r.usage)})`); } else console.log('login / models / ask');
}
