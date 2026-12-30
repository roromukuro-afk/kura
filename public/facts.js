// 言い切る前に、事実を確かめる部品
import { platform } from './agent.js';
import { post } from './api.js';

/** 長いページから、検索の言葉がまとまって出てくる文を3つまで取り出す。目次やボタンの並びは文ではないので外し、割合や件数のある文を優先する。 */
export function passages(text, query) {
  const words = [...new Set(query.split(/[\s、,]+/).filter(w => w.length > 1))], parts = text.replace(/[ \t\u3000]+/g, ' ').split(/\n{1,}|(?<=。)/).reduce((a, x) => { x = x.trim(); if (!x) return a; if (a.length && a.at(-1).length + x.length < 160) a[a.length - 1] += ' ' + x; else a.push(x.slice(0, 400)); return a; }, []);
  return parts.map((t, i) => ({ t, i, n: words.filter(w => t.includes(w)).length + (/\d\s*([%％]|割|倍|件|人|万|億|円)/.test(t) ? 0.8 : 0) })).filter(x => x.n >= 1.5 && /。|[%％]|(です|ます|した|である)(\s|$)/.test(x.t)).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, 3).sort((a, b) => a.i - b.i).map(x => x.t).join(' … ');
}
/** 言い切った事実を検索し、上位のページは開いて、該当する段落まで読む。 */
export async function lookUp(f, { signal, soft }) {
  const hits = (await post('search', { query: f.query, kind: 'fact' }, signal).catch(soft))?.results?.filter(r => r.text).slice(0, 4) || [];
  await Promise.all(hits.slice(0, 2).map(async h => { const p = await post('fetch', { url: h.url }, signal).then(x => platform.extract(x)).catch(soft), got = p?.text && passages(p.text, f.query); if (got) h.text = `${h.text.slice(0, 300)} … ${got}`; }));
  return { ...f, hits };
}

const NUM = /\d[\d,.]*\s*(?:[%％]|割|倍|件|万|億|千|円|年(?!生|前|後|間|上|下|齢))/g, flat = t => t.normalize('NFKC').replace(/[\s,]/g, '');
/** 返事の中の数字のうち、会話にも、調べた結果にも出てこないもの。検索しても、書き直すときに別の数字を混ぜることがあった(2026-12-26)。 */
export const madeUp = (reply, known) => { const k = flat(known); return [...new Set((reply.normalize('NFKC').match(NUM) || []).map(flat))].filter(n => !k.includes(n)); };

const digits = t => [...t.normalize('NFKC').replace(/(\d),(?=\d{3})/g, '$1').replace(/^\s*(?:#+\s*)?\d+[.)、]\s/gm, '').matchAll(/\d+(?:\.\d+)?/g)].map(m => m[0]);
const UNIT = [7, 10, 12, 24, 30, 31, 52, 60, 100, 365, 1000, 10000];
/** 書き直した答えに増えた数字のうち、材料にも無く、材料からの計算とも言えないもの。点検の指摘に応えようとして、原価や件数を作ることがあった(2026-12-30)。
 *  たまたま足し算が合うだけの数を見逃さないよう、計算のもとになる数の少なくとも1つが、同じ行にあるときだけ計算と見なす。10までの数は、順番や個数のことが多いので見ない。 */
export function unfounded(reply, known) {
  const base = new Set(digits(known).map(Number)), whole = new Set(), odd = new Set(), near = (v, s) => Math.abs(v - Number(s)) <= 0.5 * 10 ** -(s.split('.')[1]?.length || 0) + 1e-9;
  const add = l => { if (l.length < 3) return; const sum = l.reduce((x, y) => x + y, 0); whole.add(sum); whole.add(sum / l.length); }; let rows = []; // 「30、32、31分」のように並んだ数と、表の縦の列の、合計と平均
  for (const line of [...known.split('\n'), '']) {
    for (const m of line.normalize('NFKC').replace(/(\d),(?=\d{3}(?!\d))/g, '$1').matchAll(/\d+(?:\.\d+)?(?:[^\d\n,、・|/]{0,3}[,、・|/]\s*\d+(?:\.\d+)?){2,}/g)) add(m[0].match(/\d+(?:\.\d+)?/g).map(Number));
    const l = digits(line).map(Number); if (rows.length && rows[0].length !== l.length) { rows[0].forEach((_, i) => add(rows.map(r => r[i]))); rows = []; } if (l.length) rows.push(l);
  }
  let last = []; // すぐ前の行の数。差や割合は、前の行の数から出すことが多い
  for (const line of reply.split('\n').filter(l => l.trim())) {
    const here = digits(line), before = last; last = here;
    for (const s of here) {
      const n = Number(s); if (n <= 10 || base.has(n) || odd.has(s)) continue;
      const mine = [...new Set(here.map(Number))].filter(a => a !== n && base.has(a)), all = [...base].slice(-200);
      const made = [...whole].some(v => near(v, s)) || mine.some(a => UNIT.some(u => near(a * u, s) || near(a / u, s)) || all.some(b => [a + b, a * b, Math.abs(a - b), a / b, b / a, a / b * 100, b / a * 100, Math.abs(a - b) / b * 100, Math.abs(a - b) / a * 100].some(v => near(v, s))));
      const gap = !made && [...new Set([...before, ...here].map(Number))].filter(a => a !== n && base.has(a)).some((a, _, l) => near(a * 12, s) || l.some(b => near(Math.abs(a - b), s) || near(a * b, s) || near(Math.abs(a - b) / b * 100, s)));
      if (made || gap) base.add(n); else odd.add(s);
    }
  }
  return [...odd];
}
