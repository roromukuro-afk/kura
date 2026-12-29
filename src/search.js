import { parseReply } from './mcp.js';
import { HttpError, checkPublic, countUse, getKeys } from './util.js';
import { convert } from './ai.js';

const UA = 'kura/0.1 (personal assistant)';
const strip = s => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, ' ')
  .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const enc = encodeURIComponent;

async function get(url, init = {}) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000), ...init, headers: { 'user-agent': UA, ...init.headers } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
}
const post = (url, headers, body) => get(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }).then(r => r.json());

export function parseRss(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, b]) => {
    const f = t => strip(b.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1]);
    return { title: f('title'), url: f('link'), text: f('description').slice(0, 300), date: f('pubDate') };
  }).filter(r => /^https?:/.test(r.url));
}

export const parseExa = t => t.split(/(?=^Title: )/m).map(b => ({ title: b.match(/^Title: (.*)/m)?.[1]?.trim(), url: b.match(/^URL: (\S+)/m)?.[1], date: b.match(/^Published: (\d{4}-\d\d-\d\d)/m)?.[1],
  text: (b.split(/^(?:Highlights|Text):\s*$/m)[1] || '').replace(/\s+/g, ' ').trim().slice(0, 600) })).filter(x => x.title && /^https?:/.test(x.url || ''));

const ENGINES = {
  google: { key: 'serper', name: 'Google', async run(q, k) {
    const d = await post('https://google.serper.dev/search', { 'x-api-key': k }, { q, gl: 'jp', hl: 'ja' });
    return { items: (d.organic || []).map(o => ({ title: o.title, url: o.link, text: o.snippet, date: o.date })),
      serp: { answer: d.answerBox || null, questions: (d.peopleAlsoAsk || []).map(p => ({ q: p.question, a: p.snippet, url: p.link })), related: (d.relatedSearches || []).map(r => r.query) } };
  } },
  tavily: { key: 'tavily', name: 'Tavily', async run(q, k, kind) {
    const d = await post('https://api.tavily.com/search', { authorization: `Bearer ${k}` }, { query: q, max_results: 10, ...(kind === 'news' && { topic: 'news' }) });
    return { items: (d.results || []).map(r => ({ title: r.title, url: r.url, text: r.content?.slice(0, 700), date: r.published_date })) };
  } },
  exa: { name: 'Exa', async run(q) {
    const r = await get('https://mcp.exa.ai/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'web_search_exa', arguments: { query: q, objective: `「${q}」に直接答える、信頼できるページを上位にする`, numResults: 8 } } }) });
    const d = parseReply(await r.text(), 1); if (d.error || d.result.isError) throw new Error('検索できませんでした');
    return { items: parseExa((d.result.content || []).map(c => c.text).join('\n')) };
  } },
  bing: { name: 'Bing', run: async q => ({ items: parseRss(await (await get(`https://www.bing.com/search?q=${enc(q)}&format=rss&mkt=ja-JP`)).text()) }) },
  news: { name: 'Googleニュース', run: async q => ({ items: parseRss(await (await get(`https://news.google.com/rss/search?q=${enc(q)}&hl=ja&gl=JP&ceid=JP:ja`)).text()).slice(0, 15).map(r => ({ ...r, text: '' })) }) },
  wikipedia: { name: 'Wikipedia', async run(q) {
    const d = await (await get(`https://ja.wikipedia.org/w/api.php?action=query&list=search&srsearch=${enc(q)}&format=json&srlimit=5`)).json();
    return { items: (d.query?.search || []).map(r => ({ title: r.title, url: `https://ja.wikipedia.org/wiki/${enc(r.title)}`, text: strip(r.snippet), date: r.timestamp })) };
  } },
  openalex: { name: 'OpenAlex(論文)', async run(q) {
    const d = await (await get(`https://api.openalex.org/works?per-page=10&search=${enc(q)}`)).json();
    return { items: (d.results || []).map(r => ({ title: r.display_name, url: r.doi || r.id, date: r.publication_date,
      text: `${(r.authorships || []).slice(0, 3).map(a => a.author.display_name).join(', ')} / 被引用 ${r.cited_by_count}` })) };
  } },
  qiita: { name: 'Qiita', async run(q) {
    const d = await (await get(`https://qiita.com/api/v2/items?per_page=8&query=${enc(q)}`)).json();
    return { items: d.map(r => ({ title: r.title, url: r.url, text: strip(r.body).slice(0, 250), date: r.created_at })) };
  } },
  hn: { name: 'Hacker News', async run(q) {
    const d = await (await get(`https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=8&query=${enc(q)}`)).json();
    return { items: d.hits.map(r => ({ title: r.title, url: r.url || `https://news.ycombinator.com/item?id=${r.objectID}`, text: `${r.points} points`, date: r.created_at })) };
  } },
  stackoverflow: { name: 'Stack Overflow', async run(q) {
    const d = await (await get(`https://api.stackexchange.com/2.3/search/advanced?site=stackoverflow&sort=relevance&pagesize=8&q=${enc(q)}`)).json();
    return { items: (d.items || []).map(r => ({ title: strip(r.title), url: r.link, text: `回答 ${r.answer_count} / 評価 ${r.score}` })) };
  } },
};

/** 種類とキーの有無から検索元を決める。Serperの無料分は総量が限られるので、通常検索では他に無いときだけ使う。 */
export function plan(kind, keys) {
  const good = keys.tavily ? ['tavily', 'exa'] : ['exa'];
  if (kind === 'serp') return keys.serper ? ['google'] : good.length ? good : ['bing'];
  const keyed = good.length ? good : keys.serper ? ['google'] : [], web = keyed.length ? keyed : ['bing'];
  if (kind === 'fact') return ['exa']; // 会話の中の事実確かめは回数が多いので、月の回数に限りのあるTavilyは、Exaが使えないときだけ使う
  if (kind === 'news') return ['news', ...(keys.tavily ? ['tavily'] : [])];
  if (kind === 'academic') return ['openalex', ...keyed]; // キーなしのBingは無関係な結果が多く、専門検索の邪魔になる
  if (kind === 'tech') return [...keyed, 'stackoverflow', 'qiita', 'hn'];
  return [...web, 'wikipedia'];
}

export const normalize = raw => {
  try {
    const u = new URL(raw);
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|srsltid)/.test(k)) u.searchParams.delete(k);
    return u.hostname.replace(/^www\.|^m\./, '') + u.pathname.replace(/\/$/, '') + u.search;
  } catch { return raw; }
};

/** 順位の逆数を足し合わせる(RRF)。複数の検索元が上位に挙げたページほど上に来る。 */
const WEIGHT = { Bing: 0.3, Wikipedia: 0.3 }; // 関係の薄い結果が多いので、ほかの検索元より下に置く
export function fuse(lists) {
  const map = new Map();
  for (const { engine, items } of lists) items.forEach((it, i) => {
    const key = normalize(it.url), cur = map.get(key) || { ...it, score: 0, engines: {} };
    if (cur.engines[engine]) return;
    cur.score += (WEIGHT[engine] || 1) / (60 + i); cur.engines[engine] = i + 1;
    if ((it.text || '').length > (cur.text || '').length) cur.text = it.text;
    map.set(key, cur);
  });
  return [...map.values()].sort((a, b) => b.score - a.score);
}

export async function suggest(q) {
  const r = await get(`https://suggestqueries.google.com/complete/search?client=firefox&hl=ja&gl=jp&ie=utf8&oe=utf8&q=${enc(q)}`);
  return JSON.parse(await r.text())[1] || [];
}

export async function search(env, { query, kind = 'web' }) {
  query = String(query || '').trim().slice(0, 400);
  if (!query) throw new HttpError(400, '検索語が空です');
  const keys = await getKeys(env), failed = [], lists = [];
  let serp = null;
  const run = names => Promise.all(names.map(async name => {
    const e = ENGINES[name];
    try {
      const r = await e.run(query, keys[e.key], kind);
      await countUse(env, `search:${name}`);
      lists.push({ engine: e.name, items: r.items.filter(i => i.url && i.title) });
      serp ||= r.serp;
    } catch (err) { failed.push(`${e.name}: ${err.message}`); }
  }));
  const names = plan(kind, keys);
  const [suggestions] = await Promise.all([kind === 'serp' ? suggest(query).catch(() => []) : [], run(names)]);
  for (const backup of [...(kind === 'fact' ? [['tavily']] : []), ['google', 'bing']]) {
    if (lists.some(l => l.items.length)) break;
    await run(backup.filter(n => !names.includes(n) && (!ENGINES[n].key || keys[ENGINES[n].key])));
  }
  const weak = lists.length > 0 && lists.every(l => ['Bing', 'Wikipedia'].includes(l.engine));
  return { query, kind, results: fuse(lists).slice(0, kind === 'serp' ? 20 : 12), serp, suggestions, engines: lists.map(l => l.engine), failed,
    note: weak ? '検索キーが未登録のため精度が低い検索元だけを使いました。関係の薄い結果が混ざります。' : '' };
}

/** ページの原文を返す。本文の抽出は端末側で行い、サーバーの処理時間を使わない。 */
const DOC = /pdf|officedocument|ms-excel|opendocument/;
export async function fetchPage(raw, local, env) {
  let url = raw;
  for (let hop = 0; hop < 6; hop++) {
    const u = await checkPublic(url, local);
    const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { 'user-agent': UA, 'accept-language': 'ja,en;q=0.8' } });
    const loc = r.headers.get('location');
    if (r.status >= 300 && r.status < 400 && loc) { url = new URL(loc, u).href; continue; }
    if (!r.ok) throw new HttpError(502, `ページを開けませんでした (HTTP ${r.status})`);
    const type = r.headers.get('content-type') || '';
    const file = decodeURIComponent(u.pathname.split('/').pop() || ''), ext = file.match(/\.(pdf|docx|xlsx|xlsm|xls|ods|odt)$/i)?.[0];
    if (DOC.test(type) || (ext && /octet-stream|download/.test(type))) { // 論文や統計のPDF、Word、Excel
      if (Number(r.headers.get('content-length')) > 15e6) throw new HttpError(413, '文書が大きすぎて読めません(15MBまで)');
      const buf = await r.arrayBuffer(); if (buf.byteLength > 15e6) throw new HttpError(413, '文書が大きすぎて読めません(15MBまで)');
      return { url: u.href, html: false, body: await convert(env, ext ? file : 'document' + (/pdf/.test(type) ? '.pdf' : /sheet|excel/.test(type) ? '.xlsx' : '.docx'), buf, type) };
    }
    if (!/text|json|xml/.test(type)) throw new HttpError(415, `文章ではないため読めません (${type})`);
    const chunks = []; let size = 0;
    for await (const c of r.body) { chunks.push(c); size += c.length; if (size > 1_500_000) break; }
    const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
    const head = new TextDecoder('latin1').decode(buf.slice(0, 2048));
    const charset = type.match(/charset=["']?([\w-]+)/i)?.[1] || head.match(/charset=["']?([\w-]+)/i)?.[1] || 'utf-8';
    let text;
    try { text = new TextDecoder(charset).decode(buf); } catch { text = new TextDecoder().decode(buf); }
    return { url: u.href, html: /html/.test(type), body: text };
  }
  throw new HttpError(502, '転送が多すぎます');
}
