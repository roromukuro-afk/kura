// Kuraが作るアプリの見た目。土台の部品(kura.css)と、作る前に渡す決まりと、出来たものを見るときの物差し。
// 放っておくと、どのAIも同じ見た目(紺地に水色、丸い箱の並び、きらきら印)を作るので、ここで止める

/** アプリが <link rel="stylesheet" href="kura.css"> と書いたときに入る土台。入れなければ何も変わらない。 */
export const APP_CSS = `:root{--ground:#fff;--band:#f1f3f3;--fill:#e8ebeb;--line:#dce0e1;--ink:#16181a;--soft:#5a6266;--accent:#16181a;--on-accent:#fff;--bad:#b3261e;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--ground:#1b1d1f;--band:#25292b;--fill:#33383b;--line:#3a3f42;--ink:#eceeee;--soft:#a5adb1;--accent:#eceeee;--on-accent:#16181a;--bad:#ff9d94;color-scheme:dark}}
*,*::before,*::after{box-sizing:border-box}[hidden]{display:none!important}html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100dvh;background:var(--ground);color:var(--ink);font:16px/1.7 "Noto Sans JP","Hiragino Sans","Hiragino Kaku Gothic ProN","BIZ UDPGothic",Meiryo,sans-serif;line-break:strict;text-autospace:normal;text-spacing-trim:trim-start;overflow-wrap:anywhere;-webkit-tap-highlight-color:transparent}
main{max-width:640px;margin:0 auto;padding:16px 20px 40px}main.wide{max-width:1120px}
h1,h2,h3,button,.big,.mid{font-feature-settings:"palt"}h1,h2,h3{line-height:1.45;margin:0;letter-spacing:.02em}h1{font-size:18px}h2{font-size:18px;margin:36px 0 8px}h3{font-size:16px;margin:20px 0 4px}p{margin:0 0 .7em}
.head{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;margin-bottom:16px}
.big{margin:0 0 10px;font-size:clamp(52px,19vw,104px);font-weight:700;line-height:1.05;letter-spacing:-.02em;font-variant-numeric:tabular-nums}.big small,.mid small{font-size:.34em;font-weight:500;letter-spacing:0;margin-left:.2em}.mid{font-size:28px;font-weight:700;line-height:1.3;font-variant-numeric:tabular-nums}.mid small{font-size:.55em}
.sub{color:var(--soft);font-size:14px;line-height:1.65}.num,td{font-variant-numeric:tabular-nums}.bad{color:var(--bad)}
button{font:inherit;font-weight:500;line-height:1.4;color:inherit;cursor:pointer;border:0;background:var(--fill);border-radius:8px;min-height:44px;padding:8px 18px}button.main{background:var(--accent);color:var(--on-accent);font-weight:700}button.plain{background:none;padding:0 2px;text-decoration:underline;text-underline-offset:.25em;text-decoration-thickness:1px}button:disabled{opacity:.45;cursor:default}
input:not([type=checkbox],[type=radio],[type=range],[type=color]),select,textarea{font:inherit;color:inherit;width:100%;min-width:0;min-height:44px;border:0;border-radius:8px;background:var(--fill);padding:9px 12px}textarea{resize:vertical;min-height:96px}::placeholder{color:var(--soft);opacity:1}input[type=checkbox],input[type=radio]{width:20px;height:20px;margin:0;flex:none;accent-color:var(--accent)}input[type=range]{width:100%;accent-color:var(--accent)}
label{display:block}label.on{display:flex;align-items:center;gap:12px;min-height:44px}
.row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0}.row>input,.row>select{flex:1 1 0}.grow{flex:1 1 0;min-width:0}
.rows{list-style:none;margin:0;padding:0}.rows>li,.rows>li>button{display:flex;align-items:center;gap:14px;min-height:56px}.rows>li{padding:8px 0;border-bottom:1px solid var(--line)}.rows>li>button{flex:1;min-width:0;background:none;border-radius:0;padding:0;text-align:left;font-weight:400}
.seg{display:flex;margin:16px 0;background:var(--fill);border-radius:9px;padding:3px}.seg>button{flex:1 1 0;min-width:0;min-height:40px;padding:4px 2px;border-radius:6px;background:none;color:var(--soft);white-space:nowrap}.seg>[aria-pressed=true],.seg>[aria-selected=true]{background:var(--ground);color:var(--ink);font-weight:700}
.band{background:var(--band);margin:24px -20px;padding:18px 20px}.band>:first-child{margin-top:0}.band>:last-child{margin-bottom:0}.none{color:var(--soft);padding:36px 0}
.dock{position:sticky;bottom:0;z-index:1;display:flex;gap:8px;background:var(--ground);border-top:1px solid var(--line);margin:28px -20px -40px;padding:10px 20px max(12px,env(safe-area-inset-bottom))}.dock>.main{flex:1}
table{border-collapse:collapse;width:100%;font-size:15px}th,td{border-bottom:1px solid var(--line);padding:9px 12px 9px 0;text-align:left;vertical-align:top}th{font-size:13px;font-weight:400;color:var(--soft)}
dialog{border:0;border-radius:14px;background:var(--ground);color:var(--ink);padding:24px;width:min(92vw,440px)}dialog::backdrop{background:#0007}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px}a{color:inherit;text-underline-offset:.2em}
@media (min-width:820px){.cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 64px;align-items:start}.cols>*>h2:first-child{margin-top:0}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`;
const LINK = /<link\b[^>]*href=["']?(?:\.?\/)?kura\.css["']?[^>]*>/i;
/** kura.css を頼んでいるアプリに、土台を入れる。 */
export const dress = html => html.replace(LINK, () => `<style>${APP_CSS}</style>`);

/** 画面のあるものを作る、直す仕事か。 */
export const forScreen = text => /(アプリ|ゲーム|ホームページ|ウェブページ|Webページ|サイトを作|ツール|画面|\.html?)/i.test(text);
/** 作る前に渡す決まり。 */
export const DESIGN = `# 画面のあるアプリを作るとき
毎日開きたくなる、作り込まれた道具にする。だれが見ても「AIが作った」と分かる、ありがちな画面にしない。

書き始める前に決めること
- この画面で一番知りたいこと、または一番よくする操作を、1つだけ選ぶ。それを一番大きく、最初に目に入る所へ置く。ほかは小さくするか、消す
- この題材だけの見せ方を1つ決める(地震なら震度の目盛り、家計なら今日使ってよい額、川なら水位の高さそのもの)。箱に数字を並べるだけで終わらせない
- 題材に決まった色や言葉、並べ方があれば(気象庁の震度の色、路線の色など)、調べてそのとおりに使う

使わないもの
グラデーション、光、影、ガラス風。箱の中の箱、同じ大きさの箱の並び。きらきら、絵文字、飾りの絵、題名の横の印、点滅する点。丸い札の行列。紺や黒の地に水色、青緑、紫。英語の見出し。全部の中央寄せ。題名の下の売り文句。見れば分かることの説明。「AI」という言葉の宣伝。

作り方
- 区切りは、余白、細い線、地の色の帯で作る。箱で囲んでよいのは、押すものと入力欄だけ
- 大きさの差をはっきり付ける(主役 52px以上、見出し 18px、本文 16px、補足 14px)。中間の大きさを増やさない。12px未満は使わない
- 色は意味があるときだけ使う。ほかは墨と灰。明るい画面と暗い画面の両方で読めるようにする
- 値は、読む人の言葉に直す(2026/12/30 00:52 は「今日 0:52」。単位は小さく添える)。同じことを2度書かない。分からない値の行は出さない
- 選ぶものが多いときは、全部を並べずに絞る。よく使う値を最初から選んでおく
- 押すと何が変わるかを、その場で見せる。読み込み中、空のとき、失敗したときの文も用意し、次に何をすればよいかを書く
- 幅375pxで横にはみ出さない。押すものは高さ44px以上。幅1000px以上では、間延びさせずに2列にするか、幅を絞る

土台
head に <link rel="stylesheet" href="kura.css"> を入れると、文字、押すもの、入力欄、明暗の色がそろう。自分のCSSは、この題材だけの部分に絞る。中身は <main>(広いものは main.wide)に入れる。
使える部品: .head(題と操作の1行) .big(主役の数字や言葉。単位は中の small) .mid(次に大切な値) .sub(補足) .rows(ul の一覧。中の伸びる部分に .grow) .seg(切り替え。button に aria-pressed) .band(地の色の帯) .dock(下に固定する操作) .row .cols(広い画面で2列) .none(空のとき) button.main(一番大切な操作に1つだけ) button.plain(文字だけ)
使える色: --ground --band --fill --line --ink --soft --bad。題材の色を主役にするときは :root で --accent と --on-accent を決め、暗い画面の分も決める

ファイル名は、日本語の短い名前にする(例: 家計.html)。すでにあるアプリを直すときは、同じ名前のまま直す。計画の手順は利用者の言葉で書き、道具の名前や部品の名前は書かない。最後の答えは、できることと使い方を2〜3文で書く。特長の宣伝や、作り方の説明は書かない。

保存したら、必ず try_app で実際に開いて確かめる。押したあとの様子も steps で見る。直す所が返ってきたら edit_file で直し、もう一度確かめる。`;

/** ページの中で動かす。見れば分かる失敗を、目で見る前に数えて拾う。 */
export const MEASURE = String.raw`(() => {
const out = [], seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && +s.opacity > .1; }, all = [...document.body.querySelectorAll('*')].filter(seen), name = e => '「' + (e.innerText || e.getAttribute('aria-label') || e.placeholder || e.className || e.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 24) + '」';
const words = all.filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())), css = e => getComputedStyle(e), some = l => l.slice(0, 3).map(name).join('、');
const wide = document.documentElement.scrollWidth - innerWidth; if (wide > 1) { const w = all.filter(e => e.getBoundingClientRect().right > innerWidth + 1).sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right); out.push('横に' + wide + 'pxはみ出している: ' + some(w)); }
const tiny = words.filter(e => parseFloat(css(e).fontSize) < 12); if (tiny.length) out.push('12px未満の文字が' + tiny.length + 'か所: ' + some(tiny));
const low = innerWidth < 500 ? [...document.querySelectorAll('button,select,input:not([type=checkbox],[type=radio],[type=range]),[role=button]')].filter(e => seen(e) && e.getBoundingClientRect().height < 38) : []; if (low.length) out.push('高さが足りず押しにくいものが' + low.length + '個: ' + some(low));
const rgb = c => { const m = c.match(/[\d.]+/g); return m ? m.map(Number) : [0, 0, 0, 0]; }, lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
const back = e => { for (let x = e; x; x = x.parentElement) { const s = css(x); if (s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if ((c[3] ?? 1) > .9) return c; } return matchMedia('(prefers-color-scheme: dark)').matches && css(document.documentElement).colorScheme.includes('dark') ? [18, 18, 18] : [255, 255, 255]; };
const faint = words.filter(e => { if (e.closest(':disabled')) return false; const b = back(e); if (!b || e.closest('svg')) return false; const x = lum(rgb(css(e).color)), y = lum(b), r = (Math.max(x, y) + .05) / (Math.min(x, y) + .05); return r < (parseFloat(css(e).fontSize) >= 24 ? 3 : 4.4); }); if (faint.length) out.push('文字と地の色の差が足りず読みにくい所が' + faint.length + 'か所: ' + some(faint));
const grad = all.filter(e => /gradient/.test(css(e).backgroundImage)); if (grad.length) out.push('グラデーション' + grad.length + 'か所: ' + some(grad));
const shade = all.filter(e => css(e).boxShadow !== 'none' && !/^rgba\(0, 0, 0, 0\)/.test(css(e).boxShadow) && !e.matches('dialog,:focus')); if (shade.length) out.push('影の付いたもの' + shade.length + '個: ' + some(shade));
const box = all.filter(e => !e.matches('button,input,select,textarea,dialog,a,label') && !e.closest('button,.seg') && parseFloat(css(e).borderRadius) >= 8 && e.getBoundingClientRect().width > 90 && e.getBoundingClientRect().height > 44); if (box.length > 2) out.push('囲みの箱が' + box.length + '個並んでいる: ' + some(box));
if (!matchMedia('(prefers-color-scheme: dark)').matches && lum(back(document.body) || [255, 255, 255]) < .12) out.push('明るい画面の設定なのに、地が暗い色で塗られている: 地は白にする');
const emoji = words.filter(e => /\p{Extended_Pictographic}/u.test([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').replace(/[©®™↔↕▶◀]/g, ''))); if (emoji.length) out.push('絵文字や飾りの記号' + emoji.length + 'か所: ' + some(emoji));
const sizes = [...new Set(words.map(e => Math.round(parseFloat(css(e).fontSize))))].sort((a, b) => b - a); if (sizes.length > 6) out.push('文字の大きさが' + sizes.length + '種類ある(' + sizes.join('、') + 'px)。減らして差をはっきりさせる');
return out; })()`;

/** 出来た画面を見るときの物差し。作ったAIとは別に、画像だけを見て答えさせる。 */
export const JUDGE = ({ ask, name, round, steps, facts }) => `あなたは、厳しい目を持つ画面の設計者です。画像は、あるAIが作ったアプリ「${name}」を実際に開いた画面です。1枚目は幅375pxのスマホで上から下まで、2枚目は幅1180pxのパソコン${steps ? '、3枚目はスマホで操作したあと' : ''}です。中のAIの答えは、確かめ用の仮の文です。

# 頼まれたこと
${ask}

# 機械で測って分かったこと
${facts}

次の順で見て、直す所を挙げてください。測って分かったことのうち、箱の並び、影、グラデーション、暗い地、飾りの記号は、必ず直す所に入れてください。
1. 頼まれたことが、この画面でできるか。一番知りたいことが、最初に一番大きく目に入るか
2. ありがちなAI製の画面に見える印がないか(題名の横の印、同じ箱の並び、丸い札の行列、紺や黒の地に水色、青緑、紫、飾り、「リアルタイム」のような売り文句、見れば分かる説明、「AI」の宣伝、くり返し)。1つでもあれば「合格」にせず、題材だけの見せ方に組み直す案を書く
3. 余白、そろえ、大きさの差、変な所での改行、切れた文字、間延び
4. 言葉が、使う人のふだんの言葉になっているか

書き方
- 効き目の大きい順に、最大${round > 1 ? 3 : 5}つ。1つにつき1行で「どこ: 何が悪いか → どう直すか」。寸法、色、言葉まで具体的に書く
- 灰色の入力欄、押すもの、横並びの切り替え、地の色の帯は、決まった部品なので直させない。題も小さくてよい
- 画像で確かめられることだけを書く。好みの言い換え、頼まれていない機能の追加は書かない
- ${round > 1 ? '2回目以降の点検なので、使う人が気づくほどの問題だけを挙げる。' : ''}このまま人に渡してよいなら「合格」とだけ書く`;
