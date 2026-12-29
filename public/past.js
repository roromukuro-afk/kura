// ChatGPTやClaudeの書き出しファイルから、過去の会話を取り出す。端末の中だけで行い、言葉は変えない。
// ファイルは数百MBになることがあるので、丸ごと読み込まず、会話1つずつに切り分けながら読む
const NOTHING = '(画像や資料だけを送った)';

/** zipの中身の一覧。末尾の目次だけを読む。 */
async function entries(file) {
  const from = Math.max(0, file.size - 65557), tail = await file.slice(from).arrayBuffer(), v = new DataView(tail); let e = tail.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error(`${file.name} はzipとして開けません。ダウンロードが途中で切れていないか確かめてください`);
  const n = v.getUint16(e + 10, true), size = v.getUint32(e + 12, true), at = v.getUint32(e + 16, true);
  if (at === 0xffffffff || n === 0xffff) throw new Error(`${file.name} は大きすぎて開けません。中の conversations と付くファイルだけを取り出して選んでください`);
  const buf = await file.slice(at, at + size).arrayBuffer(), d = new DataView(buf), dec = new TextDecoder(), out = [];
  for (let p = 0, i = 0; i < n; i++) {
    const nl = d.getUint16(p + 28, true);
    out.push({ name: dec.decode(new Uint8Array(buf, p + 46, nl)), method: d.getUint16(p + 10, true), size: d.getUint32(p + 20, true), at: d.getUint32(p + 42, true) });
    p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
  }
  return out;
}
async function open(file, e) {
  const h = new DataView(await file.slice(e.at, e.at + 30).arrayBuffer()), start = e.at + 30 + h.getUint16(26, true) + h.getUint16(28, true), raw = file.slice(start, start + e.size).stream();
  return e.method ? raw.pipeThrough(new DecompressionStream('deflate-raw')) : raw;
}

/** JSONの一番外の配列(または、外の入れ物の直下の配列)に並ぶ { } を、1つずつ取り出す。 */
export async function* objects(stream) {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader(), stack = [], mark = /["\\{}[\]]/g; let quoted = false, skip = false, kept = '', taking = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) return;
    let from = 0, i = 0; if (skip) { i = 1; skip = false; }
    for (;;) {
      mark.lastIndex = i; const m = mark.exec(value); if (!m) break;
      const c = m[0]; i = m.index + 1;
      if (c === '\\') { if (quoted) { if (i >= value.length) skip = true; i++; } continue; }
      if (c === '"') { quoted = !quoted; continue; }
      if (quoted) continue;
      if (c === '{' || c === '[') { if (c === '{' && !taking && stack.at(-1) === '[' && stack.length <= 2) { taking = stack.length + 1; from = m.index; } stack.push(c); continue; }
      if (taking && stack.length === taking) { yield kept + value.slice(from, i); kept = ''; taking = 0; }
      stack.pop();
    }
    if (taking) kept += value.slice(from);
  }
}

// ChatGPTの答えに混ざる、出典や人名の印。人名などは名前だけを残す
const plain = s => s.replace(/\ue200entity\ue202([\s\S]*?)\ue201/g, (_, j) => { try { return JSON.parse(j)[1] || ''; } catch { return ''; } }).replace(/\ue200[\s\S]*?\ue201/g, '').replace(/[\ue200-\ue2ff]/g, '');
/** 書き直した発言があると会話は枝分かれする。最後に続いた枝だけを、親へたどって順に並べる。 */
const climb = (last, parent) => { const out = [], seen = new Set(); for (let x = last; x && !seen.has(x); x = parent(x)) { seen.add(x); out.unshift(x); } return out; };

function chatgpt(c) {
  const m = c.mapping, nodes = Object.values(m), last = m[c.current_node] || nodes.filter(n => !n.children?.length && n.message).sort((a, b) => (a.message.create_time || 0) - (b.message.create_time || 0)).at(-1), rows = [];
  for (const { message: x } of climb(last, n => m[n.parent])) {
    const role = x?.author?.role, type = x?.content?.content_type;
    if (!['user', 'assistant'].includes(role) || !['text', 'multimodal_text'].includes(type) || x.metadata?.is_visually_hidden_from_conversation || (x.recipient && x.recipient !== 'all') || ['analysis', 'commentary'].includes(x.channel)) continue;
    const parts = x.content.parts || [], text = parts.map(p => (typeof p === 'string' ? p : p?.content_type === 'audio_transcription' ? p.text || '' : '')).filter(s => s.trim()).join('\n');
    if (role === 'user') rows.push([0, text || NOTHING]); else if (text) rows.push([1, plain(text)]);
  }
  return { id: 'chatgpt-' + (c.conversation_id || c.id), app: 'ChatGPT', title: c.title, at: Math.round((c.update_time || c.create_time || 0) * 1000), rows };
}
function claude(c) {
  const all = c.chat_messages, by = new Map(all.map(x => [x.uuid, x])), linked = all.some(x => x.parent_message_uuid && by.has(x.parent_message_uuid)), rows = [];
  for (const x of linked ? climb(all.reduce((a, b) => (String(b.created_at) >= String(a.created_at) ? b : a)), n => by.get(n.parent_message_uuid)) : all) {
    const text = ((x.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n\n') || x.text || '').trim();
    if (x.sender === 'human') rows.push([0, text || NOTHING]); else if (text) rows.push([1, text]);
  }
  return { id: 'claude-' + c.uuid, app: 'Claude', title: c.name, at: Date.parse(c.updated_at || c.created_at) || 0, rows };
}

/** 1つの会話を、[だれ, 言葉] の並びに直す。だれは 0 が本人、1 がAI。続けて書かれた分は1つにつなぐ。 */
export function talk(c) {
  const t = c?.mapping ? chatgpt(c) : c?.chat_messages?.length ? claude(c) : null; if (!t || !/-./.test(t.id) || t.id.endsWith('-undefined')) return null;
  const rows = []; for (const [w, s] of t.rows) if (rows.at(-1)?.[0] === w) rows.at(-1)[1] += '\n\n' + s; else rows.push([w, s]);
  return { ...t, title: String(t.title || '').trim() || '(題名なし)', rows, turns: rows.filter(([w, s], i) => !w && i && s !== NOTHING).length };
}
/** 保存できる大きさに分ける。次の分は、直前のAIの答えから始める。どの答えへの返しかが分からなくならないように。 */
export function pieces(t, max = 400000) {
  const out = []; let now = [], size = 0;
  for (const r of t.rows) {
    if (size + r[1].length > max && !r[0] && now.length > 1) { out.push(now); now = [now.at(-1)]; size = now[0][1].length; }
    now.push(r); size += r[1].length;
  }
  out.push(now);
  return out.map((rows, i) => ({ id: t.id + (i ? `-${i + 1}` : ''), app: t.app, title: t.title + (out.length > 1 ? `(${i + 1}/${out.length})` : ''), at: t.at, turns: rows.filter(([w, s], k) => !w && k && s !== NOTHING).length, body: rows })).filter(p => p.turns);
}

async function* talks(source) {
  const read = raw => { try { return talk(JSON.parse(raw)); } catch { return null; } }; let known = 0, size = 0;
  for await (const raw of objects(await source())) { size += raw.length; const t = read(raw); if (t) { known++; yield t; } }
  if (!known && size && size < 5e7) { const t = read(await new Response(await source()).text()); if (t) yield t; } // 1つの会話だけが入ったファイル
}

/** 選ばれたファイルから、本人がAIの答えに返している会話を、全部取り出す。found(件数) で進み具合を知らせる。 */
export async function* past(files, found = () => {}) {
  const seen = new Set(), count = { all: 0, kept: 0 };
  for (const f of files) {
    let streams;
    if (/\.zip$/i.test(f.name)) { const list = (await entries(f)).filter(e => /\.json$/i.test(e.name)), named = list.filter(e => /conversation/i.test(e.name.split('/').at(-1))); streams = (named.length ? named : list).map(e => () => open(f, e)); } else streams = [async () => f.stream()];
    for (const s of streams) {
      let known = 0;
      for await (const t of talks(s)) { known++; if (seen.has(t.id)) continue; seen.add(t.id); count.all++; if (t.turns) { count.kept++; for (const p of pieces(t)) yield p; } found(count); }
      if (!known) found(count);
    }
  }
}
