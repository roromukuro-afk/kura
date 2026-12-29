import { terms } from './memory.js';
import { exchanges } from '../public/pairs.js';
import { pickDebates, pickPairs } from './pairs.js';
import { HttpError } from './util.js';

const cut = (v, n) => String(v ?? '').trim().slice(0, n);
export const STATUSES = ['candidate', 'active', 'off'];

/** 選別にかける候補を返す。ここでは絞り切らず、文脈が合うかの判断は端末側の選別で行う。 */
export async function think(env, { query, conv = '', limit = 40 }) {
  const { long } = terms(query), found = new Map();
  const cols = 'c.id, c.situation, c.inference, c.reasons, c.rejected, c.context, c.limits';
  const add = r => r.results.forEach(x => found.size < limit && found.set(x.id, x));
  if (long.length) add(await env.DB.prepare(`SELECT ${cols} FROM cases_fts f JOIN cases c ON c.n=f.rowid WHERE cases_fts MATCH ? AND c.status='active' ORDER BY bm25(cases_fts) LIMIT ?`)
    .bind(long.map(t => `"${t.replace(/"/g, '""')}"`).join(' OR '), limit / 2).all());
  add(await env.DB.prepare(`SELECT ${cols} FROM cases c WHERE c.status='active' ORDER BY c.n DESC LIMIT ?`).bind(limit).all());
  return { cases: [...found.values()], texts: await pickTexts(env, query), pairs: await pickPairs(env, query), debates: await pickDebates(env, conv), said: await pickSaid(env, long, conv), reacts: await pickReacts(env) };
}

/** 本人がその時々に実際に言ったことを、日時つき・原文のまま返す。何に対して言ったのかが分かるよう、直前のKuraの答えを必ず付ける。話題の近いものと最近のもの。 */
async function pickSaid(env, long, conv) {
  const cols = "m.id, m.content, m.created, (SELECT a.content FROM messages a WHERE a.conv=m.conv AND a.role='assistant' AND a.n<m.n AND a.content<>'' AND json_extract(a.meta,'$.tool_calls') IS NULL ORDER BY a.n DESC LIMIT 1) before", cond = "m.role='user' AND m.meta NOT LIKE '%\"auto\":true%' AND m.meta NOT LIKE '%\"theme\":true%' AND m.conv<>? AND length(m.content) BETWEEN 4 AND 2000 AND NOT EXISTS (SELECT 1 FROM pairs p WHERE p.src='c:'||m.conv AND p.turn=m.n AND p.status='active')", found = new Map();
  if (long.length) (await env.DB.prepare(`SELECT ${cols} FROM messages_fts f JOIN messages m ON m.n=f.rowid WHERE messages_fts MATCH ? AND ${cond} ORDER BY bm25(messages_fts) LIMIT 15`)
    .bind(long.map(t => `"${t.replace(/"/g, '""')}"`).join(' OR '), conv).all()).results.forEach(r => found.set(r.id, r));
  (await env.DB.prepare(`SELECT ${cols} FROM messages m WHERE ${cond} ORDER BY m.n DESC LIMIT 20`).bind(conv).all()).results.forEach(r => found.set(r.id, r));
  return [...found.values()].sort((a, b) => a.created - b.created);
}

/** 返事に「しっくりきた」「違う」と付けたもの。「違う」は、どう違うかが分かるように、添えた言葉か、そのあとに本人が続けて言ったことを必ず付ける。 */
async function pickReacts(env) {
  const one = (v, n) => env.DB.prepare("SELECT m.content reply, json_extract(m.meta,'$.react.note') note, json_extract(m.meta,'$.react.v') v, (SELECT iif(json_extract(u.meta,'$.theme')=1, '(画面のテーマを選んだ)', '')||content FROM messages u WHERE u.conv=m.conv AND u.role='user' AND u.n<m.n ORDER BY u.n DESC LIMIT 1) said, (SELECT content FROM messages u WHERE u.conv=m.conv AND u.role='user' AND u.n>m.n ORDER BY u.n LIMIT 1) next FROM messages m WHERE m.role='assistant' AND json_extract(m.meta,'$.react.v')=? ORDER BY json_extract(m.meta,'$.react.at') DESC LIMIT ?").bind(v, n).all();
  return (await Promise.all([one(1, 6), one(-1, 30)])).flatMap(r => r.results).filter(r => r.v === 1 || r.note || r.next);
}

/** 対話を、相手やAIの言葉と、それに対する本人の返しの組に分ける。組の中は決して切らない。どの答えに対する返しかが分からなくなるため。 */
export function groups(body) {
  const out = []; for (const t of body.split(/\n+(?=(?:私|相手|AI)｜)/)) if (/^(相手|AI)｜/.test(t) || !out.length) out.push(t); else out[out.length - 1] += '\n\n' + t;
  return out;
}
/** 長さの上限を超えるときは、話題の近い組から、入る分だけを元の順番で残す。 */
export function keepGroups(body, words, room) {
  const g = groups(body), order = g.map((t, i) => [words.filter(w => t.includes(w)).length, -i, i]).sort((a, b) => b[0] - a[0] || b[1] - a[1]); let size = 0;
  const keep = new Set(order.filter(([, , i]) => size + g[i].length <= room && (size += g[i].length + 2)).map(x => x[2]));
  return keep.size === g.length ? body : g.filter((_, i) => keep.has(i)).join('\n\n') + `\n\n(ほかに${g.length - keep.size}組のやり取りがある。長さの都合で、ここには渡していない)`;
}
/** 今の話が、その文章の話題に触れているか。 */
export const touches = (title, query) => { const { long, short } = terms(query), n = new Set([...long, ...short].filter(t => title.includes(t))).size; return n >= 2 || (n === 1 && TALKED.test(query)); };
const TALKED = /AI(と|に|の|が|は|max)|議論した|対話|やり取り|前の(話|答え)|言われた(こと|定義)/i;

/** 文章は必ず全文で渡す。合計が上限を超えるときだけ、話題の近い文章から順に、対話は組のまま、入る分を選ぶ。 */
async function pickTexts(env, query, limit = 80000) {
  const rows = (await env.DB.prepare("SELECT id, title, note, body, learned, created FROM texts WHERE status='active' ORDER BY created DESC LIMIT 200").all()).results;
  for (const r of rows) { r.near = touches(r.title, query); r.ai = /^AI｜/m.test(r.body); r.ready = r.learned >= exchanges(r.body).length; }
  if (rows.reduce((n, r) => n + r.body.length, 0) > limit) {
    const { long, short } = terms(query), score = r => [...long, ...short].filter(t => r.body.includes(t)).length;
    rows.sort((a, b) => score(b) - score(a));
  }
  const { long, short } = terms(query), words = [...long, ...short]; let size = 0;
  return rows.filter(r => { if (size + r.body.length > limit && size && /^(AI|相手)｜/m.test(r.body) && limit - size > 4000) r.body = keepGroups(r.body, words, limit - size); return (size + r.body.length <= limit + 80 || !size) && (size += r.body.length); });
}

export async function addCases(env, { cases, conv = null }) {
  if (!Array.isArray(cases)) throw new HttpError(400, 'cases が必要です');
  const now = Date.now(), batch = [];
  for (const c of cases.slice(0, 20)) {
    const situation = cut(c.situation, 2000), inference = cut(c.inference, 3000);
    if (!situation || !inference) continue;
    const source = ['chat', 'practice', 'manual', 'essay'].includes(c.source) ? c.source : 'chat';
    batch.push(env.DB.prepare('INSERT INTO cases (id,situation,inference,reasons,rejected,quote,source,conv,status,created,updated,context,limits) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(crypto.randomUUID(), situation, inference, cut(c.reasons, 2000), cut(c.rejected, 2000), cut(c.quote, 1000), source, conv, ['chat', 'essay'].includes(source) ? 'candidate' : 'active', now, now, cut(c.context, 600), cut(c.limits, 600)));
  }
  if (batch.length) await env.DB.batch(batch);
  return { added: batch.length };
}
