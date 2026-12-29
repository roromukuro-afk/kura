// 本物のブラウザ(Cloudflare Browser Run)を開いて操作する。無料プランは1日10分までで、超えるとその日は止まるだけで課金はない。
// 手元の確認では、LOCAL_CDP に --remote-debugging-port で起動したEdgeの場所を入れると、そちらを使う
import { checkPublic, HttpError, today } from './util.js';

const LIMIT = 560, IDLE = 60000, SIZE = { width: 1280, height: 900 }; // 秒。無料枠の10分を使い切る少し手前で止める
const LATER = '今日のブラウザの無料枠(10分)を使い切りました。朝9時ごろに戻ります。web_search と fetch_page で続けてください。';
const STOP = 'ここから先(ログイン、購入、申し込み、送信、投稿など)は本人が行います。ここまでに分かったことと、ページのURLを本人に伝えてください。';
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---- 使った時間 ---- */
const used = async env => (await env.DB.prepare("SELECT count FROM usage WHERE day=? AND key='browser:sec'").bind(today()).first())?.count || 0;
const spend = (env, ms) => env.DB.prepare("INSERT INTO usage VALUES (?,'browser:sec',?) ON CONFLICT(day,key) DO UPDATE SET count=count+excluded.count").bind(today(), Math.max(1, Math.ceil(ms / 1000))).run();

/* ---- してよい操作かの判断 ---- */
const RISK = /ログイン|サインイン|会員登録|新規登録|アカウント.{0,4}(作成|登録)|購入|注文|決済|支払|カートに|レジに|予約(する|を?確定|を?完了|を?申)|申し?込|応募|送信|投稿|コメントする|書き込む|削除|退会|解約|log ?in|sign ?(in|up)|register|buy now|add to cart|checkout|place order|pay now|subscribe|submit|^send|^post$/i;
const FINAL = /(購入|注文|決済|予約|申し?込|応募|退会|解約|削除).{0,4}(確定|する|完了|実行)|checkout|place order|pay now/i; // リンクは移動するだけなので、確定の言葉だけ止める
/** 止めるべき操作なら理由を返す。e は押す・入力する相手の様子。 */
export function refuse(e, { action, text = '', enter } = {}) {
  if (action === 'type') {
    if (e.secret || e.personal) return STOP;
    if (text.length > 120) return '入力できるのは120字までです。検索の言葉など、短いものだけを入れてください。';
    if (/[\w.+-]+@[\w-]+\.\w|\d{9,}|\d{2,4}-\d{2,4}-\d{3,4}/.test(text)) return '連絡先や番号は入力できません。';
    return enter && e.form?.personal ? STOP : '';
  }
  if (e.link) return FINAL.test(e.label) ? STOP : '';
  const search = e.form?.search && !e.form.personal; // 検索の「送信」ボタンは押してよい
  if (!search && RISK.test(e.label)) return STOP;
  return e.submit && e.form?.personal ? STOP : '';
}

/* ---- ページの中で動かす処理 ---- */
const pick = n => `document.querySelector('[data-kura="${Number(n) || 0}"]')`;
const LIB = String.raw`const clean = s => (s || '').replace(/\s+/g, ' ').trim();
const nameOf = e => clean(e.getAttribute('aria-label') || [...(e.labels || [])].map(l => l.innerText).join(' ') || e.innerText || e.placeholder || e.title || e.querySelector?.('img[alt]')?.alt || (/^(submit|button)$/.test(e.type) ? e.value : '') || e.name || '').slice(0, 90);
const PERSONAL = 'input[type=password],input[type=email],input[type=tel],textarea,input[autocomplete*="cc-"],input[autocomplete*="name"],input[autocomplete*="address"],input[autocomplete*="postal"]';
const about = e => { const f = e.form || e.closest('form'), a = e.closest('a[href]'); return { label: nameOf(e), link: !!a && /^https?:/.test(a.href), secret: e.type === 'password', personal: e.matches(PERSONAL) && !/検索|search|keyword/i.test(nameOf(e) + e.name), submit: e.type === 'submit' || (e.tagName === 'BUTTON' && !!f && e.type !== 'button'),
  form: f && { personal: !!f.querySelector('input[type=password],input[type=email],input[type=tel],input[autocomplete*="cc-"]') || (f.method === 'post' && !!f.querySelector('textarea')), search: f.matches('[role=search]') || !!f.querySelector('input[type=search],input[name*=search i],input[name*=keyword i],input[name=q],input[placeholder*="検索"],input[aria-label*="検索"],input[title*="検索"]') } }; };`;
const VIEW = from => String.raw`(() => { ${LIB}
const shown = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 2 && r.height > 2 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > .05; };
document.querySelectorAll('[data-kura]').forEach(e => e.removeAttribute('data-kura'));
const field = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || e.isContentEditable, main = e => !e.closest('nav,header,footer,aside');
const rank = e => (field(e) ? 0 : e.tagName !== 'A' ? 1 : 2) + (main(e) || field(e) ? 0 : 3), same = new Set();
const all = [...document.querySelectorAll('input:not([type=hidden]),textarea,select,button,summary,a[href],[role=button],[role=tab],[role=option],[role=menuitem],[role=checkbox],[role=radio],[role=combobox],[contenteditable=true]')].filter(e => {
  if (e.disabled || !shown(e)) return false; const k = e.tagName + nameOf(e) + (e.href || ''); return field(e) || (nameOf(e) && !same.has(k) && same.add(k)); });
const top = new Set(all.map((e, i) => [rank(e), i, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 70).map(x => x[2]));
const items = all.filter(e => top.has(e)).map((e, i) => { e.setAttribute('data-kura', i + 1); const t = e.type, box = /^(checkbox|radio)$/.test(t) || /^(checkbox|radio)$/.test(e.getAttribute('role'));
  const kind = e.tagName === 'SELECT' ? '選択' : box ? 'チェック' : (field(e) && !/^(submit|button|image|reset)$/.test(t)) ? '入力' : e.tagName === 'A' ? 'リンク' : 'ボタン';
  const more = kind === '選択' ? '今: ' + clean(e.selectedOptions[0]?.text) + ' / 選べるもの: ' + [...e.options].slice(0, 25).map(o => clean(o.text)).join('、') : box ? (e.checked || e.getAttribute('aria-checked') === 'true' ? '選ばれている' : '選ばれていない') : kind === '入力' ? (e.value ? '今: ' + clean(e.value).slice(0, 60) : '空') : '';
  return { n: i + 1, kind, label: nameOf(e), more, href: e.tagName === 'A' ? e.href : '' }; });
const area = [...document.querySelectorAll('main,[role=main],article')].filter(shown).sort((a, b) => b.innerText.length - a.innerText.length)[0], body = document.body?.innerText || '';
const text = (area && area.innerText.trim().length > 300 && area.innerText.length > body.length * .25 ? area.innerText : body).replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const d = document.scrollingElement || document.documentElement;
return { title: document.title, url: location.href, items, rest: all.length - items.length, text: text.slice(${from}, ${from} + 6500), total: text.length, y: Math.round(d.scrollTop / Math.max(1, d.scrollHeight - innerHeight) * 100), frames: [...document.querySelectorAll('iframe[src^=http]')].filter(shown).map(f => f.src).slice(0, 4) }; })()`;
// Cookieの確認は、必要最小限か拒否だけを選んで閉じる。同意しかない場合は触らない
const DECLINE = String.raw`(() => { const e = [...document.querySelectorAll('button,[role=button],a,input[type=button]')].find(e => /^(必要最小限|必要な(もの|クッキー|cookie)のみ.*|必須.{0,8}のみ.*|(すべて|全て)?.{0,4}拒否(する)?|同意しない|(reject|decline)( all)?( cookies)?|(only |use )?(strictly )?necessary( cookies)?( only)?)$/i.test((e.innerText || e.value || '').trim()) && e.getClientRects().length && /cookie|クッキー/i.test(e.closest('div[class],section,dialog,aside,form')?.parentElement?.innerText || '')); if (!e) return false; e.click(); return true; })()`;
// 新しいタブを開かせず、同じ画面で進める
const SAME_TAB = 'window.open = u => { if (u) location.href = u; return window; };';

/* ---- ブラウザとのやり取り ---- */
function cdp(ws) {
  let n = 0; const wait = new Map(), on = {};
  const dead = () => { for (const w of wait.values()) w.no(new Error('ブラウザとの接続が切れました')); wait.clear(); };
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (!m.id) return on[m.method]?.(m.params); const w = wait.get(m.id); wait.delete(m.id); if (w) m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); });
  ws.addEventListener('close', dead); ws.addEventListener('error', dead);
  const send = (method, params = {}, ms = 15000) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { wait.delete(id); no(new Error('ブラウザの応答がありません')); }, ms), end = f => v => { clearTimeout(t); f(v); };
    wait.set(id, { ok: end(ok), no: end(no) }); ws.send(JSON.stringify({ id, method, params }));
  });
  const js = async (expression, ms) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  return { send, js, on, close: () => { try { ws.close(); } catch { /* すでに閉じている */ } } };
}
async function acquire(env) {
  for (let i = 0; ; i++) {
    try { return await env.BROWSER.acquire({ keepAlive: IDLE, targets: true }); }
    catch (e) {
      const m = String(e.message || e);
      if (/today|time limit/i.test(m)) { await spend(env, LIMIT * 1000); throw new HttpError(429, LATER); }
      if (i >= 3 || !/429|limit|too many/i.test(m)) throw new HttpError(502, 'ブラウザを開けませんでした: ' + m.slice(0, 200));
      await sleep(7000); // 無料プランでは、新しく開けるのは20秒に1回
    }
  }
}
/** 前に開いた画面につなぐ。閉じていれば新しく開く。 */
async function connect(env, s) {
  const upgrade = { headers: { upgrade: 'websocket' } }; let fresh = false, r;
  if (env.LOCAL_CDP) {
    const at = p => env.LOCAL_CDP + p;
    if (!s.id || !(await (await fetch(at('/json'))).json()).some(t => t.id === s.id)) { s.id = (await (await fetch(at('/json/new?about:blank'), { method: 'PUT' })).json()).id; s.since = Date.now(); fresh = true; }
    r = await fetch(at('/devtools/page/' + s.id), upgrade);
  } else {
    if (!env.BROWSER) throw new HttpError(503, 'この環境ではブラウザを使えません');
    if (s.id && !(await env.BROWSER.getSession(s.id).catch(() => null))) { await spend(env, s.last + IDLE - s.since); s.id = null; }
    if (!s.id) {
      if (await used(env) >= LIMIT) throw new HttpError(429, LATER);
      const x = await acquire(env); Object.assign(s, { id: x.sessionId, target: x.targets?.find(t => t.type === 'page')?.id, since: Date.now() }); fresh = true;
    }
    r = await (await env.BROWSER.connectSession(s.id, s.target ? { targetId: s.target } : undefined)).webSocket.fetch('http://browser', upgrade);
  }
  if (!r.webSocket) throw new HttpError(502, 'ブラウザにつながりませんでした');
  r.webSocket.accept();
  const c = cdp(r.webSocket);
  c.on['Page.javascriptDialogOpening'] = () => c.send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
  await c.send('Page.enable');
  await Promise.all([c.send('Page.addScriptToEvaluateOnNewDocument', { source: SAME_TAB }), c.js(SAME_TAB).catch(() => {}), c.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {}),
    c.send('Emulation.setDeviceMetricsOverride', { ...SIZE, deviceScaleFactor: 1, mobile: false }), c.send('Emulation.setLocaleOverride', { locale: 'ja-JP' }).catch(() => {}), c.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Tokyo' }).catch(() => {})]);
  return { c, fresh };
}
/** 通信と描画が落ち着くまで待つ。長くても ms まで。 */
async function settle(c, ms = 9000) {
  const end = Date.now() + ms; let last = '', same = 0;
  await sleep(250);
  while (Date.now() < end) {
    const now = await c.js("document.readyState + (document.body?.innerText.length || 0) + location.href", 4000).catch(() => '');
    if (now && now === last && !now.startsWith('loading')) { if (++same >= (now.startsWith('complete') ? 2 : 5)) return; } else same = 0;
    last = now; await sleep(300);
  }
}
const goto = async (c, url) => { const r = await c.send('Page.navigate', { url }, 25000); if (r.errorText && !/ABORTED/.test(r.errorText)) throw new HttpError(502, 'ページを開けませんでした: ' + r.errorText); await settle(c); if (await c.js(DECLINE).catch(() => false)) await sleep(500); };

const ACTS = {
  async click(c, a) {
    const p = await c.js(`(() => { const e = ${pick(a.n)}; e.closest('a')?.removeAttribute('target'); e.scrollIntoView({ block: 'center', inline: 'center' }); const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, t = document.elementFromPoint(x, y); return { x, y, ok: !!t && (e.contains(t) || t.contains(e)) }; })()`);
    if (!p.ok) return c.js(`${pick(a.n)}.click()`);
    for (const [type, more] of [['mouseMoved', {}], ['mousePressed', { button: 'left', clickCount: 1 }], ['mouseReleased', { button: 'left', clickCount: 1 }]]) await c.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, ...more });
  },
  async type(c, a) {
    await c.js(`(() => { const e = ${pick(a.n)}; e.scrollIntoView({ block: 'center' }); e.focus(); if (e.select) e.select(); else getSelection().selectAllChildren(e); })()`);
    await c.send('Input.insertText', { text: String(a.text) });
    if (a.enter) for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' && { text: '\r' }) });
  },
  async select(c, a) {
    const ok = await c.js(`(() => { const e = ${pick(a.n)}, want = ${JSON.stringify(String(a.text))}, o = [...(e.options || [])].find(o => o.text.trim() === want.trim()) || [...(e.options || [])].find(o => o.text.includes(want.trim())); if (!o) return false; e.value = o.value; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); return true; })()`);
    if (!ok) throw new HttpError(400, 'その選択肢はありません。一覧の「選べるもの」から選んでください');
  },
  scroll: (c, a) => c.js(`scrollBy(0, innerHeight * ${a.up ? -.85 : .85})`),
  back: c => c.js('history.back()'),
  read: () => {},
};
const DID = { open: () => 'ページを開いた', click: (e) => `「${e.label}」を押した`, type: (e, a) => `「${e.label}」に「${a.text}」と入れた`, select: (e, a) => `「${e.label}」で「${a.text}」を選んだ`, scroll: () => '画面を進めた', back: () => '前のページに戻った', read: () => 'ページを読んだ' };

/** リンク先。答えに正しいURLを書けるように添える。同じサイトなら / から始まる形に縮める。 */
const where = (href, page) => { if (!/^https?:/.test(href)) return ''; const u = new URL(href), s = (u.origin === new URL(page).origin ? '' : u.origin) + u.pathname + u.search; return s.length > 140 ? '' : ' → ' + s; };
/** 1つ操作し、その後の画面を文字と画像で返す。画面は作業(conv)ごとに1つを使い回す。 */
export async function browse(env, { conv, action, ...a }, local) {
  if (action === 'close') { await closeBrowser(env, conv); return { ok: true }; }
  const key = 'browser:' + conv, row = await env.DB.prepare('SELECT value FROM kv WHERE key=?').bind(key).first(), s = row ? JSON.parse(row.value) : {};
  if (action !== 'open' && !ACTS[action]) throw new HttpError(400, 'action は open, click, type, select, scroll, back, read のどれかです');
  if (action === 'open') await checkPublic(a.url, local); else if (!s.url) throw new HttpError(400, '先に open でページを開いてください');
  const { c, fresh } = await connect(env, s);
  try {
    let e = {}, note = '';
    if (action === 'open') await goto(c, a.url);
    else if (fresh) { await goto(c, s.url); note = 'しばらく操作がなくブラウザが閉じていたので、直前のページを開き直しました。操作はまだしていません。新しい番号を見て、もう一度操作してください。\n'; }
    else {
      if (['click', 'type', 'select'].includes(action)) {
        e = await c.js(`(() => { ${LIB} const e = ${pick(a.n)}; return e && about(e); })()`);
        if (!e) throw new HttpError(400, `番号 ${a.n} は今の画面にありません。最新の一覧の番号を使ってください`);
        const no = refuse(e, { action, text: String(a.text ?? ''), enter: a.enter }); if (no) throw new HttpError(403, no);
      }
      await ACTS[action](c, a); if (action !== 'read') await settle(c);
    }
    const v = await c.js(VIEW(Math.max(0, Number(a.offset) || 0))), from = Math.max(0, Number(a.offset) || 0);
    const img = await c.send('Page.captureScreenshot', { format: 'jpeg', quality: 34 }).then(r => 'data:image/jpeg;base64,' + r.data, () => '');
    Object.assign(s, { url: v.url, last: Date.now() });
    const id = 'shot-' + crypto.randomUUID(), did = fresh && action !== 'open' ? 'ページを開き直した' : DID[action](e, a), now = Date.now();
    await env.DB.batch([env.DB.prepare('INSERT OR REPLACE INTO kv VALUES (?,?)').bind(key, JSON.stringify(s)),
      ...(img ? [env.DB.prepare('INSERT INTO attachments VALUES (?,?,?,?,?)').bind(id, (v.title || v.url).slice(0, 100), img, v.url.slice(0, 500), now), env.DB.prepare("DELETE FROM attachments WHERE id LIKE 'shot-%' AND created<?").bind(now - 14 * 864e5)] : [])]); // 画面の画像は14日で消す
    return { did, title: v.title, url: v.url, img, id: img && id, links: v.items.map(x => x.href).filter(h => /^https?:/.test(h)),
      text: `${note}題名: ${v.title}\nURL: ${v.url}\n見ている位置: 上から${v.y}%\n\n# 押せるもの・入力できるもの(番号は操作のたびに変わる。→ はリンク先で、/ から始まるものはこのサイトの中)\n${v.items.map(x => `[${x.n}] ${x.kind}「${x.label}」${x.more}${where(x.href, v.url)}`).join('\n') || 'なし'}${v.rest > 0 ? `\nほかに${v.rest}個` : ''}${v.frames.length ? `\n\n# 枠の中の別ページ(中は操作できない)\n${v.frames.join('\n')}` : ''}\n\n# ページの文字(${from}〜${from + v.text.length}字目 / 全${v.total}字${from + v.text.length < v.total ? `。続きは action=read, offset=${from + v.text.length}` : ''})\n${v.text || '(文字がありません)'}${img ? `\n\n見た目を確かめたいときは look_image に id=${id} を渡す` : ''}` };
  } finally { c.close(); }
}

/** 1回だけ使う画面を開く。閉じるまでの時間を、無料枠から数える。 */
export async function openPage(env) {
  const s = {}, { c } = await connect(env, s);
  return { c, async close() { c.close(); if (env.LOCAL_CDP) await fetch(`${env.LOCAL_CDP}/json/close/${s.id}`).catch(() => {}); else await env.BROWSER?.closeSession(s.id).catch(() => {}); await spend(env, Date.now() - s.since); } };
}

/** 作業が終わったら画面を閉じ、使った時間を数える。 */
export async function closeBrowser(env, conv) {
  const key = 'browser:' + conv, row = await env.DB.prepare('SELECT value FROM kv WHERE key=?').bind(key).first(); if (!row) return;
  const s = JSON.parse(row.value); await env.DB.prepare('DELETE FROM kv WHERE key=?').bind(key).run();
  if (!s.id) return;
  if (env.LOCAL_CDP) await fetch(`${env.LOCAL_CDP}/json/close/${s.id}`).catch(() => {}); else await env.BROWSER?.closeSession(s.id).catch(() => {});
  await spend(env, Math.min(Date.now(), (s.last || Date.now()) + IDLE) - s.since);
}

/** 画面を動かして初めて中身が出るページを、1回だけ開いてHTMLで返す。 */
export async function render(env, url, local) {
  await checkPublic(url, local);
  if (env.LOCAL_CDP) { const s = {}, { c } = await connect(env, s); try { await goto(c, url); return { url: await c.js('location.href'), html: true, body: await c.js('document.documentElement.outerHTML') }; } finally { c.close(); await fetch(`${env.LOCAL_CDP}/json/close/${s.id}`).catch(() => {}); } }
  if (!env.BROWSER) throw new HttpError(503, 'この環境ではブラウザを使えません');
  if (await used(env) >= LIMIT) throw new HttpError(429, LATER);
  const t = Date.now();
  const r = await env.BROWSER.quickAction('content', { url, rejectResourceTypes: ['image', 'media', 'font'], gotoOptions: { waitUntil: 'networkidle2', timeout: 20000 } });
  await spend(env, Date.now() - t);
  if (!r.ok) throw new HttpError(r.status === 429 ? 429 : 502, `ブラウザでも開けませんでした (${r.status})`);
  const d = await r.json(); if (!d.success || typeof d.result !== 'string') throw new HttpError(502, 'ブラウザでも開けませんでした');
  return { url, html: true, body: d.result };
}
