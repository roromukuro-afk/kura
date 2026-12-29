// 本物のAIでの確認。会話には保存しない
const B = 'http://127.0.0.1:8799/api/';
const post = (p, b) => fetch(B + p, { method: 'POST', body: JSON.stringify(b), signal: AbortSignal.timeout(50000) });
const { keys } = await (await fetch(B + 'status')).json(); console.log(keys);
if (!keys.gemini) process.exit(1);
await Promise.all(['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash'].map(async model => {
  const t = Date.now();
  try {
    const r = await post('chat', { model, exclude: [], messages: [{ role: 'user', content: '「了解」とだけ返してください' }] });
    const s = await r.text();
    console.log(`指定 ${model} → 実際 ${r.headers.get('x-model')} HTTP ${r.status} ${Date.now() - t}ms`, r.ok ? s.slice(0, 260) : s.slice(0, 600));
  } catch (e) { console.log(model, String(e)); }
}));
for (const [query, kind] of [['英単語 覚え方', 'web'], ['英単語 覚え方', 'serp']]) {
  const d = await (await post('search', { query, kind })).json();
  console.log(`\n${kind}`, d.engines, d.failed, d.note || d.error || ''); d.results?.slice(0, 7).forEach(r => console.log(' ', r.title.slice(0, 60), JSON.stringify(r.engines)));
}
