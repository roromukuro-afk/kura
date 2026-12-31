import { DurableObject } from 'cloudflare:workers';
import { decide, isQuiet, learn, platform, runTurn } from '../public/agent.js';
import { setTransport } from '../public/api.js';
import { merge } from '../public/live.js';
import { lesson } from '../public/pairs.js';
import { draw } from '../public/paths.js';
import { closeBrowser } from './browser.js';
import { route } from './index.js';
import { notify } from './push.js';
import { hub, leave, startRun } from './runs.js';
import { startLessons } from './pairs.js';
import { nextAt } from './schedule.js';
import { extractText, runCode } from './server-tools.js';
import { HttpError, json } from './util.js';
import { checkWatch, nextLook } from './watch.js';

platform.extract = extractText; platform.runJs = runCode;
const STEPS = 5; // 1回の起動で外へ通信できる回数に上限があるため、少しずつ進めて続きへつなぐ
const NOW = /覚えて|忘れ|違う|違います|間違|じゃなくて|ではなく|今後|次から|これから/;

/** 途中経過を少しずつまとめて、開いている全部の端末へ送る。 */
class Live {
  constructor(env, conv) { this.hub = hub(env); this.conv = conv; this.ops = []; this.tail = Promise.resolve(); }
  add(...op) { merge(this.ops, op); this.timer ||= setTimeout(() => this.flush(), 350); }
  flush() {
    clearTimeout(this.timer); this.timer = null;
    const ops = this.ops; this.ops = [];
    if (ops.length) this.tail = this.tail.then(() => this.hub?.push(this.conv, ops)).catch(e => console.warn('live', e.message)); // 届かなくても、記録から追いつける
    return this.tail;
  }
}

export class Runner extends DurableObject {
  async begin(run) { await this.ctx.storage.put('run', run); await this.ctx.storage.delete('idle'); await this.ctx.storage.setAlarm(Date.now()); }
  /** 声の会話が終わったあと、落ち着いてから学ぶ。返事を書いている途中なら、そちらの終わりに任せる。 */
  async settle(conv) {
    const id = await this.ctx.storage.get('run'), run = id && await this.env.DB.prepare('SELECT status FROM runs WHERE id=?').bind(id).first(); if (run?.status === 'running') return;
    await this.ctx.storage.put('idle', { conv }); await this.ctx.storage.setAlarm(Date.now() + 150e3);
  }
  async plan() {
    await this.ctx.storage.put('scheduler', true);
    const r = await this.env.DB.prepare('SELECT min(t) t FROM (SELECT min(next_at) t FROM schedules WHERE enabled=1 AND next_at IS NOT NULL UNION ALL SELECT min(next_at) FROM watches WHERE enabled=1)').first();
    if (r.t) await this.ctx.storage.setAlarm(Math.max(r.t, Date.now() + 1000)); else await this.ctx.storage.deleteAlarm();
  }
  async alarm() {
    if (await this.ctx.storage.get('scheduler')) return this.fire();
    if (await this.ctx.storage.get('lessons') !== undefined) return this.teach();
    const idle = await this.ctx.storage.get('idle');
    return idle ? this.study(idle) : this.work();
  }

  async fire() {
    const db = this.env.DB, now = Date.now();
    for (const s of (await db.prepare('SELECT * FROM schedules WHERE enabled=1 AND next_at<=? LIMIT 10').bind(now).all()).results) {
      const next = nextAt(s, now);
      await db.prepare('UPDATE schedules SET next_at=?, enabled=? WHERE id=?').bind(next, next ? 1 : 0, s.id).run(); // 先に進めておき、失敗しても同じ予約を繰り返さない
      if (s.plain) { await leave(this.env, { conv: 'reminders', title: '時間のお知らせ', text: `時間です: ${s.title}${s.prompt && s.prompt !== s.title ? `\n${s.prompt}` : ''}` }).then(() => notify(this.env, s.title, 'reminders')).catch(e => console.error('remind', e.message)); continue; }
      const day = new Date(now + 9 * 3600e3).toISOString().slice(5, 10).replace('-', '/');
      try { await startRun(this.env, { conv: crypto.randomUUID(), title: `${s.title} ${day}`, text: s.prompt, meta: { auto: true }, options: { mode: 'agent', web: true, auto: true, depth: 'auto' } }); }
      catch (e) { console.error('schedule', e.message); }
    }
    // 1回の起動で外へ通信できる回数に上限があるので、少しずつ見る。残りは、すぐ次の起動で続ける
    this.connect();
    for (const w of (await db.prepare('SELECT * FROM watches WHERE enabled=1 AND next_at<=? ORDER BY next_at LIMIT 4').bind(now).all()).results) {
      await db.prepare('UPDATE watches SET next_at=? WHERE id=?').bind(nextLook(now), w.id).run();
      await checkWatch(this.env, w, !!this.env.LOCAL_LLM_URL).catch(e => console.error('watch', e.message));
    }
    await this.plan();
  }

  connect() {
    const local = !!this.env.LOCAL_LLM_URL;
    setTransport(async (path, { method = 'GET', body, signal } = {}) => {
      const url = new URL('https://internal/api/' + path);
      try { return await route(new Request(url, { method, body: body && JSON.stringify(body), signal }), this.env, url, local); }
      catch (e) { if (e instanceof HttpError) return json({ error: e.message }, e.status); throw e; }
    });
  }

  /** 足された議論を、組に分けて学ぶ係。1つしか動かないので、同じ議論を二重に学ばない。 */
  async school() { await this.ctx.storage.put('lessons', 0); await this.ctx.storage.setAlarm(Date.now() + 500); }
  async teach() {
    this.connect(); const tries = await this.ctx.storage.get('lessons');
    try {
      for (let i = 0; i < 3; i++) if (!await lesson({ signal: AbortSignal.timeout(90e3) })) {
        // 返しを組に分け終えたら、考えの道筋を1つずつ取り出す。会話から取れたときは、開いている画面にも知らせる
        const got = await draw({ signal: AbortSignal.timeout(480e3) }); if (!got) { await this.ctx.storage.delete('lessons'); return; }
        if (got.list.length && got.src.startsWith('c:')) await hub(this.env)?.push(got.src.slice(2), [['learned', got.list.map(p => ({ text: `考えの道筋: ${p.when}` }))]]); break;
      }
      await this.ctx.storage.put('lessons', 0); await this.ctx.storage.setAlarm(Date.now() + 1000);
    } catch (e) { // 無料枠が切れたときは、戻るまで間を空けて待つ
      console.warn('lesson', e.message); if (tries >= 5) return this.ctx.storage.delete('lessons'); // 続けて試すと、本人が会話で使う回数まで減る。残りは、次の会話のあとか、毎日の時刻(src/index.js の scheduled)に読む
      await this.ctx.storage.put('lessons', tries + 1); await this.ctx.storage.setAlarm(Date.now() + 300e3 * 2 ** tries);
    }
  }

  /** 会話が落ち着いてから、まとめて1回だけ学ぶ。端末がいくつ開いていても重複しない。 */
  async study({ conv, tries = 0 }) {
    this.connect(); await this.ctx.storage.delete('idle');
    try { const added = await learn(conv); if (added.length) await hub(this.env)?.push(conv, [['learned', added]]); await startLessons(this.env)?.catch(() => {}); } // 普通に話したあと、裏で考えの道筋を取り出す
    catch (e) {
      console.warn('learn', e.message);
      if (tries < 3) { await this.ctx.storage.put('idle', { conv, tries: tries + 1 }); await this.ctx.storage.setAlarm(Date.now() + 600e3 * (tries + 1)); }
    }
  }

  async work() {
    const db = this.env.DB, id = await this.ctx.storage.get('run');
    const run = id && await db.prepare('SELECT * FROM runs WHERE id=?').bind(id).first();
    if (!run || run.status !== 'running') return;
    const o = JSON.parse(run.options), live = new Live(this.env, run.conv);
    const status = async (s, error = '') => {
      await db.prepare("UPDATE runs SET status=?, error=?, updated=? WHERE id=? AND status='running'").bind(s, error.slice(0, 1000), Date.now(), id).run();
      live.add('run', s); await live.flush(); await hub(this.env)?.list();
    };
    this.connect();
    const title = (await db.prepare('SELECT title FROM conversations WHERE id=?').bind(run.conv).first())?.title;
    if (title === undefined) return status('stopped');
    const rows = (await db.prepare('SELECT n,id,role,content,meta FROM messages WHERE conv=? ORDER BY n').bind(run.conv).all()).results.map(r => ({ ...r, meta: JSON.parse(r.meta) }));
    const keep = () => db.prepare('UPDATE runs SET options=? WHERE id=?').bind(JSON.stringify(o), id).run();
    if (o.mode === 'auto') { o.mode = decide(rows.findLast(r => r.role === 'user')?.content || ''); o.picked = true; await keep(); } // おまかせは最初に1度だけ決め、途中から再開しても変えない
    const harness = o.harness && await db.prepare('SELECT * FROM harnesses WHERE id=?').bind(o.harness).first();
    const alive = async () => {
      const r = await db.prepare('SELECT status FROM runs WHERE id=?').bind(id).first();
      if (r?.status !== 'running') throw Object.assign(new Error('停止しました'), { name: 'AbortError' });
    };
    // 書いている途中でも止められるように、停止の合図を定期的に見る
    const ctl = new AbortController(), watch = setInterval(() => alive().catch(() => ctl.abort()), 3000);
    const hooks = {
      alive, recalled: () => live.add('phase', '考えています'), text: s => live.add('text', s), think: s => live.add('think', s), model: m => live.add('model', m), phase: s => live.add('phase', s), restart: () => live.add('clear'),
      tool: (name, args) => { live.add('tool', name, String(args.query || args.question || args.url || args.heading || args.name || (args.questions || []).join?.('、') || args.tool || '').slice(0, 120)); return () => {}; },
      panel: (i, m) => live.add('panel', i, m), panelText: (i, s) => live.add('ptext', i, s), panelThink: (i, s) => live.add('pthink', i, s),
      saved: () => { live.add('row'); return live.flush(); },
      shot: (img, title, url, did) => live.add('shot', { img, title, url, did }),
      mode: async m => { o.mode = m; live.add('phase', '作業に切り替えます'); await keep(); },
      stepText() {}, plan() {}, file() {}, learned: added => live.add('learned', added),
    };
    const shut = () => closeBrowser(this.env, run.conv).catch(e => console.warn('browser', e.message)); // 開いている間は無料枠が減るので、終わったら必ず閉じる
    live.add('run', 'running', !!o.auto);
    try {
      const last = await runTurn({ rows, conv: run.conv, title, mode: o.mode, web: o.web, depth: o.depth || (o.deep ? 'deep' : 'auto'), harness, model: o.model, auto: o.auto, canWork: o.picked && o.mode === 'chat', resume: true, stepBudget: STEPS, signal: ctl.signal, hooks });
      await db.prepare('UPDATE runs SET updated=? WHERE id=?').bind(Date.now(), id).run();
      await this.ctx.storage.delete('fails');
      if (last.paused) { await live.flush(); return this.ctx.storage.setAlarm(Date.now()); }
      await status('done'); await shut();
      // 画面を見ていれば届いているので、通知は時間のかかった作業だけにする
      if ((o.mode === 'agent' || Date.now() - run.created > 45e3) && !(o.auto && isQuiet(last.content))) await notify(this.env, `終わりました: ${title}`, run.conv);
      if (!o.auto) { await this.ctx.storage.put('idle', { conv: run.conv }); await this.ctx.storage.setAlarm(Date.now() + (NOW.test(rows.findLast(r => r.role === 'user')?.content || '') ? 1000 : 150e3)); }
    } catch (e) {
      if (e.name === 'AbortError' || ctl.signal.aborted) { live.add('run', 'stopped'); await live.flush(); await shut(); await hub(this.env)?.list(); return; }
      // 無料枠の混雑は待てば戻るので、間隔を空けて続きから再開する。その場のチャットは長く待たせない
      const fails = (await this.ctx.storage.get('fails') || 0) + 1, most = o.mode === 'agent' ? 6 : 3;
      if (fails <= most && (!e.status || e.status >= 500 || e.status === 429)) {
        live.add('clear'); live.add('phase', '混み合っています。少し待って、続きから再開します'); await live.flush();
        await this.ctx.storage.put('fails', fails); return this.ctx.storage.setAlarm(Date.now() + (o.mode === 'agent' ? Math.min(20e3 * 2 ** fails, 600e3) : 6000));
      }
      console.error('run', e.stack || e); await this.ctx.storage.delete('fails');
      await status('error', e.message); await shut(); if (o.mode === 'agent') await notify(this.env, `途中で止まりました: ${title}`, run.conv);
    } finally { clearInterval(watch); }
  }
}
