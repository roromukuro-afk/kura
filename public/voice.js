// 声の入出力。読み上げは自然な声を先に使い、無料枠(3つのAIで1日30回ほど)が尽きたら、端末に入っている声に替わる
import { post, raw } from './api.js';

/** 録音を、どのAIでも読める形(16kHz・1チャンネルのwav)に直す。 */
export async function toWav(blob) {
  const RATE = 16000, buf = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer()), n = buf.length, ch = buf.numberOfChannels;
  const out = new DataView(new ArrayBuffer(44 + n * 2)), str = (at, s) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  str(0, 'RIFF'); out.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, RATE, true); out.setUint32(28, RATE * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, n * 2, true);
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  for (let i = 0; i < n; i++) { let v = 0; for (const d of data) v += d[i]; out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v / ch)) * 32767, true); }
  return new Blob([out], { type: 'audio/wav' });
}
const base64 = blob => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.onerror = no; f.readAsDataURL(blob); });
let spare = 0; // この時刻までは、いつものAIが休み
/** 声を文字にする。いつものAIが無料枠切れなら、別のAIが読める形に直して送り直す。 */
export async function hear(blob) {
  if (Date.now() > spare) try { return (await post('transcribe', { audio: await base64(blob) })).text; } catch (e) { if (![409, 429, 501, 502, 503].includes(e.status)) throw e; spare = Date.now() + 1200e3; }
  return (await post('transcribe', { audio: await base64(await toWav(blob)), wav: true })).text;
}

let ac;
/** 声の出し入れに使う、端末に1つだけの出口。 */
export const audio = () => (ac ||= new AudioContext());
let out;
/** 届いた声(24kHz)を鳴らす出口。細切れの音を同じ細かさのまま並べるので、継ぎ目で雑音が出ない。 */
export const speaker = () => (out ||= new AudioContext({ sampleRate: 24000 }));
/** 録音する。auto なら、話し終わり(1.6秒の静けさ)を見つけて自動で止める。何も話さなければ done は null。 */
export function record(stream, { auto = false, onLevel } = {}) {
  const parts = [], rec = new MediaRecorder(stream, { audioBitsPerSecond: 32000 }); let heard = !auto, timer, src;
  const stop = () => { if (rec.state !== 'inactive') rec.stop(); }, limit = setTimeout(stop, auto ? 90000 : 120000);
  const done = new Promise(ok => { rec.ondataavailable = e => parts.push(e.data); rec.onstop = () => { clearInterval(timer); clearTimeout(limit); src?.disconnect(); ok(heard ? new Blob(parts, { type: rec.mimeType }) : null); }; });
  if (auto) {
    ac ||= new AudioContext(); ac.resume(); src = ac.createMediaStreamSource(stream);
    const an = ac.createAnalyser(), a = new Float32Array(an.fftSize = 1024); src.connect(an);
    let floor = .006, loud = 0, quiet = 0, t = 0;
    timer = setInterval(() => {
      an.getFloatTimeDomainData(a); let s = 0; for (const x of a) s += x * x; const v = Math.sqrt(s / a.length), on = v > Math.max(.012, floor * 2.6); t += 100; onLevel?.(Math.min(1, v * 9));
      if (on) { quiet = 0; loud += 100; if (loud >= 300) heard = true; } else { floor = floor * .95 + v * .05; quiet += 100; if (!heard) loud = 0; }
      if ((heard && quiet >= 1600) || (!heard && t >= 15000)) stop();
    }, 100);
  }
  rec.start(); return { done, stop: () => { heard ||= parts.length > 0; stop(); } };
}

/** 記号やURLを除いて、読み上げる文だけにする。 */
export const spoken = s => s.replace(/```[\s\S]*?```/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/[^\s)）」]+/g, '').replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, '').replace(/^\s*(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '').replace(/\|/g, '、').replace(/[*_`~]/g, '').replace(/\n+/g, '\n').trim();
// 端末の中だけで読む声を優先する。読む文を外へ送らないため
const voice = () => { const all = speechSynthesis.getVoices().filter(x => /^ja/i.test(x.lang)), own = all.filter(x => x.localService), v = own.length ? own : all; return ['O-ren', 'Kyoko', 'Hattori', 'Haruka', 'Ayumi', 'Google', '七海', 'Nanami'].map(n => v.find(x => x.name.includes(n))).find(Boolean) || v[0]; };
let speaking = 0, tired = 0, stopSound = null; // tired: この時刻までは、端末の声を使う
/** 自然な声で読む。届いた分から鳴らすので、長くても1秒ほどで始まる。1つも鳴らせなければ失敗とする。 */
async function readNicely(text, me) {
  const ac = speaker(), ctl = new AbortController(), on = []; let next = 0, rest = '', any = false, odd = ''; if (ac.state !== 'running') await Promise.race([ac.resume(), new Promise(r => setTimeout(r, 500))]); if (ac.state !== 'running') throw new Error('音を出せません');
  stopSound = () => { ctl.abort(); for (const s of on) try { s.stop(); } catch { /* もう終わっている */ } };
  const ring = b => { let s = odd + atob(b); odd = s.length % 2 ? s.at(-1) : ''; if (odd) s = s.slice(0, -1); const n = s.length >> 1; if (n < 3) return; const buf = ac.createBuffer(1, n, 24000), ch = buf.getChannelData(0); for (let i = 0; i < n; i++) { const v = s.charCodeAt(i * 2) | (s.charCodeAt(i * 2 + 1) << 8); ch[i] = (v > 32767 ? v - 65536 : v) / 32768; } const src = ac.createBufferSource(); src.buffer = buf; src.connect(ac.destination); if (next < ac.currentTime) next = ac.currentTime + 0.15; src.start(next); next += buf.duration; on.push(src); any = true; };
  try {
    const r = await raw('speech', { method: 'POST', body: { text }, signal: ctl.signal }), d = new TextDecoder(), box = r.body.getReader();
    for (;;) { const { done, value } = await box.read(); if (done || me !== speaking) break; rest += d.decode(value, { stream: true }); const l = rest.split(/\r?\n/); rest = l.pop(); for (const x of l) if (x.startsWith('data:')) for (const p of JSON.parse(x.slice(5)).candidates?.[0]?.content?.parts || []) if (p.inlineData?.data) ring(p.inlineData.data); }
  } catch (e) { if (!any && me === speaking) throw e; }
  if (!any) throw new Error('声が届きませんでした'); while (me === speaking && ac.currentTime < next) await new Promise(r => setTimeout(r, 120));
}
/** 端末の声で読む。文ごとに区切るので、長くても途中で切れない。止めるときは hush()。 */
export async function speak(text) {
  const me = ++speaking, plain = spoken(text); stopSound?.(); globalThis.speechSynthesis?.cancel(); if (!plain) return;
  if (Date.now() > tired && plain.length <= 2800) try { return await readNicely(plain, me); } catch (e) { console.warn('自然な声', e.message); tired = Date.now() + (e.status === 429 ? 1800e3 : 60e3); if (me !== speaking) return; }
  if (!('speechSynthesis' in globalThis)) return;
  if (!speechSynthesis.getVoices().length) await new Promise(ok => { speechSynthesis.addEventListener('voiceschanged', ok, { once: true }); setTimeout(ok, 800); });
  const v = voice(); if (!v) return;
  for (const line of plain.split(/(?<=[。！？!?\n])/).map(s => s.trim()).filter(Boolean)) {
    if (me !== speaking) return;
    await new Promise(ok => { const u = Object.assign(new SpeechSynthesisUtterance(line), { voice: v, lang: 'ja-JP', rate: 1.08 }), t = setTimeout(ok, 3000 + line.length * 320); u.onend = u.onerror = () => { clearTimeout(t); ok(); }; speechSynthesis.speak(u); });
  }
}
export const hush = () => { speaking++; stopSound?.(); globalThis.speechSynthesis?.cancel(); };
/** 端末によっては、押した瞬間に一度声を出さないと、あとで読み上げられない。 */
export const unlock = () => { ac ||= new AudioContext(); ac.resume(); speaker().resume(); if ('speechSynthesis' in globalThis) speechSynthesis.speak(new SpeechSynthesisUtterance('')); };
