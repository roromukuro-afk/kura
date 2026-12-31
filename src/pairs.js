import { exchanges } from '../public/pairs.js';
import { terms } from './memory.js';
import { HttpError } from './util.js';

const str = (v, n) => String(v ?? '').trim().slice(0, n);
// 使わないにした文章と、消した会話の組は出さない
const FROM = "FROM pairs p LEFT JOIN texts t ON p.src='t:'||t.id LEFT JOIN conversations c ON p.src='c:'||c.id WHERE (t.status='active' OR c.id IS NOT NULL)";
const ORDER = 'ORDER BY COALESCE(t.created, p.created), p.src, p.turn, p.k';
const rows = async (env, where = '') => (await env.DB.prepare(`SELECT p.*, COALESCE(t.title, c.title) title, t.note ${FROM} ${where} ${ORDER}`).all()).results;

/** 学んだ組を渡す。選ばずに全部。長さの上限を超えたときだけ、話題の近い組と新しい組から入る分を、元の順番で残す。 */
export async function pickPairs(env, query, limit = 60000) {
  const all = (await rows(env, "AND p.status='active'")).map(({ id, src, turn, who, part, reply, diff, title, note }) => ({ id, src, turn, who, part, reply, diff, title, note }));
  const size = p => p.part.length + p.reply.length + p.diff.length + 40;
  if (all.reduce((n, p) => n + size(p), 0) <= limit) return { list: all, more: 0 };
  const { long, short } = terms(query), words = [...long, ...short], keep = new Set(); let room = limit;
  const take = (order, most) => { let used = 0; for (const i of order) { const n = size(all[i]); if (keep.has(i) || used + n > most || n > room) continue; keep.add(i); used += n; room -= n; } };
  const ids = all.map((_, i) => i), near = ids.map(i => [words.filter(w => (all[i].part + all[i].reply).includes(w)).length, i]).filter(x => x[0]).sort((a, b) => b[0] - a[0] || b[1] - a[1]).map(x => x[1]);
  take(near, limit / 2); take(ids.toReversed(), Infinity);
  return { list: all.filter((_, i) => keep.has(i)), more: all.length - keep.size };
}

/** 専用モデルの訓練に使える返しの数。議論の相手の言葉に、本人が返した回数を数える。中身は出さない。 */
export async function progress(env) {
  const r = await env.DB.prepare(`SELECT count(DISTINCT p.src||'#'||p.turn) replies, count(DISTINCT p.src) debates ${FROM} AND p.status='active'`).first(), t = await env.DB.prepare(`SELECT count(DISTINCT p.src||'#'||p.turn) n ${FROM} AND p.status='active' AND p.src LIKE 'c:%'`).first();
  // 考えまで読み取れた返し。学習では、返しの前に、この考えを付けて学ばせる(model/prep.mjs)
  const w = await env.DB.prepare("SELECT count(DISTINCT p.src||'#'||json_extract(j.value,'$.head')) n FROM paths p LEFT JOIN texts x ON p.src='t:'||x.id LEFT JOIN conversations c ON p.src='c:'||c.id, json_each(iif(json_type(p.steps)='object', p.steps, '{}'), '$.turns') j WHERE p.status='active' AND (x.status='active' OR c.id IS NOT NULL)").first();
  return { replies: r.replies, debates: r.debates, here: t.n, thought: Math.min(w.n, r.replies), goal: 50, ideal: 100 };
}

/** 次に組に分けるやり取り。なければ空。 */
export async function nextLesson(env) {
  for (const t of (await env.DB.prepare("SELECT id, title, body, learned FROM texts WHERE status='active' ORDER BY created").all()).results) {
    const ex = exchanges(t.body); if (t.learned < ex.length) return { src: 't:' + t.id, turn: t.learned, total: ex.length, title: t.title, ...ex[t.learned] };
  }
  return {};
}

/** 組を保存する。同じやり取りをもう一度学んだときは、前の組と入れ替える。 */
export async function addPairs(env, { src, turn, who, items, learned }) {
  const [kind, id] = [String(src).slice(0, 2), String(src).slice(2)], list = (Array.isArray(items) ? items : []).map(x => ({ part: str(x.part, 6000), reply: str(x.reply, 6000), guess: x.guess === undefined ? null : str(x.guess, 1500), diff: str(x.diff, 1000) })).filter(x => x.part && x.reply);
  if (!['t:', 'c:'].includes(kind) || !id || !Number.isInteger(turn) || !['AI', '相手', 'Kura'].includes(who)) throw new HttpError(400, '組の形が違います');
  const now = Date.now(), batch = [env.DB.prepare('DELETE FROM pairs WHERE src=? AND turn=?').bind(src, turn)];
  list.forEach((x, k) => batch.push(env.DB.prepare('INSERT INTO pairs (id,src,turn,k,who,part,reply,guess,diff,created) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(`${src}:${turn}:${k}`, src, turn, k, who, x.part, x.reply, x.guess, x.diff, now)));
  if (kind === 't:' && Number.isInteger(learned)) batch.push(env.DB.prepare('UPDATE texts SET learned=? WHERE id=?').bind(learned, id));
  await env.DB.batch(batch); return { added: list.length };
}

/** 新しい議論があれば、裏で学び始める。画面を閉じていても進む。 */
export const startLessons = env => env.RUNNER?.get(env.RUNNER.idFromName('school')).school();
