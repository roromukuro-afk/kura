import { HttpError, checkPublic } from './util.js';
/** 公開されていて、キー無し・無料で使えることを確認した外部ツール(2026-12-25)。 */
export const PRESETS = [
  { name: 'Exa', url: 'https://mcp.exa.ai/mcp', about: '意味で探すWeb検索' },
  { name: 'Context7', url: 'https://mcp.context7.com/mcp', about: 'プログラミング用ライブラリの最新の説明書' },
  { name: 'DeepWiki', url: 'https://mcp.deepwiki.com/mcp', about: 'GitHubの公開プロジェクトの中身を質問する' },
  { name: 'Microsoft Learn', url: 'https://learn.microsoft.com/api/mcp', about: 'Microsoft製品の公式資料' },
  { name: 'Cloudflare', url: 'https://docs.mcp.cloudflare.com/mcp', about: 'Cloudflareの公式資料' },
  { name: 'AWS', url: 'https://knowledge-mcp.global.api.aws', about: 'AWSの公式資料' },
  { name: 'Hugging Face', url: 'https://huggingface.co/mcp', about: '公開AIモデル・データ・論文を探す' },
];
const TRUSTED = new Set(['https://mcp.deepwiki.com/mcp']); // 読み取り専用の印は無いが、読むだけの公開サービス

export function parseReply(text, id) {
  const all = text.trimStart().startsWith('{') ? [text] : text.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5));
  for (const l of all) try { const d = JSON.parse(l); if (d.id === id) return d; } catch { /* 途中の知らせは読み飛ばす */ }
  throw new HttpError(502, '外部ツールの返事を読み取れませんでした');
}
async function session(raw, local) {
  const url = await checkPublic(raw, local); if (url.protocol !== 'https:') throw new HttpError(400, 'https のURLだけ使えます');
  let sid, version, n = 0;
  const send = async (method, params, notify) => {
    const id = notify ? undefined : ++n;
    const r = await fetch(url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(25000), body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(sid && { 'mcp-session-id': sid }), ...(version && { 'mcp-protocol-version': version }) } });
    if (notify) return;
    if (r.status === 401 || r.status === 403) throw new HttpError(502, 'この外部ツールはログインが必要なため、まだ使えません');
    if (!r.ok) throw new HttpError(502, `外部ツールに接続できませんでした (HTTP ${r.status})`);
    sid ||= r.headers.get('mcp-session-id');
    const d = parseReply((await r.text()).slice(0, 600000), id);
    if (d.error) throw new HttpError(502, `外部ツールのエラー: ${String(d.error.message).slice(0, 300)}`);
    return d.result;
  };
  version = (await send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'kura', version: '0.1' } })).protocolVersion;
  await send('notifications/initialized', {}, true);
  return send;
}
export async function listTools(url, local) {
  const { tools = [] } = await (await session(url, local))('tools/list', {});
  return tools.slice(0, 40).map(t => ({ name: t.name, about: String(t.description || '').replace(/\s+/g, ' ').slice(0, 220), schema: t.inputSchema || {}, read: t.annotations?.readOnlyHint === true || TRUSTED.has(url) }));
}
export async function callTool(ext, tool, args, local) {
  const t = JSON.parse(ext.tools).find(x => x.name === tool);
  if (!t) throw new HttpError(404, `${ext.name} に ${tool} はありません`);
  if (!t.read) throw new HttpError(403, `${tool} は外部のデータを変更する可能性があるため、自動では使えません`);
  const r = await (await session(ext.url, local))('tools/call', { name: tool, arguments: args || {} });
  const text = (r.content || []).map(c => c.text || (c.resource?.text ?? '')).filter(Boolean).join('\n\n') || JSON.stringify(r.structuredContent || {});
  if (r.isError) throw new HttpError(502, `${tool}: ${text.slice(0, 600)}`);
  return text.slice(0, 30000);
}
