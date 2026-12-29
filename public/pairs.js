// 議論から本人を学ぶ。議論を選ばずに全部「相手のこの言葉に、本人がこう返した」の組に分けて覚え、話すたびに全部読ませる
import { generate } from './agent.js';
import { get, post } from './api.js';

/** 文に切る。言葉は一字も変えない。 */
export const sentences = s => s.replace(/^(私|相手|AI)｜/, '').split(/(?<=[。？！?!])(?![」』）)？！?!])|\n+/).map(x => x.trim()).filter(Boolean);
/** 切った文をつなぎ直す。句点のない行どうしがくっつかないよう、改行を残す。 */
const glue = list => list.reduce((a, x) => a + (a && !/[。？！?!」』）)]$/.test(a) ? '\n' : '') + x, '');

/** 対話の記録を「相手の言葉」と、それに対する「本人の返し」に分ける。本人から始めた言葉は、返しではないので入れない。 */
export function exchanges(body) {
  const out = []; let last = null;
  for (const t of body.split(/\n+(?=(?:私|相手|AI)｜)/)) {
    const who = t.match(/^(私|相手|AI)｜/)?.[1]; if (!who) continue;
    if (who !== '私') { last = { who, said: t.slice(who.length + 1).trim() }; continue; }
    if (last) { out.push({ ...last, reply: t.slice(2).trim() }); last = null; } else if (out.length) out.at(-1).reply += '\n' + t.slice(2).trim();
  }
  return out;
}

/** AIが答えた番号の対応づけを、抜けも重なりもない組に直す。nU は本人の文の数、nS は相手の文の数。 */
export function mend(raw, nU, nS) {
  const seen = new Set(), ok = (l, n) => [...new Set([].concat(l ?? []).map(Number))].filter(x => Number.isInteger(x) && x >= 1 && x <= n);
  const g = (Array.isArray(raw) ? raw : []).map(x => ({ u: ok(x?.u, nU).filter(n => !seen.has(n) && seen.add(n)), s: ok(x?.s, nS).sort((a, b) => a - b) })).filter(x => x.u.length).sort((a, b) => a.u[0] - b.u[0]);
  if (!g.length) return [{ u: Array.from({ length: nU }, (_, i) => i + 1), s: [] }];
  for (let n = 1; n <= nU; n++) if (!seen.has(n)) (g.findLast(x => x.u[0] < n) || g[0]).u.push(n);
  g.forEach(x => x.u.sort((a, b) => a - b)); return g;
}

/** 本人の返しを、相手のどの文に向けたものかの小さな組に分ける。AIには番号だけを答えさせるので、言葉は変わらない。 */
export async function align({ said, reply }, opts) {
  const S = sentences(said), U = sentences(reply); if (S.length <= 1) return [{ part: said, reply }];
  const ask = async () => { try { const { text } = await generate({ light: true, think: 'medium', messages: [{ role: 'user', content: prompt }] }, opts), raw = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)); return Array.isArray(raw) && raw.length ? raw : null; } catch (e) { if (e instanceof SyntaxError) return null; throw e; } };
  const prompt = `次は、相手の言葉(S)と、それに対する本人の返し(U)です。文ごとに番号があります。本人の返しを、言っている事柄ごとの小さなまとまりに分け、それぞれが相手のどの文に向けたものかを対応づけてください。
- u は本人の文の番号。全部のUを、抜けも重なりもなく順番どおりに分ける。1つのまとまりは1〜5文
- s は、その返しが向けられている相手の文の番号。1〜4個。相手の言葉全体への返しなら、その中心になっている文を選ぶ。本人が見出しや1語だけを引いているときは、その中身を述べている文を選ぶ
JSON配列だけを出力。形式: [{"u":[1,2],"s":[5]}]

# 相手の言葉
${S.map((x, i) => `S${i + 1} ${x}`).join('\n')}

# 本人の返し
${U.map((x, i) => `U${i + 1} ${x}`).join('\n')}`;
  const raw = await ask() || await ask(); if (!raw) return [{ part: whole(said), reply }]; // 2回とも形が崩れたら、分けずに、やり取りごと1組として残す
  return mend(raw, U.length, S.length).map(g => ({ part: glue((g.s.length ? g.s : [1, 2].filter(n => n <= S.length)).map(n => S[n - 1])), reply: glue(g.u.map(n => U[n - 1])) }));
}

const NAME = { AI: 'AIの言葉', 相手: '相手の言葉', Kura: 'Kuraの答え' };
const rowText = (p, i) => `[${i + 1}] ${NAME[p.who] || p.who}: ${p.part}\n    本人の返し: ${p.reply}${p.diff ? `\n    どう違ったか: ${p.diff}` : ''}`;
/** 今の発言が、直前の答えのどの文への返しだったか。考えの中で引用された言葉を、答えの原文と照らして確かめる。新しい問いなら空。 */
export function aimed(notes, answer) {
  const line = notes.match(/何への返しか[:：]\s*([\s\S]*?)(?=\n\s*[^\s\n:：]{2,12}[:：]|$)/)?.[1] || ''; if (!answer || !line || /^[「『]?新しい(問い|話)/.test(line)) return '';
  const flat = s => s.replace(/[\s、。，．「」『』（）()！？!?*#]/g, ''), S = sentences(answer), quotes = [...line.matchAll(/「([^」]{6,})」/g)].map(m => flat(m[1])).filter(Boolean);
  const hit = S.filter(x => { const f = flat(x); return quotes.some(q => f.includes(q) || (f.length > 7 && q.includes(f))); });
  return hit.length ? glue(hit) : whole(answer);
}
export const whole = s => (s.length <= 1500 ? s : `${s.slice(0, 750)}\n…(長い答えなので、途中を省略)…\n${s.slice(-750)}`);

/** 会話の中で、その場では組にならなかった議論を拾う。turns は、本人が答えに返している発言の番号(messages の n)。 */
export async function catchUp(conv, messages, turns, opts) {
  const done = new Set((await get('pairs?src=' + encodeURIComponent('c:' + conv))).map(p => p.turn)); let added = 0;
  for (const n of turns.filter(n => !done.has(n)).slice(0, 4)) {
    const i = messages.findIndex(m => m.n === n), before = messages.slice(0, i).findLast(m => m.role === 'assistant' && m.content); if (i < 1 || !before) continue;
    const said = before.content, items = sentences(said).length > 8 ? await align({ said, reply: messages[i].content }, opts).catch(() => null) : null;
    await post('pairs', { src: 'c:' + conv, turn: n, who: 'Kura', items: (items || [{ part: whole(said), reply: messages[i].content }]) }); added++;
  }
  return added;
}

/** 学習を1歩だけ進める。まだ組に分けていないやり取りがあれば、1つ分ける。なければ false。 */
export async function lesson(opts) {
  const job = await post('lessons', {}); if (!job.src) return false;
  await post('pairs', { src: job.src, turn: job.turn, who: job.who, items: await align(job, opts), learned: job.turn + 1 }); return true;
}

/** Kuraとの過去の議論を、両方の言葉ごと、起きた順に渡す。どう答え直したら先へ進んだかは、組だけでは分からないため。 */
export const debatesText = list => (list?.length ? `# Kuraとのこれまでの議論(両方の言葉。起きた順)\nKuraの答えは、本人の考えではない。\n\n${list.map(d => `## 「${d.title}」\n${d.rows.map(r => `${r.theme ? '画面から選んだテーマ(本人の言葉ではない)' : r.role === 'user' ? '本人' : 'Kura'}: ${r.content}${r.diff ? `\n(どう違ったか: ${r.diff})` : ''}`).join('\n\n')}`).join('\n\n')}` : '');

/** 学んだ組を、議論ごと、やり取りの順に並べて渡す。どの場面でも、選ばずに全部渡す。more は、長さの都合で渡せなかった数。 */
export function pairsText({ list = [], more = 0 } = {}) {
  if (!list.length) return ''; let i = 0; const by = new Map();
  for (const p of list) { const k = p.src.startsWith('c:') ? 'c' : p.src; by.set(k, [...(by.get(k) || []), p]); }
  const rows = l => l.map((p, n) => (p.src.startsWith('t:') && p.turn !== l[n - 1]?.turn ? `(${p.turn + 1}回目のやり取り)\n` : '') + rowText(p, i++)).join('\n');
  return `# 本人が議論で返した言葉(学習した${more ? '' : '全部、'}${list.length}組${more ? `。ほかに${more}組ある` : ''})
これまでの議論を「相手のこの言葉に、本人がこう返した」の組に分けたもの。どれも原文のまま。
- 1組ずつ読み、この人がどんな言葉のどこで立ち止まり、何を返したのかを、組の積み重ねから身につける
- 「この人はこういう人だ」「いつもこう返す」という決まりにまとめない。返し方は組によって違い、その時の相手の言葉に対して出てきたもの
- 相手やAIの言葉は、本人の考えではない

${[...by.values()].map(l => `## ${l[0].src.startsWith('c:') ? 'Kuraとの会話' : `「${l[0].title}」${l[0].note ? `(${l[0].note})` : ''}`}\n${rows(l)}`).join('\n\n')}`;
}
