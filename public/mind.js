import { generate } from './agent.js';
import { get, post, uid } from './api.js';
import { whole } from './pairs.js';

const parse = (text, open, close) => JSON.parse(text.slice(text.indexOf(open), text.lastIndexOf(close) + 1));
export const caseText = c => `${c.context ? `文脈: ${c.context}\n` : ''}状況: ${c.situation}\n本人の推論: ${c.inference}${c.reasons ? `\n理由: ${c.reasons}` : ''}${c.rejected ? `\n捨てた可能性: ${c.rejected}` : ''}${c.limits ? `\n本人が当てはまらないとした場合: ${c.limits}` : ''}`;
export const mindText = m => `# 本人の推論の実例\n${m.cases.map(c => caseText(c) + (c.why ? `\n今回に使える理由: ${c.why}` : '')).join('\n\n') || '今回の文脈に合うものなし'}`;

/** 対話を「どの言葉に対して、本人がどう返したか」の組に並べる。文字は変えず、番号と見出しだけを添える。 */
export function paired(body) {
  const turns = body.split(/\n+(?=(?:私|相手|AI)｜)/), who = turns.map(t => t.match(/^(私|相手|AI)｜/)?.[1]); if (!who.includes('私') || !(who.includes('AI') || who.includes('相手'))) return body;
  const name = w => (w === 'AI' ? 'AIの答え' : '相手の言葉'); let n = 0;
  const out = turns.map((t, i) => (who[i] === 'AI' || who[i] === '相手' ? `〔${++n}〕${name(who[i])}\n${t}` : who[i] === '私' ? `${n ? `〔${n}〕に対する本人の返し` : '本人の最初の言葉'}\n${t}` : t));
  if (who.at(-1) !== '私' && who.at(-1)) out.push(`〔${n}〕に対する本人の返しは、まだない(納得したという意味ではない)`);
  return out.join('\n\n');
}
/** 本人の文章を原文のまま渡す。型や特徴に言い換えず、読み取り方だけを添える。 */
export const textsText = texts => texts.length ? `# 本人が書いた文章(原文の全文)
次は、これから話す相手である利用者本人が書いた文章です。全文を読み、この人が何に目を留め、どう言葉を選び、どう考えを進め、どこで納得しないかを、文章そのものから感じ取ってください。
- 特徴を箇条書きの型に直して当てはめない
- 考えは、その場の状況と気分で生まれ、同じ人でも時によって変わる。「あなたならこう考える」と1つに決めつけない
- それぞれの文章は、その話題と場面で書かれたもの。結論や論じる調子を、相手との関係や目的が違う場面へそのまま持ち込まない
- 「私｜」「相手｜」「AI｜」の対話では、本人は「私」だけ。相手やAIの言葉、AIが出した定義や結論を、本人の考えとして扱わない。対話は、同じ番号の「答え」と「本人の返し」を必ず組にして読む。返しだけを抜き出しても、何に対して言ったのか分からなければ意味を取り違える。どれも、その答えに対して、その時はそう返したという1回の記録で、別の話でも同じように返すとは限らない。いくつかの返しから「この人はこういう人だ」という決まりを作らない。論じる文章と人に返す言葉では、同じ人でも違う
- 文中で本人が引用している他人の言葉は、本人の考えではない
- 家族、生い立ち、亡くなった人、対話の相手のことは、本人がその話をしたときだけ触れる。今の気分や悩みを、過去の出来事のせいにして説明しない
- 「らしい」「聞いた話」「定かではない」と書かれたことは、本人も確かめていない。事実として話さず、誰の言い分が正しいかを代わりに決めない。「当時の心境」と「今の考え」を混ぜない
- 本人が誰かに話していないと書いたことを、その人への文面や、その人と話す内容の案に入れない
- 文章の中身や人の名前を、検索の言葉や外部の道具に入れない
- 文章から分からないことは、分からないとする

${texts.map(t => `<文章 題名="${t.title}"${t.note ? ` 補足="${t.note}"` : ''}>\n${paired(t.body)}\n</文章>`).join('\n\n')}` : '';

/** その時々の発言。矛盾していても、まとめずそのまま渡す。 */
export const saidText = said => said.length ? `# 本人がその時々に実際に言ったこと(原文)
日時はその時の状況の手がかり。食い違う発言は、どちらかを正解とせず、その時はそうだったものとして扱う。直前のKuraの答えがあるものは、それへの返しとして組で読む。1回の返しを、いつもの考えや好みに広げない。

${said.map(m => `[${new Date(m.created).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' })}]${m.before ? `\n直前のKuraの答え: ${m.before.length > 4000 ? m.before.slice(0, 2000) + '\n…(長いので途中を省略)…\n' + m.before.slice(-2000) : m.before}\n本人: ` : ' '}${m.content}`).join('\n\n')}` : '';

/** 「違う」と言われた返事と、どう違うのか。どの話の、どの返事に対して言われたのかを、切らずに必ず付けて、話の直前に置く。どう違うかが分からないものは使わない。 */
export const orderText = list => { const o = list.filter(r => r.v === -1 && (r.note || r.next)); return o.length ? `# 前の返事に「違う」と言われたときの記録\nその話の、その返事に対して言われたこと。何がどう違ったのかを読み、今の話と場面が近いものは、ほかの決まりより優先して守る。場面が違うものにまで広げない。\n\n${o.map(r => `本人: ${whole(String(r.said || ''))}\nKuraの返事: ${whole(r.reply)}\n${r.note ? `どう違うか(本人の言葉): ${r.note}` : `「違う」のあとに本人が続けて言ったこと(違いの説明とは限らない): ${whole(r.next)}`}`).join('\n\n')}` : ''; };
/** しっくりきた返し方。違うと言われたものは、どう違うかと一緒に orderText で渡す。 */
export const reactText = list => { const good = list.filter(r => r.v === 1); return good.length ? `# しっくりきたと言われた返し方\n返し方の手がかりにする。中身をまねたり、この反応の話を持ち出したりしない。その時の話題と気分での反応なので、いつも当てはまるとは限らない。\n\n${good.map(r => `相手: ${whole(String(r.said || ''))}\n返事: ${whole(r.reply)}`).join('\n\n')}` : ''; };

/** 今の状況と文脈が合う実例だけを選ぶ。合うものがなければ空を返し、無理に当てはめない。 */
export async function relevant(situation, signal, conv = '') {
  const all = await post('think', { query: situation, conv }, signal);
  if (!all.cases.length) return { cases: [], texts: all.texts, said: all.said, total: 0 };
  const { text } = await generate({ light: true, messages: [{ role: 'user', content: `ある人の推論の記録から、今の状況に考え方を移してよいものだけを選んでください。
考え方は文脈によって変わります。次のすべてを満たすものだけを選びます。
- 問いの種類が同じ(例: 主張の正しさを吟味する / 人の気持ちや動機を推測する / 自分の行動を決める)
- 本人の立場や、相手との関係が近い
- 「当てはまらないとした場合」に触れない
話題は違っていてよい。同じ動かし方で今の問いを考えられるなら選ぶ(例: 世間の定義を吟味した記録は、別の話題の主張を吟味するときにも使える)。
反対に、話題や言葉が似ていても、問いの種類や相手との関係が違うものは選ばない(例: 公の主張を批判した記録は、身近な人の気持ちを受け止める場面には使わない)。該当なしは普通のことです。最大6件。
JSONだけを出力。形式: {"cases":[{"n":1,"why":"移してよい理由を1文"}]}。該当なしは {"cases":[]}

# 今の状況
${situation}

# 記録
${all.cases.map((c, i) => `【${i + 1}】\n${caseText(c)}`).join('\n\n')}` }] }, { signal });
  return { ...pickRelevant(parse(text, '{', '}'), all), texts: all.texts, said: all.said, total: all.cases.length };
}
export function pickRelevant(sel, all) {
  const seen = new Set();
  return {
    cases: (sel.cases || []).filter(x => all.cases[x.n - 1] && x.why && !seen.has(x.n) && seen.add(x.n)).slice(0, 6).map(x => ({ ...all.cases[x.n - 1], why: String(x.why) })),
  };
}

const GUESS = 'この状況を見て、本人がどう推論するかを予想してください。一番ありそうだと考える説明、その理由、捨てる可能性を、本人の立場で3〜5文で書いてください。予想であることの断りや前置きは不要です。';

/** 状況を1つ作り、本人が答える前に2通りの予想を封をして用意する。片方は実例を見せ、片方は見せない。 */
export async function newPractice() {
  const past = await get('practices');
  const { text } = await generate({ messages: [{ role: 'user', content: `人の推論の仕方を知るための場面を1つ作ってください。
条件:
- 日常、仕事、人間関係、社会のどれかで、少し引っかかる事実が2〜4個ある
- 説明が複数成り立ち、正解が1つに決まらない。知識や計算では解けない
- 人の気持ち、動機、文脈の読み方に個人差が出る
- 150字以内。解釈や選択肢は書かず、最後は「何が起きていると思いますか」で終える
場面の文章だけを出力。次と似た場面は避ける:
${past.slice(0, 12).map(p => '- ' + p.situation.slice(0, 80)).join('\n') || 'なし'}` }] });
  const situation = text.trim(), mind = await relevant(situation);
  if (!mind.cases.length && !mind.texts.length) return { situation, cases: 0, total: mind.total };
  // 差が記録の有無だけから生まれるよう、2つの予想は必ず同じモデルで作る
  const a = await generate({ light: true, messages: [{ role: 'system', content: [textsText(mind.texts), mind.cases.length && mindText(mind)].filter(Boolean).join('\n\n') }, { role: 'user', content: `${situation}\n\n${GUESS}` }] });
  const b = await generate({ model: a.model, messages: [{ role: 'user', content: `${situation}\n\n${GUESS}` }] });
  if (a.model !== b.model) return { situation, cases: mind.cases.length };
  return { situation, cases: mind.cases.length + mind.texts.length, mind: a.text, base: b.text };
}
export async function savePractice(p, { inference, reasons, rejected, limits }, closer = null) {
  await post('practices/' + (p.id ||= uid()), { situation: p.situation, guess_mind: p.mind, guess_base: p.base, answer: inference, closer, cases: p.cases });
  if (!p.saved) { await post('cases', { cases: [{ situation: p.situation, inference, reasons, rejected, limits, context: '練習用の架空の場面で、第三者として何が起きているかを推測した', source: 'practice' }] }); p.saved = true; }
}
