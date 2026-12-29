// 文章の直し。AIには「どこを、どう直すか」だけを挙げさせ、原文に当てはめるのはここで行う。選んだ所のほかは、一字も変わらない
import { generate } from './agent.js';

const RULE = `次の文章から、直したほうがよい所だけを挙げてください。書いた人の文章なので、書き直しはしません。

挙げるもの
- 誤り: 誤字、脱字、変換の間違い、助詞の間違い、主語と述語のねじれ、言葉の重なり、呼び方や数字の書き方が途中で変わっている所、「です・ます」と「だ・である」が混ざっている所
- 読みにくい: 2通りの意味に取れる所、1文が長くて何が何に係るか分からない所だけ

挙げないもの
- 主張、意見、言葉の選び方、話の順番、文の調子。体言止め、短い文、くり返し。好みで言い換えられるだけの所は、そのままでよい
- 話し言葉や短い文、言い切りなど、書いた人がわざとそうしているかもしれない所

書き方
- from は、文章にある言葉をそのまま写す。直す所の前後を少し含めて、その文章の中で1か所に決まる長さ(8〜40字)にする
- to は、from を直したもの。直す所のほかは変えない。意味を足したり引いたりしない
- why は、なぜ直すのかを、だれでも分かる日本語で20字くらいで
- kind は「誤り」か「読みにくい」
- 直す所がなければ [] とだけ書く
JSON配列だけを出力。形式: [{"from":"","to":"","why":"","kind":"誤り"}]`;

/** 段落の切れ目で、AIに一度に渡せる長さに分ける。つなぐと元の文章に戻る。 */
export function parts(text, most = 2500) {
  const out = []; let cur = '';
  for (const p of text.split(/(?<=\n)|(?<=。)(?=.)/)) { if (cur && cur.length + p.length > most) { out.push(cur); cur = ''; } cur += p; }
  return cur ? [...out, cur] : out;
}
/** 挙げられた直しを、原文の位置に当てる。原文に無い言葉、2か所以上あって決まらない所、重なる所は捨てる。前後の同じ言葉は外し、変わる所だけを残す。 */
export function place(text, raw, base = 0) {
  const out = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    let from = String(x?.from ?? ''), to = String(x?.to ?? ''), at = from ? text.indexOf(from) : -1;
    if (at < 0 || from === to || text.indexOf(from, at + 1) >= 0 || to.length > from.length * 1.8 + 12) continue;
    let a = 0; while (a < Math.min(from.length, to.length) && from[a] === to[a]) a++;
    let b = 0; while (b < Math.min(from.length, to.length) - a && from.at(-1 - b) === to.at(-1 - b)) b++;
    from = from.slice(a, from.length - b); to = to.slice(a, to.length - b); at += a;
    if (out.some(o => { const p = o.at - base; return at === p || (at < p + o.from.length && p < at + from.length); })) continue;
    out.push({ at: base + at, from, to, why: String(x.why || '').slice(0, 80), kind: x.kind === '読みにくい' ? '読みにくい' : '誤り', on: x.kind !== '読みにくい' });
  }
  return out.sort((p, q) => p.at - q.at);
}
export const applied = (text, fixes) => fixes.filter(f => f.on).reduceRight((t, f) => t.slice(0, f.at) + f.to + t.slice(f.at + f.from.length), text);

export async function findFixes(text, { signal, onStep = () => {} } = {}) {
  const list = parts(text), out = []; let at = 0;
  for (const [i, part] of list.entries()) {
    onStep(i + 1, list.length); let raw = null;
    for (let k = 0; !raw && k < 2; k++) { const { text: t } = await generate({ light: true, steady: true, think: 'medium', messages: [{ role: 'user', content: `${RULE}\n\n# 文章\n${part}` }] }, { signal }); try { raw = JSON.parse(t.slice(t.indexOf('['), t.lastIndexOf(']') + 1)); } catch { /* 形が崩れたら、もう1回だけ頼む */ } }
    if (!raw) throw new Error('AIの答えの形が崩れて、読み取れませんでした。もう一度押してください');
    out.push(...place(part, raw, at)); at += part.length;
  }
  return out;
}
