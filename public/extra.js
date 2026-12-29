// 「復習」と「文章を直す」の画面
import { del, get, patch, post } from './api.js';
import { readFile } from './docs.js';
import { applied, findFixes } from './fix.js';
import { esc } from './md.js';
import { toDocx } from './office.js';
import { makeCards } from './study.js';

export function extraViews({ el, btn, p, h2, ask, status, show, save, copy, showError }) {
  const shuffle = l => l.map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]), day = t => new Date(t).toLocaleDateString('ja-JP', { month: 'long', day: 'numeric' });
  const picker = (accept, label, then) => { const f = el('input', { type: 'file', accept, ariaLabel: label, onchange: async () => { const x = f.files[0]; if (!x) return; try { then(await readFile(x, status), x.name.replace(/\.\w+$/, '')); status(''); } catch (e) { status(''); showError(e); } finally { f.value = ''; } } }); return f; };

  /* ---- 文章を直す ---- */
  let draft = '';
  function fix() {
    const area = el('textarea', { placeholder: '直したい文章を、ここに貼ってください', ariaLabel: '直したい文章', value: draft, oninput: () => { draft = area.value; } }), out = el('div');
    const file = picker('.docx,.pdf,.txt,.md', '直したい文章のファイル', r => { area.value = draft = r.text; });
    const draw = (text, fixes) => {
      const paper = el('div', { className: 'manuscript' }), count = p(''), marks = new Map(), rows = new Map(); let at = 0;
      const set = (f, on) => { f.on = on; for (const b of [marks.get(f), rows.get(f)]) { b.ariaPressed = String(on); } rows.get(f).textContent = on ? '直す' : '直さない'; count.textContent = `気になる所が${fixes.length}か所あります。そのうち${fixes.filter(x => x.on).length}か所を直します。言葉を押すと、直すかどうかを切り替えられます。`; };
      for (const f of fixes) {
        const m = el('button', { type: 'button', className: 'mark', title: f.why, onclick: () => set(f, !f.on) }, f.from && el('del', { textContent: f.from }), f.to && el('ins', { textContent: f.to })); marks.set(f, m);
        rows.set(f, el('button', { type: 'button', className: 'pick', onclick: () => set(f, !f.on) })); paper.append(text.slice(at, f.at), m); at = f.at + f.from.length;
      }
      paper.append(text.slice(at)); const near = f => { const a = text.slice(Math.max(0, f.at - 8), f.at).split('\n').at(-1), b = text.slice(f.at + f.from.length, f.at + f.from.length + 8).split('\n')[0]; return [el('span', { className: 'note', textContent: '…' + a }), f.from && el('del', { textContent: f.from }), f.to && el('ins', { textContent: f.to }), el('span', { className: 'note', textContent: b + '…' })].filter(Boolean); };
      const word = () => save('直した文章.docx', toDocx(applied(text, fixes).split('\n').map(l => `<p class="raw">${esc(l)}</p>`).join('')));
      out.replaceChildren(...(fixes.length ? [h2('直す所'), count, paper, el('div', { className: 'row' }, btn('直した文章をコピー', e => copy(e.target, applied(text, fixes)), 'primary'), btn('Wordで保存', word)), h2('理由'), el('ul', { className: 'list fixes' }, ...fixes.map(f => el('li', {}, el('div', {}, ...near(f)), el('div', { className: 'row' }, rows.get(f), el('span', { className: 'note', textContent: `${f.kind}: ${f.why}` })))))] : [p('直したほうがよい所は、見つかりませんでした。')]));
      fixes.forEach(f => set(f, f.on)); out.scrollIntoView({ block: 'start' });
    };
    const go = btn('直す所を探す', async () => {
      const text = area.value.replace(/\r/g, ''); if (!text.trim()) return area.focus(); if (text.length > 30000) throw new Error('一度に直せるのは3万字までです。分けて貼ってください');
      out.replaceChildren(p('読んでいます(30秒ほどかかることがあります)')); try { draw(text, await findFixes(text, { onStep: (i, n) => { if (n > 1) out.replaceChildren(p(`読んでいます(${i}/${n})`)); } })); } catch (e) { out.replaceChildren(); throw e; }
    }, 'primary');
    return [p('誤字、助詞、ねじれなど、直したほうがよい所だけを示します。言いたいことや書き方は変えません。押して選んだ所のほかは、一字も変わりません。'), area, el('div', { className: 'row' }, go, 'またはファイルから', file), p('文章は、Googleなどの無料のAIに送って読ませます。提供元の改善に使われることがあるので、出したくない名前や事情は消してから貼ってください。Kuraには残しません。Wordの原稿は、文字だけを読みます(書式は残りません)。', 'note'), out];
  }

  /* ---- 復習 ---- */
  let making = null; // 会話の資料から「問題を作る」を押したとき、ここに入れて画面を開く
  async function study() {
    const cards = await get('cards'), reload = () => show('study'), now = Date.now(), due = cards.filter(c => c.due <= now), stage = el('div', { className: 'quiz' });
    const run = list => {
      let queue = shuffle(list), first = new Set(), good = 0; const total = list.length;
      const ending = () => stage.replaceChildren(p(`${total}問のうち、${good}問を最初から言えました。${good < total ? '言えなかった問題は、明日また出します。' : ''}`), btn('終わる', reload, 'primary'));
      const step = () => {
        const c = queue[0]; if (!c) return ending(); const again = first.has(c.id);
        const mark = ok => async () => { if (!again) { await patch('cards/' + c.id, { ok }); first.add(c.id); if (ok) good++; } queue.shift(); if (!ok) queue.push(c); step(); };
        const open = btn('答えを見る', () => { stage.replaceChildren(head, q, el('p', { className: 'answer', textContent: c.a }), p(`資料の言葉: 「${c.quote}」`, 'note'), el('div', { className: 'row' }, btn('言えた', mark(true), 'primary'), btn('まだ', mark(false)), btn('この問題を消す', async () => { if (!await ask(`この問題を消します。元に戻せません。\n\n${c.q}`, { yes: '消す' })) return; await del('cards/' + c.id); queue.shift(); step(); }, 'danger'))); stage.querySelector('.primary').focus(); }, 'primary');
        const head = p(`${c.title}(残り${queue.length}問${again ? '、もう一度' : ''})`, 'note'), q = el('p', { className: 'scene', textContent: c.q }); stage.replaceChildren(head, q, open); open.focus();
      };
      step(); stage.scrollIntoView({ block: 'nearest' });
    };
    const make = async (title, text) => {
      if (text.trim().length < 200) throw new Error('問題を作るには短すぎます。200字以上の資料を渡してください');
      stage.replaceChildren(p('資料を読んで、問題を作っています(1分ほどかかることがあります)')); let list;
      try { list = await makeCards(text, { onStep: (i, n) => { if (n > 1) stage.replaceChildren(p(`資料を読んで、問題を作っています(${i}/${n})`)); } }); await post('cards', { title: title || '資料', cards: list }); } catch (e) { stage.replaceChildren(); throw e; }
      await reload(); status(`${list.length}問を作りました`);
    };
    const decks = [...Map.groupBy(cards, c => c.deck).values()], name = el('input', { placeholder: '題名(例: 社会学 第5回)', ariaLabel: '題名' }), area = el('textarea', { className: 'short', placeholder: '授業のメモや、覚えたい文章を貼ってください', ariaLabel: '問題にする文章' });
    const file = picker('.pdf,.docx,.pptx,.txt,.md,image/*', '問題にする資料', (r, n) => { area.value = r.text; name.value ||= n; });
    if (due.length) stage.append(p(`今日の復習が${due.length}問あります。`, 'scene'), btn('始める', () => run(due), 'primary')); else if (cards.length) stage.append(p(`今日の復習はありません。次は${day(Math.min(...cards.map(c => c.due)))}です。`));
    if (making) { const m = making; making = null; setTimeout(() => make(m.title, m.text).catch(showError)); }
    return [stage, ...(decks.length ? [h2('問題のまとまり'), el('ul', { className: 'list' }, ...decks.map(l => el('li', {}, el('strong', { textContent: l[0].title }), p(`${l.length}問、次は${l.some(c => c.due <= now) ? '今日' : day(Math.min(...l.map(c => c.due)))}`, 'note'), el('details', { className: 'note' }, el('summary', { textContent: '問題と答えを見る' }), el('ol', {}, ...l.map(c => el('li', {}, c.q, el('br'), el('span', { textContent: c.a }))))),
      el('div', { className: 'row' }, btn('全部を通して解く', () => run(l)), btn('消す', async () => { if (await ask(`「${l[0].title}」の${l.length}問を消します。元に戻せません。`, { yes: '消す' })) { await del('cards/' + l[0].deck); await reload(); } }, 'danger')))))] : []),
      h2('資料から問題を作る'), p('資料を渡すと、大事な所を問題にします。1日後、3日後、1週間後と、忘れたころにまた出します。答えの元になった資料の言葉も一緒に出るので、合っているかを自分で確かめられます。会話に付けた資料や、録音を文字にしたものの横にも「問題を作る」が出ます。'),
      el('div', { className: 'row' }, name), area, el('div', { className: 'row' }, btn('問題を作る', () => make(name.value.trim(), area.value), 'primary'), 'またはファイルから', file), p('資料は、Googleなどの無料のAIに送って読ませます。作るときだけで、復習では送りません。', 'note')];
  }
  return { views: { fix, study }, quizFrom: (title, text) => { making = { title, text }; return show('study'); } };
}
