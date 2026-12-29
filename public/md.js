import { graphHtml } from './graph.js';

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function inline(raw) {
  const keep = [];
  const hold = h => `\u0000${keep.push(h) - 1}\u0000`;
  const link = (label, url) => hold(`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`);
  let s = raw.replace(/\u0000/g, '')
    .replace(/`([^`]+)`/g, (_, c) => hold(`<code>${esc(c)}</code>`))
    .replace(/!?\[([^\]]*)\]\((https?:\/\/[^\s)]+)[^)]*\)/g, (_, t, u) => link(t || u, u)) // 画像は読み込まずリンクにする
    .replace(/\[([^\]]+)\]\((?!https?:)[#/][^)\s]*\)/g, '$1') // 行き先のないリンクは文字だけにする
    .replace(/https?:\/\/[^\s<>"'、。）」\u0000]+/g, u => link(u, u));
  s = esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/~~(.+?)~~/g, '<del>$1</del>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i]);
}

/** 必要な記法だけを扱うMarkdown。すべての文字をエスケープしてから組み立てる。 */
export function md(src) {
  const lines = String(src).replace(/\r/g, '').split('\n'), out = [];
  let i = 0;
  const special = l => /^\s*(```|#{1,6}\s|>|[-*+]\s|\d+[.)]\s)/.test(l) || /^\s*([-*_])(\s*\1){2,}\s*$/.test(l);
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = l.match(/^\s*```\s*([\w+-]*)/))) {
      const code = []; i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
      const open = i >= lines.length; i++;
      const graph = m[1] === 'graph' && (open ? '<p class="phase">グラフを書いています</p>' : graphHtml(code.join('\n'))); if (graph) { out.push(graph); continue; } // 書いている途中と、描けない中身のときの扱いを分ける
      out.push(`<div class="code"><button type="button" data-copy>コピー</button><pre><code>${esc(code.join('\n'))}</code></pre></div>`);
    } else if ((m = l.match(/^\s*(#{1,6})\s+(.*)/))) { const n = Math.min(m[1].length + 1, 5); out.push(`<h${n}>${inline(m[2])}</h${n}>`); i++;
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push('<hr>'); i++;
    } else if (/^\s*>/.test(l)) {
      const q = []; while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${md(q.join('\n'))}</blockquote>`);
    } else if (l.includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] || '') && lines[i + 1].includes('|')) {
      const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim()));
      const head = cells(l), rows = []; i += 2;
      while (i < lines.length && lines[i].includes('|')) rows.push(cells(lines[i++]));
      out.push(`<div class="table"><table><thead><tr>${head.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
    } else if (/^\s*([-*+]|\d+[.)])\s/.test(l)) {
      const items = [];
      while (i < lines.length && lines[i].trim() && (m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)/) || (/^\s{2,}/.test(lines[i]) && [0, '', null, lines[i].trim()]))) {
        if (m[2] === null) items[items.length - 1].text += ' ' + m[3];
        else items.push({ depth: m[1].length, num: /\d/.test(m[2]) && parseInt(m[2]), text: m[3] });
        i++;
      }
      const build = (from, depth) => { // 字下げの深さで入れ子にする
        const tag = items[from].num !== false ? 'ol' : 'ul'; let h = `<${tag}${tag === 'ol' && items[from].num !== 1 ? ` start="${items[from].num}"` : ''}>`, k = from;
        while (k < items.length && items[k].depth >= depth) {
          h += `<li>${inline(items[k].text)}`; k++;
          if (k < items.length && items[k].depth > depth) { const [sub, next] = build(k, items[k].depth); h += sub; k = next; }
          h += '</li>';
        }
        return [h + `</${tag}>`, k];
      };
      let k = 0; while (k < items.length) { const [h, next] = build(k, items[k].depth); out.push(h); k = next; }
    } else {
      const p = [l]; i++;
      while (i < lines.length && lines[i].trim() && !special(lines[i])) p.push(lines[i++]);
      out.push(`<p>${p.map(inline).join('<br>')}</p>`);
    }
  }
  return out.join('');
}
