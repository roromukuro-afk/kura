import { nearest } from './ai.js';
import { HttpError } from './util.js';

export const KINDS = ['profile', 'preference', 'fact', 'project', 'lesson', 'procedure'];

/** 日本語を含む文から検索語を作る。3文字以上はtrigram索引、2文字の漢字・カタカナ語は部分一致で探す。 */
export function terms(text) {
  const long = new Set(), short = new Set();
  for (const [w] of String(text).slice(0, 2000).matchAll(/[A-Za-z0-9_.+#-]{3,}|[\p{sc=Han}々]{2,}|[\p{sc=Katakana}ー]{2,}/gu)) {
    if (/^[\x00-\x7f]+$/.test(w)) long.add(w.toLowerCase());
    else if (w.length === 2) short.add(w);
    else for (let i = 0; i + 3 <= w.length; i++) long.add(w.slice(i, i + 3));
  }
  return { long: [...long].slice(0, 40), short: [...short].slice(0, 12) };
}
const match = list => list.map(t => `"${t.replace(/"/g, '""')}"`).join(' OR ');
const like = t => `%${t.replace(/[\\%_]/g, '\\$&')}%`;

export async function recall(env, { query, conv = '', limit = 12 }) {
  const { long, short } = terms(query), db = env.DB, found = new Map();
  const add = rows => rows.forEach(r => found.set(r.id, r));
  const cols = 'm.id, m.kind, m.text, m.basis, m.updated';
  // 好みと教訓は話題に関係なく効くので常に渡す
  add((await db.prepare(`SELECT ${cols} FROM memories m WHERE status='active' AND kind IN ('preference','lesson','profile') ORDER BY updated DESC LIMIT 30`).all()).results);
  if (long.length) add((await db.prepare(`SELECT ${cols} FROM memories_fts f JOIN memories m ON m.n=f.rowid WHERE memories_fts MATCH ? AND m.status='active' ORDER BY bm25(memories_fts) LIMIT 20`).bind(match(long)).all()).results);
  if (short.length) add((await db.prepare(`SELECT ${cols} FROM memories m WHERE status='active' AND (${short.map(() => "text LIKE ? ESCAPE '\\'").join(' OR ')}) ORDER BY updated DESC LIMIT 20`).bind(...short.map(like)).all()).results);
  let past = [];
  const sel = 'm.id, m.conv, m.role, m.created, substr(m.content,1,600) AS content, c.title';
  if (long.length) past = (await db.prepare(`SELECT ${sel} FROM messages_fts f JOIN messages m ON m.n=f.rowid JOIN conversations c ON c.id=m.conv WHERE messages_fts MATCH ? AND m.conv<>? AND m.meta NOT LIKE '%"theme":true%' ORDER BY bm25(messages_fts) LIMIT ?`).bind(match(long), conv, limit).all()).results;
  if (!past.length && short.length) past = (await db.prepare(`SELECT ${sel} FROM messages m JOIN conversations c ON c.id=m.conv WHERE m.role IN ('user','assistant') AND m.conv<>? AND m.meta NOT LIKE '%"theme":true%' AND (${short.map(() => "m.content LIKE ? ESCAPE '\\'").join(' OR ')}) ORDER BY m.n DESC LIMIT ?`).bind(conv, ...short.map(like), limit).all()).results;
  // 言葉が一致しなくても意味の近いものを足す。使えないときは文字の一致だけで続ける
  const near = await nearest(env, query, conv).catch(e => { console.warn('nearest', e.message); return { messages: [], memories: [] }; });
  add(near.memories);
  const seen = new Set(near.messages.map(m => m.id));
  past = [...near.messages, ...past.filter(p => !seen.has(p.id))].slice(0, limit);
  return { memories: [...found.values()], past };
}

/** 学習結果を反映する。置き換えは旧記憶を残したまま履歴にする。 */
export async function applyOps(env, { ops, conv = null, learned }) {
  if (!Array.isArray(ops)) throw new HttpError(400, 'ops が必要です');
  const now = Date.now(), batch = [], added = [];
  for (const o of ops.slice(0, 30)) {
    const text = String(o.text || '').trim().slice(0, 1000);
    if (!text || !KINDS.includes(o.kind)) continue;
    const dup = await env.DB.prepare("SELECT id FROM memories WHERE status='active' AND text=?").bind(text).first();
    if (dup) continue;
    const id = crypto.randomUUID(), basis = o.basis === 'stated' ? 'stated' : 'inferred';
    batch.push(env.DB.prepare('INSERT INTO memories (id,kind,text,basis,conv,created,updated) VALUES (?,?,?,?,?,?,?)').bind(id, o.kind, text, basis, conv, now, now));
    if (o.replaces) batch.push(env.DB.prepare("UPDATE memories SET status='replaced', replaced_by=?, updated=? WHERE id=? AND status='active'").bind(id, now, String(o.replaces)));
    added.push({ id, kind: o.kind, text, basis });
  }
  if (conv && Number.isInteger(learned)) batch.push(env.DB.prepare('UPDATE conversations SET learned=max(learned,?) WHERE id=?').bind(learned, conv));
  if (batch.length) await env.DB.batch(batch);
  return { added };
}
