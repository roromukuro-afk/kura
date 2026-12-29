// ページから本文だけを取り出す
const ent = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff))).replace(/&amp;/g, '&');
const plain = h => ent(h.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** 画面の無いサーバー側での本文抽出。 */
export function extractText({ url, html, body }) {
  if (!html) return { title: url, headings: [], text: body, links: [] };
  const title = plain(body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '') || url;
  let s = body.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|nav|footer|aside|form|iframe|template|head)\b[\s\S]*?<\/\1>/gi, ' ');
  const headings = [...s.matchAll(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi)].map(m => '#'.repeat(+m[1]) + ' ' + plain(m[2])).filter(h => h.length > 3).slice(0, 60);
  const main = [...s.matchAll(/<(article|main)\b[\s\S]*?<\/\1>/gi)].map(m => m[0]).sort((a, b) => b.length - a.length)[0];
  if (main && plain(main).length > 400) s = main;
  const links = [...new Set([...s.matchAll(/<a\b[^>]*href=["']([^"'#]+)/gi)].map(m => { try { return new URL(ent(m[1]), url).href; } catch { return ''; } }))].filter(h => /^https?:/.test(h) && h.length < 200).slice(0, 25);
  const text = ent(s.replace(/<h([1-4])[^>]*>/gi, (_, n) => '\n\n' + '#'.repeat(+n) + ' ').replace(/<\/?(p|div|li|tr|br|h\d|section|pre)\b[^>]*>/gi, '\n').replace(/<\/t[dh]>/gi, ' | ').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { title, headings, links, text };
}
