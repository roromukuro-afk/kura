import { serpExplore } from './agent.js';
import { auth, del, get, patch, post, uid } from './api.js';
import { readFile } from './docs.js';
import { apply, blank, whoText } from './live.js';
import { call, captions } from './call.js';
import { appFrame, isApp } from './apps.js';
import { interpret } from './interpret.js';
import { mineFor, voiceHint } from './mirror.js';
import { extraViews } from './extra.js';
import { graphTable, parseGraph } from './graph.js';
import { md } from './md.js';
import { parseCsv, toDocx, toXlsx } from './office.js';
import { slidesOf, toPptx } from './slides.js';
import { clock, forget, leftover, longRecord } from './listen.js';
import { newPractice, savePractice } from './mind.js';
import { exchanges } from './pairs.js';
import { paperHtml, spoken } from './paper.js';
import { past } from './past.js';
import { pickThemes } from './themes.js';
import { DANGER, HELP } from './talk.js';
import { audio, hear, hush, record, speak, speaker, unlock } from './voice.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null && k !== false)); return e; };
const btn = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, className, onclick: async e => { const b = e.currentTarget; b.disabled = true; try { await onclick(e); } catch (x) { showError(x); } finally { b.disabled = false; } } });
/** 線の絵。形は index.html に1か所だけ置いてある。 */
const svg = name => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS(s.namespaceURI, 'use'); s.setAttribute('class', 'i'); u.setAttribute('href', '#i-' + name); s.append(u); return s; };
const setIcon = (b, name, label) => { b.replaceChildren(svg(name)); if (label) b.title = b.ariaLabel = label; return b; };
const ic = (name, label, onclick) => setIcon(btn('', onclick, 'ic'), name, label);
const KIND = { profile: '本人のこと', preference: '好み', fact: '事実', project: '取り組み', lesson: '教訓', procedure: '手順' };
const TOOL = { web_search: '検索', fetch_page: 'ページを読む', recall: '記憶を探す', my_reasoning: 'あなたの推論を参照', remember: '記憶する', look_image: '画像を見直す', browse: 'ブラウザで操作', lookup: '公的データを調べる', make_image: '画像を作る', use_extension: '拡張を使う', research: '同時に調べる', think_together: '別々のAIに考えさせる', schedule_task: '予約を入れる', watch_page: 'ページを見張る', start_work: '作業に切り替える', list_schedules: '予約を見る', cancel_schedule: '予約を止める', write_section: '章を書く', edit_file: 'ファイルを直す', try_app: '開いて確かめる', make_tool: '新しい道具を作る', use_my_tool: '自分で作った道具を使う', set_plan: '計画を更新', serp_explore: '検索結果を分析', run_js: 'コードを実行', write_file: 'ファイルに保存', read_file: 'ファイルを読む', list_files: 'ファイル一覧' };
const state = { conv: null, title: '', rows: [], run: null, harnesses: [], status: null };
const fmt = t => { const d = new Date(t); return `${d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '年'}${d.getMonth() + 1}月${d.getDate()}日`; };

function status(text) { $('status').textContent = text; }
async function showError(e) {
  if (e.status === 401) return login(e);
  status(''); await ask(e.message, { yes: '閉じる', no: false });
}
function ask(text, { yes = '続ける', no = 'やめる', input } = {}) {
  const d = $('dialog'), field = input && el('input', { type: 'password', autocomplete: 'current-password' });
  $('dialog-body').replaceChildren(text, field || '');
  $('dialog-yes').textContent = yes; $('dialog-no').hidden = no === false; $('dialog-no').textContent = no || '';
  if (d.open) d.close('no');
  d.returnValue = ''; d.showModal(); field?.focus();
  return new Promise(ok => d.addEventListener('close', () => ok(d.returnValue === 'yes' && (field ? field.value : true)), { once: true }));
}
async function login(e) {
  if (e?.message === 'google') { if (await ask('Kuraを使うには、自分のGoogleアカウントでログインしてください。', { yes: 'Googleでログイン', no: false })) location.href = '/api/login'; return; }
  const v = await ask('合言葉を入力してください', { yes: '開く', no: false, input: true });
  if (v) { auth.set(v); location.reload(); }
}
/** ほかの場所に貼るときは、グラフを数字の表にする。 */
const noGraph = (text, f = graphTable) => text.replace(/^```graph\n([\s\S]*?)^```$/gm, (_, t) => { const g = parseGraph(t); return g ? f(g) : t; });
const copy = async (at, text) => { await navigator.clipboard.writeText(text); const b = at.closest('button'); if (b.querySelector('svg')) { setIcon(b, 'done'); return void setTimeout(() => setIcon(b, 'copy'), 1200); } const t = b.textContent; b.textContent = 'コピーしました'; setTimeout(() => (b.textContent = t), 1200); };

/* ---- 会話の表示 ---- */
const log = $('log');
const nearEnd = () => log.scrollHeight - log.scrollTop - log.clientHeight < 120;
const toEnd = () => { log.scrollTop = log.scrollHeight; };

function toolItem(name, args) {
  const head = args.query || args.url || args.heading || (args.questions && args.questions.join('、')) || args.tool || args.name || args.query || args.title || args.question || args.text || args.situation || (args.code || '').split('\n')[0] || '';
  const out = el('pre'), d = el('details', { className: 'run' }, el('summary', { textContent: `${TOOL[name] || name}${head ? `「${String(head).slice(0, 90)}」` : ''}` }));
  if (args.code) d.append(el('pre', { textContent: args.code }));
  d.append(out);
  return [d, r => { out.textContent = r; d.className = r.startsWith('エラー') ? 'fail' : ''; }];
}
function planList(steps) { return steps.map(s => el('li', { textContent: s.text, className: s.done ? 'done' : '', ariaLabel: `${s.text}(${s.done ? '済み' : 'まだ'})` })); }
/** 返事への反応。押した返事は、次からの返し方の手がかりになる。 */
const reactions = new Map(); // 返事のid → 表示を合わせる処理(ほかの端末で押した分も映す)
function reactBar(row) {
  const field = el('input', { placeholder: 'どこが、どう違いましたか', ariaLabel: 'どう違ったか', maxLength: 500 }), note = el('form', { hidden: true }, field, el('button', { textContent: '伝える' })), told = el('span', { hidden: true });
  const set = (v, text = '') => patch('messages/' + row.id, { v, note: text }).then(r => paint(r.react)), good = btn('しっくりきた', () => set(row.meta.react?.v === 1 ? 0 : 1)), bad = btn('違う', () => set(row.meta.react?.v === -1 ? 0 : -1));
  const paint = r => { row.meta.react = r; good.ariaPressed = String(r?.v === 1); bad.ariaPressed = String(r?.v === -1); note.hidden = r?.v !== -1 || !!r.note; told.hidden = !r; told.textContent = r?.note ? `覚えました: ${r.note}` : r?.v === 1 ? '覚えました' : 'そのまま言い返しても大丈夫です'; };
  note.onsubmit = e => { e.preventDefault(); if (field.value.trim()) set(-1, field.value).catch(showError); };
  paint(row.meta.react); reactions.set(row.id, paint); return el('div', { className: 'react' }, good, bad, told, note);
}
function fileButton(name) { return btn(`「${name.replace(/\.html?$/i, '')}」を開く`, () => openFile(name), 'primary'); }

/** 1回の回答の枠。実行中も、履歴の再表示でも同じ部品を使う。 */
let drawing = false; // 履歴を描いている間は、画像の表示を drawRow に任せる
function turnView() {
  const work = el('div', { className: 'work' }), plan = el('ul', { className: 'plan', hidden: true }), body = el('div', { className: 'body' }), phase = el('div', { className: 'phase' }), trace = el('div', { className: 'trace' });
  const mind = el('div', { className: 'mind', hidden: true }), panel = el('div', { className: 'panel', hidden: true }), screen = el('figure', { className: 'screen', hidden: true }), shots = el('div', { className: 'shots', hidden: true });
  const steps = el('details', { className: 'steps' }, el('summary')), root = el('article', { className: 'msg' }, plan, work, shots, screen, panel, mind, body, phase, trace);
  log.append(root);
  let text = '', queued = false, seen = null;
  /** 途中の作業は、2つ目からは1行に畳む。答えを先に読めるように。 */
  const add = node => { work.append(node); const n = work.querySelectorAll(':scope > details:not(.thought)').length; if (work.children.length < 2) return; if (!steps.isConnected) { work.before(steps); steps.append(work); } steps.firstChild.textContent = n ? `途中でしたこと ${n}件` : '考えたこと'; };
  const thought = (label, content) => el('details', { className: 'thought' }, el('summary', { textContent: label }), el('div', { className: 'think', textContent: content }));
  const cards = list => list.filter(Boolean).map(p => el('section', { className: 'card' }, el('h4', { textContent: p.model.split('/').at(-1) }), p.text ? el('div', { className: 'body' }, el('div', { innerHTML: md(p.text) })) : el('div', { className: 'think', textContent: (p.think || '考えています').slice(-500) })));
  const paint = () => { queued = false; const stick = nearEnd(); body.innerHTML = md(text); if (stick) toEnd(); };
  return {
    root, trace,
    text(s) { text += s; phase.textContent = ''; if (!queued) { queued = true; requestAnimationFrame(paint); } },
    set(s) { text = s; paint(); },
    stepText(s) { if (s.trim()) add(el('div', { className: 'body', innerHTML: md(s) })); text = ''; paint(); },
    tool(name, args) {
      if (name === 'set_plan') return () => {};
      const [d, done] = toolItem(name, args), stick = nearEnd(); add(d); if (stick) toEnd();
      return name === 'make_image' && !drawing ? r => { done(r); this.image(r); } : done;
    },
    /** 進行中の様子。考えている内容、別々のAIの考え、書きかけの回答を、届いたぶんだけ映す。 */
    live(L) {
      const stick = nearEnd(); root.classList.add('live');
      mind.hidden = !L.think || !!L.text; if (!mind.hidden) { mind.textContent = L.think.slice(-1200); mind.scrollTop = mind.scrollHeight; }
      panel.hidden = !L.panel.length; if (L.panel.length) panel.replaceChildren(...cards(L.panel));
      screen.hidden = !L.shot;
      if (L.shot && L.shot !== seen) { seen = L.shot; screen.replaceChildren(seen.img ? el('img', { src: seen.img, alt: '' }) : '', el('figcaption', {}, el('strong', { textContent: seen.did }), ` ${seen.title}`)); }
      const [name, arg] = L.tool || [];
      phase.textContent = L.text ? '' : name ? `${TOOL[name] || name}${arg ? `「${arg}」` : ''}` : L.phase || (L.think ? '考えています' : '始めています');
      if (text !== L.text) { text = L.text; if (!queued) { queued = true; document.hidden ? paint() : requestAnimationFrame(paint); } }
      if (stick) toEnd();
    },
    settle() { root.classList.remove('live'); mind.hidden = panel.hidden = screen.hidden = true; panel.replaceChildren(); },
    /** ブラウザで1つ操作するごとに、見た画面を並べる。画像は見える所に来てから読む。 */
    browse(result, m) {
      const [d, done] = m.shots ? toolItem('try_app', m.args || {}) : toolItem('browse', { text: m.did ? `${m.did}(${m.page || ''})` : m.args?.action }); add(d); done(result);
      for (const x of m.shots || (m.shot ? [{ id: m.shot, did: m.did }] : [])) this.shot({ ...m, shot: x.id, did: x.did });
    },
    shot(m) {
      const img = el('img', { alt: m.page || '', tabIndex: 0 }), open = () => img.src && ask(el('img', { src: img.src, alt: m.page || '', className: 'large' }), { yes: '閉じる', no: false });
      img.onclick = open; img.onkeydown = e => { if (e.key === 'Enter') open(); };
      shots.append(el('figure', {}, img, el('figcaption', { textContent: m.did, title: m.url }))); shots.hidden = false; shots.scrollLeft = shots.scrollWidth;
      new IntersectionObserver((es, o) => { if (es.some(e => e.isIntersecting)) { o.disconnect(); get('attachments/' + m.shot).then(a => { if (a.data) img.src = a.data; else img.parentNode.remove(); }).catch(() => {}); } }).observe(img);
    },
    /** 英語のメモは、開いたときに日本語の流れへ直す。 */
    thought(meta, id, label = '考えたこと') {
      const ja = t => (t.match(/[ぁ-んァ-ヶ一-龠]/g) || []).length > t.length * 0.2, d = thought(label, meta.digest || meta.think), box = d.lastChild; add(d);
      if (meta.digest || ja(meta.think)) return;
      box.textContent = '日本語にしています'; let asked = false;
      d.ontoggle = async () => { if (!d.open || asked) return; asked = true; box.textContent = await post(`messages/${id}`).then(r => (meta.digest = r.text), () => meta.think); };
    },
    together(result, { panel: list = [], diff } = {}) {
      add(el('details', { className: 'together' }, el('summary', { textContent: !list.length ? '別々に考えさせた' : new Set(list.map(p => p.model)).size === list.length ? `${list.length}つのAIが別々に考えた内容` : `${list.length}通りの入り口から考えた内容` }), list.length ? el('div', { className: 'panel' }, ...cards(list)) : el('pre', { textContent: result }), diff && el('div', { className: 'body', innerHTML: md('#### 突き合わせ\n' + diff) })));
    },
    plan(steps) { plan.hidden = !steps.length; plan.replaceChildren(...planList(steps)); },
    phase(s) { phase.textContent = s; },
    image(result) {
      const id = result.match(/id=([\w-]{36})/)?.[1]; if (!id) return;
      get('attachments/' + id).then(a => { if (!a.data) return; const stick = nearEnd(); root.insertBefore(el('img', { className: 'made', src: a.data, alt: a.name }), phase); trace.append(btn('画像を保存', () => save(a.name + '.jpg', Uint8Array.from(atob(a.data.split(',')[1]), c => c.charCodeAt(0))))); if (stick) toEnd(); }).catch(() => {});
    },
    file(name) { trace.append(fileButton(name)); },
    learned(items) {
      if (items.length) trace.append(el('div', { className: 'learned' }, el('strong', { textContent: '新しく覚えたこと' }), el('ul', {}, ...items.map(m => el('li', { textContent: m.text + (m.basis === 'inferred' ? '(推測)' : '') })))));
    },
    finish(row) {
      const m = row.meta; root.classList.remove('live'); phase.textContent = ''; text = row.content; paint(); // 画面が裏にある間は描画が止まるので、最後に全文を描く
      const parts = [m.mode === 'agent' && '作業として回答', m.voice && (m.cut ? '声で(途中で割り込み)' : '声で'), m.model?.split('/').at(-1), m.used && `記憶${m.used}件を参照`, m.past && `過去の会話${m.past}件を参照`, m.reviewer && `${m.reviewer} が検査`, m.checked && `${m.checked.split('/').at(-1)} が点検`].filter(Boolean);
      const say = ic('read', '読み上げ', async e => { const b = e.currentTarget; unlock(); if (b.dataset.on) return hush(); b.dataset.on = 1; setIcon(b, 'stop', '止める'); b.disabled = false; try { await speak(noGraph(row.content, g => `グラフ: ${g.title}。`)); } finally { delete b.dataset.on; setIcon(b, 'read', '読み上げ'); } });
      trace.append(el('div', { className: 'foot' }, ic('copy', 'コピー', e => copy(e.target, noGraph(row.content))), say, row.content.length > 700 && ic('doc', 'Wordで保存', () => saveWord(state.title || 'Kuraの回答', row.content)), m.talk && reactBar(row)));
      if (m.sources?.length) trace.append(el('div', { className: 'learned' }, el('strong', { textContent: '事実を確かめた所' }), el('ul', {}, ...m.sources.filter(x => /^https?:/.test(x.url)).map(x => el('li', {}, el('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer', textContent: x.title }))))));
      const mineOf = [...(m.mirror || []), ...(m.lens || []).filter(x => !(m.mirror || []).some(y => y.reply === x.reply))];
      if (mineOf.length) trace.append(el('details', { className: 'learned mirror' }, el('summary', { textContent: `あなたの言葉 ${mineOf.length}件を手がかりにした` }), el('ul', {}, ...mineOf.map(x => el('li', {}, x.point, el('blockquote', {}, x.part && el('p', { className: 'note', textContent: `「${x.part.length > 120 ? '…' + x.part.slice(-120) : x.part}」に対して` }), el('p', {}, el('span', { className: 'you-said', textContent: x.title ? x.reply.slice(0, 160) : x.reply })), x.title && el('p', { className: 'note', textContent: `「${x.title}」から` }))))), parts.length > 0 && el('p', { className: 'note', textContent: parts.join('、') })));
      if (parts.length && !mineOf.length) trace.append(el('details', { className: 'about' }, el('summary', { textContent: 'この返事の作り方' }), el('p', { textContent: parts.join('、') })));
      if (m.draft) add(el('details', {}, el('summary', { textContent: '検査の内容と書き直す前の回答' }), el('pre', { textContent: `【検査】\n${m.review}\n\n【書き直す前】\n${m.draft}` })));
    },
    error(e) { phase.replaceChildren(el('div', { className: 'error', textContent: e.name === 'AbortError' ? '停止しました。ここまでの内容は保存されています。' : e.message })); },
  };
}
const userView = (text, files = [], auto, theme, link) => {
  if (auto || theme) log.append(el('div', { className: theme ? 'phase picked' : 'phase', textContent: link ? '渡したリンク' : theme ? '選んだテーマ' : '予約した作業' }));
  const mine = el('div', { className: 'msg user' }, el('span', { className: 'said-by-me', textContent: text || '(資料のみ)' })); log.append(mine);
  if (text.length > 160 || text.split('\n').length > 5) { mine.classList.add('long'); const b = el('button', { type: 'button', textContent: '全部見る', onclick: () => { b.textContent = mine.classList.toggle('all') ? 'たたむ' : '全部見る'; } }); mine.append(b); }
  if (files.length) log.append(el('div', { className: 'files' }, ...files.map(f => el('span', { title: f.text.slice(0, 500) }, f.name, f.text.length >= 500 && btn('問題を作る', () => quizFrom(f.name.replace(/\.\w+$/, ''), f.text))))));
};

/** できること。動詞ごとに分け、押すと中身が開く。中身を押すと、使い方を選んだうえで書きかけの文が入る。 */
const VERBS = [
  ['話す', '声、カメラ、通訳', [
    ['声で話す', '電話のように、途中で口をはさめます', { voice: true }],
    ['カメラで見せながら話す', '話し始めてから「カメラで見せる」を押します', { voice: true }],
    ['外国語の人と話す', '18の言葉を、話している途中から両方向に訳します', { view: 'interpret' }],
    ['あったことを書く', '', { hint: '何がありました？ 一言からで大丈夫です' }]]],
  ['考える', '迷いごと、議論', [
    ['迷いを一緒に考える', '別々のAIが違う角度から考えて、突き合わせます', { depth: 'deep', text: '〇〇と〇〇で迷ってる。' }]], () => [themes(), linkForm()]],
  ['調べる', '比較、サイト、毎朝の知らせ', [
    ['比べてもらう', '', { text: '〇〇と〇〇を調べて比べて' }],
    ['サイトを開いて探してもらう', '検索欄や絞り込みも、自分で操作します', { text: '〇〇のサイトを開いて、〇〇を調べて' }],
    ['毎朝知らせてもらう', '', { text: '毎朝7時に、〇〇の天気と、〇〇の新しいニュースを3つ知らせて' }],
    ['ページが変わったら知らせてもらう', '値段、休講、募集の開始など', { text: '〇〇 このページが変わったら知らせて' }],
    ['検索結果の順位を調べる', '', { view: 'search' }]]],
  ['読む', '写真、PDF、動画', [
    ['写真や資料を渡す', 'PDF、Word、Excel、PowerPoint、録音したファイルも', { pick: true }],
    ['動画の要点をまとめる', 'YouTubeを最後まで見て、時刻つきで', { text: '〇〇 この動画の要点を、時刻つきでまとめて' }]]],
  ['録る', '授業、話し合い', [
    ['録音してまとめる', '要点、決まったこと、だれが何をするか', { meeting: true }]]],
  ['作る', 'アプリ、文書、スライド、画像', [
    ['アプリ', '作ったら、その場で使えます', { text: '〇〇ができるアプリを作って' }],
    ['レポート', '出典つきで書き、Wordで保存', { text: '「〇〇」について、出典つきで2000字くらいのレポートを書いて。Wordで保存したい' }],
    ['発表スライド', '話す内容のメモつきで、PowerPointで保存', { text: '「〇〇」について、6枚くらいの発表スライドを作って。PowerPointで保存したい' }],
    ['画像', '', { text: '〇〇の絵を描いて' }],
    ['Kuraの新しい道具', '公開データの取り方を自分で調べて覚えます', { text: '〇〇をいつでも調べられる道具を作って、試して' }]]],
  ['直す', '誤字、ねじれ', [
    ['文章を直す', '直す所だけを示します。直すかどうかは自分で選べます', { view: 'fix' }]]],
  ['覚える', '復習の問題', [
    ['資料から問題を作る', '忘れたころにまた出します', { view: 'study' }]]],
];
let once = null; // 入り口から選んだときの深さ。その1回だけ効く
function begin({ text = '', depth, hint, pick, voice, meeting, view }) {
  if (view) return show(view).catch(showError);
  once = depth || null; showMore();
  if (voice) return phone().catch(showError); if (meeting) return recordMeeting().catch(showError); if (pick) return $('pick').click();
  const i = $('input'), at = text.indexOf('〇〇'); i.value = text; i.placeholder = hint || 'メッセージ'; grow(); i.focus(); if (at >= 0) i.setSelectionRange(at, at + 2);
}
/** 議論のテーマ。押すとすぐ始まり、Kuraが先に自分の考えを言う。話したテーマは、どの端末でも次から出さない。 */
let talked = [], shown = [];
function themes() {
  const box = el('div', { className: 'themes' }), draw = () => box.replaceChildren(...shown.map(t => btn(t, () => send(t, true))));
  const renew = () => { shown = pickThemes(talked, shown); draw(); }, check = () => (!shown.length || shown.some(t => talked.includes(t)) ? renew() : draw());
  check(); get('themes').then(l => { talked = l; if (shown.some(t => talked.includes(t))) renew(); }).catch(() => {}); // 確かめられないときは、そのまま出しておく
  return el('section', {}, el('h3', { textContent: 'テーマで議論する(Kuraが先に考えを言います)' }), box, btn('ほかのテーマ', renew, 'more'));
}
const progressText = r => (r.replies < r.goal ? `議論での、あなたの返しは${r.replies}回たまりました。${r.goal}回で、あなた専用のモデルを作り直せます(あと${r.goal - r.replies}回)。` : `議論での、あなたの返しは${r.replies}回たまりました。あなた専用のモデルを作り直せる数です${r.replies < r.ideal ? `(${r.ideal}回あると、なおよいです)` : ''}。`);
/** 記事や動画のリンクから議論を始める。ほかのアプリの「共有」から届いたリンクは、ここに入れておく。 */
let shared = '';
function linkForm() {
  const field = el('input', { type: 'url', placeholder: 'https://', ariaLabel: '記事やYouTubeのリンク', required: true, value: shared, enterKeyHint: 'go' }), go = el('button', { textContent: '議論する', className: shared ? 'primary' : '' });
  const f = el('form', { className: 'link', onsubmit: e => { e.preventDefault(); const link = field.value.trim(); if (!/^https?:\/\/\S+$/.test(link)) return showError(new Error('https:// で始まるリンクを貼ってください')); shared = ''; send(`このリンクについて議論する\n${link}`, true, link); } }, field, go);
  return el('div', { className: shared ? 'share on' : 'share' }, shared ? el('p', { textContent: 'このリンクをどうしますか' }) : el('h3', { textContent: '記事や動画のリンクで議論する' }), f, shared && btn('要点をまとめる', () => { const u = shared; shared = ''; return send(u + '\nこの中身の要点をまとめて'); }, 'more'));
}
/** テーマから始めた会話では、次に何をすればよいかを入力欄に出しておく。 */
const hintInput = () => { $('input').placeholder = state.rows[0]?.meta.theme ? '引っかかった所に、そのまま返してください' : 'メッセージ'; };
/** 最初の画面。広い画面では1つ開いておき、狭い画面では押したものだけを開く。 */
let opened = null;
function home() {
  const wide = matchMedia('(min-width: 761px)').matches, verbs = el('div', { className: 'verbs' }), apps = el('section', { className: 'made-apps', hidden: true }), pairs = VERBS.map(([verb, about, items, more]) => {
    const tab = el('button', { type: 'button', className: 'verb', ariaExpanded: 'false', onclick: () => open(wide || tab.ariaExpanded !== 'true' ? verb : null) }, verb, el('small', { textContent: about })), box = el('div', { className: 'opts', hidden: true, role: 'group', ariaLabel: verb });
    const fill = () => { if (!box.children.length) box.append(...items.map(([label, note, o]) => el('button', { type: 'button', onclick: () => begin(o) }, label, note && el('span', { textContent: note }))), ...(more ? more() : [])); };
    return { verb, tab, box, fill };
  });
  const open = v => { opened = v; for (const x of pairs) { const on = x.verb === v; if (on) x.fill(); x.tab.ariaExpanded = String(on); x.box.hidden = !on; } };
  verbs.append(...pairs.flatMap(x => [x.tab, x.box])); open(opened || (wide ? '話す' : null));
  get('cards/due').then(r => { if (!r.n) return; const x = pairs.find(y => y.verb === '覚える'); x.tab.lastChild.textContent = `今日の復習 ${r.n}問`; x.fill(); x.box.prepend(el('button', { type: 'button', onclick: () => show('study').catch(showError) }, `今日の復習をする(${r.n}問)`)); }).catch(() => {});
  get('files').then(l => { const a = l.filter(f => isApp(f.name)).slice(0, 6); apps.hidden = !a.length; apps.append(el('h2', { textContent: '作ったアプリ' }), el('div', { className: 'row' }, ...a.map(f => btn(f.name.replace(/\.html?$/i, ''), () => openFile(f.name))))); }).catch(() => {});
  return el('div', { className: 'home' }, shared && linkForm(), verbs, apps);
}
function renderRows() {
  log.replaceChildren(); hintInput(); document.body.classList.toggle('at-home', !state.rows.length);
  if (!state.rows.length) {
    const none = state.status && !['gemini', 'openrouter', 'groq'].some(k => state.status.keys[k]) && $('model').options.length < 2;
    log.append(none ? el('div', { className: 'home first' }, el('h2', { textContent: 'まず、無料のAIキーを1つ登録してください' }), p('カードの登録は不要です。GeminiかOpenRouterのどちらか1つで使い始められます。'), btn('設定を開く', () => show('settings'), 'primary')) : home());
    log.scrollTop = 0; return;
  }
  state.view = null; state.rows.forEach(drawRow); toEnd();
}
/** 1行を画面に足す。履歴の表示にも、裏で進む作業の途中経過にも使う。 */
function drawRow(r) { drawing = true; try { paintRow(r); } finally { drawing = false; } }
function paintRow(r) {
    let v = state.view;
    if (r.role === 'user') { userView(r.content, r.meta.attachments, r.meta.auto, r.meta.theme, r.meta.link); state.view = null; return; }
    v = state.view ||= turnView(); v.settle();
    if (r.meta.think) v.thought(r.meta, r.id);
    if (r.role === 'check') { v.tool('自動点検', { name: '足りない点を直しています' })(r.meta.found || r.content); return; }
    if (r.role === 'tool') {
      const { name, args = {} } = r.meta;
      if (name === 'make_image') v.image(r.content);
      if (name === 'set_plan') v.plan(args.steps || []); else if (name === 'think_together') v.together(r.content, r.meta); else if (name === 'browse' || r.meta.shots) v.browse(r.content, r.meta); else v.tool(name, args)(r.content);
      if (['write_file', 'write_section', 'edit_file'].includes(name) && !r.content.startsWith('エラー') && !v.root.dataset.files?.includes(args.name)) { v.file(args.name); v.root.dataset.files = (v.root.dataset.files || '') + args.name + '\n'; }
    } else if (r.meta.tool_calls) v.stepText(r.content);
    else { v.set(r.content); v.finish(r); }
}

/* ---- 会話の操作 ---- */
/** 会話の見出し。今日、昨日、7日以内、その先は月ごと。 */
const since = t => { const d = new Date(t), n = new Date(), days = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5); return days < 1 ? '今日' : days < 2 ? '昨日' : days < 7 ? '7日以内' : `${d.getFullYear() === n.getFullYear() ? '' : d.getFullYear() + '年'}${d.getMonth() + 1}月`; };
async function loadConvs() {
  const q = $('find').value.trim(), list = await get('conversations' + (q ? '?q=' + encodeURIComponent(q) : ''));
  const item = c => {
    const b = el('button', { type: 'button', textContent: (c.running ? '進行中: ' : '') + (c.title || '無題'), title: `${c.title}(${fmt(c.updated)})`, className: c.running ? 'going' : '', onclick: () => openConv(c.id).catch(showError) });
    if (c.id === state.conv) b.setAttribute('aria-current', 'true');
    return el('li', {}, b);
  };
  $('convs').replaceChildren(...[...Map.groupBy(list, c => since(c.updated))].flatMap(([k, l]) => [el('h2', { textContent: k }), el('ul', {}, ...l.map(item))]));
  return list;
}
async function openConv(id) {
  const d = await get('conversations/' + id);
  if (!d.conversation) return newConv();
  Object.assign(state, { conv: id, title: d.conversation.title, rows: d.messages.map(r => ({ ...r, meta: JSON.parse(r.meta) })), view: null });
  L = blank(); showChat(); renderRows(); running(d.run); loadConvs().catch(() => {}); askSnap();
}
function newConv() {
  Object.assign(state, { conv: null, title: '', rows: [], view: null }); L = blank();
  running(null); showChat(); renderRows(); loadConvs().catch(showError); $('input').focus();
}

/* ---- 端末どうしの同期 ---- */
// 会話はサーバーで進み、開いている全部の端末に同じ様子が届く。どの端末を閉じても止まらない
let L = blank(), ws = null, wait = 1000, line = Promise.resolve(), listTimer;
const online = () => ws?.readyState === 1;
const askSnap = () => { if (online() && state.conv) ws.send(JSON.stringify({ snap: state.conv })); };
const soonList = () => { clearTimeout(listTimer); listTimer = setTimeout(() => loadConvs().catch(() => {}), 300); };
/** 送信ボタンと途中経過を、実際の状態に合わせる。 */
function running(run) {
  const on = run?.status === 'running', conv = state.conv; L.running = on;
  state.run = on ? { abort: () => { status('停止しています'); post('runs/' + conv).then(() => status(''), showError); } } : null;
  setIcon($('send'), on ? 'stop' : 'send', on ? '停止' : '送信'); $('composer').classList.toggle('busy', on); paperButton();
  if (on) { state.view ||= turnView(); state.view.live(L); return; }
  state.view?.settle();
  const last = state.rows.at(-1), done = last?.role === 'assistant' && !last.meta.tool_calls;
  if (!run || done || !state.rows.length) return;
  state.view ||= turnView();
  if (run.status === 'error') state.view.error(new Error('途中で止まりました。「続けて」と送ると、ここから再開します。\n' + run.error));
  else if (run.status === 'stopped') state.view.phase('停止しました。ここまでの内容は保存されています。');
}
/** 保存された記録に追いつく。通信が切れていた間の分も、ここで埋まる。 */
async function catchUp() {
  const conv = state.conv; if (!conv) return;
  const d = await get(`conversations/${conv}?after=${state.rows.at(-1)?.n || 0}`);
  if (conv !== state.conv) return;
  if (!d.conversation) { if (state.rows.length) newConv(); return; } // ほかの端末で削除された
  const stick = nearEnd() || !state.rows.length; if (!state.rows.length && d.messages.length) log.replaceChildren();
  for (const m of d.messages) if (!state.rows.some(x => x.id === m.id)) { const row = { ...m, meta: JSON.parse(m.meta) }; state.rows.push(row); drawRow(row); }
  if (d.conversation.title !== state.title) { state.title = d.conversation.title; if (!$('chat').hidden) $('title').textContent = state.title; }
  hintInput(); running(d.run); if (stick) toEnd();
}
async function receive(m) {
  if (m.who) return present(m);
  if (m.list) return soonList();
  const started = m.ops?.find(o => o[0] === 'run' && o[1] === 'running');
  if (m.conv !== state.conv) {
    // 何も書いていない新しい画面なら、別の端末で始まった会話をそのまま映す
    if (started && !started[2] && blankPage()) await openConv(m.conv);
    return;
  }
  if ('snap' in m) { await catchUp(); if (m.snap) { L = m.snap; if (L.running && state.run) { state.view ||= turnView(); state.view.live(L); } } return; }
  const missed = m.seq !== L.seq + 1 && m.seq !== 1; if (m.seq === 1) L = blank();
  const sync = m.ops.some(o => o[0] === 'row' || o[0] === 'run');
  apply(L, m.ops); L.seq = m.seq;
  if (sync) await catchUp();
  for (const o of m.ops) if (o[0] === 'learned') state.view?.learned(o[1]); else if (o[0] === 'react') reactions.get(o[1])?.(o[2]);
  if (missed) return askSnap();
  if (L.running && state.run) { state.view ||= turnView(); state.view.live(L); }
}
/** いま一緒に開いている端末を出し、開いたままの古い画面は新しい版に替える。 */
let ver, stale = false;
function present({ who, ago, v }) { $('who').textContent = whoText(who, ago); ver ??= v; if (v && v !== ver) { stale = true; for (const t of [4000, 20000]) setTimeout(renew, t); } }
const busy = () => state.run || rec || talking || reading || attached.length || document.querySelector('dialog[open]') || [...document.querySelectorAll('textarea, input:not([type=checkbox], [type=radio], [type=file])')].some(e => e.offsetParent && e.value.trim());
async function renew() {
  if (!stale || busy()) return; // 使っている途中なら、終わってから
  // 公開した直後は、新しい部品が行き渡っていないことがある。全部そろっているときだけ切り替える
  const need = await fetch('/sw.js', { cache: 'no-store' }).then(r => r.text()).then(t => t.match(/'\/[\w./-]*'/g).map(x => x.slice(1, -1)).filter(x => /\.\w+$|^\/$/.test(x)), () => null);
  if (!need || !(await Promise.all(need.map(f => fetch(f, { cache: 'no-store' }).then(r => r.ok, () => false)))).every(Boolean) || busy()) return;
  location.replace('/' + (state.conv ? '?c=' + state.conv : ''));
}
const askWho = () => { if (online()) ws.send('{"who":1}'); };
function connect() {
  if (ws && ws.readyState < 2) return;
  const me = ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/live');
  me.onopen = () => { wait = 1000; heard = Date.now(); soonList(); catchUp().then(askSnap).catch(() => {}); };
  me.onmessage = e => { heard = Date.now(); if (e.data === 'pong') return; const m = JSON.parse(e.data); line = line.then(() => receive(m)).catch(x => console.warn('同期', x.message)); };
  me.onclose = () => { if (ws !== me) return; ws = null; $('who').textContent = 'つなぎ直しています'; if (!document.hidden) setTimeout(connect, wait); wait = Math.min(wait * 2, 30000); };
}
/** 離れていた画面に戻ったとき。スマホは離れている間に接続が黙って切れるので、つなぎ直しながら、進んだ分をすぐ読む。 */
let left = 0, heard = 0;
const reset = () => { const old = ws; ws = null; old?.close(); connect(); };
const blankPage = () => !state.conv && !$('chat').hidden && !$('input').value.trim() && !attached.length && !$('find').value.trim();
async function back() {
  const since = left || Date.now(); left = 0; wait = 1000;
  reset();
  if (state.conv) { soonList(); return catchUp().then(askSnap); }
  const last = (await loadConvs())[0]; // 新しい会話の画面なら、離れている間に別の端末で進んだ会話を映す
  if (last && (last.running || last.updated > since) && blankPage()) await openConv(last.id);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) left ||= Date.now(); else back().catch(() => {}); });
addEventListener('pageshow', e => { if (e.persisted) back().catch(() => {}); });
addEventListener('online', connect);
setInterval(() => { if (document.hidden) return; if (online() && Date.now() - heard > 60000) reset(); else if (online()) ws.send('ping'); else { connect(); if (state.run) catchUp().catch(() => {}); } }, 25000);
setInterval(() => { if (document.hidden) return; askWho(); renew(); }, 60000);
setInterval(() => { if (state.run && !online() && !document.hidden) catchUp().catch(() => {}); }, 3000); // つながらない場所では、確認の繰り返しで追いかける

/* ---- 資料 ---- */
const attached = []; let reading = 0;
function drawAttached() {
  grow();
  $('attached').hidden = !attached.length;
  $('attached').replaceChildren(...attached.map(f => el('li', {}, f.name, setIcon(el('button', { type: 'button', onclick: () => { attached.splice(attached.indexOf(f), 1); drawAttached(); } }), 'close', `${f.name} を外す`))));
}
async function attach(files) {
  reading++; $('send').disabled = true;
  try { for (const f of files) { const { id, name, text, image } = await readFile(f, status); attached.push({ id, name, text: text.slice(0, 200000), ...(image && { image }) }); drawAttached(); } status(''); }
  catch (e) { showError(e); } finally { if (!--reading) $('send').disabled = false; }
}

/** theme は、画面のテーマを押して始めたとき。本人の言葉ではないので印を付け、選んだ設定に関係なく議論として始める。 */
async function send(text, theme = false, link) {
  const files = theme ? [] : attached.splice(0); drawAttached();
  const conv = state.conv ||= uid(); state.title ||= (text || files[0].name).replace(/\s+/g, ' ').slice(0, 40);
  $('title').textContent = state.title; status('送っています'); $('send').disabled = true;
  try {
    await post('runs', { conv, title: state.title, text: text || '添付の資料を読んで、要点をまとめてください。', attachments: files, theme, link,
      options: theme ? { mode: 'chat', web: !!link || $('web').checked, depth: 'auto', harness: $('harness').value } : { mode: $('mode').value, web: $('web').checked, depth: once || $('depth').value, harness: $('harness').value, model: $('model').value } });
    if (files.some(f => f.rec)) forget();
    once = null; showMore(); await catchUp(); toEnd(); status('');
  } catch (e) {
    attached.push(...files); drawAttached(); if (!theme) $('input').value = text; if (link) shared = link; grow(); status('');
    if (!state.rows.length) { state.conv = null; state.title = ''; } showError(e);
  } finally { $('send').disabled = false; }
}

/* ---- 各画面 ---- */
/** 会話を、両方の言葉のままWordの文書にする。 */
function paperButton() { $('paper').hidden = $('chat').hidden || !!state.run || !spoken(state.rows).some(r => r.role === 'assistant'); }
const TABS = { memory: [['memory', '覚えたこと'], ['mind', 'あなたの言葉'], ['harness', '思考の型']], settings: [['settings', '設定'], ['extensions', '拡張'], ['guide', '使い方']] };
const NAME = { memory: '記憶', files: 'ファイル', schedules: '予約', settings: '設定', interpret: '通訳', study: '復習', search: '検索結果の順位', fix: '文章を直す' };
let goBack = null;
/** 会話のほかの画面に入る。戻る先を1つ覚え、スマホの「戻る」でも戻れるようにする。 */
function enter(title, back = showChat, { bleed = false } = {}) {
  $('chat').hidden = true; $('view').hidden = false; $('view').className = bleed ? 'bleed' : ''; $('paper').hidden = true; $('acts').replaceChildren(); $('title').textContent = title; goBack = back; $('back').hidden = false;
  document.body.classList.remove('menu-open', 'at-home'); if (!history.state?.in) history.pushState({ in: 1 }, '');
}
addEventListener('popstate', () => { if (document.body.classList.contains('menu-open')) document.body.classList.remove('menu-open'); if (goBack && $('chat').hidden) goBack(); });
function showChat() { goBack = null; $('back').hidden = true; $('acts').replaceChildren(); $('view').hidden = true; $('view').replaceChildren(); $('chat').hidden = false; paperButton(); $('title').textContent = state.title || 'Kura'; document.body.classList.remove('menu-open'); document.body.classList.toggle('at-home', !state.rows.length); mark(); }
function mark(name) { document.querySelectorAll('[data-view]').forEach(b => (b.dataset.view === name ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'))); }
async function show(name) {
  const group = Object.keys(TABS).find(k => TABS[k].some(([v]) => v === name)); enter(NAME[group || name]); mark(group || name);
  const tabs = group && el('div', { className: 'tabs' }, ...TABS[group].map(([v, label]) => { const b = btn(label, () => show(v)); if (v === name) b.setAttribute('aria-current', 'true'); return b; }));
  const box = $('view'), me = box.dataset.at = name + Date.now(); box.replaceChildren(...[tabs, p('読み込んでいます', 'note')].filter(Boolean)); if (!state.run) status(''); // 前の画面の知らせを残さない
  const kids = await VIEWS[name](); if (box.dataset.at !== me || box.hidden) return; box.replaceChildren(...[tabs, ...kids].filter(Boolean)); box.scrollTop = 0;
}
const h2 = t => el('h2', { textContent: t }), p = (t, c = '') => el('p', { textContent: t, className: c });
const save = (name, text) => { const a = el('a', { href: URL.createObjectURL(new Blob([text])), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
const saveWord = (name, text) => save(name.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80) + '.docx', toDocx(md(text)));
const sheetView = rows => el('div', { className: 'table' }, el('table', {}, ...rows.slice(0, 500).map((r, i) => el('tr', {}, ...r.map(c => el(i ? 'td' : 'th', { textContent: c }))))));
/** スライドの下見。1枚ずつ、話す内容と並べて出す。 */
const deckView = src => el('ol', { className: 'deck' }, ...slidesOf(src).map(s => el('li', {}, el('div', { className: s.cover ? 'slide cover' : 'slide' }, el('strong', { textContent: s.title }), s.lines.length > 0 && el('ul', {}, ...s.lines.map(l => el('li', { textContent: l.text.replace(/\*\*/g, ''), className: `l${l.level}${l.bullet ? '' : ' plain'}` }))), s.table.length > 0 && sheetView(s.table)), s.notes.length > 0 && el('p', { className: 'note', textContent: '話す内容: ' + s.notes.join('\n') }))));
/** Kuraが作ったアプリを、その場で動かす。誤りが出たら、そのまま直しを頼める。 */
async function openApp(name, html, back) {
  const title = name.replace(/\.html?$/i, ''); enter(title, back, { bleed: true });
  const note = el('p', { className: 'note', hidden: true }), frame = await appFrame(name, html, { onError: t => { note.hidden = false; note.dataset.bad = t; note.textContent = 'アプリの中で誤りが出ました: ' + t; } });
  $('acts').replaceChildren(btn('直してもらう', () => { showChat(); $('input').value = `アプリ「${name}」を直して。${note.dataset.bad ? '出た誤り: ' + note.dataset.bad : '直してほしい所: '}`; grow(); $('input').focus(); }), ic('code', 'プログラムを見る', () => openFile(name, true, () => openFile(name, false, back))), ic('wide', '画面いっぱいに出す', () => frame.requestFullscreen?.()));
  $('view').replaceChildren(note, frame);
}
async function openFile(name, raw, back = $('chat').hidden ? () => show('files').catch(showError) : showChat) {
  const f = await get('files/' + encodeURIComponent(name)); mark('files');
  if (!f) throw new Error('そのファイルはもうありません');
  if (isApp(name) && !raw) return openApp(name, f.content, back);
  enter(name, back);
  const isMd = /\.(md|txt|docx)$/i.test(name), isCsv = /\.(csv|tsv|xlsx)$/i.test(name), isDeck = /\.pptx$/i.test(name), base = name.replace(/\.\w+$/, '');
  const as = isMd ? btn('Wordで保存', () => saveWord(base, f.content), 'primary') : isDeck ? btn('PowerPointで保存', () => save(base + '.pptx', toPptx(f.content)), 'primary') : isCsv ? btn('Excelで保存', () => save(base + '.xlsx', toXlsx(parseCsv(f.content), base)), 'primary') : null;
  $('acts').replaceChildren(...[ic('copy', '文字をコピー', e => copy(e.target, f.content)), as].filter(Boolean));
  $('view').replaceChildren(isMd ? el('div', { className: 'body', innerHTML: md(f.content) }) : isDeck ? deckView(f.content) : isCsv ? sheetView(parseCsv(f.content)) : el('div', { className: 'code' }, el('pre', { textContent: f.content })),
    el('div', { className: 'row tools' }, isMd && btn('印刷 / PDF', () => print()), btn(as ? '元の文字のまま保存' : 'ダウンロード', () => save(name.replace(/\.docx$/i, '.md').replace(/\.pptx$/i, '.md').replace(/\.xlsx$/i, '.csv'), f.content))));
  $('view').scrollTop = 0;
}

/** 今日の利用を、分かる言葉と上限つきで書く。 */
const useText = ({ key, count }) => key === 'browser:sec' ? `ブラウザ操作 ${Math.floor(count / 60)}分${count % 60}秒(1日10分まで)` : key === 'cf-units' ? `Cloudflare AI ${count.toLocaleString()}単位(1日1万まで)` : key.startsWith('search:') ? `検索(${key.slice(7)}) ${count}回` : `${key.split('/').at(-1)} ${count}回`;
const { views: EXTRA, quizFrom } = extraViews({ el, btn, p, h2, ask, status, show, save, copy, showError });
const VIEWS = {
  ...EXTRA,
  async mind() {
    const [cases, tries, texts] = await Promise.all(['cases', 'practices', 'texts'].map(get)), reload = () => show('mind');
    const active = cases.filter(c => c.status === 'active'), waiting = cases.filter(c => c.status === 'candidate');
    const judged = tries.filter(t => t.closer), n = k => judged.filter(t => t.closer === k).length;
    const area = (label, className = 'short') => el('textarea', { placeholder: label, ariaLabel: label, className });
    const drop = (kind, x, text) => btn('消す', async () => { if (await ask(`これを完全に消します。元に戻せません。\n\n${text}`, { yes: '消す' })) { await del(`${kind}/${x.id}`); await reload(); } }, 'danger');
    const set = (kind, x, status, label, cls) => btn(label, () => patch(`${kind}/${x.id}`, { status }).then(reload), cls);
    const contextBox = c => {
      const x = area('どんな場・立場・目的での考えか'), y = area('当てはまらない場合(例: 親しい人の相談に乗るとき)'); x.value = c.context; y.value = c.limits;
      return el('details', { className: 'note' }, el('summary', { textContent: '文脈を直す' }), x, y, el('div', { className: 'row' }, btn('文脈を保存', () => patch('cases/' + c.id, { context: x.value, limits: y.value }).then(reload))));
    };
    const caseItem = c => el('li', { className: c.status === 'off' ? 'off' : '' }, el('strong', { textContent: c.inference }), p('文脈: ' + (c.context || '未記入'), c.context ? '' : 'guess'), c.limits && p('当てはまらない場合: ' + c.limits), p(c.situation, 'note'), c.reasons && p('理由: ' + c.reasons), c.rejected && p('捨てた可能性: ' + c.rejected), c.quote && el('p', {}, el('span', { className: 'you-said', textContent: c.quote })), contextBox(c),
      el('div', { className: 'row' }, c.status === 'candidate' ? set('cases', c, 'active', '私の考えで合っている', 'primary') : c.status === 'active' ? set('cases', c, 'off', '使わない') : set('cases', c, 'active', '使う'), drop('cases', c, c.inference)));

    const stage = el('div');
    const start = btn('場面を出す', async () => {
      stage.replaceChildren(p('場面を考えています')); let t;
      try { t = await newPractice(); } catch (e) { stage.replaceChildren(start); throw e; }
      const inf = area('何が起きていると思うか'), why = area('そう思う理由'), not = area('考えたけれど捨てた可能性(あれば)'), lim = area('こういう場合なら違う考え方をする(あれば)');
      stage.replaceChildren(el('p', { className: 'scene', textContent: t.situation }), t.mind ? p('Kuraは、あなたの答えの予想をもう書き終えています。答えたあとに見せます。', 'note') : p(t.total ? `今ある記録${t.total}件に、この場面と文脈が合うものはありません。今回は予想せず、新しい実例として記録します。` : '記録がたまると、文脈の合う場面でKuraがあなたの答えを予想し始めます。', 'note'), inf, why, not, lim,
        el('div', { className: 'row' }, btn('答える', async () => {
          if (!inf.value.trim()) return inf.focus();
          const mine = { inference: inf.value, reasons: why.value, rejected: not.value, limits: lim.value };
          await savePractice(t, mine);
          if (!t.mind) return reload();
          const order = Math.random() < .5 ? ['mind', 'base'] : ['base', 'mind'];
          const judge = (label, v) => btn(label, async () => { await savePractice(t, mine, v); await reload();
            status(v === 'mind' ? 'あなたの記録を使った予想でした' : v === 'base' ? '記録を使わない予想でした' : '判定を保存しました'); });
          stage.replaceChildren(el('p', { className: 'scene', textContent: t.situation }), p('あなたの答え: ' + mine.inference), el('div', { className: 'guesses' }, ...order.map((k, i) => el('div', {}, el('h3', { textContent: `予想${'AB'[i]}` }), el('div', { className: 'body', innerHTML: md(t[k]) })))),
            p('考え方があなたに近いのはどちらですか。片方だけが、あなたの記録を見て書かれています。'), el('div', { className: 'row' }, judge('Aが近い', order[0]), judge('Bが近い', order[1]), judge('同じくらい', 'same'), judge('どちらも違う', 'neither')));
        }, 'primary'), btn('別の場面にする', () => start.onclick({ currentTarget: start }))));
    }, 'primary');
    stage.append(start);
    const s = area('どんな状況だったか'), i = area('どう推論したか'), r = area('理由'), x = area('捨てた可能性(あれば)'), cx = area('どんな場・立場・目的での考えか'), li = area('当てはまらない場合(あれば)');
    const tt = el('input', { placeholder: '題名', ariaLabel: '文章の題名' }), tn = el('input', { placeholder: '補足(いつ、誰に向けて書いたかなど。なくても可)', ariaLabel: '文章の補足' }), tb = area('文章をそのまま貼り付けてください。対話なら、自分の言葉を「私｜」、相手を「相手｜」、AIを「AI｜」で始めると、誰の言葉か見分けます', '');
    const tf = el('input', { type: 'file', accept: '.txt,.md,.pdf', multiple: true, ariaLabel: '文章のファイル', onchange: async () => { try { for (const f of tf.files) await post('texts/' + uid(), { title: f.name.replace(/\.\w+$/, ''), body: (await readFile(f, status)).text }); status(''); await reload(); } catch (e) { showError(e); } } });
    const textItem = t => el('li', { className: t.status === 'off' ? 'off' : '' }, el('strong', { textContent: t.title }), p(`${t.body.length.toLocaleString()}字${t.note ? '、' + t.note : ''}${t.status === 'off' ? '(使っていません)' : ''}`, 'note'), el('details', { className: 'note' }, el('summary', { textContent: '原文を読む' }), el('div', { className: 'outline', textContent: t.body })),
      el('div', { className: 'row' }, t.status === 'active' ? set('texts', t, 'off', '使わない') : set('texts', t, 'active', '使う'), drop('texts', t, t.title)));
    // 議論から学んだ組。学んでいる途中なら、進み具合を出しながら増えていく
    const learnt = el('div'), WHO = { AI: 'AIの言葉', 相手: '相手の言葉', Kura: 'Kuraの答え' };
    const drawLearnt = async () => {
      const [list, now] = await Promise.all([get('pairs'), get('texts')]), by = new Map(), open = new Set([...learnt.querySelectorAll('details[open]')].map(d => d.dataset.src));
      for (const x of list) { const k = x.src.startsWith('c:') ? 'c' : x.src; by.set(k, [...(by.get(k) || []), x]); }
      const next = now.filter(t => t.status === 'active').map(t => ({ t, n: exchanges(t.body).length })).find(x => x.t.learned < x.n), used = list.filter(x => x.status === 'active').length;
      const item = x => el('li', { className: x.status === 'off' ? 'off' : '' }, p(`${WHO[x.who] || x.who}: ${x.part}`, 'note'), el('p', {}, el('span', { className: 'you-said', textContent: x.reply })), x.diff && p(`どう違ったか(Kuraの読み取り): ${x.diff}`, 'guess'), el('div', { className: 'row' }, btn(x.status === 'off' ? '使う' : '組が違うので使わない', async () => { await patch('pairs/' + encodeURIComponent(x.id), { status: x.status === 'off' ? 'active' : 'off' }); await drawLearnt(); })));
      learnt.replaceChildren(h2(`議論から学んだこと(${used}組)`), p('議論で返した言葉は、全部ここに残り、話すたびに読みます。', 'note'),
        ...[next ? p(`いま学んでいます: 「${next.t.title}」のやり取り ${next.t.learned + 1}/${next.n}`, 'guess') : null].filter(Boolean),
        ...[...by].map(([k, l]) => { const d = el('details', {}, el('summary', { textContent: `${k === 'c' ? 'Kuraとの会話' : `「${l[0].title}」`} ${l.length}組` }), el('ul', { className: 'list' }, ...l.map(item))); d.dataset.src = k; d.open = open.has(k); return d; }));
      if (next) setTimeout(() => learnt.isConnected && drawLearnt().catch(() => {}), 5000);
    };
    await drawLearnt();
    // ほかのAIとの過去の会話。AIには読ませず、専用モデルの訓練の材料として取っておく
    const outside = el('div'), talkFile = el('input', { type: 'file', accept: '.zip,.json', multiple: true, ariaLabel: 'ChatGPTやClaudeの書き出しファイル', onchange: async () => { const files = [...talkFile.files]; talkFile.disabled = true; try { await takeIn(files); } catch (e) { showError(e); } finally { talkFile.disabled = false; talkFile.value = ''; } } });
    const takeIn = async files => {
      let box = [], size = 0, saved = 0, last = { all: 0, kept: 0 }; const say = () => status(`会話を取り出しています(${last.all}件を見て、${saved}件を保存)`);
      const flush = async () => { if (!box.length) return; await post('talks', { list: box }); saved += box.length; box = []; size = 0; say(); };
      say();
      for await (const t of past(files, c => { last = c; if (c.all % 50 === 0) say(); })) { const n = t.body.reduce((a, r) => a + r[1].length, 0); if (box.length >= 40 || (box.length && size + n > 400000)) await flush(); box.push(t); size += n; }
      await flush(); await drawOutside();
      if (!last.all) throw new Error('会話が見つかりませんでした。ChatGPTかClaudeから届いたzipを、そのまま選んでください');
      status(`${last.all}件のうち、あなたがAIの答えに返している${last.kept}件を保存しました。訓練に使うのは、このうち「使う」を押したものだけです`);
    };
    const drawOutside = async (most = 30, word = '') => {
      const list = await get('talks'), hit = list.filter(t => t.title.includes(word)), used = list.filter(t => t.status === 'active');
      const find = el('input', { type: 'search', placeholder: '題名で探す', ariaLabel: '過去の会話を題名で探す', value: word, onchange: () => drawOutside(30, find.value.trim()).catch(showError) });
      const item = t => { const box = el('div', { className: 'outline' }), again = () => drawOutside(most, word);
        return el('li', {}, el('strong', { textContent: t.title }), p(`${t.app}、${t.at ? fmt(t.at) + '、' : ''}あなたの返し${t.turns}回`, 'note'), t.status === 'active' && p('訓練に使います', 'guess'),
          el('details', { className: 'note', ontoggle: async e => { if (!e.currentTarget.open || box.textContent) return; box.textContent = '読み込んでいます'; try { box.textContent = JSON.parse((await get('talks/' + t.id)).body).map(([w, s]) => (w ? t.app : 'あなた') + '｜' + s).join('\n\n'); } catch (x) { box.textContent = x.message; } } }, el('summary', { textContent: '読む' }), box),
          el('div', { className: 'row' }, btn(t.status === 'off' ? '使う' : 'やっぱり使わない', async () => { await patch('talks/' + t.id, { status: t.status === 'off' ? 'active' : 'off' }); await again(); }), btn('消す', async () => { if (await ask(`Kuraに取り込んだこの会話を消します。${t.app}の側には残ります。\n\n${t.title}`, { yes: '消す' })) { await del('talks/' + t.id); await again(); } }, 'danger'))); };
      outside.replaceChildren(h2(`ほかのAIとの会話${list.length ? `(${list.length}件のうち、使うのは${used.length}件)` : ''}`), p('ChatGPTやClaudeでした議論を、あなた専用のモデルの材料にできます。使うのは「使う」を押した会話だけで、AIには送りません。意見をぶつけ合った会話だけを選んでください。', 'note'),
        el('details', {}, el('summary', { textContent: '取り込み方' }), el('ol', {},
          el('li', {}, '書き出しを頼みます。片方だけでもかまいません。', el('ul', {}, el('li', { textContent: 'ChatGPT: 設定 → データ管理 → データのエクスポート → エクスポート(スマホのアプリでもできます)' }), el('li', { textContent: 'Claude: 設定 → プライバシー → データのエクスポート(パソコンの画面だけ。スマホのアプリではできません)' }))),
          el('li', { textContent: 'メールで届いたリンクから、ファイル(zip)を保存します。リンクは24時間で切れます。ChatGPTは、届くまで最大7日かかることがあります。' }),
          el('li', { textContent: 'そのzipを、開かずに下から選びます。複数あれば、まとめて選べます。' })), p('中身はこの端末の中で読み、会話の文字だけをあなたのKuraに保存します。画像や登録情報は保存しません。同じファイルを2回入れても、重なりません。', 'note')),
        el('div', { className: 'row' }, talkFile),
        ...(list.length ? [el('div', { className: 'row' }, find, btn('全部消す', async () => { if (await ask(`取り込んだ${list.length}件を、Kuraから全部消します。ChatGPTやClaudeの側には残ります。`, { yes: '全部消す' })) { await del('talks/all'); await drawOutside(); } }, 'danger')), el('ul', { className: 'list' }, ...hit.slice(0, most).map(item)), hit.length > most && btn(`ほかに${hit.length - most}件`, () => drawOutside(most + 100, word))].filter(Boolean) : []));
    };
    await drawOutside();
    const library = [learnt, h2(`あなたの文章(${texts.length}本)`), p('原文のまま保存します。人の気持ちや迷いごとの相談では、AIがこの全文を読んでから話します。', 'note'), el('ul', { className: 'list' }, ...texts.map(textItem)),
      el('details', {}, el('summary', { textContent: '文章を足す' }), p('文章は、Googleなどの無料のAIに送って読ませます。提供元の改善に使われることがあるので、出したくない名前や事情は消してから足してください。「使わない」にした文章は送りません。', 'note'), el('div', { className: 'row' }, tt, tn), tb, el('div', { className: 'row' }, btn('原文のまま保存', async () => { await post('texts/' + uid(), { title: tt.value, note: tn.value, body: tb.value }); await reload(); }, 'primary'), 'またはファイルから(PDF、.txt、.md)', tf))];
    const extra = [p('あなたの推論の実例をためて、「あなたならどう考えるか」を学ばせます。答えが1つに決まらない相談のとき、今の状況と文脈が合う実例だけが使われます。合うものがなければ使いません。'),
      h2('場面を読んで推論する'), stage,
      h2('どれくらい似てきたか'), p(judged.length ? `判定${judged.length}回のうち、記録を使った予想が近い ${n('mind')}回、使わない予想が近い ${n('base')}回、同じくらい ${n('same')}回、どちらも違う ${n('neither')}回。${judged.length < 20 ? '20回ほどたまるまでは、偶然の差と区別できません。' : ''}` : 'まだ判定がありません。記録を使った予想と使わない予想を伏せて見比べ、近いほうをあなたが選びます。'),
      waiting.length && h2(`見つけた推論(確認待ち${waiting.length}件)`), waiting.length && p('会話や、あなたの文章から拾ったものです。言い換えが違うものは「消す」を押してください。認めるまで使いません。', 'note'), waiting.length > 1 && el('div', { className: 'row' }, btn(`残り${waiting.length}件をすべて認める`, async () => { for (const c of waiting) await patch('cases/' + c.id, { status: 'active' }); await reload(); })), waiting.length && el('ul', { className: 'list' }, ...waiting.map(caseItem)),
      h2(`推論の記録(${active.length}件)`), el('details', {}, el('summary', { textContent: '自分で書き足す' }), cx, s, i, r, x, li, el('div', { className: 'row' }, btn('記録する', async () => {
        if (!s.value.trim() || !i.value.trim()) throw new Error('状況と推論を書いてください');
        await post('cases', { cases: [{ situation: s.value, inference: i.value, reasons: r.value, rejected: x.value, context: cx.value, limits: li.value, source: 'manual' }] }); await reload(); }, 'primary'))),
      el('ul', { className: 'list' }, ...cases.filter(c => c.status !== 'candidate').map(caseItem))].filter(Boolean);
    const far = await get('progress').catch(() => null);
    return [far && p(progressText(far) + (far.replies ? '作り直す前に、どの議論を使うかをお見せして確かめます。' : '')), ...library, outside, el('details', {}, el('summary', { textContent: '架空の場面で試す・実例を手で足す(やらなくてよい)' }), ...extra)];
  },

  /** その場の通訳。話している途中から、相手の言葉へ、日本語へ、両方向に訳す。 */
  async interpret() {
    const tongues = await get('translate'), pick = el('select', { ariaLabel: '相手の言葉' }, ...Object.entries(tongues).filter(([k]) => k !== 'ja').map(([k, v]) => el('option', { value: k, textContent: v }))), sound = el('select', { ariaLabel: '訳した声' }, ...[['wait', '話し終えたら出す(向かい合って話すとき)'], ['both', '同時に出す(イヤホンのとき)'], ['none', '出さない(字幕だけ)']].map(([value, textContent]) => el('option', { value, textContent }))), state = el('p', { className: 'note', role: 'status' }), list = el('ul', { className: 'list pairs' }), said = []; pick.value = localStorage.getItem('kura-tr') || 'en'; sound.value = localStorage.getItem('kura-tr-voice') || 'wait'; if (!sound.value) sound.value = 'wait'; let live = null, stream = null, awake = null;
    const end = () => { live?.stop(); live = null; stream?.getTracks().forEach(t => t.stop()); stream = null; awake?.release().catch(() => {}); awake = null; go.textContent = '通訳を始める'; pick.disabled = false; state.textContent = said.length ? '止めました。' : ''; keep.hidden = !said.length; };
    const go = btn('通訳を始める', async () => {
      if (live || stream) return end(); unlock(); const other = pick.value; localStorage.setItem('kura-tr', other);
      if (!localStorage.getItem('kura-tr-ok')) { if (!await ask('マイクの声を、Googleの無料のAIに送って訳します。録音は残しません。無料の範囲で送った声は、Googleの改善に使われることがあります。\n\n相手がいるときは、訳すことを先に伝えてください。', { yes: '始める' })) return; localStorage.setItem('kura-tr-ok', '1'); unlock(); }
      stream = await openMic(); go.textContent = '止める'; pick.disabled = true; keep.hidden = true; navigator.wakeLock?.request('screen').then(w => { stream ? (awake = w) : w.release(); }, () => {});
      try {
        live = await interpret({ stream, ac: audio(), out: speaker(), langs: [other, 'ja'], voice: sound.value, ticket: to => post('translate', { to }), onLevel: () => {}, onState: s => { state.textContent = { join: 'つないでいます', listen: '聞いています。どちらの言葉で話しても訳します', speak: '訳した声を出しています' }[s]; if (!go.isConnected) end(); },
          onRow: r => { let li = list.querySelector(`[data-id="${r.id}"]`); if (!li) { li = el('li', {}, el('p', { className: 'said' }), el('p', { className: 'told' })); li.dataset.id = r.id; list.prepend(li); said.push(r); } said[said.findIndex(x => x.id === r.id)] = r; li.children[0].textContent = r.from; li.children[1].textContent = r.text; li.children[1].lang = r.to; } });
        const bad = await live.done; if (bad) throw bad;
      } finally { end(); }
    }, 'primary');
    const keep = btn('会話の記録として保存', async () => { const name = `通訳 ${new Date().toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/[/:]/g, '-')}.md`; await post('files/' + encodeURIComponent(name), { content: `# 通訳の記録(${tongues[pick.value]})\n\n` + said.map(r => `- ${r.from}\n  - ${r.text}`).join('\n') }); status(`「${name}」に保存しました`); }); keep.hidden = true;
    sound.onchange = () => { localStorage.setItem('kura-tr-voice', sound.value); live?.voice(sound.value); };
    return [el('div', { className: 'pair' }, el('label', {}, '相手の言葉', pick), el('label', {}, '訳した声', sound)), go, state, list, keep];
  },

  async extensions() {
    const [{ list, presets }, crafts] = await Promise.all([get('extensions'), get('crafts')]), reload = () => show('extensions'), have = new Set(list.map(e => e.url));
    const name = el('input', { placeholder: '名前', ariaLabel: '名前' }), url = el('input', { type: 'url', placeholder: 'https://…/mcp', ariaLabel: 'URL' });
    const add = (n, u) => post('extensions', { name: n, url: u }).then(async r => { await reload(); status(`${n} を追加しました(道具${r.tools}個)`); });
    const made = [h2('Kuraが自分で作った道具'), crafts.length ? el('ul', { className: 'list' }, ...crafts.map(c => el('li', { className: c.enabled ? '' : 'off' }, el('strong', { textContent: c.title }), p(c.about), p(`読む相手: ${c.hosts.join('、')}。使った回数 ${c.uses}${c.fails ? `。続けて${c.fails}回失敗` : ''}`, 'note'), el('details', {}, el('summary', { textContent: '中身を見る' }), el('pre', { textContent: c.code })),
      el('div', { className: 'row' }, btn('使ってみる', () => { $('input').value = `「${c.title}」の道具を使って、`; showChat(); $('input').focus(); }), btn(c.enabled ? '止める' : '使う', () => patch('crafts/' + c.name, { enabled: !c.enabled }).then(reload)), btn('消す', async () => { if (await ask(`「${c.title}」を消しますか？`, { yes: '消す' })) await del('crafts/' + c.name).then(reload); }, 'danger'))))) : p('まだありません。「〇〇をいつでも調べられる道具を作って」と頼むと作ります。', 'note')];
    return [...made, h2('つないでいる外部のツール'), p('調べる言葉は、相手のサービスに送られます。読むだけの道具だけを使います。', 'note'), list.length ? el('ul', { className: 'list' }, ...list.map(e => el('li', { className: e.enabled ? '' : 'off' }, el('strong', { textContent: e.name }), el('details', { className: 'note' }, el('summary', { textContent: `道具 ${e.tools.length}個` }), p(e.tools.map(t => t.name + (t.read ? '' : '(使いません)')).join('、'), 'note')),
        el('div', { className: 'row' }, btn(e.enabled ? '止める' : '使う', () => patch('extensions/' + e.id, { enabled: !e.enabled }).then(reload)), btn('外す', () => del('extensions/' + e.id).then(reload), 'danger'))))) : p('まだありません。', 'note'),
      h2('無料で追加できるもの'), el('ul', { className: 'list' }, ...presets.filter(x => !have.has(x.url)).map(x => el('li', {}, el('strong', { textContent: x.name }), p(x.about, 'note'), el('div', { className: 'row' }, btn('追加', () => add(x.name, x.url), 'primary'))))),
      h2('ほかのMCPサーバーをつなぐ'), p('ログイン不要で公開されているものに対応しています。', 'note'), el('div', { className: 'row' }, name, url, btn('追加', () => add(name.value, url.value), 'primary'))];
  },

  async schedules() {
    const [list, pages] = await Promise.all([get('schedules'), get('watches')]), reload = () => show('schedules'), D = '日月火水木金土', at = t => new Date(t).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' });
    const when = s => ({ once: s.date, daily: '毎日', weekdays: '平日', weekly: `毎週${D[s.dow]}曜` }[s.kind] + ` ${s.hour}:${String(s.minute).padStart(2, '0')}`);
    const title = el('input', { placeholder: '名前', ariaLabel: '名前' }), body = el('textarea', { className: 'short', placeholder: 'その時にやってほしいこと', ariaLabel: 'やってほしいこと' }), plain = el('input', { type: 'checkbox', onchange: () => { body.placeholder = plain.checked ? '添えるメモ(なくても可)' : 'その時にやってほしいこと'; } });
    const link = el('input', { type: 'url', placeholder: '見るページのリンク', ariaLabel: '見るページのリンク' }), look = el('input', { placeholder: '気にしていること(例: 値段が下がること。なくても可)', ariaLabel: '気にしていること' });
    const kind = el('select', { ariaLabel: 'いつ' }, ...[['daily', '毎日'], ['weekdays', '平日'], ['weekly', '毎週'], ['once', '1回だけ']].map(([value, t]) => el('option', { value, textContent: t })));
    const dow = el('select', { ariaLabel: '曜日', hidden: true }, ...[...D].map((t, value) => el('option', { value, textContent: t + '曜' }))), date = el('input', { type: 'date', ariaLabel: '日付', hidden: true }), time = el('input', { type: 'time', value: '07:30', ariaLabel: '時刻' });
    kind.onchange = () => { dow.hidden = kind.value !== 'weekly'; date.hidden = kind.value !== 'once'; };
    return [
      list.length ? el('ul', { className: 'list' }, ...list.map(s => el('li', { className: s.enabled ? '' : 'off' }, el('strong', { textContent: s.title + (s.plain ? '(知らせるだけ)' : '') }), p(`${when(s)}${s.enabled ? `(次は ${new Date(s.next_at).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' })})` : '(停止中)'}`), s.prompt !== s.title && p(s.prompt, 'note'),
        el('div', { className: 'row' }, btn(s.enabled ? '止める' : '再開する', () => patch('schedules/' + s.id, { enabled: !s.enabled }).then(reload)), btn('消す', async () => { if (await ask(`予約「${s.title}」を消します。元に戻せません。`, { yes: '消す' })) { await del('schedules/' + s.id); await reload(); } }, 'danger'))))) : p('まだありません。会話で「毎朝7時に○○を調べて」「明日9時に薬と知らせて」と頼んでも入ります。', 'note'),
      h2('予約を入れる'), el('div', { className: 'row' }, title), el('label', { className: 'check' }, plain, '知らせるだけ'), body, el('div', { className: 'row' }, kind, dow, date, time, btn('予約する', async () => {
        const [hour, minute] = time.value.split(':').map(Number);
        await post('schedules', { title: title.value, prompt: body.value, plain: plain.checked, kind: kind.value, hour, minute, dow: Number(dow.value), date: date.value }); await reload(); }, 'primary')),
      h2('変わったら知らせるページ'), p('1日4回見に行きます。ログインが要るページは見られません。', 'note'),
      ...(pages.length ? [el('ul', { className: 'list' }, ...pages.map(w => el('li', { className: w.enabled ? '' : 'off' }, el('strong', {}, el('a', { href: w.url, target: '_blank', rel: 'noopener noreferrer', textContent: w.title })), p(w.look ? '気にしていること: ' + w.look : '', 'note'), p(`${w.last ? `${at(w.checked)}: ${w.last}` : 'まだ見ていません'}${w.enabled ? `(次は ${at(w.next_at)})` : '(停止中)'}`, 'note'),
        el('div', { className: 'row' }, btn(w.enabled ? '止める' : '再開する', () => patch('watches/' + w.id, { enabled: !w.enabled }).then(reload)), btn('消す', async () => { if (await ask(`「${w.title}」の見張りを消します。元に戻せません。`, { yes: '消す' })) { await del('watches/' + w.id); await reload(); } }, 'danger')))))] : []),
      el('div', { className: 'row' }, link, look, btn('見張る', async () => { const w = await post('watches', { url: link.value.trim(), look: look.value }); await reload(); status(w.devices ? '見張りを始めました' : '見張りを始めました。「設定」で通知を入れると、この端末に届きます'); }, 'primary'))];
  },

  async search() {
    const q = el('input', { type: 'search', placeholder: '調べる検索語', ariaLabel: '調べる検索語' }), out = el('div');
    const link = r => el('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer', textContent: r.title });
    const go = async word => {
      if (word) q.value = word;
      if (!q.value.trim()) return;
      out.replaceChildren(p('検索結果と上位ページの構成を調べています'));
      const r = await serpExplore(q.value).catch(e => { out.replaceChildren(); throw e; });
      const words = list => el('div', { className: 'row' }, ...list.map(w => btn(w, () => go(w))));
      const asText = `検索語「${r.query}」の検索結果を分析してください。\n\n${r.serp ? 'Googleの順位' : '検索結果(Googleの順位ではない)'}:\n${r.results.map((x, i) => `${i + 1}. ${x.title} ${x.url}`).join('\n')}\n\n関連する質問: ${(r.serp?.questions || []).map(x => x.q).join(' / ') || '取得なし'}\n検索候補: ${r.suggestions.join(' / ') || '取得なし'}\n\n上位ページの見出し:\n${r.outlines.map(o => `【${o.title}】\n${o.error || o.headings.join('\n')}`).join('\n\n')}`;
      out.replaceChildren(...[
        el('div', { className: 'row' }, btn('この結果をAIに分析させる', () => { newConv(); $('input').value = asText; grow(); }, 'primary'),
          el('a', { href: 'https://www.google.com/search?hl=ja&gl=jp&q=' + encodeURIComponent(r.query), target: '_blank', rel: 'noopener noreferrer', textContent: 'Googleで開く' })),
        p(`検索元: ${r.engines.join('、') || 'なし'}${r.failed.length ? `(失敗: ${r.failed.join('、')})` : ''}`, 'note'), r.note && p(r.note, 'guess'),
        r.suggestions.length && h2('一緒に検索される言葉'), r.suggestions.length && words(r.suggestions),
        r.serp?.questions?.length && h2('関連する質問'), r.serp?.questions?.length && el('ul', { className: 'list' }, ...r.serp.questions.map(x => el('li', {}, el('strong', { textContent: x.q }), p(x.a || '')))),
        r.serp?.related?.length && h2('関連する検索'), r.serp?.related?.length && words(r.serp.related),
        h2(r.serp ? 'Googleの順位' : '検索結果(Googleの順位ではありません)'), el('ol', {}, ...r.results.map(x => el('li', {}, link(x), p(x.text || '', 'note')))),
        h2('上位ページの構成'), ...r.outlines.map(o => el('details', {}, el('summary', { textContent: `${o.title}${o.error ? '' : `(本文 約${o.chars.toLocaleString()}字)`}` }), el('div', { className: 'outline', textContent: o.error || o.headings.join('\n') || '見出しがありません' }))),
      ].filter(Boolean));
    };
    const b = btn('調べる', () => go(), 'primary');
    q.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) b.click(); };
    return [el('div', { className: 'row' }, q, b), out];
  },

  async memory() {
    const all = await get('memories'), box = el('ul', { className: 'list' }), old = el('ul', { className: 'list' });
    const filter = el('input', { type: 'search', placeholder: '記憶を絞り込む', ariaLabel: '記憶を絞り込む' });
    const text = el('input', { placeholder: '覚えてほしいこと', ariaLabel: '覚えさせたいこと' }), kind = el('select', { ariaLabel: '種類' }, ...Object.entries(KIND).map(([value, t]) => el('option', { value, textContent: t })));
    const reload = () => show('memory');
    const item = m => el('li', { className: m.status === 'active' ? '' : 'off' }, el('div', { textContent: m.text }),
      el('div', { className: 'row note' }, `${KIND[m.kind]}、${fmt(m.updated)}`, m.basis === 'inferred' && el('span', { textContent: '推測' }),
        m.basis === 'inferred' && m.status === 'active' && btn('合っている', () => patch('memories/' + m.id, { basis: 'stated' }).then(reload)),
        m.status === 'active' ? btn('使わない', () => patch('memories/' + m.id, { status: 'off' }).then(reload)) : btn('使う', () => patch('memories/' + m.id, { status: 'active' }).then(reload)),
        btn('完全に消す', async () => { if (await ask(`この記憶を完全に消します。元に戻せません。\n\n${m.text}`, { yes: '消す' })) { await del('memories/' + m.id); await reload(); } }, 'danger')));
    const paint = () => { const f = all.filter(m => m.text.includes(filter.value.trim())); box.replaceChildren(...f.filter(m => m.status === 'active').map(item)); old.replaceChildren(...f.filter(m => m.status !== 'active').map(item)); };
    filter.oninput = paint; paint();
    return [
      el('div', { className: 'row' }, text, kind, btn('覚える', async () => { await post('memories', { ops: [{ kind: kind.value, text: text.value, basis: 'stated' }] }); await reload(); }, 'primary')),
      all.length > 12 && el('div', { className: 'row' }, filter), box.children.length ? box : p('まだありません。話すと、ここに増えていきます。', 'note'), old.children.length && el('details', {}, el('summary', { textContent: `使っていないもの ${old.children.length}件` }), old)];
  },

  async harness() {
    await loadHarnesses();
    let id = null;
    const name = el('input', { placeholder: '型の名前', ariaLabel: '型の名前' }), body = el('textarea', { placeholder: '考え方の手順、守ること、答えの形などを、そのまま貼り付けてください', ariaLabel: '型の内容' });
    const file = el('input', { type: 'file', accept: '.md,.txt,.json,.yaml,.yml', multiple: true, ariaLabel: '型のファイル', onchange: async () => {
      for (const f of file.files) await post('harnesses/' + uid(), { name: f.name.replace(/\.\w+$/, ''), body: await f.text() });
      await show('harness');
    } });
    return [p('考え方の手順や、答えの形を登録しておくと、入力欄の「＋」で選んだときだけ使います。AIが書き換えることはありません。', 'note'),
      el('ul', { className: 'list' }, ...state.harnesses.map(h => el('li', {}, el('strong', { textContent: h.name }), p(h.body.slice(0, 160) + (h.body.length > 160 ? '…' : ''), 'note'),
        el('div', { className: 'row' }, btn('編集', () => { id = h.id; name.value = h.name; body.value = h.body; name.focus(); }), btn('書き出す', () => save(h.name + '.md', h.body)),
          btn('削除', async () => { if (await ask(`「${h.name}」を削除します。元に戻せません。`, { yes: '削除' })) { await del('harnesses/' + h.id); await show('harness'); } }, 'danger'))))),
      h2('型を登録する'), el('div', { className: 'row' }, name), body,
      el('div', { className: 'row' }, btn('保存', async () => { await post('harnesses/' + (id || uid()), { name: name.value, body: body.value }); await show('harness'); }, 'primary')),
      h2('ファイルから読み込む'), file];
  },

  async files() {
    const list = await get('files'), group = [['アプリ', list.filter(f => isApp(f.name))], ['文書など', list.filter(f => !isApp(f.name))]].filter(([, l]) => l.length);
    const row = f => el('li', {}, el('button', { type: 'button', className: 'open', onclick: () => openFile(f.name).catch(showError) }, el('strong', { textContent: f.name.replace(/\.html?$/i, '') }), el('span', { textContent: fmt(f.created) + (f.versions > 1 ? `、${f.versions}回目の版` : '') })),
      ic('close', `「${f.name}」を削除`, async () => { if (await ask(`「${f.name}」を${f.versions > 1 ? `全${f.versions}版とも` : ''}削除します。元に戻せません。`, { yes: '削除' })) { await del('files/' + encodeURIComponent(f.name)); await show('files'); } }));
    return list.length ? group.flatMap(([t, l]) => [group.length > 1 && h2(t), el('ul', { className: 'list shelf' }, ...l.map(row))]) : [p('まだありません。「〇〇ができるアプリを作って」「〇〇のレポートを書いて」のように頼むと、ここに残ります。')];
  },

  guide() {
    const say = (q, ...a) => el('details', {}, el('summary', { textContent: q }), ...a.map(t => p(t)));
    return [p('選ばずに、下の欄に書くだけで大丈夫です。会話で返すか、調べて作るかは、Kuraが決めます。'),
      h2('言い方の例'), el('div', { className: 'table' }, el('table', {}, ...[['友達の一言が引っかかってる', '2〜3文で返します'], ['それって違うんじゃない？', '議論として受けます。返しは、その場で覚えます'], ['〇〇と〇〇を調べて比較して', '調べてまとめます。画面を閉じても進みます'], ['(YouTubeのリンク) 要点をまとめて', '最後まで見て、時刻つきで答えます'], ['〇〇ができるアプリを作って', '作ったら、その場で使えます'], ['〇〇のレポートを出典つきで書いて', 'Wordで保存できます'], ['毎朝7時に、〇〇を知らせて', '決めた時間に動きます']].map(r => el('tr', {}, ...r.map(t => el('td', { textContent: t })))))),
      h2('困ったとき'),
      say('返事がずれている', 'そのまま言い返してください。どう違ったのかを確かめてから答え直し、その違いを覚えます。返事の下の「違う」から書くこともできます。'),
      say('声が途切れる、自分の声で止まる', 'イヤホンを使ってください。声の会話はすぐ返すぶん、文字ほど深くは考えません。大事な話は「じっくり考えて返す」を押すか、文字で続けてください。'),
      say('知らせが届かない', '「設定」で通知を入れてください。iPhoneでは、ホーム画面に追加したKuraから押します。止めるときは「予約」の画面から。'),
      say('録音したい', '入力欄の「＋」から「録音する」を押します。その場に出る文字は下書きで、終わってから聞き直してまとめます。録っている間は画面を開いたままにしてください。録音済みのファイルは200MBまで渡せます。'),
      say('ほかのアプリからリンクを送りたい', 'Androidとパソコンでは、Kuraをホーム画面に追加すると、「共有」から送れます。iPhoneでは、リンクをコピーして貼ってください。'),
      say('会話を文書にしたい', '会話の右上の、紙の印を押すとWordになります。'),
      say('頼んでもしないこと', 'ログイン、購入、申し込み、送信はしません。その手前まで進めて、あとはあなたに渡します。サイトの操作は1日10分までです。')];
  },

  async settings() {
    const s = state.status = await get('status');
    const saveKeys = async () => {
      const body = {}; $('view').querySelectorAll('[data-key]').forEach(i => { if (i.value.trim()) body[i.dataset.key] = i.value; });
      if (!Object.keys(body).length) return;
      await post('keys', body); await boot(); await show('settings'); status('キーを保存しました');
    };
    const field = (k, label, note, href) => { const i = el('input', { type: 'password', autocomplete: 'off', placeholder: s.keys[k] ? '登録済み(変更するときだけ入力)' : '未登録', ariaLabel: label }); i.dataset.key = k; i.onpaste = () => setTimeout(() => saveKeys().catch(showError)); // 貼り付けたらすぐ保存する
      return el('div', { className: 'field' }, el('span', { textContent: label }), i, el('div', { className: 'note' }, note + ' ', el('a', { href, target: '_blank', rel: 'noopener noreferrer', textContent: 'キーを取得' }), s.keys[k] && ' ', s.keys[k] && btn('登録を消す', async () => { await post('keys', { [k]: '' }); await boot(); await show('settings'); }))); };
    const fields = [h2('AI(1つ以上)'),
      p('キーは貼り付けると自動で保存されます。支払い方法を登録していないアカウントのキーだけを使ってください。無料の範囲で送った内容は、提供元の学習や改善に使われることがあります。', 'note'),
      field('gemini', 'Gemini', '課金を有効にしていないプロジェクトのキーを使います。', 'https://aistudio.google.com/apikey'),
      field('openrouter', 'OpenRouter', 'じっくり考えるAIに、GLM-5.3を足します。1日50回まで無料、カード不要。送った文を学習に使わず、保存もしないと確かめたAIだけを使います。', 'https://openrouter.ai/keys'),
      field('groq', 'Groq', '高速ですが、短いやり取り向けです。', 'https://console.groq.com/keys'),
      h2('検索'), p('登録しなくても、無料のExaで検索できます。Tavilyも登録すると、2つの検索元を合わせて精度が上がります。', 'note'),
      field('tavily', 'Tavily', `毎月1,000回まで無料、カード不要。今月 ${s.tavilyMonth} 回。`, 'https://app.tavily.com/'),
      field('serper', 'Serper(Googleの順位)', `登録時に2,500回分、カード不要。これまで ${s.serperTotal} 回。順位の調査で使います。`, 'https://serper.dev/')];
    const used = s.usage.filter(u => !u.key.startsWith('hang:')).sort((a, b) => b.count - a.count), folded = (label, open, ...kids) => el('details', { className: 'fold', open }, el('summary', { textContent: label }), ...kids);
    return [h2('通知'), p('作業が終わったときや、予約の時刻に、この端末へ知らせます。iPhoneでは、ホーム画面に追加したKuraから押してください。', 'note'), btn('この端末に通知する', async () => { await askPush(); status('通知を設定しました'); }),
    h2('保存されているもの'), p(`会話 ${s.counts.conversations}件、発言 ${s.counts.messages}件、使っている記憶 ${s.counts.memories}件`, 'note'),
    el('div', { className: 'row' }, btn('すべて書き出す', async () => {
      const out = {};
      for (const t of ['conversations', 'messages', 'memories', 'harnesses', 'files', 'cases', 'practices', 'texts', 'pairs', 'schedules', 'talks', 'cards', 'watches']) { out[t] = []; for (;;) { const r = await get(`export/${t}?offset=${out[t].length}`); if (!r.length) break; out[t].push(...r); } }
      save(`kura-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(out));
    }), state.conv && btn('開いている会話を削除', async () => {
      if (state.run) throw new Error('進行中です。停止してから削除してください');
      if (await ask(`「${state.title}」の原文をすべて削除します。元に戻せません。`, { yes: '削除' })) { await del('conversations/' + state.conv); state.conv = null; newConv(); }
    }, 'danger')),
    h2('AIと検索'), folded('キーを登録する、変える', !s.keys.gemini && !s.keys.openrouter && !s.keys.groq, ...fields, btn('キーを保存', saveKeys, 'primary')), folded('今日の利用', false, used.length ? el('ul', { className: 'uses' }, ...used.map(u => el('li', { textContent: useText(u) }))) : p('まだありません', 'note'))];
  },
};

async function askPush() {
  if (!('PushManager' in window)) throw new Error('この開き方では通知を使えません。iPhoneでは、ホーム画面に追加したKuraから開いてください');
  if (await Notification.requestPermission() !== 'granted') throw new Error('通知が許可されていません。端末の設定でKuraの通知を許可してください');
  const reg = await navigator.serviceWorker.ready, { key } = await get('push');
  const raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
  await post('push', { endpoint: sub.endpoint });
}

/* ---- 音声入力 ---- */
let rec = null;
const openMic = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).catch(() => { throw new Error('マイクを使えません。端末の設定でKuraのマイクを許可してください'); });
/** 話したことを文字にして、入力欄に入れる。 */
async function mic() {
  if (rec) return rec.stop();
  const stream = await openMic(), b = $('mic'); rec = record(stream); b.classList.add('on'); setIcon(b, 'done', '話し終える'); status('聞いています');
  const blob = await rec.done; rec = null; stream.getTracks().forEach(t => t.stop()); b.classList.remove('on'); setIcon(b, 'mic', '音声で入力'); b.disabled = true; status('文字にしています');
  try { const text = await hear(blob); if (text) { $('input').value = [$('input').value, text].filter(Boolean).join(' '); grow(); $('input').focus(); } status(text ? '' : '声を聞き取れませんでした'); }
  catch (e) { status(''); showError(e); } finally { b.disabled = false; }
}

/* ---- 電話のように話す ---- */
const UNSENT = 'kura-call'; // まだ保存できていない言葉の控え
async function sendCall(c, done) {
  localStorage.setItem(UNSENT, JSON.stringify(c)); const n = c.messages.length; if (!n && !done) return;
  await post('voice/' + c.conv, { title: c.title, messages: c.messages, done }); c.messages.splice(0, n); if (c.messages.length) localStorage.setItem(UNSENT, JSON.stringify(c)); else localStorage.removeItem(UNSENT);
}
async function lookUp(name, { kind, query } = {}) {
  if (name !== 'look_up') return 'その道具はありません'; if (kind === 'weather') return (await post('lookup', { source: 'weather', query })).text;
  const r = await post('search', { query, kind: kind === 'news' ? 'news' : 'web' }); return r.results.slice(0, 6).map(x => `${x.title}${x.date ? `(${x.date})` : ''}\n${x.text || ''}`).join('\n\n') || '見つかりませんでした';
}
/** 声で話す入り口。つながらないときは、1つずつ文字にして返す前からの会話に替える。 */
async function phone() {
  if (talking) return endTalking(); if (state.run) throw new Error('返事を書いている途中です。終わってから押してください');
  unlock(); const ac = audio();
  if (!localStorage.getItem('kura-voice-ok')) {
    if (!await ask('声は、Googleの無料のAIに直接送られます。無料の範囲で送った声は、Googleの改善に使われることがあるので、人に知られて困る話はしないでください。\n\n録音は残しません。話した言葉は、文字でこの会話に残ります。\n\n途中で口をはさんでも大丈夫です。まわりがうるさいときは、イヤホンを使うと安定します。', { yes: '話し始める' })) return;
    localStorage.setItem('kura-voice-ok', '1'); unlock();
  }
  const stream = await openMic(), me = talking = { stream }, on = () => talking === me, act = $('voice-act'), deep = $('voice-deep'); let line_ = Promise.resolve(), muted = false, wantDeep = false;
  navigator.wakeLock?.request('screen').then(w => (on() ? (me.awake = w) : w.release()), () => {});
  if ($('chat').hidden) showChat(); $('composer').classList.add('talking'); $('voice').hidden = false; act.hidden = deep.hidden = true;
  const conv = state.conv ||= uid(), box = { conv, title: state.title, messages: [] }, WORD = { join: 'つないでいます', listen: '聞いています', speak: '話しています', mute: 'マイクを止めています', rest: '休んでいます。続きを話すときは、下を押してください' }; let word = WORD.join, now = {};
  const paint = () => { $('voice-state').textContent = [word, now.kura ? 'Kura: ' + now.kura.slice(-90) : now.user ? 'あなた: ' + now.user.slice(-90) : ''].filter(Boolean).join('\n'); };
  const store = done => { line_ = line_.then(() => sendCall(box, done)).then(() => (done ? null : catchUp())).catch(e => console.warn('声の記録', e.message)); return line_; }; // 送れなかった分は、次の1往復と一緒に送り直す
  if (!state.rows.length) log.replaceChildren(el('p', { className: 'phase', textContent: '話した言葉は、1往復ごとにここへ文字で残ります。' }));
  const given = new Set(); paint();
  try {
    me.live = await call({ stream, ac, out: speaker(), ticket: handle => post('voice', { conv, handle }), tool: lookUp, onText: t => { now = t; paint(); },
      onLevel: v => $('level').style.setProperty('--v', v.toFixed(2)),
      onState: s => { if (!on()) return; word = WORD[s]; act.hidden = s === 'join'; deep.hidden = false; act.classList.toggle('primary', s === 'rest'); act.textContent = s === 'rest' ? '続きを話す' : muted ? 'マイクを入れる' : 'マイクを止める'; act.onclick = () => { if (s === 'rest') { muted = false; me.live?.mute(false); return me.live?.resume(); } muted = !muted; me.live?.mute(muted); }; paint(); },
      save: ({ user, kura, cut, model }) => {
        now = {}; paint(); if (!state.title && user) $('title').textContent = state.title = box.title = user.replace(/\s+/g, ' ').slice(0, 40);
        if (user) box.messages.push({ id: uid(), role: 'user', content: user });
        if (user && DANGER.test(user) && !kura.includes('0120-279-338')) kura += `${kura ? '\n\n' : ''}今すぐ話せる先: ${HELP}。危ないときは119か110へ。ここでも、続けて話せます。`;
        if (kura) box.messages.push({ id: uid(), role: 'assistant', content: kura, model, cut }); store();
        // 話したことに関わる、本人の前の言葉を、次の返事の手がかりとして静かに渡す。取れなくても会話は止めない
        if (user.length > 7 && kura) mineFor({ text: user, draft: kura }).then(l => { const fresh = l.filter(r => !given.has(r.reply)).slice(0, 3); if (!fresh.length || !on()) return; fresh.forEach(r => given.add(r.reply)); me.live?.hint(voiceHint(fresh)); });
      } });
    deep.onclick = () => { wantDeep = true; me.live.stop(); };
    // カメラ。1秒に1枚だけ送り、録画も保存もしない。もう一度押すと、前と後ろのカメラを替えずに止まる
    const cam = $('voice-cam'), view = $('voice-view'); cam.hidden = !navigator.mediaDevices?.getUserMedia; me.dark = () => { clearInterval(me.shots); me.eye?.getTracks().forEach(t => t.stop()); me.eye = null; view.hidden = true; view.srcObject = null; cam.textContent = 'カメラで見せる'; };
    cam.onclick = async () => {
      if (me.eye) return me.dark(); if (!localStorage.getItem('kura-cam-ok')) { if (!await ask('カメラの映像を、1秒に1枚ずつGoogleの無料のAIに送ります。録画や保存はしません。無料の範囲で送ったものは、Googleの改善に使われることがあります。\n\n人の顔、住所、カードなどは映さないでください。', { yes: '見せる' })) return; localStorage.setItem('kura-cam-ok', '1'); }
      const eye = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } } }).catch(() => { throw new Error('カメラを使えません。ブラウザの設定で許可してください'); }); if (!on()) return eye.getTracks().forEach(t => t.stop());
      me.eye = eye; view.srcObject = eye; view.hidden = false; await view.play().catch(() => {}); cam.textContent = 'カメラを止める'; const c = document.createElement('canvas');
      me.shots = setInterval(() => { if (!view.videoWidth || !me.live) return; const s = Math.min(1, 768 / Math.max(view.videoWidth, view.videoHeight)); c.width = Math.round(view.videoWidth * s); c.height = Math.round(view.videoHeight * s); c.getContext('2d').drawImage(view, 0, 0, c.width, c.height); me.live.see(c.toDataURL('image/jpeg', 0.7).split(',')[1]); }, 1000);
    };
    const bad = await me.live.done; if (bad && on()) showError(new Error('声の会話が切れました。もう一度、受話器の印を押すと、続きから話せます'));
  } catch (e) { if (!on()) return; if (e.status === 401) { endTalking(); throw e; } console.warn('声の会話', e.message); wantDeep = true; status('今は電話のようには話せないので、1つずつ聞いて返します'); }
  finally { deep.hidden = true; act.classList.add('primary'); await store(true); if (!state.rows.length && !$('chat').hidden) renderRows(); if (on()) endTalking(); if (!state.rows.length && conv === state.conv && !box.title) { state.conv = null; } }
  if (wantDeep) await talkByVoice();
}

/* ---- 声で会話(1つずつ、じっくり考えて返す) ---- */
let talking = null;
const nap = ms => new Promise(r => setTimeout(r, ms));
function endTalking() {
  const t = talking; talking = null; if (!t) return;
  hush(); t.dark?.(); $('voice-cam').hidden = true; t.live?.stop(); t.rec?.stop(); t.stream.getTracks().forEach(x => x.stop()); t.awake?.release().catch(() => {}); $('composer').classList.remove('talking'); $('voice').hidden = true;
}
/** 聞く、文字にする、考える、読み上げる、をくり返す。画面に触らずに続けられる。 */
async function talkByVoice() {
  if (talking) return endTalking();
  unlock(); const stream = await openMic(), me = talking = { stream }, b = $('voice-act'), on = () => talking === me;
  navigator.wakeLock?.request('screen').then(w => (on() ? (me.awake = w) : w.release()), () => {});
  $('composer').classList.add('talking'); $('voice').hidden = false; if ($('chat').hidden) showChat();
  const show = (text, label, act) => { $('voice-state').textContent = text; b.hidden = !label; b.textContent = label || ''; b.onclick = act || null; };
  try {
    while (on()) {
      me.rec = record(stream, { auto: true, onLevel: v => $('level').style.setProperty('--v', v.toFixed(2)) }); show('聞いています', '話し終えた', () => me.rec?.stop());
      const blob = await me.rec.done; me.rec = null; $('level').style.setProperty('--v', 0); if (!on()) break;
      if (!blob) { await new Promise(ok => { me.go = ok; show('声が聞こえないので、休んでいます', '続きを話す', ok); }); continue; }
      show('文字にしています'); const text = await hear(blob); if (!on()) break; if (!text) continue;
      const from = state.rows.at(-1)?.n || 0; show('考えています'); await send(text);
      for (let i = 0; i < 900 && on() && (state.run || !(state.rows.at(-1)?.n > from && state.rows.at(-1).role === 'assistant')); i++) await nap(200);
      const last = state.rows.at(-1); if (!on() || !(last?.n > from) || last.role !== 'assistant' || last.meta.tool_calls) continue;
      show('話しています', '止めて話す', hush); await speak(last.content);
    }
  } catch (e) { if (on()) showError(e); } finally { if (on()) endTalking(); }
}

/* ---- 録音してまとめる ---- */
/** 長い録音。録りながら文字にし、終わったら資料として会話に付ける。 */
async function recordMeeting() {
  if (talking) return;
  if (!await ask('相手がいるときは、録ってよいかを先に確かめてください。\n\n声は、Googleの無料のAIで文字にします。無料の範囲で送った声は、Googleの改善に使われることがあるので、人に知られて困る話は録らないでください。録音そのものは、Kuraには残しません。\n\n録っている間は、この画面を開いたままにしてください。', { yes: '録音を始める' })) return;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } }).catch(() => { throw new Error('マイクを使えません。端末の設定でKuraのマイクを許可してください'); });
  const me = talking = { stream, rec: null }, b = $('voice-act'); let shownText = '';
  navigator.wakeLock?.request('screen').then(w => (talking === me ? (me.awake = w) : w.release()), () => {});
  if ($('chat').hidden) showChat(); $('composer').classList.add('talking'); $('voice').hidden = false; $('voice-end').hidden = true;
  // その場の文字は、見るためのもの。残す記録は、あとから文脈ごと読み直す4分ごとの文字起こしを使い、そちらが失敗した所だけを補う
  const board = el('div', { className: 'caption' }), said = el('div'), now = el('span', { className: 'now' }); let cap = null, had = 0; board.append(said, now); if (!state.rows.length) log.replaceChildren(); log.append(board);
  unlock(); captions({ stream, ac: audio(), ticket: () => post('caption'), onText: (lines, part) => { const stick = nearEnd(); for (; had < lines.length; had++) said.append(el('p', {}, el('time', { textContent: clock(lines[had].at) }), lines[had].text)); now.textContent = part; if (stick) toEnd(); } }).then(c => { if (talking === me) cap = c; else c.stop(); }, e => { console.warn('その場の文字', e.message); });
  let got; const rec = longRecord(stream, { onText: t => { shownText = t; }, spare: (from, to) => cap?.between(from, to) }), paint = () => { $('voice-state').textContent = `録音しています ${clock(rec.seconds())}${cap ? '\n上に出る文字は下書きです。終わったら、聞き直してまとめます' : shownText ? `\n文字にした所の終わり: …${shownText.slice(-60)}` : '\n約4分ごとに文字にします'}`; }, tick = setInterval(paint, 1000); paint();
  try {
    await new Promise(ok => { b.hidden = false; b.textContent = '録音を終えて、まとめる'; b.onclick = ok; stream.getAudioTracks()[0].onended = ok; });
    clearInterval(tick); b.hidden = true; $('voice-state').textContent = '残りを文字にしています。この画面を開いたままにしてください';
    const text = await rec.stop(); if (!text) throw new Error('声を聞き取れませんでした');
    got = { name: rec.name, text };
  } finally { clearInterval(tick); cap?.stop(); board.remove(); $('voice-end').hidden = false; if (talking === me) endTalking(); if (!state.rows.length && !$('chat').hidden) renderRows(); }
  useRecording(got);
}
/** 文字にした録音を、送るだけの形にして置く。端末の控えは、送り終わるまで消さない。 */
function useRecording({ name, text }) {
  attached.push({ id: uid(), name: name + '.txt', text: text.slice(0, 200000), rec: true }); drawAttached();
  if (!$('input').value.trim()) $('input').value = 'この録音の要点、決まったこと、まだ決まっていないこと、だれが何をいつまでにするかをまとめて。'; grow(); $('input').focus();
}

/* ---- 起動 ---- */
$('mic').onclick = () => mic().catch(showError);
$('talk').onclick = () => phone().catch(showError); $('voice-end').onclick = () => { talking?.go?.(); endTalking(); };
const tray = on => { $('tray').hidden = !on; $('plus').setAttribute('aria-expanded', String(on)); };
$('plus').onclick = $('more').onclick = () => tray($('tray').hidden);
$('tape').onclick = () => { tray(false); recordMeeting().catch(showError); };
/** いつもと違う設定にしているときだけ、閉じていても分かるように出す。 */
function showMore() {
  const pick = id => $(id).selectedOptions[0]?.textContent, on = [$('mode').value !== 'auto' && pick('mode'), once ? '今回はじっくり考える' : $('depth').value !== 'auto' && pick('depth'), !$('web').checked && 'Webで調べない', $('harness').value && pick('harness'), $('model').value && pick('model')].filter(Boolean);
  $('more').hidden = !on.length; $('more').textContent = on.join('、');
}
$('composer').addEventListener('change', () => { once = null; showMore(); });
$('paper').onclick = () => save((state.title || '会話の記録').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80) + '.docx', toDocx(paperHtml({ title: state.title, rows: state.rows, date: new Date().toLocaleDateString('ja-JP') })));
$('attach').onclick = () => { tray(false); $('pick').click(); };
$('pick').onchange = () => { const f = [...$('pick').files]; $('pick').value = ''; attach(f); };
$('input').onpaste = e => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); attach(f); } };
$('composer').ondragover = e => e.preventDefault();
$('composer').ondrop = e => { e.preventDefault(); attach([...e.dataTransfer.files]); };
navigator.serviceWorker?.addEventListener('message', e => { if (e.data.open) openConv(e.data.open).catch(showError); });
async function loadHarnesses() {
  state.harnesses = await get('harnesses');
  const s = $('harness'), cur = s.value || localStorage.getItem('kura-harness') || '';
  s.replaceChildren(el('option', { value: '', textContent: '使わない' }), ...state.harnesses.map(h => el('option', { value: h.id, textContent: h.name })));
  s.value = state.harnesses.some(h => h.id === cur) ? cur : '';
  $('harness-box').hidden = !state.harnesses.length; // 型を作っていなければ、選ぶものがない
}
async function boot() {
  state.status = await get('status');
  const models = await get('models'), s = $('model'), cur = s.value;
  s.replaceChildren(el('option', { value: '', textContent: 'おまかせ' }), ...models.map(m => el('option', { value: m.id, textContent: m.id })));
  s.value = models.some(m => m.id === cur) ? cur : '';
  await loadHarnesses(); showMore();
}
function grow() { const i = $('input'); i.style.height = 'auto'; i.style.height = i.scrollHeight + 'px'; $('composer').classList.toggle('has', !!(i.value.trim() || attached.length)); }
$('input').oninput = grow;
$('input').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); if (!state.run) $('composer').requestSubmit(); } };
$('composer').onsubmit = e => {
  e.preventDefault();
  if (state.run) return state.run.abort();
  const text = $('input').value.trim(); if ((!text && !attached.length) || reading) return;
  $('input').value = ''; grow(); tray(false); send(text);
};
$('depth').value = localStorage.getItem('kura-depth') || 'auto'; $('depth').onchange = e => localStorage.setItem('kura-depth', e.target.value);
$('harness').onchange = e => localStorage.setItem('kura-harness', e.target.value);
$('new').onclick = $('fresh').onclick = newConv; $('back').onclick = () => { if (history.state?.in) history.back(); else goBack?.(); };
$('menu').onclick = () => { document.body.classList.add('menu-open'); $('shade').hidden = false; };
$('shade').onclick = () => document.body.classList.remove('menu-open');
document.querySelectorAll('[data-view]').forEach(b => (b.onclick = () => show(b.dataset.view).catch(showError)));
let timer; $('find').oninput = () => { clearTimeout(timer); timer = setTimeout(() => loadConvs().catch(showError), 250); };
log.addEventListener('click', e => { if (e.target.matches('[data-copy]')) copy(e.target, e.target.nextElementSibling.textContent); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');

/** Googleから戻ってきたときの処理。受け取った情報はURLからすぐ消す。 */
async function returned() {
  const q = new URLSearchParams(location.hash.slice(1));
  if (!q.has('id_token') && !q.has('error')) return;
  history.replaceState(null, '', '/');
  if (q.has('error')) return;
  await post('session', { token: q.get('id_token') }).catch(async e => { await ask(e.message, { yes: 'もう一度', no: false }); location.href = '/api/login'; throw e; });
}
returned().then(boot).then(async () => {
  renderRows();
  const q = new URLSearchParams(location.search), list = await loadConvs(), want = q.get('c'), given = [q.get('su'), q.get('sx'), q.get('st')].filter(Boolean).join('\n');
  if (want || given) history.replaceState(null, '', '/');
  if (given) { shared = given.match(/https?:\/\/[^\s<>"'）」]+/)?.[0] || ''; newConv(); if (!shared) { $('input').value = given; grow(); } connect(); return; } // ほかのアプリの「共有」から届いたもの
  const old = leftover(); if (old?.text && await ask(`前の「${old.name}」が、まとめる前に閉じられていました。文字にしてあった所を使いますか？`, { yes: '使う', no: '捨てる' })) { newConv(); useRecording(old); connect(); return; } if (old) forget();
  try { const lost = JSON.parse(localStorage.getItem(UNSENT)); if (lost?.messages?.length) await sendCall(lost, true); else localStorage.removeItem(UNSENT); } catch { /* つながったときに、また送る */ }
  // 別の端末で話していた続きなら、そのまま開く
  const last = list[0], go = want || (last && (last.running || Date.now() - last.updated < 15 * 60e3) && last.id);
  if (go) await openConv(go);
  connect();
}).catch(showError);
