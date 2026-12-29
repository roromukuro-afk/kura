import { DurableObject } from 'cloudflare:workers';
import { apply, blank } from '../public/live.js';
/** 開いている全部の端末をつなぐ中継役。書いている途中の文字も、行が増えたことも、全端末へ同時に伝える。 */
export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.live = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // 何も起きていない間は眠っていられる
  }
  fetch(req) {
    if (req.headers.get('upgrade') !== 'websocket') return new Response('websocket only', { status: 426 });
    const { 0: client, 1: server } = new WebSocketPair();
    const ua = req.headers.get('user-agent') || '', kind = /iPad|Tablet/i.test(ua) ? 'タブレット' : /iPhone|Android|Mobile/i.test(ua) ? 'スマホ' : 'パソコン';
    this.ctx.acceptWebSocket(server); this.seen(server, kind); this.send(this.who());
    return new Response(null, { status: 101, webSocket: client });
  }
  send(data) { const s = JSON.stringify(data); for (const ws of this.ctx.getWebSockets()) try { ws.send(s); } catch { /* 切れた端末 */ } }
  /** その端末がいま開いていることを覚える。閉じたあとも「何分前まで」と出せるように、種類ごとの時刻を残す。 */
  seen(ws, kind = ws.deserializeAttachment()?.kind) {
    if (!kind) return; const at = Date.now(), kv = this.ctx.storage.kv;
    ws.serializeAttachment({ kind, at }); kv.put('seen', { ...kv.get('seen'), [kind]: at });
  }
  /** いま開いている端末の種類と数、種類ごとに最後に開いていたのが何秒前か、公開中の版。合図が70秒以上ない端末は数えない。 */
  who(gone) {
    const who = {};
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment(); if (ws === gone || ws.readyState > 1 || !a) continue;
      if (Date.now() - Math.max(a.at, Number(this.ctx.getWebSocketAutoResponseTimestamp(ws)) || 0) < 70000) who[a.kind] = (who[a.kind] || 0) + 1;
    }
    const ago = Object.fromEntries(Object.entries(this.ctx.storage.kv.get('seen') || {}).map(([k, at]) => [k, Math.round((Date.now() - at) / 1000)]));
    return { who, ago, v: this.env.VERSION?.id };
  }
  push(conv, ops) {
    const s = this.live.get(conv) || blank(); s.seq++; apply(s, ops); this.live.set(conv, s);
    this.send({ conv, seq: s.seq, ops });
    if (ops.some(o => o[0] === 'run' && o[1] !== 'running')) this.live.delete(conv);
  }
  list() { this.send({ list: true }); }
  webSocketMessage(ws, m) {
    let d; try { d = JSON.parse(m); } catch { return; }
    if (d.who) { this.seen(ws); ws.send(JSON.stringify(this.who())); }
    if (typeof d.snap === 'string') ws.send(JSON.stringify({ conv: d.snap, snap: this.live.get(d.snap) || null }));
  }
  webSocketClose(ws) { try { ws.close(); } catch { /* すでに閉じている */ } this.seen(ws); this.send(this.who(ws)); }
  webSocketError(ws) { this.send(this.who(ws)); }
}
