import { HttpError } from './util.js';

/** 全端末への中継役。無い環境では何もしない。 */
export const hub = env => env.HUB?.get(env.HUB.idFromName('me'));

/** 作業を登録して裏で動かす。依頼文は先に保存するので、落ちても続きから再開できる。 */
export async function startRun(env, { conv, title, text, meta = {}, options }) {
  const now = Date.now(), id = crypto.randomUUID();
  const busy = await env.DB.prepare("SELECT id FROM runs WHERE conv=? AND status='running'").bind(conv).first();
  if (busy) throw new HttpError(409, 'この会話では、まだ前の作業が続いています');
  await env.DB.batch([
    env.DB.prepare('INSERT INTO conversations (id,title,created,updated) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated=excluded.updated').bind(conv, title.slice(0, 80), now, now),
    env.DB.prepare("INSERT INTO messages (id,conv,role,content,meta,created) VALUES (?,?,'user',?,?,?)").bind(crypto.randomUUID(), conv, text, JSON.stringify(meta), now),
    env.DB.prepare("INSERT INTO runs (id,conv,status,options,created,updated) VALUES (?,?,'running',?,?,?)").bind(id, conv, JSON.stringify(options), now, now),
  ]);
  await hub(env)?.push(conv, [['row'], ['run', 'running', !!options.auto]]).catch(() => {}); // 依頼した瞬間に、ほかの端末にも出す
  await env.RUNNER.get(env.RUNNER.idFromName(conv)).begin(id);
  await hub(env)?.list().catch(() => {});
  return id;
}
/** 知らせを、会話に1つ書き足す。会話が無ければ作る。本人の発言ではないので、AIの言葉として残す。 */
export async function leave(env, { conv, title, text }) {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO conversations (id,title,created,updated) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated=excluded.updated').bind(conv, title.slice(0, 80), now, now),
    env.DB.prepare("INSERT INTO messages (id,conv,role,content,meta,created) VALUES (?,?,'assistant',?,?,?)").bind(crypto.randomUUID(), conv, text, '{"notice":true}', now),
  ]);
  await hub(env)?.push(conv, [['row']]).catch(() => {}); await hub(env)?.list().catch(() => {});
}
export const wakeScheduler = env => env.RUNNER.get(env.RUNNER.idFromName('scheduler')).plan();
