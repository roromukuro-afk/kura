const store = globalThis.localStorage;
export const auth = { get: () => store?.getItem('kura-token') || '', set: v => store?.setItem('kura-token', v) };
export const uid = () => crypto.randomUUID();

let transport = null;
/** サーバーの中で動くときは、通信せずに直接処理を呼ぶ。 */
export const setTransport = f => { transport = f; };

export async function raw(path, { method = 'GET', body, blob, signal } = {}) {
  let r;
  try {
    r = transport ? await transport(path, { method, body, signal }) : await fetch('/api/' + path, { method, signal, headers: { ...(body && { 'content-type': 'application/json' }), ...(auth.get() && { authorization: 'Bearer ' + encodeURIComponent(auth.get()) }) }, body: blob || (body && JSON.stringify(body)) });
  } catch (e) { if (e.name === 'AbortError') throw e; throw new Error('Kuraのサーバーにつながりません。通信か、サーバーの起動を確認してください'); }
  if (!r.ok) {
    const e = new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
    e.status = r.status; throw e;
  }
  return r;
}
export const get = path => raw(path).then(r => r.json());
export const post = (path, body = {}, signal) => raw(path, { method: 'POST', body, signal }).then(r => r.json());
export const patch = (path, body) => raw(path, { method: 'PATCH', body }).then(r => r.json());
export const del = path => raw(path, { method: 'DELETE' }).then(r => r.json());

/** SSEを1つのメッセージに組み立てる。ツール呼び出しの独自項目も落とさない。 */
export async function readStream(body, onText = () => {}, onThink = () => {}, signal) {
  const dec = new TextDecoder(), calls = [], slot = {}; let buf = '', text = '', finish = null;
  // Geminiの考えた内容は、印つき、または <thought> で囲まれて本文と同じ欄に届く
  let inside = false, marked1 = false, hold = '';
  const split = (s, marked) => {
    if (marked) { marked1 = true; return onThink(s.replace(/<\/?thought>/g, '')); }
    if (marked1) { marked1 = inside = false; s = s.replace(/^\s*<\/thought>\s*/, ''); } // 閉じる印だけは、本文の先頭に付いて届く
    s = hold + s; hold = '';
    for (;;) {
      const tag = inside ? '</thought>' : '<thought>', i = s.indexOf(tag);
      if (i >= 0) { put(s.slice(0, i)); inside = !inside; s = s.slice(i + tag.length); continue; }
      const tail = [...Array(tag.length - 1).keys()].map(n => n + 1).reverse().find(n => s.endsWith(tag.slice(0, n))) || 0; // 印が途中で切れて届いたら、次を待つ
      put(s.slice(0, s.length - tail)); hold = s.slice(s.length - tail); return;
    }
  };
  const put = s => { if (!s) return; if (inside) onThink(s); else { text += s; onText(s); } };
  const handle = line => {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let ev; try { ev = JSON.parse(data); } catch { return; }
    if (ev.error) throw new Error(ev.error.message || 'AI側でエラーが起きました');
    for (const c of ev.choices || []) {
      const d = c.delta || {};
      if (d.reasoning || d.reasoning_content) onThink(d.reasoning || d.reasoning_content);
      if (d.content) split(d.content, d.extra_content?.google?.thought === true);
      (d.tool_calls || []).forEach((t, n) => {
        const { index = n, function: f, ...rest } = t;
        let cur = slot[index];
        // Geminiは同時に呼ぶ道具へ同じ番号を付けることがあるので、IDが変われば別の呼び出しとして扱う
        if (!cur || (t.id && cur.id && t.id !== cur.id)) calls.push(cur = slot[index] = { id: '', type: 'function', function: { name: '', arguments: '' } });
        for (const [k, v] of Object.entries(rest)) if (v) cur[k] = v;
        cur.function.name += f?.name || ''; cur.function.arguments += f?.arguments || '';
      });
      finish = c.finish_reason || finish;
    }
  };
  const reader = body.getReader(); let error = null;
  // 停止や時間切れの合図は、書いている途中でもすぐ効かせる
  const stopped = signal && new Promise((_, no) => { const f = () => no(signal.reason || Object.assign(new Error('停止しました'), { name: 'AbortError' })); signal.aborted ? f() : signal.addEventListener('abort', f, { once: true }); });
  stopped?.catch(() => {});
  try {
    for (;;) {
      const { done, value } = await (stopped ? Promise.race([reader.read(), stopped]) : reader.read());
      buf += done ? dec.decode() + '\n' : dec.decode(value, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop();
      lines.forEach(l => handle(l.trim()));
      if (done) break;
    }
  } catch (e) { if (signal?.aborted || e.name === 'AbortError') { reader.cancel().catch(() => {}); throw e; } error = e; }
  if (hold) { const h = hold; hold = ''; put(h); }
  const tool_calls = calls.map(c => ({ ...c, id: c.id || 'call_' + uid().slice(0, 8) }));
  if (error && !text && !tool_calls.length) throw error;
  return { text, tool_calls, finish: error ? 'cut' : finish || 'cut' };
}
