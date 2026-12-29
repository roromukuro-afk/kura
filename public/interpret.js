// その場の通訳。マイクの声を、日本語へ訳すAIと、相手の言葉へ訳すAIの両方に流す。もうその言葉で話しているときは黙っているので、どちらが話しても、訳すほうだけが働く
import { tidy } from './call.js';
const URL_ = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=';
const dec = new TextDecoder(), b64 = buf => { let s = ''; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); };

/** 届いた文字を、ひと続きの話ごとに「元の言葉」と「訳」の組にまとめる。1.6秒とぎれたら次の組にする。 */
export function rows({ onRow, gap = 1600, now = () => Date.now() }) {
  const side = {}; let last = 0, id = 0, open = null;
  const clean = s => tidy(s).replace(/\s+([?!.,？！。、])/g, '$1');
  return {
    take(to, c) {
      const t = now(); if (!c.inputTranscription?.text && !c.outputTranscription?.text) return; if (t - last > gap) { for (const k in side) side[k] = { from: '', out: '' }; open = null; } last = t;
      const s = side[to] ||= { from: '', out: '' }; s.from += c.inputTranscription?.text || ''; s.out += c.outputTranscription?.text || '';
      const [lang, best] = Object.entries(side).sort((a, b) => b[1].out.length - a[1].out.length)[0]; if (!best.out.trim()) return; open ||= ++id; onRow({ id: open, to: lang, from: clean(best.from), text: clean(best.out) }); // 訳が出たほうだけを見せる
    },
  };
}
const loud = raw => { for (let i = 1; i < raw.length; i += 64) { const h = raw.charCodeAt(i); if (h > 3 && h < 252) return true; } return false; }; // 黙っている間も無音の声が届くので、音があるかを見る

/** 話している最中かを、まわりの音の大きさと比べて見分ける。 */
export function talkMeter({ hold = 900, now = () => Date.now() } = {}) { let floor = 0.004, last = 0; return v => { floor = v < floor ? floor * 0.9 + v * 0.1 : Math.min(0.03, floor * 1.0015); if (v > Math.max(0.012, floor * 3)) last = now(); return now() - last < hold; }; }

/** 通訳を始める。langs は訳す先の言葉(2つ)。voice は声の出し方: wait=話し終わってから、both=イヤホンで同時に、none=字幕だけ。 */
export async function interpret({ stream, ac, out, langs, ticket, voice, onRow, onState, onLevel }) {
  await ac.audioWorklet.addModule('/pcm.js');
  const mic = ac.createMediaStreamSource(stream), node = new AudioWorkletNode(ac, 'pcm', { numberOfOutputs: 1 }), mute = ac.createGain(); mute.gain.value = 0; mic.connect(node); node.connect(mute); mute.connect(ac.destination);
  const R = rows({ onRow }), line = {}; let over = false, next = 0, sound = voice, finish, box = [], talking = false; const busy = talkMeter(); const done = new Promise(ok => { finish = ok; }), silent = b64(new Int16Array(640).buffer);
  const speaking = () => out.currentTime < next + 0.25, tell = () => !over && onState(langs.some(l => !line[l]?.ready) ? 'join' : speaking() ? 'speak' : 'listen');
  const play = raw => { const n = raw.length >> 1, buf = out.createBuffer(1, n, 24000), ch = buf.getChannelData(0); for (let i = 0; i < n; i++) { const v = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8); ch[i] = (v > 32767 ? v - 65536 : v) / 32768; } const src = out.createBufferSource(); src.buffer = buf; src.connect(out.destination); if (out.currentTime >= next) next = out.currentTime + 0.08; src.start(next); next += buf.duration; };
  async function join(to, tries = 0) {
    if (over) return; try {
      const t = await ticket(to), me = new WebSocket(URL_ + t.token); if (over) return me.close(); me.binaryType = 'arraybuffer'; const l = line[to] = { ws: me, ready: false }; tell();
      me.onopen = () => me.send(JSON.stringify({ setup: t.setup }));
      me.onmessage = e => { const m = JSON.parse(typeof e.data === 'string' ? e.data : dec.decode(e.data)); if (over || line[to] !== l) return; if (m.setupComplete) { l.ready = true; tries = 0; tell(); } const c = m.serverContent; if (c) { R.take(to, c); if (sound !== 'none') for (const p of c.modelTurn?.parts || []) if (p.inlineData?.data) { const raw = atob(p.inlineData.data); if (loud(raw)) sound === 'wait' && (talking || box.length) ? box.push(raw) : play(raw); } tell(); } if (m.goAway) join(to); };
      me.onclose = () => { if (over || line[to] !== l) return; l.ready = false; tell(); tries < 4 ? setTimeout(() => join(to, tries + 1), 800 * (tries + 1)) : stop(new Error('通訳の接続が切れました')); };
    } catch (e) { tries < 3 && e.status !== 401 ? setTimeout(() => join(to, tries + 1), 1200 * (tries + 1)) : stop(e); }
  }
  node.port.onmessage = ({ data: { d, v } }) => {
    // 話している途中で声を出すと、聞き取りを休む分だけ話が抜ける。話し終わるまでためておき、出している間だけ聞き取りを休む(自分の声を、もう一度訳してしまうため)
    const quiet = sound === 'wait' && speaking(); if (!quiet) talking = busy(v); if (box.length && !talking) { for (const r of box) play(r); box = []; } onLevel(quiet ? 0.3 : Math.min(1, v * 9));
    const data = quiet ? silent : b64(d); for (const l of langs) if (line[l]?.ready && line[l].ws.readyState === 1) line[l].ws.send(JSON.stringify({ realtimeInput: { audio: { data, mimeType: 'audio/pcm;rate=16000' } } }));
  };
  function stop(error) { if (over) return; over = true; for (const l of langs) try { line[l]?.ws.close(1000); } catch { /* 切れている */ } node.port.onmessage = null; mic.disconnect(); node.disconnect(); mute.disconnect(); finish(error); }
  await Promise.all(langs.map(l => join(l))); return { done, stop: () => stop(), voice: how => { sound = how; if (how === 'none') box = []; } };
}
