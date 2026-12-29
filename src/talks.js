import { HttpError } from './util.js';

/** ほかのAIとの過去の会話を、原文のまま保存する。同じ会話をもう一度入れたら新しい内容に替え、「使う」の印は残す。入れただけでは使わない。作業の指示が大半なので、全部使うと、量の多い仕事の話に引っ張られるため(利用者の指摘、2026-12-28)。 */
export async function addTalks(env, list) {
  if (!Array.isArray(list) || !list.length || list.length > 60) throw new HttpError(400, '会話の形が違います');
  const now = Date.now(), batch = list.map(t => {
    const rows = Array.isArray(t?.body) ? t.body : [], ok = rows.length > 1 && rows.every(r => Array.isArray(r) && r.length === 2 && (r[0] === 0 || r[0] === 1) && typeof r[1] === 'string');
    if (!ok || !/^(chatgpt|claude)-[\w-]{1,120}$/.test(t.id) || !['ChatGPT', 'Claude'].includes(t.app) || !Number.isInteger(t.turns) || t.turns < 1) throw new HttpError(400, '会話の形が違います');
    return env.DB.prepare("INSERT INTO talks (id,app,title,body,turns,status,at,created) VALUES (?,?,?,?,?,'off',?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title, body=excluded.body, turns=excluded.turns, at=excluded.at").bind(t.id, t.app, String(t.title || '').slice(0, 200), JSON.stringify(rows), t.turns, Number.isInteger(t.at) ? t.at : 0, now);
  });
  await env.DB.batch(batch); return { saved: batch.length };
}
