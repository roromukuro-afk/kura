import { HttpError } from './util.js';
const JST = 9 * 3600e3, DAY = 864e5;
export const KINDS = ['once', 'daily', 'weekdays', 'weekly'];

/** 次に動く時刻(日本時間で指定)。もう来ない予約は null。 */
export function nextAt(s, now = Date.now()) {
  const t = (s.hour * 60 + s.minute) * 60e3;
  if (s.kind === 'once') { const at = Date.parse(s.date + 'T00:00:00Z') + t - JST; return at > now ? at : null; }
  const day0 = Math.floor((now + JST) / DAY) * DAY;
  for (let i = 0; i < 8; i++) {
    const day = day0 + i * DAY, at = day + t - JST, dow = new Date(day).getUTCDay();
    if (at > now && (s.kind === 'daily' || (s.kind === 'weekdays' && dow > 0 && dow < 6) || (s.kind === 'weekly' && dow === s.dow))) return at;
  }
  return null;
}
export function checkSchedule(b) {
  const int = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
  const plain = b.plain === true || b.only_notify === true, s = { plain: plain ? 1 : 0, title: String(b.title || '').trim().slice(0, 60), prompt: (String(b.prompt || '').trim() || (plain ? String(b.title || '').trim() : '')).slice(0, 4000), kind: b.kind, hour: Number(b.hour), minute: Number(b.minute || 0), dow: b.kind === 'weekly' ? Number(b.dow) : null, date: b.kind === 'once' ? String(b.date) : null };
  if (!s.title || !s.prompt || !KINDS.includes(s.kind) || !int(s.hour, 23) || !int(s.minute, 59) || (s.kind === 'weekly' && !int(s.dow, 6)) || (s.kind === 'once' && !/^\d{4}-\d\d-\d\d$/.test(s.date))) throw new HttpError(400, '予約の内容が足りないか、日時が正しくありません');
  s.next_at = nextAt(s);
  if (!s.next_at) throw new HttpError(400, 'その日時はもう過ぎています');
  return s;
}
