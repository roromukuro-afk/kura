// 今の頼みごとと、出来上がった答えの案に、本人のどの言葉が関わるかを見分ける。
// 考え方は文脈によって変わるので、関わるものだけを原文のまま渡し、なければ何も渡さない。
// 先にCloudflareの中(送ったものを残さない)で近い12件に絞り、その12件だけを、判断だけをするGoogleのAIに見せる
import { isDry, pack, similarity, spend, unpack } from './ai.js';
import { terms } from './memory.js';
import { countUse, getKeys } from './util.js';

const JUDGES = ['gemini-decision-2', 'gemini-decision-1'], EMBED = '@cf/pfnet/plamo-embedding-1b', NEAR = 12, MOST = 5;
// 答えの案があるときと、書き始める前とで、問いと線引きを変える。作り物の記録で試して、いちばん正しく選べたもの(2026-12-30)
const ASK = [i => `この人が答えの案を読んだら、記録${i}と同じ所に引っかかるか`, 0.6], ASK_FIRST = [i => `記録${i}は、今の頼みごとに関わるか`, 0.7];
const FAMILY = /家族|両親|父(?!兄)|母(?!校|国|音|数|集団|体)|パパ|ママ|祖父|祖母|おじいちゃん|おばあちゃん|お兄|(?<!父)兄(?!弟子)|姉|弟(?!子)|妹|親戚|実家|生い立ち|亡くな/g;
/** 家族や生い立ちの話か。本人がその話をしたときだけ使う決まりなので、迷うものは家族の話として扱う。 */
export const homely = text => { const n = (text.match(FAMILY) || []).length; return n >= 2 || (n === 1 && text.length < 400); };
/** 切れ目を選んで、だいたい size 字ごとに分ける。言葉は変えない。 */
export function passages(body, size = 400, least = 30) {
  const out = []; let cur = '';
  for (const p of body.split(/(?<=\n)|(?<=[。！？])(?=[^」』）)。！？])/)) { if (cur && cur.length + p.length > size) { out.push(cur.trim()); cur = ''; } cur += p; }
  if (cur.trim()) out.push(cur.trim()); return out.filter(p => p.length >= least);
}
/** 頼みごとと、答えの案を短く分けたもの。長いときは、全体から等しい間隔で選ぶ。 */
export function clues(text, draft = '', most = 30) {
  const all = passages(draft, 90, 8), step = Math.max(1, all.length / most); return [text.slice(0, 600), ...Array.from({ length: Math.min(all.length, most) }, (_, i) => all[Math.floor(i * step)].slice(0, 400))];
}
const plainOf = r => (r.kind === 'text' ? r.reply : `${r.part.slice(-400)}\n${r.reply}`);
export const listing = r => (r.kind === 'text' ? `本人の文章「${r.title}」の一部: ${r.reply}` : `相手: ${r.part.length > 300 ? r.part.slice(0, 140) + '…' + r.part.slice(-150) : r.part}\n本人: ${r.reply}`);

async function records(env, text) {
  const db = env.DB, about = homely(text), all = [];
  for (const p of (await db.prepare("SELECT p.id, p.part, p.reply, p.diff, COALESCE(t.title, c.title) title FROM pairs p LEFT JOIN texts t ON p.src='t:'||t.id AND t.status='active' LEFT JOIN conversations c ON p.src='c:'||c.id WHERE p.status='active' AND (t.id IS NOT NULL OR c.id IS NOT NULL) ORDER BY p.created DESC LIMIT 1500").all()).results) all.push({ kind: 'pair', ...p });
  for (const t of (await db.prepare("SELECT id, title, body FROM texts WHERE status='active'").all()).results) if (!/^(私|相手|AI)｜/m.test(t.body) && (about || (t.body.match(FAMILY) || []).length < 5)) passages(t.body).forEach((reply, i) => all.push({ kind: 'text', id: `t:${t.id}:${i}`, title: t.title, part: '', reply }));
  // ふだんの会話で言ったこと。何に対して言ったかを必ず付ける
  for (const m of (await db.prepare("SELECT m.id, m.content reply, c.title, (SELECT a.content FROM messages a WHERE a.conv=m.conv AND a.role='assistant' AND a.n<m.n AND a.content<>'' AND json_extract(a.meta,'$.tool_calls') IS NULL ORDER BY a.n DESC LIMIT 1) part FROM messages m JOIN conversations c ON c.id=m.conv WHERE m.role='user' AND length(m.content) BETWEEN 15 AND 600 AND m.meta NOT LIKE '%\"auto\":true%' AND m.meta NOT LIKE '%\"theme\":true%' AND NOT EXISTS (SELECT 1 FROM pairs p WHERE p.src='c:'||m.conv AND p.turn=m.n) ORDER BY m.n DESC LIMIT 100").all()).results) if (m.part && m.reply !== text) all.push({ kind: 'said', ...m });
  return all.filter(r => about || !homely(r.part.slice(-300) + r.reply));
}
const mark = async s => 'm:' + [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(EMBED + s)))].map(x => x.toString(16).padStart(2, '0')).join('');
async function embed(env, list) {
  const cut = []; for (let i = 0; i < list.length; i += 30) cut.push(list.slice(i, i + 30));
  await spend(env, 1 + list.reduce((n, t) => n + t.length, 0) / 1000); return (await Promise.all(cut.map(text => env.AI.run(EMBED, { text }).then(r => r.data)))).flat().map(pack);
}
/** 言葉の重なりだけで絞る。意味で比べるAIが今日の分を使い切ったときの替わり。見落としやすいので、多めに残して、判断のAIに見分けさせる。 */
export function byWords(all, text, most = 36) {
  const { long, short } = terms(text), words = [...new Set([...long, ...short])]; return all.map((r, i) => [words.filter(w => plainOf(r).includes(w)).length, -i, r]).sort((a, b) => b[0] - a[0] || b[1] - a[1]).slice(0, most).map(x => x[2]);
}
/** 近い記録だけに絞る。記録の数値は1度だけ作って取っておき、足りない分だけを足す。 */
async function narrow(env, all, text, draft) {
  if (all.length <= NEAR) return all; const plain = () => byWords(all, `${text} ${draft.slice(0, 3000)}`); if (!env.AI || await isDry(env)) return plain();
  try {
    const db = env.DB, refs = await Promise.all(all.map(r => mark(plainOf(r)))), have = new Map((await db.prepare("SELECT ref, vec FROM vecs WHERE kind='mine'").all()).results.map(r => [r.ref, r.vec]));
    const lack = [...new Map(all.map((r, i) => [refs[i], plainOf(r)])).entries()].filter(([ref]) => !have.has(ref)).slice(0, 400), asks = clues(text, draft), made = await embed(env, [...asks, ...lack.map(x => x[1])]);
    lack.forEach(([ref], i) => have.set(ref, made[asks.length + i]));
    if (lack.length) await db.prepare("INSERT OR REPLACE INTO vecs SELECT json_extract(value,'$[0]'), 'mine', json_extract(value,'$[1]'), ? FROM json_each(?)").bind(Date.now(), JSON.stringify(lack.map(([ref], i) => [ref, made[asks.length + i]]))).run();
    const q = made.slice(0, asks.length).map(unpack);
    return all.map((r, i) => { const v = have.has(refs[i]) && unpack(have.get(refs[i])); return [v ? Math.max(...q.map(x => similarity(x, v))) : -1, r]; }).sort((a, b) => b[0] - a[0]).slice(0, NEAR).map(x => x[1]);
  } catch (e) { console.warn('mine embed', e.message); return plain(); }
}
/** 判断だけをするAIに、「はい」の確かさ(0〜1)を、問いの順に答えさせる。どれも答えないときは null。 */
export async function judge(env, input, asks) {
  const key = (await getKeys(env)).gemini; if (!key || !asks.length) return null;
  for (const model of JUDGES) {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/decisions', { method: 'POST', signal: AbortSignal.timeout(12000), headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ model, input, questions: Object.fromEntries(asks.map((instructions, i) => ['r' + (i + 1), { type: 'noul', instructions }])) }) }).catch(() => null); await countUse(env, model);
    if (!r?.ok) { console.warn('judge', model, r?.status, r && (await r.text()).slice(0, 200)); continue; }
    const a = (await r.json()).answers || {}; return asks.map((_, i) => a['r' + (i + 1)]?.noul ?? 0);
  }
  return null;
}
/** 関わる記録を、関わりの強い順に返す。判断できないときは空を返し、仕事は止めない。 */
export async function pickMine(env, { text, before = '', draft = '' }) {
  const ask = String(text || '').trim().slice(0, 3000), done = String(draft || '').slice(0, 24000), key = (await getKeys(env)).gemini; if (ask.length < 2 || !key) return { list: [], total: 0 };
  const all = await records(env, ask), near = await narrow(env, all, ask, done); if (!near.length) return { list: [], total: all.length };
  const [how, line] = done ? ASK : ASK_FIRST, a = await judge(env, `ある人がAIに頼みごとをしています。\n\n${before ? `# その前の話\n${String(before).slice(-800)}\n\n` : ''}# 今の頼みごと\n${ask}${done && `\n\n# AIの答えの案\n${done.length > 9000 ? done.slice(0, 6000) + '\n…\n' + done.slice(-3000) : done}`}\n\n# この人が、前にほかの話で言ったこと(その時の相手の言葉と、本人の返し)\n${near.map((r, i) => `記録${i + 1}\n${listing(r)}`).join('\n\n')}`, near.map((_, i) => how(i + 1)));
  if (!a) return { list: [], total: all.length, failed: true };
  return { list: near.map((x, i) => ({ kind: x.kind, title: x.title, part: x.part.slice(-1200), reply: x.reply, diff: x.diff || '', p: a[i] })).filter(x => x.p >= line).sort((x, y) => y.p - x.p).slice(0, MOST), total: all.length };
}
