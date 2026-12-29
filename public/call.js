// 電話のように話す。声は端末とGoogleの間を直接行き来し、鍵の代わりに30分で切れる券でつなぐ
const URL_ = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=';
const JA = '[\\u3040-\\u30ff\\u3400-\\u9fff々、。！？!?「」]';
/** 声を文字にしたものの、日本語の間に入る空白と、余分な改行を取る。 */
export const tidy = s => s.replace(/\s*\n+\s*/g, '').replace(new RegExp(`(?<=${JA}) +(?=${JA}|\\d)|(?<=\\d) +(?=${JA})`, 'g'), '').trim();
/** 割り込まれたとき、声に出し終えた所までの文字だけを残す。言っていない言葉を、言ったことにしないため。 */
export function heardPart(text, played, total) { if (!(total > 0) || played >= total - 0.15) return text; const n = Math.round(text.length * Math.max(0, played) / total); return n < 2 ? '' : text.slice(0, n).replace(/[、。\s]+$/, '') + '…'; }

/** 届いた知らせから、1往復ずつの言葉を組み立てる。通信や音とは切り離してあるので、単体で確かめられる。 */
export function turns({ emit, played = () => [0, 0] }) {
  let me = '', ai = '', held = '', asked = false;
  const flush = (cut, last) => {
    let said = tidy(ai); if (cut) { const [p, t] = played(); said = heardPart(said, p, t); }
    if (asked && !cut) { held = [held, said].filter(Boolean).join(''); ai = ''; asked = false; return; } // 「調べるね」のような前置きは、調べた答えと1つにまとめる
    const user = tidy(me), kura = [held, said].filter(Boolean).join(''); if (!last && !kura) { ai = ''; asked = false; return; } // まだ何も言い返していないうちに話が続いたら、同じ発言の続きとして1つにする
    me = ai = held = ''; asked = false; if (user || kura) emit({ user, kura, cut: !!cut && !!kura });
  };
  return {
    now: () => ({ user: tidy(me), kura: tidy(held + ai) }),
    take(m) {
      if (m.toolCall) asked = true;
      const c = m.serverContent; if (!c) return; if (c.inputTranscription?.text) me += c.inputTranscription.text;
      if (c.outputTranscription?.text) ai += c.outputTranscription.text;
      if (c.interrupted) flush(true); else if (c.turnComplete) flush(false);
    },
    end() { flush(true, true); },
  };
}

const dec = new TextDecoder();
const b64 = buf => { let s = ''; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); };
/** 通話を始める。ticket は券をもらう処理、tool は調べる処理、save は1往復ごとの記録。 */
export async function call({ stream, ac, out, ticket, tool, save, onState, onLevel, onText }) {
  await ac.audioWorklet.addModule('/pcm.js');
  const mic = ac.createMediaStreamSource(stream), node = new AudioWorkletNode(ac, 'pcm', { numberOfOutputs: 1 }), mute = ac.createGain(); mute.gain.value = 0; mic.connect(node); node.connect(mute); mute.connect(ac.destination); // つながないと動かない端末があるので、音量0で出口につなぐ
  let ws, ready = false, over = false, resting = false, muted = false, handle, wait = [], playing = [], next = 0, spoken = 0, quiet = Date.now(), fails = 0, model;
  const speaking = () => out.currentTime < next, tell = () => !over && onState(resting ? 'rest' : !ready ? 'join' : muted ? 'mute' : speaking() || T.now().kura ? 'speak' : 'listen'); // 声が一瞬途切れても、言い終えるまでは「話しています」のまま
  const played = () => { const left = Math.max(0, next - out.currentTime); return [spoken - left, spoken]; };
  const T = turns({ emit: x => { quiet = Date.now(); spoken = 0; save({ ...x, model }); }, played });
  const hushNow = () => { for (const s of playing) try { s.stop(); } catch { /* もう終わっている */ } playing = []; next = 0; };
  const send = o => { if (ws?.readyState === 1) ws.send(JSON.stringify(o)); };
  const play = data => {
    const raw = atob(data), n = raw.length >> 1; if (n < 3) return; const buf = out.createBuffer(1, n, 24000), ch = buf.getChannelData(0);
    for (let i = 0; i < n; i++) { const v = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8); ch[i] = (v > 32767 ? v - 65536 : v) / 32768; }
    const src = out.createBufferSource(); src.buffer = buf; src.connect(out.destination); if (!speaking()) next = out.currentTime + 0.12; src.start(next); next += buf.duration; spoken += buf.duration;
    playing.push(src); src.onended = () => { playing = playing.filter(x => x !== src); tell(); }; tell();
  };
  async function join() {
    ready = false; tell(); const t = await ticket(handle); if (over || resting) return; model = t.model;
    await new Promise((ok, no) => {
      const me = ws = new WebSocket(URL_ + t.token), late = setTimeout(() => { me.close(); no(new Error('声の会話につながりませんでした')); }, 12000);
      me.onerror = () => { clearTimeout(late); no(new Error('声の会話につながりませんでした')); };
      me.onopen = () => me.send(JSON.stringify({ setup: t.setup }));
      me.binaryType = 'arraybuffer'; // 届いた順に、その場で読む。後回しに読むと、声の順番が入れ替わりうる
      me.onmessage = e => {
        const m = JSON.parse(typeof e.data === 'string' ? e.data : dec.decode(e.data)); if (ws !== me) return; if (m.serverContent?.inputTranscription?.text) quiet = Date.now();
        if (m.setupComplete) { clearTimeout(late); ready = true; fails = 0; quiet = Date.now(); for (const d of wait) voice(d); wait = []; tell(); return ok(); }
        if (m.sessionResumptionUpdate?.resumable && m.sessionResumptionUpdate.newHandle) handle = m.sessionResumptionUpdate.newHandle;
        if (m.serverContent?.interrupted) { T.take(m); hushNow(); tell(); return; }
        for (const p of m.serverContent?.modelTurn?.parts || []) if (p.inlineData?.data) play(p.inlineData.data);
        T.take(m); onText(T.now()); if (m.serverContent?.turnComplete) tell();
        if (m.toolCall) for (const f of m.toolCall.functionCalls || []) tool(f.name, f.args || {}).catch(x => '調べられませんでした: ' + x.message).then(r => me.readyState === 1 && me.send(JSON.stringify({ toolResponse: { functionResponses: [{ id: f.id, name: f.name, response: { result: String(r).slice(0, 6000) } }] } })));
        if (m.goAway) again(); // もうすぐ切れるという知らせ。続きの札を持って、つなぎ直す
      };
      me.onclose = () => { clearTimeout(late); no(new Error('声の会話が切れました')); if (ws === me && ready) again(); };
    });
  }
  let joining = null;
  const again = () => {
    if (over || resting || joining) return; ready = false; const old = ws; ws = null; try { old?.close(1000); } catch { /* 切れている */ }
    joining = (async () => { while (!over && !resting) try { await join(); break; } catch (e) { handle = undefined; if (++fails > 3) { stop(e); break; } await new Promise(r => setTimeout(r, 700 * fails)); } // 続きの札が期限切れなら、札なしで入り直す。話した中身は、記録から渡される
      })().finally(() => { joining = null; });
  };
  const voice = d => send({ realtimeInput: { audio: { data: b64(d), mimeType: 'audio/pcm;rate=16000' } } });
  node.port.onmessage = ({ data: { d, v } }) => {
    onLevel(speaking() ? 0.35 + 0.25 * Math.sin(out.currentTime * 7) : muted || resting ? 0 : Math.min(1, v * 9)); if (over || muted || resting) return;
    if (ready) voice(d); else { wait.push(d); if (wait.length > 100) wait.shift(); } // つなぎ直す間の声は、4秒まで取っておいて送る
  };
  const pause = () => { if (resting || over) return; T.end(); resting = true; ready = false; hushNow(); const old = ws; ws = null; old?.close(1000); tell(); };
  const clock = setInterval(() => { if (!resting && Date.now() - quiet > (muted ? 100e3 : 150e3) && !speaking()) pause(); }, 5000); // だれも話さないまま、つなぎっぱなしにしない
  let finish; const done = new Promise(ok => { finish = ok; });
  function stop(error) { if (over) return; T.end(); over = true; clearInterval(clock); hushNow(); const old = ws; ws = null; try { old?.close(1000); } catch { /* 切れている */ } node.port.onmessage = null; mic.disconnect(); node.disconnect(); mute.disconnect(); finish(error); }
  try { await join(); } catch (e) { stop(e); throw e; }
  // カメラの1こま。1秒に1枚まで受け取れる
  const see = data => { if (ready && !over && !resting) { send({ realtimeInput: { video: { data, mimeType: 'image/jpeg' } } }); quiet = Date.now(); } };
  // 途中で渡す参考。返事は起こさない(turnComplete: false)
  const hint = text => { if (ready && !over) send({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: false } }); };
  return { done, hint, see, stop: () => stop(), mute: on => { muted = on; quiet = Date.now(); if (on) send({ realtimeInput: { audioStreamEnd: true } }); tell(); }, resume: () => { if (!resting) return; resting = false; quiet = Date.now(); again(); } };
}

/** 録音中に、その場で文字を出す。1回つなぐと10分までなので、9分ごとに次をつないでから前を閉じる。onText には、決まった行と、まだ変わる途中の言葉を渡す。 */
export async function captions({ stream, ac, ticket, onText }) {
  await ac.audioWorklet.addModule('/pcm.js');
  const mic = ac.createMediaStreamSource(stream), node = new AudioWorkletNode(ac, 'pcm', { numberOfOutputs: 1 }), mute = ac.createGain(); mute.gain.value = 0; mic.connect(node); node.connect(mute); mute.connect(ac.destination);
  const start = Date.now(), lines = []; let cur = null, over = false, part = '', wait = [], fails = 0, opening = null;
  const put = (o, x) => { if (o?.ws.readyState === 1) o.ws.send(JSON.stringify(x)); }, sound = d => ({ realtimeInput: { audio: { data: b64(d), mimeType: 'audio/pcm;rate=16000' } } });
  const open = () => (opening ||= new Promise((ok, no) => ticket().then(t => {
    if (over) return ok(); const me = { ws: new WebSocket(URL_ + t.token), at: Date.now() }, late = setTimeout(() => { me.ws.close(); no(new Error('つながりませんでした')); }, 12000); me.ws.binaryType = 'arraybuffer';
    me.ws.onopen = () => me.ws.send(JSON.stringify({ setup: t.setup })); me.ws.onerror = () => { clearTimeout(late); no(new Error('つながりませんでした')); };
    me.ws.onclose = () => { clearTimeout(late); no(new Error('切れました')); if (cur === me) { cur = null; if (!over) again(); } };
    me.ws.onmessage = e => {
      const m = JSON.parse(typeof e.data === 'string' ? e.data : dec.decode(e.data)), c = m.serverContent;
      if (m.setupComplete) { clearTimeout(late); const old = cur; cur = me; fails = 0; for (const d of wait) put(me, sound(d)); wait = []; if (old) { put(old, { realtimeInput: { audioStreamEnd: true } }); setTimeout(() => old.ws.close(1000), 3000); } return ok(); }
      if (over || !c) return; if (c.interimInputTranscription?.text && cur === me) part = tidy(c.interimInputTranscription.text);
      const done = tidy(c.inputTranscription?.text || ''); if (done) { lines.push({ at: (Date.now() - start) / 1000, text: done }); if (cur === me) part = ''; } onText(lines, part);
    };
  }, no)).finally(() => { opening = null; }));
  const again = async () => { while (!over && !cur && fails < 6) try { await open(); } catch { fails++; await new Promise(r => setTimeout(r, 1500 * fails)); } };
  node.port.onmessage = ({ data: { d } }) => { if (over) return; if (cur) put(cur, sound(d)); else { wait.push(d); if (wait.length > 150) wait.shift(); } };
  const clock = setInterval(() => { if (cur && Date.now() - cur.at > 9 * 60e3) open().catch(() => {}); }, 5000);
  const stop = () => { over = true; clearInterval(clock); node.port.onmessage = null; cur?.ws.close(1000); mic.disconnect(); node.disconnect(); mute.disconnect(); };
  try { await open(); } catch (e) { stop(); throw e; }
  return { stop, between: (from, to) => lines.filter(l => l.at > from && l.at <= to + 4).map(l => l.text).join('\n') };
}
