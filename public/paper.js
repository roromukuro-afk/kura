// 会話を、両方の言葉のまま1つの文書にする。言い換えも要約もしないので、AIは使わない
import { esc, md } from './md.js';

/** 文書に入れる発言だけを選ぶ。途中の作業、点検、予約で動いた依頼文は入れない。 */
export const spoken = rows => rows.filter(r => (r.role === 'user' && !r.meta.auto) || (r.role === 'assistant' && !r.meta.tool_calls && r.content.trim()));
const raw = text => String(text).replace(/\r/g, '').split('\n').map(l => `<p class="raw">${esc(l)}</p>`).join('');
/** 自分の言葉はそのまま、Kuraの言葉は灰色の枠に入れる。 */
export function paperHtml({ title, rows, date }) {
  const list = spoken(rows);
  return `<h2>${esc(title || '会話の記録')}</h2><p class="raw">${esc(date)} 灰色の枠の中は、AI(Kura)の言葉です。枠の外は、私の言葉です。</p><p class="raw"></p>${list.map(r => r.role === 'user'
    ? (r.meta.link ? raw(`(話題にしたリンク) ${r.meta.link}`) : r.meta.theme ? raw(`(画面から選んだテーマ) ${r.content}`) : raw(r.content)) + (r.meta.attachments || []).map(f => raw(`(渡した資料) ${f.name}`)).join('') + '<p class="raw"></p>'
    : `<section>${md(r.content)}</section>`).join('')}`;
}
