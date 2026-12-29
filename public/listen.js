// 長い録音を文字にする。録りながら数分ずつ文字にするので、途中で落ちても、そこまでは残る
import { del, post, raw } from './api.js';

export const AUDIO = /\.(m4a|mp3|wav|webm|ogg|oga|aac|flac|aif|aiff)$/i;
const BY = { m4a: 'audio/m4a', mp3: 'audio/mp3', wav: 'audio/wav', webm: 'audio/webm', ogg: 'audio/ogg', oga: 'audio/ogg', aac: 'audio/aac', flac: 'audio/flac', aif: 'audio/aiff', aiff: 'audio/aiff' };
const base64 = blob => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.onerror = no; f.readAsDataURL(blob); });
const nap = ms => new Promise(ok => setTimeout(ok, ms));
export const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** 混んでいるときは、間を空けて頼み直す。1日分を使い切ったときと、読めない形のときは、すぐ知らせる。 */
async function patient(job, tries = 5) { for (let k = 0; ; k++) try { return await job(); } catch (e) { if (k >= tries || [401, 409, 413, 415].includes(e.status) || /今日の無料枠/.test(e.message)) throw e; await nap(8000 * (k + 1)); } }

/** 音声の長さ(秒)。分からなければ 0。 */
const lengthOf = file => new Promise(ok => { const a = new Audio(), url = URL.createObjectURL(file), end = s => { URL.revokeObjectURL(url); ok(Number.isFinite(s) ? s : 0); }; a.preload = 'metadata'; a.onloadedmetadata = () => end(a.duration); a.onerror = () => end(0); a.src = url; setTimeout(() => end(0), 8000); });
const SMALL = 1.4e6, CHUNK = 8 * 1024 * 1024, SPAN = 900; // 小さい録音は1回で。大きいものは8MBずつ送り、15分ずつ文字にする
/** 録音のファイルを文字にする。 */
export async function readAudio(file, status = () => {}) {
  if (file.size > 200e6) throw new Error(`${file.name} は大きすぎます(録音は200MBまで)`);
  const type = file.type.startsWith('audio/') ? file.type : BY[file.name.match(AUDIO)?.[1].toLowerCase()] || file.type;
  status(`${file.name} を文字にしています`);
  if (file.size <= SMALL) return (await patient(async () => post('media', { audio: await base64(file), type }))).text;
  const sec = await lengthOf(file), { id } = await post('media', { type, size: file.size, name: file.name });
  try {
    for (let at = 0; at < file.size; at += CHUNK) { status(`${file.name} を送っています(${Math.round(at / file.size * 100)}%)`); await patient(() => raw(`media/${id}?at=${at}`, { method: 'PUT', blob: file.slice(at, at + CHUNK) }), 2); }
    const parts = Math.max(1, Math.ceil(sec / SPAN - 0.15)), out = [];
    for (let i = 0; i < parts; i++) { status(`${file.name} を文字にしています(${i + 1}/${parts})。この画面を開いたままにしてください`); const r = await patient(() => post('media/' + id, parts > 1 ? { from: i * SPAN, to: i === parts - 1 ? Math.ceil(sec) : (i + 1) * SPAN } : {})); out.push(r.text + (r.cut ? '\n(長いため、この先は文字にできませんでした)' : '')); }
    return out.filter(Boolean).join('\n');
  } finally { del('media/' + id).catch(() => {}); } // 置き場の録音は、読み終わったらすぐ消す
}

const KEEP = 'kura-rec';
/** 前に録った文字のうち、まだ会話に入れていないもの。 */
export const leftover = () => { try { return JSON.parse(localStorage.getItem(KEEP)); } catch { return null; } };
export const forget = () => localStorage.removeItem(KEEP);
/** 長い録音を始める。4分ごとに区切って文字にし、onText に、そこまでの全文を渡す。 */
export function longRecord(stream, { onText = () => {}, every = 240, spare } = {}) {
  const name = `録音 ${new Date().toLocaleString('ja-JP', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`, texts = [], start = Date.now(); let cur, tail = Promise.resolve(), ended = false, failed;
  const all = () => texts.filter(Boolean).join('\n'), keep = () => { try { if (all()) localStorage.setItem(KEEP, JSON.stringify({ name, text: all() })); } catch { /* いっぱいでも、録音は続ける */ } };
  const begin = () => {
    const parts = [], rec = new MediaRecorder(stream, { audioBitsPerSecond: 32000 }), from = (Date.now() - start) / 1000, i = texts.push('') - 1; let ok; const saved = new Promise(r => (ok = r));
    rec.ondataavailable = e => e.data.size && parts.push(e.data);
    rec.onstop = () => { const blob = new Blob(parts, { type: rec.mimeType }), to = (Date.now() - start) / 1000;
      tail = tail.then(async () => {
        if (blob.size < 2000) return;
        try { if (failed) throw failed; texts[i] = (await patient(async () => post('media', { audio: await base64(blob), type: rec.mimeType, from }))).text; }
        catch (e) { console.warn('rec', e.message); if (/今日の無料枠/.test(e.message)) failed = e; const s = spare?.(from, to); texts[i] = s ? `(${clock(from)}からは、録りながら出した文字です。聞き違いが多めです)\n${s}` : `(${clock(from)}からは、文字にできませんでした。${e.message})`; }
        keep(); onText(all());
      }); ok(); };
    rec.start(); cur = { stop: () => { if (rec.state !== 'inactive') rec.stop(); return saved; } };
  };
  // 次を始めてから前を止めるので、切れ目の言葉が抜けない。同時に録れない端末では、止めてから始める
  const turn = () => { const before = cur; try { begin(); before.stop(); } catch { before.stop().then(begin).catch(e => console.warn('rec', e.message)); } };
  begin(); const timer = setInterval(turn, every * 1000);
  return { name, seconds: () => Math.floor((Date.now() - start) / 1000), async stop() { if (!ended) { ended = true; clearInterval(timer); await cur.stop(); } await tail; return all(); } };
}
