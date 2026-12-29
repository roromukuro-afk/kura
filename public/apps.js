// Kuraが作ったアプリ(1枚のHTML)を、Kuraの中で動かす。アプリは /frame の中に閉じ込め、頼まれたことだけをここで代わりに行う
import { generate } from './agent.js';
import { get, post } from './api.js';
import { dress } from './looks.js';

export const isApp = name => /\.html?$/i.test(name);
const ASKS = 30, MINUTE = 6; // 1回開いている間にAIへ聞ける回数と、1分あたりの回数。止まらないアプリが枠を使い切らないため
/** アプリを動かす枠を作る。onError には、アプリの中で起きた誤りを渡す。 */
export async function appFrame(name, html, { onError = () => {} } = {}) {
  const saved = await get('appdata/' + encodeURIComponent(name)).catch(() => null), frame = Object.assign(document.createElement('iframe'), { className: 'app', title: name, src: '/frame' }); let asked = 0, recent = [], opened = false;
  frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-downloads');
  const say = m => frame.contentWindow?.postMessage(m, '*');
  const work = { // アプリの頼みごと。本人の会話、記憶、文章は、ここからは渡らない
    async ask({ q }) {
      recent = recent.filter(t => Date.now() - t < 60000); if (++asked > ASKS || recent.push(Date.now()) > MINUTE) throw new Error('AIに聞ける回数を超えました。少し待つか、開き直してください');
      const { text } = await generate({ light: true, think: 'low', messages: [{ role: 'system', content: 'あなたは、小さなアプリの中から呼ばれるAIです。頼まれた形のまま、日本語で簡潔に答えます。前置きは書きません。' }, { role: 'user', content: q.slice(0, 12000) }] }); return text.trim();
    },
    async tool({ name: n, args }) { const r = await post('crafts/' + encodeURIComponent(n), { args }); if (r.error) throw new Error(r.error); return r.text; },
  };
  const hear = async e => {
    if (e.source !== frame.contentWindow) return; if (!frame.isConnected) return removeEventListener('message', hear); const m = e.data || {};
    if (m.kind === 'ready' && !opened) { opened = true; say({ kind: 'open', html: dress(html), data: saved?.data ? JSON.parse(saved.data) : {} }); }
    if (m.kind === 'save') { const data = JSON.stringify(m.data || {}); if (data.length > 200000) return onError('覚えておける量(20万字)を超えました'); await post('appdata/' + encodeURIComponent(name), { data }).catch(x => onError('覚えられませんでした: ' + x.message)); }
    if (m.kind === 'error') onError(m.text);
    if (m.kind === 'call' && Object.hasOwn(work, m.what)) work[m.what](m).then(text => say({ kind: 'answer', id: m.id, text }), x => say({ kind: 'answer', id: m.id, error: x.message }));
  };
  addEventListener('message', hear); return frame;
}
