// Kuraが作ったアプリを、本物のブラウザで開いて確かめる。押したあとの動き、測って分かる失敗、別の目で見た直す所を返す
import { JUDGE, MEASURE, dress } from '../public/looks.js';
import { readStream } from '../public/api.js';
import { openPage } from './browser.js';
import { useCraft } from './craft.js';
import { chat } from './llm.js';
import { HttpError } from './util.js';

const WALL = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; worker-src blob:">`; // 動かす場所(/frame)と同じ壁
const PHONE = { width: 375, height: 740, deviceScaleFactor: 1, mobile: false }, DESK = { width: 1180, height: 800, deviceScaleFactor: 1, mobile: false }, TALL = 1700;
const sleep = ms => new Promise(r => setTimeout(r, ms));
/** 動かす場所(frame.html)と同じ約束を、確かめ用に用意する。AIの答えだけは、枠を使わないよう仮の文にする。 */
const PUT = html => `(() => { document.open();
const mem = {}, store = { getItem: k => (String(k) in mem ? mem[String(k)] : null), setItem: (k, v) => { mem[String(k)] = String(v); }, removeItem: k => { delete mem[String(k)]; }, clear: () => { for (const k in mem) delete mem[k]; }, key: i => Object.keys(mem)[i] ?? null, get length() { return Object.keys(mem).length; } };
for (const k of ['localStorage', 'sessionStorage']) Object.defineProperty(window, k, { value: store, configurable: true });
let n = 0; const wait = {}; window.__bad = []; window.__busy = () => Object.keys(wait).length; window.__answer = (id, ok, v) => { const w = wait[id]; delete wait[id]; w && w[ok ? 0 : 1](ok ? v : new Error(v)); };
Object.defineProperty(window, 'kura', { value: { ask: async () => { await new Promise(r => setTimeout(r, 300)); return 'これは確かめ用の仮の答えです。実際に使うときは、ここにAIの短い答えが1、2文で入ります。'; }, tool: (name, args) => new Promise((a, b) => { const id = ++n; wait[id] = [a, b]; __kura(JSON.stringify({ id, name, args: args || {} })); }) }, configurable: true });
addEventListener('error', e => __bad.push(e.message + (e.lineno ? '(' + e.lineno + '行目)' : ''))); addEventListener('unhandledrejection', e => __bad.push(String(e.reason && e.reason.message || e.reason)));
document.write(${JSON.stringify(html).replace(/</g, '\\u003c')}); document.close(); })()`;
/** 文字で指した所を押す、または入れる。 */
const DO = s => `(() => { const want = ${JSON.stringify(String(s.on || '').trim())}, put = ${JSON.stringify(s.put == null ? null : String(s.put))}, flat = t => (t || '').replace(/\\s+/g, ''), seen = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const label = e => flat([e.getAttribute('aria-label'), e.placeholder, e.title, [...(e.labels || [])].map(l => l.innerText).join(''), /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) ? '' : e.innerText, e.id].filter(Boolean).join(' '));
const list = [...document.querySelectorAll(put === null ? 'button,a,summary,label,[role=button],[role=tab],input[type=checkbox],input[type=radio],[onclick],li,td' : 'input,textarea,select')].filter(seen), w = flat(want), e = list.find(x => label(x) === w) || list.filter(x => label(x).includes(w)).sort((a, b) => label(a).length - label(b).length)[0];
if (!e) return 'なし'; if (e.disabled) return '押せない状態になっている'; e.scrollIntoView({ block: 'center' }); if (put === null) { e.click(); return ''; }
if (e.tagName === 'SELECT') { const o = [...e.options].find(o => o.text.includes(put) || o.value === put); if (!o) return 'なし'; e.value = o.value; } else { const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value'); d.set.call(e, put); }
for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); return ''; })()`;
const TEXT = "(document.body?.innerText || '').replace(/[ \\t]+/g, ' ').replace(/\\n{2,}/g, '\\n').trim()";

/** アプリを開いて確かめる。steps は [{ on: '押す所の文字' } か { on: '入れる所の名前', put: '入れる文字' }]。 */
export async function tryApp(env, { name, steps = [], ask = '', round = 1 }, local) {
  const f = await env.DB.prepare('SELECT content FROM files WHERE name=? ORDER BY n DESC LIMIT 1').bind(name).first(); if (!f) throw new HttpError(404, 'そのファイルはありません');
  if (!/\.html?$/i.test(name)) throw new HttpError(400, '開けるのは .html のアプリだけです');
  const dressed = dress(f.content), html = /<!doctype[^>]*>/i.test(dressed) ? dressed.replace(/<!doctype[^>]*>/i, m => m + WALL) : '<!doctype html>' + WALL + dressed, todo = [].concat(steps || []).slice(0, 8).filter(s => s?.on).map(s => ({ on: s.on, ...(s.put != null && s.put !== '' && { put: s.put }) })), shots = [], did = [], facts = new Map(), page = await openPage(env);
  const { c } = page; let bad = [], text = '';
  /** 画面が落ち着き、道具の返事もそろうまで待つ。 */
  const calm = async most => { let last = '', same = 0; for (let i = 0; i < most && same < 2; i++) { await sleep(300); const [now, busy] = await c.js(`[${TEXT} + document.querySelectorAll('*').length, window.__busy ? __busy() : 0]`).catch(() => ['', 0]); same = !busy && now === last ? same + 1 : 0; last = now; } };
  const load = async size => {
    await c.send('Emulation.setDeviceMetricsOverride', size); await c.send('Page.navigate', { url: 'about:blank' }); await sleep(150); await c.js(PUT(html));
    await calm(20);
  };
  const snap = async full => { const h = full ? await c.js('Math.min(' + TALL + ', Math.max(innerHeight, document.documentElement.scrollHeight))') : 0; return 'data:image/jpeg;base64,' + (await c.send('Page.captureScreenshot', { format: 'jpeg', quality: 72, ...(full && { captureBeyondViewport: true, clip: { x: 0, y: 0, width: PHONE.width, height: h, scale: 1 } }) }, 20000)).data; };
  const gauge = async at => { for (const x of await c.js(MEASURE).catch(() => [])) { const k = x.split(':')[0].replace(/\d+/g, ''); if (![...facts.keys()].some(y => y.split(':')[0].replace(/\d+/g, '') === k)) facts.set(x, at); } }, errors = async () => { for (const e of await c.js('window.__bad || []').catch(() => [])) if (!bad.includes(e)) bad.push(e); };
  try {
    c.on['Runtime.bindingCalled'] = async p => { let m; try { m = JSON.parse(p.payload); } catch { return; } const r = await useCraft(env, String(m.name), m.args, local).catch(e => ({ error: e.message })); c.js(`__answer(${Number(m.id)}, ${!r.error}, ${JSON.stringify(r.error || r.text || '')})`).catch(() => {}); };
    await c.send('Emulation.setScrollbarsHidden', { hidden: true }).catch(() => {}); await c.send('Runtime.enable'); await c.send('Runtime.addBinding', { name: '__kura' });
    await load(PHONE); await gauge('スマホ'); shots.push(['スマホ', await snap(true)]); text = await c.js(TEXT); await errors();
    if (todo.length) {
      for (const s of todo) { const before = await c.js(TEXT), r = await c.js(DO(s)).catch(e => e.message); await calm(14); const after = await c.js(TEXT); did.push(`${s.put == null ? `「${s.on}」を押した` : `「${s.on}」に「${s.put}」を入れた`}: ${r === 'なし' ? '見つからない' : r || (before === after ? '画面の文字は変わらなかった' : '画面が変わった')}`); }
      await gauge('操作のあと'); shots.push(['操作したあと', await snap(true)]); text += '\n--- 操作したあと ---\n' + await c.js(TEXT); await errors();
    }
    await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }).catch(() => {}); await sleep(200); for (const x of await c.js(MEASURE).catch(() => [])) if (/読みにくい/.test(x)) facts.set('暗い画面で、' + x, '暗い画面'); await c.send('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
    await load(DESK); await gauge('パソコン'); shots.splice(1, 0, ['パソコン', await snap(false)]); await errors();
  } finally { await page.close(); }
  const now = Date.now(), ids = shots.map(() => 'shot-' + crypto.randomUUID());
  await env.DB.batch(shots.map(([label, data], i) => env.DB.prepare('INSERT INTO attachments VALUES (?,?,?,?,?)').bind(ids[i], `${name} ${label}`.slice(0, 100), data, '', now)));
  const list = [...facts].map(([x, at]) => `- ${x}(${at})`).join('\n') || '- 問題は見つからなかった';
  let view = '';
  try { // 作ったAIとは別に、画像だけを見せて直す所を挙げさせる
    const content = [{ type: 'text', text: JUDGE({ ask: ask.slice(0, 2000), name, round, steps: todo.length, facts: list }) }, ...shots.map(([, url]) => ({ type: 'image_url', image_url: { url } }))];
    view = (await readStream((await chat(env, local, { vision: true, think: 'medium', wait: 40, messages: [{ role: 'user', content }] })).body)).text.trim();
  } catch (e) { console.warn('見た目の点検', e.message); }
  const must = [...facts.keys()].some(x => /はみ出|読みにくい|グラデーション|並んでいる|地が暗い|飾りの記号|12px未満/.test(x)), clean = !must && /^[「『*\s]*合格/.test(view) && !bad.length && !did.some(d => /見つからない/.test(d));
  return { ok: clean, shots: ids.map((id, i) => ({ id, did: shots[i][0] })), text: `# 動き\n${bad.length ? '誤りが出た:\n' + bad.slice(0, 6).map(e => '- ' + e).join('\n') : '誤りは出なかった'}${did.length ? '\n' + did.map(d => '- ' + d).join('\n') : ''}\n\n# 測って分かったこと\n${list}\n\n# 別の目で画面を見た結果\n${view || '(見る役のAIが混んでいたので、上の結果だけで判断する)'}\n\n# 画面に出ていた文字\n${text.slice(0, 2500)}` };
}
