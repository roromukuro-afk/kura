export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
export const today = () => new Date().toISOString().slice(0, 10);

export async function getKeys(env) {
  const row = await env.DB.prepare("SELECT value FROM kv WHERE key='keys'").first();
  return row ? JSON.parse(row.value) : {};
}
export const countUse = (env, key) => env.DB
  .prepare('INSERT INTO usage VALUES (?,?,1) ON CONFLICT(day,key) DO UPDATE SET count=count+1').bind(today(), key).run();

function privateIp(ip) {
  const v4 = ip.replace(/^::ffff:/i, '').match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [+v4[1], +v4[2]];
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) ||
      (a === 192 && (b === 168 || b === 0)) || (a === 100 && b >= 64 && b < 128) || (a === 198 && (b === 18 || b === 19));
  }
  return !/^[23][0-9a-f]{3}:/i.test(ip); // IPv6 はグローバルユニキャストだけ許可
}

/** ルーターやPC内サービスへ届くURLを拒否する。PC内で動くときは名前解決の結果も調べる。 */
export async function checkPublic(raw, local) {
  let u;
  try { u = new URL(raw); } catch { throw new HttpError(400, 'URLの形式が正しくありません'); }
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const isIp = /^[\d.]+$/.test(host) || host.includes(':');
  if (!/^https?:$/.test(u.protocol) || u.username || (u.port && !['80', '443'].includes(u.port)) ||
      (!isIp && !host.includes('.')) || /\.(local|localhost|internal|lan|home|arpa)$/i.test(host) || (isIp && privateIp(host)))
    throw new HttpError(400, '公開されているWebページだけ開けます');
  if (local && !isIp) {
    const sets = await Promise.all(['A', 'AAAA'].map(async t => {
      const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${t}`, { headers: { accept: 'application/dns-json' } });
      return ((await r.json()).Answer || []).filter(a => a.type === 1 || a.type === 28).map(a => a.data);
    }));
    const ips = sets.flat();
    if (!ips.length) throw new HttpError(400, 'ページの場所が見つかりません');
    if (ips.some(privateIp)) throw new HttpError(400, '内部ネットワークのアドレスは開けません');
  }
  return u;
}
