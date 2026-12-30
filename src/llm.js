import { CF_MODELS, costOf, metered, spend } from './ai.js';
import { readStream } from '../public/api.js';
import { usesLens } from '../public/mirror.js';
import { gptModels, gptRest, openGpt } from './gpt.js';
import { HttpError, countUse, getKeys, today } from './util.js';

const PROVIDERS = {
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai', key: 'gemini' },
  openrouter: { url: 'https://openrouter.ai/api/v1', key: 'openrouter' },
  groq: { url: 'https://api.groq.com/openai/v1', key: 'groq' },
};
// 無料枠があることを公式の料金ページ・制限ページで確認したものだけを載せる(2026-12-24)
const FIXED = {
  gemini: ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'].map(id => ({ id, context: 200000, output: 32000 })),
  groq: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'].map(id => ({ id, context: 5500, output: 2000 })),
};
// 自動選択の優先順。ここに無い無料モデルは後ろに回る
// 無料枠はモデルごとに別(2026-12-25にAI Studioで確認): Gemini 4と3.8/3.6は各20回/日、3.5 Flash Liteは500回/日
// GPTは、本人のChatGPTの契約でつないだときだけ候補に入る(src/gpt.js)。上限は本人がChatGPTで使う分と共通なので、途中の軽い作業(LIGHT)では、いちばん軽いlunaを控えにするだけにする
const SMART = ['gemini-helium', 'gemini-4-hydrogen', 'z-ai/glm-5.3:free', 'gpt-6.3-astra', 'gpt-6.2-sol', 'openai/gpt-oss-120b', '@cf/openai/gpt-oss-120b', 'gemini-3.5-flash-lite', '@cf/zai-org/glm-4.7-flash', 'gemini-3.8-flash', 'gemini-3.6-flash']; // 3.8と3.6は返事が始まらないことが多いので最後
const LIGHT = ['gemini-3.5-flash-lite', '@cf/zai-org/glm-4.7-flash', '@cf/openai/gpt-oss-120b', 'openai/gpt-oss-120b', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gpt-6-luna'];

// じっくり考えるとき(deep)に頼む、筋を追えるAI。無料枠はそれぞれ別で各20回/日。3.6は返事が始まらないと見て後回しにしていたが、22〜28秒待てば答える(2026-12-25に実測)。3.8は90秒待っても始まらなかったので入れない
// GLM-5.3 は OpenRouter のキーがあるときだけ(1日50回)。Geminiが2つとも始まらないときの替わり。議論での出来は、まだ測っていない
const DEEP = ['gemini-helium', 'gemini-4-hydrogen', 'z-ai/glm-5.3:free', 'gemini-3.6-flash', 'gpt-6.3-astra'];
// 会話の返事を書くAI。1分15回の上限に当たっても、日本語の弱いほかのAIに替えず、少し待って頼み直す(steady)
const LITE = ['gemini-3.5-flash-lite'];

/** 返事を始めないAIを休ませる時間。1回目は10分、同じ日にくり返すほど倍に延ばす(1時間まで)。混み具合は時間で変わるので、長くは外さない。 */
export const rest = n => Math.min(3600e3, 600e3 * 2 ** (n - 1));

/** OpenRouterの公開一覧から、料金がすべて0でツールが使えるモデルだけを選ぶ。 */
// 議論では本人の文章も送るので、無料でも、送った文を学習に使わず保存もしないと確かめたものだけを通す(2026-12-29に、OpenRouterの表示と提供元Decartの規約の本文で確認)。
// Intellect-4、Nemotron 3 Ultra、Particle 1 の無料版は、学習に使い、保存もするので入れない
export const TRUSTED = ['z-ai/glm-5.3:free'];
export function pickFree(list, ok = TRUSTED) {
  return list.filter(m => ok.includes(m.id) && m.supported_parameters?.includes('tools') &&
      Object.values(m.pricing || { x: 1 }).every(v => Number(v) === 0))
    .map(m => ({ id: m.id, context: Math.min(m.context_length || 32000, 200000) - 20000, output: 16000 }))
    .filter(m => m.context > 8000);
}

async function openrouterModels(env) {
  const row = await env.DB.prepare("SELECT value FROM kv WHERE key='or_models'").first();
  const cached = row && JSON.parse(row.value);
  if (cached && Date.now() - cached.at < 6 * 3600e3) return cached.list;
  try {
    const r = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(10000) });
    const list = pickFree((await r.json()).data);
    await env.DB.prepare("INSERT OR REPLACE INTO kv VALUES ('or_models',?)").bind(JSON.stringify({ at: Date.now(), list })).run();
    return list;
  } catch { return cached?.list || []; }
}

export async function listModels(env, local, keys) {
  keys ||= await getKeys(env);
  const out = [];
  out.push(...(await gptModels(env)).map(m => ({ ...m, provider: 'gpt' })));
  if (keys.gemini) out.push(...FIXED.gemini.map(m => ({ ...m, provider: 'gemini' })));
  if (keys.openrouter) out.push(...(await openrouterModels(env)).map(m => ({ ...m, provider: 'openrouter' })));
  if (keys.groq) out.push(...FIXED.groq.map(m => ({ ...m, provider: 'groq' })));
  if (env.AI) out.push(...CF_MODELS.map(m => ({ ...m, provider: 'cf' })));
  if (local && env.LOCAL_LLM_URL) try {
    const r = await fetch(env.LOCAL_LLM_URL + '/models', { signal: AbortSignal.timeout(1500) });
    out.push(...(await r.json()).data.map(m => ({ id: m.id, context: m.context_length || 8000, output: 3000, provider: 'local' })));
  } catch { /* ローカルモデルが起動していないだけ */ }
  return out;
}

// 人との会話では、Gemini 4が使えないとき、日本語の自然なFlash Liteを先に使う
// 会話ではGLMを最後にする。日本語が不自然で、関係のない昔の議論を持ち込んだ(2026-12-26に確認)
const TALK = [...SMART.filter(id => /^gemini-(helium|4)/.test(id)), 'gemini-3.5-flash-lite', ...SMART.filter(id => !/^gemini-(helium|4)|3\.5-flash-lite|glm-4|^gpt/.test(id)), '@cf/zai-org/glm-4.7-flash', ...SMART.filter(id => /^gpt-/.test(id))];

export function rank(models, { model, light, avoid, talk }) {
  const order = light ? LIGHT : talk ? TALK : SMART;
  const pos = m => { const i = order.indexOf(m.id); return i < 0 ? 90 + (m.provider === 'local' ? 9 : 0) : i; };
  const sorted = [...models].sort((a, b) => pos(a) - pos(b));
  const from = models.find(m => m.id === avoid)?.provider; // 検査は、できるだけ別の会社のAIに任せる
  const score = m => (m.id === model ? -1 : m.id === avoid ? 2 : avoid && m.provider === from ? 1 : 0);
  return sorted.sort((a, b) => score(a) - score(b));
}

export const estimate = v => {
  const s = (typeof v === 'string' ? v : JSON.stringify(v)).replace(/data:image\/[^"]+/g, ''); // 画像は文字数に数えない
  const wide = (s.match(/[^\x00-\x7f]/g) || []).length;
  return Math.ceil((s.length - wide) / 3.5 + wide);
};

/** 予算内に収める。古いツール結果を縮め、次に古い会話を落とす。収まらなければ null。原文はDBに残っている。 */
export function fit(messages, budget) {
  if (estimate(messages) <= budget) return messages;
  const tools = messages.map((m, i) => (m.role === 'tool' ? i : -1)).filter(i => i >= 0).slice(0, -2);
  const msgs = messages.map((m, i) => (tools.includes(i) && m.content.length > 500 ? { ...m, content: m.content.slice(0, 500) + '\n…[省略]' } : m));
  const head = msgs.slice(0, 1);
  let rest = msgs.slice(1);
  while (estimate([...head, ...rest]) > budget) {
    const next = rest.findIndex((m, i) => i > 0 && m.role === 'user');
    if (next < 0) return null;
    rest = rest.slice(next);
  }
  return [...head, ...rest];
}

/** 提供元に固有の項目(Geminiの思考署名など)は、同じ提供元にだけ送り返す。 */
export function wire(messages, provider) {
  return messages.map(({ _provider, ...m }) => {
    if (_provider === provider || (!m.tool_calls && m.role !== 'tool')) return m;
    if (provider === 'gemini') {
      // 署名のないツール履歴は拒否されるため、文章に直して渡す
      if (m.role === 'tool') return { role: 'user', content: `[ツールの結果]\n${m.content}` };
      return { role: 'assistant', content: [m.content, ...m.tool_calls.map(c => `[ツール ${c.function.name} を使用: ${c.function.arguments}]`)].filter(Boolean).join('\n') };
    }
    return m.tool_calls ? { ...m, tool_calls: m.tool_calls.map(({ id, type, function: f }) => ({ id, type, function: f })) } : m;
  });
}

export function penalty(provider, status, body, retryAfter) {
  if (status === 401 || status === 403) return ['provider', 600];
  if (status === 402 && /prepay|credits are depleted/i.test(body)) return ['provider', 600];
  if (status === 429 && /per.?day|daily/i.test(body)) return [provider === 'openrouter' ? 'provider' : 'model', 3600]; // OpenRouterの1日枠だけは全モデル共通
  if (status === 429 && provider === 'openrouter') return ['model', 600]; // 無料版そのものの混雑。断られた分も1日50回に数えられるので、続けて頼まない
  retryAfter ||= body.match(/"retryDelay":\s*"(\d+)/)?.[1];
  if (status === 429) return ['model', Math.min(Number(retryAfter) || 45, 3600)];
  if ([402, 404].includes(status)) return ['model', 1800];
  if ([400, 413, 422].includes(status)) return ['model', 0]; // 今回の入力との相性なので次回は再び試す
  if (status === 503) return ['model', 10]; // 混雑は数秒で通ることが多い
  return ['model', 60];
}

/** 一番使いたいモデルたちが少し待てば戻るなら、その待ち時間(ミリ秒)を返す。1つでも今使えるなら待たない。 */
export function waitFor(ranked, until, now, limit = 8000) {
  const top = ranked.filter(m => SMART.indexOf(m.id) >= 0 && SMART.indexOf(m.id) < 5);
  const left = top.map(m => Math.max(until[`${m.provider}:${m.id}`] || 0, until[m.provider] || 0) - now);
  if (!left.length || left.some(ms => ms <= 0)) return 0;
  const ms = Math.min(...left);
  return ms <= limit ? ms + 300 : 0;
}

/** 使えるAIが1つも残っていなくても、もうすぐ戻るものがあれば、その待ち時間(ミリ秒)を返す。混雑のたびに返事をあきらめないため。 */
export function waitAll(ranked, until, now, limit = 12000) {
  const left = ranked.map(m => Math.max(until[`${m.provider}:${m.id}`] || 0, until[m.provider] || 0) - now), ms = Math.min(...left);
  return left.length && ms > 0 && ms <= limit ? ms + 300 : 0;
}

/** 考える量の指定を、それぞれのAIの書き方に直す。Geminiは考えた内容の要約も受け取る。 */
export function effort(m, think) {
  if (m.provider === 'gemini') {
    const top = /helium|gemini-4/.test(m.id), level = think === 'max' ? (top ? 'xhigh' : 'high') : think;
    return { extra_body: { google: { thinking_config: { thinking_level: level, include_thoughts: true } } } };
  }
  if (/gpt-oss/.test(m.id)) return { reasoning_effort: { low: 'low', medium: 'medium' }[think] || 'high' };
  if (m.provider === 'openrouter') return { reasoning: { effort: { low: 'low', medium: 'medium' }[think] || 'high' } };
  return {};
}

/** 返事が始まるまで待つ時間(ミリ秒)。会話では早めに見切る。長い記録を読んで考えさせるときは、呼ぶ側が wait(秒)で延ばす。ただし、1つでも黙り込んだら(hung)、そのあとは早く切り替えて、待たせすぎない。
 *  2026-12-25に測ると、議論の記録6万字を渡したGemini 4(helium)は、始まるまで9〜24秒かかった。8秒で切っていたため、議論ではほとんど使えていなかった。 */
export const patience = ({ think, talk, wait }, hung = false) => (!hung && wait > 0 ? Math.min(Math.max(wait, 5), 90) * 1000 : think === 'max' ? 30000 : talk ? 8000 : 15000);

/** じっくり考えるとき、賢いAIが少し待てば戻るなら、その待ち時間(ミリ秒)を返す。どれも当分戻らないか、締め切りに間に合わなければ0。 */
export const waitDeep = (list, until, now, end) => { const ms = Math.min(...list.map(m => Math.max(until[`${m.provider}:${m.id}`] || 0, until[m.provider] || 0) - now)); return list.length && ms <= 60000 && now + Math.max(ms, 0) + 5000 < end ? Math.max(ms, 0) + 500 : 0; };

const LENS = /\n*<!--lens-->[\s\S]*?<!--\/lens-->/g;
const PATH = /<!--path-->[\s\S]*?<!--\/path-->\n?/g;
/** 考えの道筋を最後まで通せるAIか。いちばん軽いAIは、進め方の説明を答えにしてしまう。 */
export const carries = id => !/flash-lite|luna|gpt-oss|^@cf\//.test(id || '');
/** 見方の手がかりと考えの道筋を、使いこなせるAIにだけ渡す。ほかのAIには、その部分を抜いて渡す。 */
export const lensFor = (messages, id) => messages.map(m => {
  if (typeof m.content !== 'string') return m; let c = m.content;
  if (c.includes('<!--lens-->')) c = usesLens(id) ? c.replace(/<!--\/?lens-->\n?/g, '') : c.replace(LENS, '');
  if (c.includes('<!--path-->')) c = carries(id) ? c.replace(/<!--\/?path-->\n?/g, '') : c.replace(PATH, '');
  return c === m.content ? m : { ...m, content: c };
});

export async function chat(env, local, body, signal) {
  const { messages, tools, model, light, avoid, talk, deep, steady, strict, other, exclude = [], vision, only } = body, think = body.think || (light ? 'medium' : 'high');
  if (!Array.isArray(messages) || !messages.length) throw new HttpError(400, 'messages が必要です');
  const keys = await getKeys(env);
  const models = await listModels(env, local, keys);
  if (!models.length) throw new HttpError(409, 'AIのキーがまだありません。設定で登録してください');
  const cooling = async () => (await env.DB.prepare('SELECT key, until FROM cooldown WHERE until > ?').bind(Date.now()).all()).results, soon = rows => Object.fromEntries(rows.map(r => [r.key, r.until]));
  const ranked = rank(models, { model, light: light && !steady, avoid, talk: talk || steady }).filter(m => !exclude.includes(m.id) && (!only || m.id === only) && (!vision || ['gemini', 'local', 'gpt'].includes(m.provider)));
  // GPTは、本人がChatGPTで使う分と枠が共通なので、先に頼むのはアプリや道具を作る仕事だけ。ほかは、無料のAIがどれも空いていないときの控え(利用者の指摘、2026-12-30)
  if (body.make && !light && !model) ranked.sort((a, b) => usesLens(b.id) - usesLens(a.id));
  const mine = models.find(m => m.id === avoid)?.provider; // 点検は、別の会社のAIがいるときだけ頼む
  if (other && mine) for (let i = ranked.length; i--;) if (ranked[i].provider === mine) ranked.splice(i, 1);
  const errors = [], toolCost = tools ? estimate(tools) : 0;
  let tries = 0, hung = false, end = 0, most = 0, cold;
  // じっくり考えるときは、混雑や無返答でも軽いAIへすぐ逃げず、賢いAIが戻るのを待って頼み直す(始まるまで合計2分半まで)。そのあとも、返事を書くAIを2分まで待つ
  // strict は、ほかのAIにも同時に考えさせているとき。間に合わなければ、替わりを探さずにあきらめる
  const stages = only || model ? [] : strict ? [[DEEP, 100e3, patience(body)]] : [...(deep ? [[DEEP, 150e3, patience(body)]] : []), ...(deep || steady ? [[LITE, 120e3, 20e3]] : [])];
  for (const [ids, total, start] of stages) {
    const best = ids.map(id => ranked.find(m => m.id === id)).filter(Boolean); end = Date.now() + total; most = start;
    for (let ms, k = 0; k < 5 && (ms = waitDeep(best, soon(await cooling()), Date.now(), end)); k++) {
      if (ms > 500) await new Promise(ok => setTimeout(ok, ms));
      if (signal?.aborted) throw signal.reason;
      cold = new Set((await cooling()).map(r => r.key)); tries = 0;
      const r = await ask(best); if (r) return r;
    }
    end = 0; hung = true; tries = 0;
  }
  if (strict) throw new HttpError(503, '間に合いませんでした。\n' + [...new Set(errors)].slice(0, 4).join('\n'));
  const rows = await cooling(), until = soon(rows), wait = (light || model || only || stages.length ? 0 : waitFor(ranked, until, Date.now())) || waitAll(ranked, until, Date.now());
  if (wait) await new Promise(ok => setTimeout(ok, wait));
  cold = new Set(rows.filter(r => r.until > Date.now()).map(r => r.key));
  const got = await ask(stages.length ? ranked.filter(m => ![...DEEP, ...LITE].includes(m.id)) : ranked); if (got) return got;
  throw new HttpError(503, '使える無料モデルがありませんでした。少し待つか、別のキーも登録してください。\n' + [...new Set(errors)].slice(0, 8).join('\n'));

  /** 並びの順に頼み、最初に返事を始めたAIの返事を返す。だれも始めなければ null。 */
  async function ask(list) {
    for (const m of list) {
      const key = `${m.provider}:${m.id}`;
      if (cold.has(key) || cold.has(m.provider)) { errors.push(`${m.id}: 無料枠の回復待ち`); continue; }
      const fitted = fit(lensFor(messages, m.id), m.context - toolCost);
      if (!fitted) { errors.push(`${m.id}: 入力が長すぎる`); continue; }
      if (++tries > 7) break;
      if (m.provider === 'cf') {
        try {
          const msgs = wire(fitted, 'cf'); await spend(env, 0); const guess = costOf(m.id, estimate(msgs) + toolCost, ['high', 'max'].includes(think)) / 3;
          const stream = await Promise.race([env.AI.run(m.id, { messages: msgs, stream: true, max_tokens: m.output, ...effort(m, think), ...(tools?.length && { tools }) }), new Promise((_, no) => setTimeout(() => no(new Error('30秒待っても返事なし')), 30000))]);
          await countUse(env, m.id);
          return new Response(metered(env, stream, guess), { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-model': m.id, 'x-provider': 'cf' } });
        } catch (e) {
          errors.push(`${m.id}: ${e.message.slice(0, 140)}`); const daily = e.status === 429 || /3036|daily free/.test(e.message); if (daily) cold.add('cf');
          await env.DB.prepare('INSERT OR REPLACE INTO cooldown VALUES (?,?)').bind(daily ? 'cf' : key, Date.now() + (daily ? 1800e3 : 60e3)).run(); continue;
        }
      }
      if (m.provider === 'gpt') {
        const ctl = new AbortController(); let timer = setTimeout(() => ctl.abort(), 20000); const onAlive = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(), end ? Math.max(5000, end - Date.now()) : 170000); }; // 受け付けたら、考え終わるのを待つ。途中で切ると、使った分だけ無駄になる
        try {
          const r = await openGpt(env, { model: m.id, messages: wire(fitted, 'gpt'), tools, think, onAlive }, signal ? AbortSignal.any([signal, ctl.signal]) : ctl.signal); clearTimeout(timer); await countUse(env, m.id);
          if (r.body) return new Response(r.body, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-model': m.id, 'x-provider': 'gpt' } });
          console.warn('ai', m.id, r.status, r.text.slice(0, 200)); errors.push(`${m.id}: ${r.status === 429 ? 'ChatGPTの契約の上限に達しています' : 'HTTP ' + r.status}`); const sec = gptRest(r.status, r.text), all = [401, 403, 429].includes(r.status);
          if (all) cold.add('gpt'); if (sec) await env.DB.prepare('INSERT OR REPLACE INTO cooldown VALUES (?,?)').bind(all ? 'gpt' : key, Date.now() + sec * 1000).run();
        } catch (e) { if (signal?.aborted) throw e; if (ctl.signal.aborted) hung = true; errors.push(`${m.id}: ${ctl.signal.aborted ? '待っても返事なし' : e.message.slice(0, 100)}`); await env.DB.prepare('INSERT OR REPLACE INTO cooldown VALUES (?,?)').bind(ctl.signal.aborted ? key : 'gpt', Date.now() + 120e3).run(); } finally { clearTimeout(timer); }
        continue;
      }
      const p = PROVIDERS[m.provider];
      let res;
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), end ? Math.max(5000, Math.min(most, end - Date.now())) : patience(body, hung)); // 返事が始まらないモデルを待ち続けない
      try {
        res = await fetch((p?.url || env.LOCAL_LLM_URL) + '/chat/completions', {
          method: 'POST', signal: signal ? AbortSignal.any([signal, ctl.signal]) : ctl.signal,
          headers: { 'content-type': 'application/json', ...(p && { authorization: `Bearer ${keys[p.key]}` }) },
          body: JSON.stringify({ model: m.id, messages: wire(fitted, m.provider), stream: true, max_tokens: m.output, ...effort(m, think), ...(tools?.length && { tools }), ...(m.provider === 'openrouter' && { provider: { data_collection: 'deny' } }) }), // 提供元が替わっても、送った文を残す所へは回さない
        });
      } catch (e) {
        if (signal?.aborted) throw e;
        errors.push(`${m.id}: ${ctl.signal.aborted ? '待っても返事なし' : '接続できません'}`);
        if (ctl.signal.aborted) { hung = true; await countUse(env, 'hang:' + m.id); }
        const n = (await env.DB.prepare('SELECT count FROM usage WHERE day=? AND key=?').bind(today(), 'hang:' + m.id).first())?.count || 1;
        await env.DB.prepare('INSERT OR REPLACE INTO cooldown VALUES (?,?)').bind(key, Date.now() + rest(n)).run();
        continue;
      } finally { clearTimeout(timer); }
      await countUse(env, m.id);
      if (res.ok) return new Response(res.body, { headers: {
        'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-model': m.id, 'x-provider': m.provider } });
      const text = (await res.text()).slice(0, 6000);
      console.warn('ai', m.id, res.status, (text.match(/"quotaId":\s*"([^"]+)"/) || text.match(/"message":\s*"([^"]{0,120})/))?.[1] || ''); // どの上限に当たったかを記録に残す
      if (res.status === 402 && /prepay|credits are depleted/i.test(text)) errors.push(`${m.provider}: 登録したキーは前払い課金のもので、残高がありません。無料枠(Free tier)のプロジェクトのキーに替えてください`);
      else errors.push(`${m.id}: HTTP ${res.status} ${text.replace(/\s+/g, ' ').slice(0, 140)}`);
      const [scope, sec] = penalty(m.provider, res.status, text, res.headers.get('retry-after'));
      const target = scope === 'provider' ? m.provider : key;
      if (scope === 'provider') cold.add(target);
      if (sec) await env.DB.prepare('INSERT OR REPLACE INTO cooldown VALUES (?,?)').bind(target, Date.now() + sec * 1000).run();
    }
    return null;
  }
}

/** 画像をAIに見せて、文字で答えを受け取る。 */
export async function look(env, local, data, question) {
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > 1.5e6) throw new HttpError(400, '画像を読み取れませんでした');
  const r = await chat(env, local, { light: true, vision: true, messages: [{ role: 'user', content: [{ type: 'text', text: question }, { type: 'image_url', image_url: { url: data } }] }] });
  return (await readStream(r.body)).text.trim();
}
