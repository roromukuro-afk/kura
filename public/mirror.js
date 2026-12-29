// 本人の言葉を、書き始める前に見方の手がかりとして渡す。コードとファイルは、出来上がったあとにもう一度突き合わせ、直すべき所を作ったAIに伝える。
// 文章を1文ずつ差し替える作りも試したが、知らせる文に疑いを書き込むなど、壊すことのほうが多かったので外した(2026-12-30)
import { generate } from './agent.js';
import { get, post } from './api.js';

const said = (r, i) => `【${i + 1}】${r.kind === 'text' ? `本人の文章「${r.title}」の一部: ${r.reply}` : `相手: ${r.part}\n本人: ${r.reply}`}${r.diff ? `\n(どう違ったか: ${r.diff})` : ''}`;
const VIEW = `下の「本人の言葉」は、頼みごとをした人が、前に別の話で言ったことの原文です。その時の相手の言葉への返しなので、必ず組で読みます。
この人がいま出来上がったものを読んだら、どこで引っかかるかを探してください。

受け取り方
- 使うのは、何を確かめるか、何を疑うか、何を分けて考えるかという見方だけ。その時の結論や好みを、今の答えにしない(例: 高い靴をしまい込んだ話から「安いほうがよい」とは言わない)
- 話題や立場が違って、見方を移せない言葉は使わない。無理に使わない
- 引っかかる所として挙げてよいのは、中身のことだけ(理由、数字、言葉の意味、抜けている人や場合、進め方)。あいさつ、お礼、敬語、決まった書き出しと結び、書式は挙げない。だれかに渡す文を読むのは、本人ではなくその相手
- 「この人はこういう人だ」とまとめない`;
const NOTE = `${VIEW}

- 出来上がったものの具体的な所を挙げ、何を確かめて、どう直せばよいかを書く。動いている部分を壊さず、頼まれていない大きな機能を足さない直し方にする
- もうできている所は挙げない

書き方
引っかかる所ごとに、次の4行だけを書く。3つまで。なければ「なし」とだけ書く。
番号: 使った本人の言葉の番号
元の文: どこか。ファイル名や、コード、文の一部
直し: 何を確かめて、どう直すか
引っかかり: 何に引っかかるかを、本人に見せる短い1文で`;

/** AIによって、番号の行の書き方が少し違う(「番号: 2」「1: 2」「【2】」)。その行の最後の数字を読む。 */
export const parseFixes = t => [...t.replace(/\*\*/g, '').matchAll(/([^\n]*\d[^\n\d]*)\n+\s*元の文[:：]\s*([\s\S]*?)\n+\s*直し[:：]\s*([\s\S]*?)\n+\s*引っかかり[:：]\s*([^\n]*)/g)].slice(0, 3).map(m => ({ n: +m[1].match(/(\d+)\D*$/)[1], from: m[2].trim(), to: m[3].trim(), point: m[4].trim().slice(0, 160) }));
const CODE = /\.(html?|css|m?jsx?|tsx?|py|rb|go|rs|java|kt|swift|c|h|cpp|cs|php|sh|ps1|bat|sql|json|ya?ml|toml|svg|gs|vba?)$/i;
/** コードの仕事か。文を差し替えると壊れるので、直すべき所だけを伝えて、作ったAIに直させる。 */
export const isCode = (answer, files = []) => files.some(f => CODE.test(f.name)) || /```(?!graph|text|md|markdown|csv)[a-z+#-]+[^\n]*\n[\s\S]{60,}?```/i.test(answer);
/** この発言のあいだに作ったファイルの、いまの中身。 */
export async function madeFiles(rows) {
  const names = [...new Set(rows.filter(r => r.role === 'tool' && ['write_file', 'write_section', 'edit_file'].includes(r.meta.name) && !r.content.startsWith('エラー')).map(r => r.meta.args?.name).filter(Boolean))].slice(-4);
  return (await Promise.all(names.map(n => get('files/' + encodeURIComponent(n)).catch(() => null)))).filter(f => f?.content).map(f => ({ name: f.name, content: f.content }));
}
export const wholeOf = (answer, files) => [answer, ...files.map(f => `# ファイル ${f.name}\n${f.content.slice(0, 16000)}`)].join('\n\n');

/** 書き始める前に渡す分。基本の中身をそろえたうえで、本人なら素通りしない所を深く扱わせる。 */
export const lensText = picks => picks.length ? `<!--lens-->
# 頼みごとをした本人が、前に別の話で言ったこと
その時の相手の言葉への返しなので、必ず組で読む。この人が何を確かめ、何を疑い、何を分けて考えるかを知る手がかりとして使う。
- 頼まれたことを、頼まれたとおりに最後まで果たす。必要な基本の中身は全部そろえる。この手がかりを理由に、頼みごとを作り替えない、減らさない、段階を足さない(登録する関数なら登録する。お願いする掲示なら、はっきりお願いする)
- そのうえで、この人なら見落としに気づきそうな所を1つか2つ、中身の正しさのために使う。足りない場合や人への備え、数字の読み方、似ていて違うものの区別など。書き方ではなく、答えの中身と動きに生かす
- ほかの人に渡す文では、読むのはその人たち。この人の疑い方を、読む人にぶつけない
- その時の結論や好みを、今の答えにしない。その時の言い回しも、別の言葉にする。見方が移せない言葉は、使わない
- 答えには、頼まれたものだけを書く。作り方の相談、方針、工夫の説明、記録があること、この人がどんな人かは書かない

${picks.map(said).join('\n\n')}
<!--/lens-->` : '';
/** 先に渡した言葉を使って書いたか。渡して良くなったのはGPTが書いたときだけで、軽いAIでは頼みごとを曲げて悪くなった(2026-12-30に、伏せて2人ずつに採点させた)。渡す相手は src/llm.js で選ぶ */
export const usesLens = model => /^gpt-6\.[23]/.test(model || '');
/** 声の会話の途中で渡す分。 */
export const voiceHint = picks => `(参考。利用者がいま言ったことではない。これには返事をせず、読み上げず、話の続きを待つ)
利用者が、前に別の話で、相手の言葉に返したこと。次からの返事で、この人が何を確かめ、何を分けて考えるかの手がかりにする。その時の結論を今の答えにしない。「前に言っていた」と触れない。関わらなければ使わない。

${picks.map(said).join('\n\n')}`;
/** 出来上がったものに関わる、本人の言葉。取れなくても仕事は止めない。 */
export const mineFor = (body, signal) => post('mine', body, signal).then(r => r.list || [], e => { if (e.name === 'AbortError') throw e; console.warn('本人の言葉', e.message); return []; });

const shown = (r, point) => ({ part: r.kind === 'text' ? '' : r.part.slice(-300), title: r.kind === 'text' ? r.title : '', reply: r.reply.slice(0, 400), point });
/** 直すべき所を挙げる。直すのは、作ったAI。 */
export async function mirror({ ask, draft, picks }, opts) {
  if (!picks.length) return { used: [], notes: [] };
  const content = `${NOTE}\n\n# 頼みごと\n${ask.slice(0, 3000)}\n\n# 本人の言葉\n${picks.map(said).join('\n\n')}\n\n# 出来上がったもの\n${draft.slice(0, 30000)}`;
  const good = await generate({ light: true, steady: true, think: 'medium', messages: [{ role: 'user', content }] }, opts).then(r => parseFixes(r.text).filter(x => x.to && picks[x.n - 1]), e => { if (e.name === 'AbortError' || opts?.signal?.aborted) throw e; console.warn('見直し', e.message); return []; });
  return { used: good.map(x => shown(picks[x.n - 1], x.point)), notes: good.map(x => `- ${x.point ? x.point + ' ' : ''}(${x.from.slice(0, 200)}) → ${x.to.slice(0, 400)}`) };
}
