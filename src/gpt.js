// 本人のChatGPTの契約で、GPTに答えてもらう。鍵は使わず、本人がOpenAIの画面で許可した券を使う(tools/chatgpt.mjs)。
// 決まり: https://developers.openai.com/siwc/token-sharing-open-source.md 。上限に達しても課金には切り替わらず、断られるだけ
import { HttpError, today } from './util.js';

const TOKEN = 'https://auth.openai.com/api/accounts/oauth/token', API = 'https://api.openai.com/v1/responses', SELF = 'kura';
// 1日に使う回数の上限。本人がChatGPTで使う分を残すため。luna はいちばん軽いモデルで、無料の軽いAIがどれも休んでいるときの控え
export const GPT_CAP = { main: 20, luna: 30 };
const ALL = ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna'].map(id => ({ id, context: 200000, output: 32000 })), kind = id => (/luna/.test(id) ? 'luna' : 'main');

const load = async env => { const r = await env.DB.prepare("SELECT value FROM kv WHERE key='chatgpt'").first(); return r ? JSON.parse(r.value) : null; };
const store = (env, c) => env.DB.prepare("INSERT OR REPLACE INTO kv VALUES ('chatgpt',?)").bind(JSON.stringify(c)).run();
/** つないであれば、今日の分が残っているモデルを返す。 */
export async function gptModels(env) {
  const c = await load(env); if (!c?.refresh_token || c.dead) return [];
  const used = { main: 0, luna: 0 }; for (const r of (await env.DB.prepare("SELECT key, count FROM usage WHERE day=? AND key LIKE 'gpt-%'").bind(today()).all()).results) used[kind(r.key)] += r.count; return ALL.filter(m => used[kind(m.id)] < GPT_CAP[kind(m.id)]);
}
/** 使える券を返す。1時間で切れるので、切れる前に新しくする。新しくできるのは1度に1人だけ(古い札を2回使うと、接続ごと切れるため)。 */
async function pass(env) {
  for (let k = 0; k < 12; k++) {
    const c = await load(env); if (!c?.refresh_token || c.dead) throw new HttpError(409, 'ChatGPTとの接続が切れています');
    if (c.until > Date.now() + 120e3) return c.access_token;
    const now = Date.now(), got = await env.DB.prepare("INSERT INTO cooldown VALUES ('refresh:gpt',?1) ON CONFLICT(key) DO UPDATE SET until=?1 WHERE until<?2").bind(now + 25e3, now).run();
    if (!got.meta.changes) { await new Promise(ok => setTimeout(ok, 1500)); continue; }
    try {
      const r = await fetch(TOKEN, { method: 'POST', signal: AbortSignal.timeout(15000), body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: c.refresh_token, client_id: c.client_id }) }), j = await r.json().catch(() => ({}));
      if (!r.ok) { const code = typeof j.error === 'string' ? j.error : j.error?.code || ''; console.warn('gpt refresh', r.status, code); if (code === 'invalid_grant') await store(env, { ...c, dead: Date.now() }); throw new HttpError(503, 'ChatGPTの券を新しくできませんでした'); }
      await store(env, { ...c, access_token: j.access_token, refresh_token: j.refresh_token || c.refresh_token, id_token: j.id_token || c.id_token, until: Date.now() + (j.expires_in || 3600) * 1000 }); return j.access_token;
    } finally { await env.DB.prepare("DELETE FROM cooldown WHERE key='refresh:gpt'").run(); }
  }
  throw new HttpError(503, 'ChatGPTの券を待ちきれませんでした');
}

/** 会話の形を、GPTの受け取る形に直す。 */
export function toInput(messages) {
  const rules = [], input = [], textOf = c => (typeof c === 'string' ? c : (c || []).map(p => p.text || '').join('\n'));
  for (const m of messages) {
    if (m.role === 'system') { rules.push(textOf(m.content)); continue; }
    if (m.role === 'tool') { input.push({ type: 'function_call_output', call_id: m.tool_call_id, output: textOf(m.content) || '(なし)' }); continue; }
    if (m.role === 'assistant') {
      if (textOf(m.content)) input.push({ role: 'assistant', content: [{ type: 'output_text', text: textOf(m.content) }] });
      for (const c of m.tool_calls || []) input.push({ type: 'function_call', call_id: c.id, name: c.function.name, namespace: SELF, arguments: c.function.arguments || '{}' }); continue;
    }
    input.push({ role: 'user', content: typeof m.content === 'string' ? [{ type: 'input_text', text: m.content }] : m.content.map(p => (p.type === 'image_url' ? { type: 'input_image', image_url: p.image_url.url } : { type: 'input_text', text: p.text || '' })) });
  }
  return { instructions: rules.join('\n\n') || 'あなたはKura。利用者を手伝うAIです。日本語で答えます。', input };
}
/** GPTの知らせを1つ、ほかのAIと同じ形に直す。関係のない知らせは null。 */
export function toChunk(e, seen) {
  const say = (delta, finish_reason = null) => ({ choices: [{ index: 0, delta, finish_reason }] });
  if (e.type === 'response.output_text.delta') return say({ content: e.delta });
  if (e.type === 'response.reasoning_summary_text.delta') return say({ reasoning: e.delta });
  if (e.type === 'response.reasoning_summary_part.added' && seen.think++) return say({ reasoning: '\n\n' });
  if (e.type === 'response.output_item.done' && e.item?.type === 'function_call') return say({ tool_calls: [{ index: seen.calls++, id: e.item.call_id, type: 'function', function: { name: e.item.name, arguments: e.item.arguments } }] });
  if (e.type === 'response.completed') return say({}, seen.calls ? 'tool_calls' : 'stop');
  if (e.type === 'response.incomplete') return say({}, 'length');
  if (e.type === 'response.failed' || e.type === 'error') { const x = e.response?.error || e.error || e; return { error: { message: x.message || 'GPTが途中で止まりました', code: x.code || '' } }; }
  return null;
}
const EFFORT = { low: 'low', medium: 'medium', high: 'high', max: 'xhigh' };

/** 頼む。書き始めたのを見てから返すので、上限や失敗のときは、ほかのAIに替えられる。返すのは { body } か { status, text }。 */
/** onAlive は、GPTが受け付けて考え始めたときに1度だけ呼ぶ。重い仕事では、書き始めるまで1分以上かかることがある。 */
export async function openGpt(env, { model, messages, tools, think, onAlive }, signal) {
  const key = await pass(env), body = { model, ...toInput(messages), store: false, stream: true, reasoning: { effort: EFFORT[think] || 'medium', summary: 'auto' }, ...(tools?.length && { tools: [{ type: 'namespace', name: SELF, description: 'Kuraの道具', tools: tools.map(t => ({ type: 'function', name: t.function.name, description: t.function.description, parameters: t.function.parameters })) }] }) };
  const res = await fetch(API, { method: 'POST', signal, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) return { status: res.status, text: (await res.text()).slice(0, 2000) };
  const reader = res.body.getReader(), dec = new TextDecoder(), enc = new TextEncoder(), seen = { calls: 0, think: 0 }; let buf = '';
  const more = async () => { // 次の知らせを、直した形で返す。終わりなら null
    for (;;) {
      const i = buf.indexOf('\n'); if (i >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l.startsWith('data:') || l.endsWith('[DONE]')) continue; let e; try { e = JSON.parse(l.slice(5)); } catch { continue; } if (e.type === 'response.in_progress') onAlive?.(); const c = toChunk(e, seen); if (c) return c; continue; }
      const { done, value } = await reader.read(); if (done) return null; buf += dec.decode(value, { stream: true });
    }
  };
  const first = await more(); if (!first || first.error) { reader.cancel().catch(() => {}); return { status: /usage_limit/.test(first?.error?.code) ? 429 : 503, text: JSON.stringify(first?.error || '返事が空でした') }; }
  const line = c => enc.encode(`data: ${JSON.stringify(c)}\n\n`);
  return { body: new ReadableStream({ start: c => c.enqueue(line(first)), pull: async c => { try { const x = await more(); if (x) c.enqueue(line(x)); else c.close(); } catch (e) { c.error(e); } }, cancel: () => reader.cancel().catch(() => {}) }) };
}
/** 断られたときに休ませる長さ(秒)。上限は本人がChatGPTで使う分と共通なので、しばらく頼まない。 */
export const gptRest = (status, text) => (status === 429 ? 1800 : status === 401 || status === 403 ? 3600 : status === 400 ? 0 : 120);
