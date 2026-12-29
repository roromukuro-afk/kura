import { HttpError, today } from './util.js';
// Cloudflareの無料AI枠は1日10,000単位。無料プランでは超えると止まるだけだが、ほかの用途の分を残して9,000で止める
const CAP = 9000, RATE = { '@cf/openai/gpt-oss-120b': [31818, 68182], '@cf/zai-org/glm-4.7-flash': [5500, 36400], '@cf/qwen/qwen3.8-27b': [40909, 290909], '@cf/google/gemma-4-26b-a4b-it': [9091, 27273], '@cf/mistralai/mistral-small-3.1-24b-instruct': [31876, 50488], '@cf/meta/llama-4-scout-17b-16e-instruct': [24545, 77273] };
export const CF_MODELS = [{ id: '@cf/openai/gpt-oss-120b', context: 40000, output: 8000 }, { id: '@cf/zai-org/glm-4.7-flash', context: 60000, output: 4000 },
  { id: '@cf/qwen/qwen3.8-27b', context: 24000, output: 3000 }, { id: '@cf/google/gemma-4-26b-a4b-it', context: 60000, output: 6000 }, { id: '@cf/mistralai/mistral-small-3.1-24b-instruct', context: 40000, output: 3000 }, { id: '@cf/meta/llama-4-scout-17b-16e-instruct', context: 40000, output: 3000 }];

/** 無料枠切れと分かっている間は、断られるだけの問い合わせをしない。 */
export const isDry = async env => !!(await env.DB.prepare("SELECT 1 FROM cooldown WHERE key='cf' AND until>?").bind(Date.now()).first());
const dry = async (env, e) => { if (/4006|3036|daily free/.test(e.message)) await env.DB.prepare("INSERT OR REPLACE INTO cooldown VALUES ('cf',?)").bind(Date.now() + 1800e3).run(); throw e; };
export async function spend(env, units) {
  const used = (await env.DB.prepare("SELECT count FROM usage WHERE day=? AND key='cf-units'").bind(today()).first())?.count || 0;
  if (used + units > CAP) throw new HttpError(429, '今日のCloudflare無料AI枠を使い切りました。ふつうは朝9時ごろに戻ります');
  if (units) await env.DB.prepare("INSERT INTO usage VALUES (?,'cf-units',?) ON CONFLICT(day,key) DO UPDATE SET count=count+excluded.count").bind(today(), Math.ceil(units)).run();
}
export const costOf = (id, tokens, deep) => (tokens * RATE[id][0] + (deep ? 1800 : 1000) * RATE[id][1]) / 1e6;

/** 返事の最後に付いてくる実際の消費量を記録する。文字数からの見積もりは、実際の何倍にもなることがある。 */
export function metered(env, stream, guess) {
  const dec = new TextDecoder(); let tail = '';
  const note = async n => { try { await env.DB.prepare("INSERT INTO usage VALUES (?,'cf-units',?) ON CONFLICT(day,key) DO UPDATE SET count=count+excluded.count").bind(today(), Math.ceil(n)).run(); } catch (e) { console.warn('usage', e.message); } };
  return stream.pipeThrough(new TransformStream({
    transform(chunk, out) { tail = (tail + dec.decode(chunk, { stream: true })).slice(-3000); out.enqueue(chunk); },
    async flush() { const all = [...tail.matchAll(/"neurons":([\d.e-]+)/g)]; await note(all.length ? Number(all.at(-1)[1]) : guess); },
    async cancel() { await note(guess); },
  }));
}

/** PDF、Word、Excelを文字に直す。画像以外の変換は無料。 */
export async function convert(env, name, buf, type) {
  if (!env.AI) throw new HttpError(503, 'この環境では文書を読めません');
  const r = await env.AI.toMarkdown({ name, blob: new Blob([buf], { type }) }, { conversionOptions: { pdf: { metadata: false } } });
  if (r.format === 'error' || !r.data?.trim()) throw new HttpError(415, '文書から文字を取り出せませんでした' + (r.error ? ': ' + r.error : ''));
  return r.data;
}
/** 声を文字にする予備。いつものAIが無料枠切れのときに、Googleの無料枠で読む。録音はwavで受け取る。 */
export async function transcribeSpare(key, audio) {
  if (!key) throw new HttpError(409, '音声入力の無料枠を使い切りました。Geminiのキーを登録すると、続けて使えます');
  if (!/^[A-Za-z0-9+/=]{100,}$/.test(audio || '') || audio.length > 8e6) throw new HttpError(400, '録音を読み取れませんでした。2分以内で録り直してください');
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', { method: 'POST', signal: AbortSignal.timeout(30000), headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ parts: [{ inline_data: { mime_type: 'audio/wav', data: audio } }, { text: 'この録音で話されている言葉を、言い換えや要約をせず、そのまま日本語の文字にしてください。句読点は自然に付けます。文字だけを出力し、説明は書きません。声が入っていなければ「(無音)」とだけ出力してください。' }] }], generationConfig: { temperature: 0 } }) });
  if (!r.ok) throw new HttpError(r.status === 429 ? 429 : 502, '声を文字にできませんでした。少し待って、もう一度お願いします');
  const text = ((await r.json()).candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('').trim();
  return /^[(（]?無音[)）]?$/.test(text) ? '' : text;
}
export async function transcribe(env, audio) {
  if (!env.AI) throw new HttpError(501, 'この環境では音声入力を使えません');
  if (!/^[A-Za-z0-9+/=]{100,}$/.test(audio || '') || audio.length > 8e6) throw new HttpError(400, '録音を読み取れませんでした。2分以内で録り直してください');
  if (await isDry(env)) throw new HttpError(503, '音声入力の無料枠が回復待ちです');
  await spend(env, 100);
  const r = await env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio, language: 'ja', vad_filter: true }).catch(e => dry(env, e));
  return (r.text || '').trim();
}
export async function paint(env, prompt) {
  if (!env.AI) throw new HttpError(501, 'この環境では画像を作れません');
  await spend(env, 120);
  const r = await env.AI.run('@cf/black-forest-labs/flux-1-schnell', { prompt: prompt.slice(0, 2000), steps: 6 });
  if (!r.image) throw new HttpError(502, '画像を作れませんでした');
  return 'data:image/jpeg;base64,' + r.image;
}

export const pack = v => { const n = Math.hypot(...v) || 1; return btoa(String.fromCharCode(...v.map(x => Math.round(x / n * 127) & 255))); };
export const unpack = s => { const b = atob(s), a = new Int8Array(b.length); for (let i = 0; i < a.length; i++) a[i] = b.charCodeAt(i) << 24 >> 24; return a; };
export const similarity = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s / 16129; };

/** 言葉が違っても意味の近い発言と記憶を探す。まだ数値にしていない分は、このときに少しずつ用意する。 */
export async function nearest(env, query, conv) {
  if (!env.AI || await isDry(env)) return { messages: [], memories: [] };
  const db = env.DB;
  const fresh = (await db.prepare(`SELECT id, 'message' kind, substr(content,1,1200) t FROM messages WHERE role='user' AND length(content)>7 AND meta NOT LIKE '%"auto":true%' AND meta NOT LIKE '%"theme":true%' AND id NOT IN (SELECT ref FROM vecs) ORDER BY n DESC LIMIT 25`).all()).results
    .concat((await db.prepare("SELECT id, 'memory' kind, text t FROM memories WHERE status='active' AND id NOT IN (SELECT ref FROM vecs) LIMIT 15").all()).results);
  await spend(env, 2 + fresh.length);
  const { data } = await env.AI.run('@cf/baai/bge-m3', { text: [query.slice(0, 1200), ...fresh.map(f => f.t)] }).catch(e => dry(env, e));
  const packed = data.map(pack), now = Date.now();
  if (fresh.length) await db.batch(fresh.map((f, i) => db.prepare('INSERT OR REPLACE INTO vecs VALUES (?,?,?,?)').bind(f.id, f.kind, packed[i + 1], now)));
  const q = unpack(packed[0]), rows = (await db.prepare("SELECT ref, kind, vec FROM vecs WHERE kind IN ('message','memory') ORDER BY created DESC LIMIT 1200").all()).results;
  const top = kind => rows.filter(r => r.kind === kind).map(r => ({ ref: r.ref, s: similarity(q, unpack(r.vec)) })).filter(r => r.s > 0.55).sort((a, b) => b.s - a.s).slice(0, 8).map(r => r.ref);
  const marks = l => l.map(() => '?').join(','), m = top('message'), k = top('memory');
  return {
    messages: m.length ? (await db.prepare(`SELECT m.id, m.conv, m.role, m.created, substr(m.content,1,600) AS content, c.title FROM messages m JOIN conversations c ON c.id=m.conv WHERE m.id IN (${marks(m)}) AND m.conv<>?`).bind(...m, conv).all()).results : [],
    memories: k.length ? (await db.prepare(`SELECT id, kind, text, basis, updated FROM memories WHERE status='active' AND id IN (${marks(k)})`).bind(...k).all()).results : [],
  };
}
