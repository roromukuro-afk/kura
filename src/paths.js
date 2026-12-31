// 考えの道筋を、どの記録から取り出すかを決め、置いておき、今の話に合うものを渡す(取り出し方と使い方は public/paths.js)
import { homely, judge } from './mine.js';
import { HttpError } from './util.js';

const SIZE = 12000, FEW = 40, MOST = 24, REST = 120e3, V = 'v3:'; // V は読み取り方の版。変えると、全部の記録を新しい読み取り方で読み直す
const str = (v, n) => String(v ?? '').trim().slice(0, n), hash = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s)))].slice(0, 8).map(x => x.toString(16).padStart(2, '0')).join('');
/** 長い記録を、相手の言葉から始まる切れ目で分ける。言葉は変えない。 */
export function segments(body, size = SIZE) {
  const units = /^(私|相手|AI)｜/m.test(body) ? body.split(/\n+(?=(?:相手|AI)｜)/) : body.split(/\n+/), out = []; let cur = '';
  for (const u of units) { if (cur && cur.length + u.length > size) { out.push(cur); cur = ''; } cur += (cur ? '\n\n' : '') + u; }
  return cur ? [...out, cur] : out;
}
/** 会話を、対話の記録の形に並べる。Kuraが先に答え、本人がそれに返していなければ空。 */
export function talkBody(rows) {
  const said = rows.filter(r => r.content && !(r.role === 'assistant' && r.tools)), first = said.findIndex(r => r.role === 'assistant'); if (first < 0 || !said.slice(first).some(r => r.role === 'user' && !r.theme && r.content.length > 7)) return '';
  const list = said.map(r => (r.role === 'user' ? (r.theme ? `(画面から選んだテーマ。本人の言葉ではない) ${r.content}` : `私｜${r.content}`) : `AI｜${r.content}`)); let size = 0, from = list.length; while (from > 0 && size + list[from - 1].length <= SIZE) size += list[--from].length;
  return list.slice(from).join('\n\n');
}

/** これまでに取れた思考の型の名前。同じ動きには同じ名前を付けて、積み重ねられるようにする。 */
const katas = async env => [...new Set((await listPaths(env)).filter(p => p.status === 'active').map(p => p.kata).filter(Boolean))].slice(0, 60);
/** まだ読み取っていない記録を1つ返す。なければ空。家族や生い立ちの話は、読み取らない。 */
export async function nextPath(env) {
  const db = env.DB, had = new Map((await db.prepare('SELECT key, mark FROM drawn').all()).results.map(r => [r.key, r.mark]));
  for (const t of (await db.prepare("SELECT id, title, body FROM texts WHERE status='active' ORDER BY created").all()).results) {
    if (homely(t.title + t.body.slice(0, 1500))) continue;
    for (const [seg, body] of segments(t.body).entries()) { const key = `t:${t.id}:${seg}`, mark = V + await hash(body); if (had.get(key) !== mark) return { src: 't:' + t.id, seg, key, mark, title: t.title, body, katas: await katas(env) }; }
  }
  // 会話は、落ち着いてから読む。続きを話したら、もう一度はじめから読んで、道筋をつなげ直す
  for (const c of (await db.prepare("SELECT c.id, c.title, max(m.n) last, max(m.created) at FROM conversations c JOIN messages m ON m.conv=c.id AND m.role='user' AND m.meta NOT LIKE '%\"auto\":true%' GROUP BY c.id HAVING at<? ORDER BY last DESC LIMIT 60").bind(Date.now() - REST).all()).results) {
    const key = 'c:' + c.id, mark = V + c.last; if (had.get(key) === mark) continue;
    const rows = (await db.prepare("SELECT role, content, json_extract(meta,'$.theme') theme, json_extract(meta,'$.tool_calls') tools FROM messages WHERE conv=? AND role IN ('user','assistant') ORDER BY n").bind(c.id).all()).results, body = talkBody(rows);
    if (!body || homely(rows.filter(r => r.role === 'user').map(r => r.content).join('\n').slice(0, 3000))) { await db.prepare('INSERT OR REPLACE INTO drawn VALUES (?,?,?)').bind(key, mark, Date.now()).run(); continue; }
    return { src: 'c:' + c.id, seg: 0, key, mark, title: c.title, body, katas: await katas(env) };
  }
  return {};
}
/** 取り出した道筋を置く。同じ記録をもう一度読んだときは、前の道筋と入れ替える。本人が「使わない」にしたものは残す。 */
export async function savePaths(env, { src, seg = 0, key, mark, list }) {
  if (!/^[tc]:./.test(src || '') || !key || !mark) throw new HttpError(400, '道筋の形が違います');
  const good = (Array.isArray(list) ? list : []).map(p => ({ kata: str(p.kata, 60), stance: str(p.stance, 400), when: str(p.when, 300), steps: [].concat(p.steps || []).map(s => str(s, 400)).filter(Boolean).slice(0, 8), reached: str(p.reached, 400), quotes: [].concat(p.quotes || []).map(q => str(q, 160)).filter(Boolean).slice(0, 4), turns: [].concat(p.turns || []).map(t => ({ head: str(t?.head, 60), stop: [].concat(t?.stop || []).map(s => str(s, 200)).filter(Boolean).slice(0, 5), steps: [].concat(t?.steps || []).map(s => str(s, 400)).filter(Boolean).slice(0, 5) })).filter(t => t.head && t.steps.length).slice(0, 30) })).filter(p => p.when && p.steps.length > 1).slice(0, 4), now = Date.now();
  const off = new Set((await env.DB.prepare("SELECT quotes FROM paths WHERE src=? AND seg=? AND status='off'").bind(src, seg).all()).results.map(r => r.quotes)), add = good.filter(p => !off.has(JSON.stringify(p.quotes)));
  await env.DB.batch([env.DB.prepare("DELETE FROM paths WHERE src=? AND seg=? AND status='active'").bind(src, seg), ...add.map(p => env.DB.prepare('INSERT INTO paths (id,src,seg,whenever,steps,reached,quotes,created) VALUES (?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(), src, seg, p.when, JSON.stringify({ kata: p.kata, stance: p.stance, steps: p.steps, turns: p.turns }), p.reached, JSON.stringify(p.quotes), now)), env.DB.prepare('INSERT OR REPLACE INTO drawn VALUES (?,?,?)').bind(key, mark, now)]);
  return { added: add.length };
}
const FROM = "FROM paths p LEFT JOIN texts t ON p.src='t:'||t.id LEFT JOIN conversations c ON p.src='c:'||c.id WHERE (t.status='active' OR c.id IS NOT NULL)"; // 使わないにした文章と、消した会話の道筋は出さない
const open = r => ({ id: r.id, src: r.src, title: r.title, when: r.whenever, ...(x => (Array.isArray(x) ? { kata: '', stance: '', steps: x } : x))(JSON.parse(r.steps)), reached: r.reached, quotes: JSON.parse(r.quotes), status: r.status, uses: r.uses, created: r.created });
export const listPaths = async env => (await env.DB.prepare(`SELECT p.*, COALESCE(t.title, c.title) title ${FROM} ORDER BY p.created DESC, p.src, p.seg`).all()).results.map(open);
/** 今の話に渡す道筋。少ないうちは全部渡し、どれが合うかは考えるAIに任せる。増えたら、話の形が合うものに絞る。 */
export async function pickPaths(env, text) {
  const all = (await listPaths(env)).filter(p => p.status === 'active'); if (all.length <= FEW) return all;
  const a = await judge(env, `# 今の話\n${String(text || '').slice(0, 3000)}\n\n# 考えの道筋が要る場面\n${all.slice(0, 300).map((p, i) => `道筋${i + 1}: ${p.when}`).join('\n')}`, all.slice(0, 300).map((_, i) => `今の話は、道筋${i + 1}が要る場面と同じ形をしているか`)).catch(() => null);
  return a ? all.slice(0, 300).map((p, i) => [a[i], p]).sort((x, y) => y[0] - x[0]).slice(0, MOST).map(x => x[1]) : all.slice(0, FEW);
}
/** 作業の結論を確かめるときに使う道筋。形がはっきり合うものだけを2つまで。見分けられなければ、何も渡さない。 */
export async function fitPaths(env, text) {
  const all = (await listPaths(env)).filter(p => p.status === 'active').slice(0, 300); if (!all.length) return [];
  const a = await judge(env, `# 頼まれた仕事と、できた答えの結論\n${String(text || '').slice(0, 6000)}\n\n# 考えの道筋が要る場面\n${all.map((p, i) => `道筋${i + 1}: ${p.when}`).join('\n')}`, all.map((_, i) => `この答えの結論は、道筋${i + 1}で確かめると、抜けや誤りが見つかりそうな形をしているか`)).catch(() => null);
  return a ? all.map((p, i) => [a[i], p]).filter(x => x[0] >= 0.6).sort((x, y) => y[0] - x[0]).slice(0, 2).map(x => x[1]) : [];
}
export const usedPaths = (env, ids) => env.DB.prepare('UPDATE paths SET uses=uses+1 WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify([].concat(ids || []).slice(0, 10))).run();
