// Kuraが自分で作る道具。公開データを取りに行く短いプログラムを、密閉した場所で動かす。
// できるのは、決めた相手(https)から読むことだけ。書き込み、ログイン、鍵、ほかの道具や記憶に触ることはできない
import baseVariant from '@jitl/quickjs-wasmfile-release-sync';
import wasm from './quickjs.wasm';
import { newQuickJSWASMModuleFromVariant, newVariant } from 'quickjs-emscripten-core';
import { HttpError, checkPublic } from './util.js';

const MOST = 8, LIMIT = 25000, SIZE = 400000;
let quick;
const hostOf = u => new URL(u).hostname.replace(/^www\./, '');

/** 1つだけ読みに行く。相手は、道具を作ったときに決めたサイトだけ。転送先も同じ決まりで確かめる。 */
async function read(raw, hosts, local, left) {
  let url = String(raw);
  for (let hop = 0; hop < 4; hop++) {
    if (url.length > 1200) throw new Error('URLが長すぎます'); const u = await checkPublic(url, local); if (u.protocol !== 'https:') throw new Error('https だけ使えます');
    if (!hosts.includes(hostOf(url))) throw new Error(`この道具で読んでよいのは ${hosts.join('、')} だけです(${hostOf(url)} は使えません)`);
    const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(Math.max(1000, Math.min(12000, left()))), headers: { 'user-agent': 'Kura/1.0 (personal assistant)', accept: 'application/json, text/*;q=0.9, */*;q=0.5' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { url = new URL(r.headers.get('location'), url).href; continue; }
    const text = (await r.text()).slice(0, SIZE); return JSON.stringify({ ok: r.ok, status: r.status, text });
  }
  throw new Error('転送が多すぎます');
}

/** 道具を動かす。code は「async 関数の中身」で、args と get(url) が使える。return した値が結果になる。 */
export async function runCraft(code, args, hosts, local) {
  quick ||= newQuickJSWASMModuleFromVariant(newVariant(baseVariant, { wasmModule: wasm }));
  const vm = (await quick).newContext(), end = Date.now() + LIMIT, left = () => end - Date.now(), out = [], waiting = new Set(); let busy = Date.now() + 4000, calls = 0, done = null;
  vm.runtime.setMemoryLimit(48 * 1024 * 1024); vm.runtime.setInterruptHandler(() => Date.now() > busy);
  const give = (name, f) => { const h = vm.newFunction(name, f); vm.setProp(vm.global, name, h); h.dispose(); }, turn = () => { busy = Date.now() + 4000; const j = vm.runtime.executePendingJobs(20000); if (j.error) { const e = vm.dump(j.error); j.error.dispose(); done ||= { error: e?.message || '止まりました' }; } };
  try {
    give('__log', s => { if (out.length < 60) out.push(vm.getString(s).slice(0, 2000)); }); give('__done', (ok, s) => { done ||= vm.dump(ok) ? { value: vm.getString(s) } : { error: vm.getString(s) }; });
    give('__get', h => {
      const p = vm.newPromise(), url = vm.getString(h); if (++calls > MOST) { const e = vm.newError(`1回に読みに行けるのは${MOST}回までです`); p.reject(e); e.dispose(); return p.handle; }
      const job = read(url, hosts, local, left).then(t => { const s = vm.newString(t); p.resolve(s); s.dispose(); }, e => { const x = vm.newError(e.name === 'TimeoutError' ? '相手の返事がありません' : e.message); p.reject(x); x.dispose(); }).finally(() => waiting.delete(job)); waiting.add(job); return p.handle;
    });
    const src = `const __show=v=>typeof v==='string'?v:(()=>{try{return JSON.stringify(v,null,1)??String(v)}catch{return String(v)}})();
var console={};for(const k of ['log','info','warn','error'])console[k]=(...a)=>__log(a.map(__show).join(' '));
const get=async u=>{const r=JSON.parse(await __get(String(u)));return {ok:r.ok,status:r.status,text:r.text,json(){try{return JSON.parse(r.text)}catch{throw new Error('JSONではない返事です: '+r.text.slice(0,120))}}}};
const jst=v=>{const d=new Date(new Date(v).getTime()+324e5);if(isNaN(d))return String(v);const p=n=>String(n).padStart(2,'0');return d.getUTCFullYear()+'年'+(d.getUTCMonth()+1)+'月'+d.getUTCDate()+'日 '+p(d.getUTCHours())+':'+p(d.getUTCMinutes())};
const args=${JSON.stringify(args ?? {})};
(async()=>{${code}\n})().then(r=>__done(true,r===undefined?'':__show(r)),e=>__done(false,String(e&&e.message||e)));0`;
    const r = vm.evalCode(src); if (r.error) { const e = vm.dump(r.error); r.error.dispose(); return { error: `書き方の誤り: ${e?.message || JSON.stringify(e)}`, calls }; } r.value.dispose(); turn();
    while (!done && waiting.size && left() > 0) { await Promise.race([...waiting, new Promise(ok => setTimeout(ok, Math.max(50, left())))]); turn(); }
    done ||= { error: left() > 0 ? '結果を return しないまま終わりました' : '時間がかかりすぎました' }; await Promise.allSettled([...waiting]);
    const log = out.join('\n'); return { ...(done.error ? { error: done.error.slice(0, 600) } : { text: (done.value || log || '(結果なし)').slice(0, 24000) }), log: log.slice(0, 3000), calls };
  } finally { try { vm.dispose(); } catch { quick = null; } }
}
export const checkHosts = list => { const hosts = [...new Set([].concat(list || []).map(h => String(h).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '').trim()).filter(Boolean))]; if (!hosts.length || hosts.length > 5 || hosts.some(h => !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(h))) throw new HttpError(400, '読みに行くサイトを1〜5個、ドメイン名で書いてください'); return hosts; };

const line = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/** 新しい道具を、試しに動かしてから覚える。動かなければ覚えず、理由を返す。同じ名前なら作り直しになる。 */
export async function learnCraft(env, b, local) {
  const name = String(b.name || ''), code = String(b.code || ''), about = line(b.about, 300), hosts = checkHosts(b.sites), args = [].concat(b.args || []).slice(0, 8).map(a => ({ name: String(a.name || ''), about: line(a.about, 120) }));
  if (!/^[a-z][a-z0-9_]{2,39}$/.test(name)) throw new HttpError(400, 'name は英小文字、数字、_ で3〜40文字にしてください'); if (!about || code.length < 10 || code.length > 12000) throw new HttpError(400, 'about と code(1万2千字まで)が必要です');
  if (args.some(a => !/^[a-zA-Z_]\w{0,30}$/.test(a.name))) throw new HttpError(400, '引数の名前は英字で書いてください');
  const sample = b.sample && typeof b.sample === 'object' ? b.sample : {}, r = await runCraft(code, sample, hosts, local); if (r.error || !r.text || r.text === '(結果なし)') return { ok: false, error: r.error || '結果が空でした', log: r.log };
  const now = Date.now(), db = env.DB; if (!(await db.prepare('SELECT 1 FROM crafts WHERE name=?').bind(name).first()) && (await db.prepare('SELECT count(*) n FROM crafts').first()).n >= 60) throw new HttpError(409, '道具は60個までです。使わないものを「拡張」の画面で消してください');
  await db.prepare('INSERT INTO crafts (name,title,about,args,hosts,code,sample,created,updated) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?8) ON CONFLICT(name) DO UPDATE SET title=?2, about=?3, args=?4, hosts=?5, code=?6, sample=?7, version=version+1, fails=0, enabled=1, updated=?8').bind(name, line(b.title, 40) || name, about, JSON.stringify(args), JSON.stringify(hosts), code, JSON.stringify(sample), now).run();
  return { ok: true, text: r.text, version: (await db.prepare('SELECT version FROM crafts WHERE name=?').bind(name).first()).version };
}
/** 覚えた道具を使う。動かなくなっていたら、直せるように中身も返す。 */
export async function useCraft(env, name, args, local) {
  const c = await env.DB.prepare('SELECT * FROM crafts WHERE name=? AND enabled=1').bind(name).first(); if (!c) throw new HttpError(404, 'その道具はありません');
  const r = await runCraft(c.code, args && typeof args === 'object' ? args : {}, JSON.parse(c.hosts), local); await env.DB.prepare(`UPDATE crafts SET uses=uses+1, fails=${r.error ? 'fails+1' : '0'} WHERE name=?`).bind(name).run();
  return r.error ? { error: r.error, log: r.log, code: c.code, hosts: JSON.parse(c.hosts) } : { text: r.text };
}
