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
