// 進行中の回答の状態。サーバーの中継役と画面が、同じ手順で同じ状態を作る
export const blank = () => ({ seq: 0, running: false, text: '', think: '', phase: '', tool: null, model: '', panel: [], shot: null });
export function apply(s, ops) {
  for (const [k, a, b] of ops) {
    if (k === 'text') { s.text += a; s.phase = ''; s.tool = s.shot = null; }
    else if (k === 'think') s.think += a;
    else if (k === 'model') s.model = a;
    else if (k === 'phase') { s.phase = a; s.tool = null; }
    else if (k === 'tool') { s.tool = [a, b]; if (a !== 'browse') s.shot = null; }
    else if (k === 'shot') s.shot = a; // ブラウザで今見ている画面
    else if (k === 'clear') s.text = '';
    else if (k === 'panel') s.panel[a] = { model: b, think: '', text: '' };
    else if (k === 'pthink' && s.panel[a]) s.panel[a].think += b;
    else if (k === 'ptext' && s.panel[a]) s.panel[a].text += b;
    else if (k === 'row') Object.assign(s, { text: '', think: '', phase: '', tool: null, panel: [] });
    else if (k === 'run') { s.running = a === 'running'; if (!s.running) s.shot = null; }
  }
  return s;
}
const STREAM = { text: 1, think: 1, ptext: 2, pthink: 2 };
/** 細切れの文字をまとめる。区切り(行の保存など)をまたいでは混ぜない。 */
export function merge(list, op) {
  const kind = STREAM[op[0]];
  if (kind) for (let i = list.length - 1; i >= 0 && STREAM[list[i][0]]; i--) {
    if (list[i][0] === op[0] && (kind === 1 || list[i][1] === op[1])) { list[i][kind] += op[kind]; return list; }
  }
  list.push([...op]); return list;
}
/** 同期の様子を、画面に出す1行にする。ago には、これまでに開いたことのある端末の種類が入る。閉じている端末があっても、会話はサーバーで進むので問題はない。 */
export const whoText = (who = {}, ago = {}) => {
  const open = Object.keys(who), away = Object.keys(ago).filter(k => !who[k]);
  if (away.length) return `同期しています。${away.join('と')}は閉じていても、開けば続きが出ます`;
  return open.length > 1 ? '同期中: ' + open.join('、') : `${open[0] === 'パソコン' ? 'スマホ' : 'パソコン'}で開くと、同じ続きが出ます`;
};
