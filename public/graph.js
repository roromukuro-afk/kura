// 返事の中のグラフ。AIは数字だけを書き、形と色はここで決める。数字は必ず表でも見られるようにする
import { esc } from './md.js';
import { parseCsv } from './office.js';

const num = s => { const t = String(s ?? '').replace(/[,，\s¥￥$€%％]/g, '').replace(/^[−–▲△]/, '-'); return t !== '' && Number.isFinite(+t) ? +t : null; };
const KINDS = { 棒: 'bar', 縦棒: 'bar', 横棒: 'rank', 割合: 'rank', 円: 'rank', 折れ線: 'line', 線: 'line' };
/** グラフの書き方を読む。「種類」「題」「単位」「出典」の行のあとに、カンマ区切りの表が続く。数字が無いなど、描けないときは null。 */
export function parseGraph(src) {
  const lines = String(src).replace(/\r/g, '').split('\n').filter(l => l.trim()), head = {}; let i = 0, m;
  for (; i < lines.length && (m = lines[i].match(/^\s*(種類|題|題名|単位|出典)\s*[:：]\s*(.*)$/)); i++) head[m[1].slice(0, m[1] === '題名' ? 1 : 9)] = m[2].trim();
  const rows = parseCsv(lines.slice(i).filter(l => !/^[\s|:\-]+$/.test(l)).map(l => (l.includes('|') && !l.includes(',') ? l.replace(/^\s*\||\|\s*$/g, '').split('|').map(c => c.trim()).join('\t') : l)).join('\n')).map(r => r.map(c => c.trim())).filter(r => r.some(Boolean)); if (rows.length < 2) return null;
  const width = Math.max(...rows.map(r => r.length)), names = rows[0].slice(1), data = rows.slice(1).map(r => ({ label: r[0], v: names.map((_, k) => num(r[k + 1])) }));
  if (width < 2 || !names.length || !data.some(d => d.v.some(v => v !== null))) return null;
  const time = data.length > 2 && data.every(d => /^\D{0,3}\d{1,4}(年|年度|月|日|年\d+月|[/.-]\d{1,2}([/.-]\d{1,2})?)?$/.test(d.label));
  let kind = KINDS[head.種類] || (time ? 'line' : 'bar'); if (kind === 'rank' && names.length > 1) kind = 'bar'; if (kind === 'line' && data.length < 2) kind = 'bar';
  return { kind, title: head.題 || '', unit: head.単位 || '', source: head.出典 || '', key: rows[0][0], names, rows, data: kind === 'rank' ? [...data].sort((a, b) => (b.v[0] ?? -Infinity) - (a.v[0] ?? -Infinity)) : data, draw: names.length <= 6 && data.length <= 60 };
}
/** Word やスライドに入れるときは、数字の表にする。 */
export const graphTable = g => [g.rows[0], ...g.rows.slice(1)].flatMap((r, i) => [`| ${g.rows[0].map((_, k) => (r[k] || '').replace(/\|/g, '／')).join(' | ')} |`, ...(i ? [] : [`|${' --- |'.repeat(g.rows[0].length)}`])]).join('\n');
/** 返事の中に置く形。描く前と、描けない場所(Wordなど)では、中の表がそのまま使われる。 */
export function graphHtml(src) {
  const g = parseGraph(src); if (!g) return null; const cell = (t, c) => `<${t}>${esc(c ?? '')}</${t}>`;
  return `<kura-graph data-src="${esc(src)}"><p class="graph-title">${esc(g.title)}${g.unit ? `(${esc(g.unit)})` : ''}</p><div class="table"><table><thead><tr>${g.rows[0].map(c => cell('th', c)).join('')}</tr></thead><tbody>${g.rows.slice(1).map(r => `<tr>${g.rows[0].map((_, k) => cell('td', r[k])).join('')}</tr>`).join('')}</tbody></table></div>${g.source ? `<p class="graph-source">出典: ${esc(g.source)}</p>` : ''}</kura-graph>`;
}

/* ---- 描く ---- */
const wide = (s, z = 13) => [...String(s)].reduce((n, c) => n + (c > '\u00ff' ? z : z * 0.58), 0);
export const show = v => (v === null ? 'なし' : Math.abs(v) >= 1e4 && Number.isInteger(v) ? v.toLocaleString('ja-JP') : (+v.toPrecision(7)).toLocaleString('ja-JP', { maximumFractionDigits: 6 }));
const tickText = (v, top) => (top >= 1e8 ? `${+(v / 1e8).toPrecision(3)}億` : top >= 1e5 ? `${+(v / 1e4).toPrecision(3)}万` : show(v)).replace(/^0[億万]$/, '0');
/** きりのよい目盛り。棒は必ず0から始める。線は、変化が見えるように0から離してよい。 */
export function ticks(lo, hi, zero, n = 4) {
  if (zero) { lo = Math.min(0, lo); hi = Math.max(0, hi); } if (lo === hi) { hi += Math.abs(hi) || 1; if (!zero) lo -= Math.abs(lo) || 1; }
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * p).find(s => s >= raw * 0.999), a = Math.floor(lo / step + 1e-9), b = Math.ceil(hi / step - 1e-9);
  return Array.from({ length: b - a + 1 }, (_, i) => +((a + i) * step).toPrecision(12));
}
const T = (x, y, s, { a = 'middle', c = 'soft', z = 13, b } = {}) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${a}" class="g-${c}" font-size="${z}"${b ? ' font-weight="700"' : ''}>${esc(s)}</text>`;
/** 先だけ角を丸めた棒。 */
const column = (x, y0, y1, w, k) => { const up = y1 <= y0, h = Math.abs(y1 - y0), r = Math.min(4, h, w / 2), s = up ? -1 : 1; return `<path class="s${k}" d="M${x} ${y0}V${(y1 - s * r).toFixed(1)}Q${x} ${y1.toFixed(1)} ${x + r} ${y1.toFixed(1)}H${(x + w - r).toFixed(1)}Q${(x + w).toFixed(1)} ${y1.toFixed(1)} ${(x + w).toFixed(1)} ${(y1 - s * r).toFixed(1)}V${y0}Z"/>`; };
const across = (x0, x1, y, h, k) => { const d = x1 >= x0 ? 1 : -1, r = Math.min(4, Math.abs(x1 - x0), h / 2); return `<path class="s${k}" d="M${x0.toFixed(1)} ${y}H${(x1 - d * r).toFixed(1)}Q${x1.toFixed(1)} ${y} ${x1.toFixed(1)} ${y + r}V${y + h - r}Q${x1.toFixed(1)} ${y + h} ${(x1 - d * r).toFixed(1)} ${y + h}H${x0.toFixed(1)}Z"/>`; };

/** 幅に合わせて描く。zones は、触れたときに中身を出す範囲。 */
export function drawGraph(g, W) {
  const vals = g.data.flatMap(d => d.v).filter(v => v !== null), n = g.names.length, zones = [], out = [], step = (W - 60) / g.data.length, longest = Math.max(...g.data.map(d => wide(d.label)));
  const flat = g.kind === 'rank' || (g.kind === 'bar' && longest > step - 6); // 名前が長くて横に並ばないときは、横向きの棒にする
  if (flat) {
    const labelW = Math.min(longest, W * 0.38) + 10, bar = n > 1 ? 14 : 18, group = n * bar + (n - 1) * 2, gap = 14, lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), end = Math.max(...vals.map(v => wide(show(v)))) + 10, left = labelW + (lo < 0 ? end : 0), sx = v => left + (v - lo) / (hi - lo || 1) * (W - left - end);
    let y = 6;
    for (const d of g.data) {
      let label = d.label; while (wide(label) > labelW - 8 && label.length > 2) label = label.slice(0, -2) + '…';
      out.push(T(labelW - 6, y + group / 2 + 4.5, label, { a: 'end', c: 'ink' }));
      d.v.forEach((v, k) => { const yy = y + k * (bar + 2); if (v === null) return; out.push(across(sx(0), sx(v), yy, bar, k), T(sx(v) + (v < 0 ? -5 : 5), yy + bar / 2 + 4.5, show(v), { a: v < 0 ? 'end' : 'start', c: 'ink' })); });
      zones.push({ d, x: 0, y: y - gap / 2, w: W, h: group + gap, at: sx(Math.max(0, d.v[0] ?? 0)) }); y += group + gap;
    }
    out.unshift(`<line x1="${sx(0).toFixed(1)}" x2="${sx(0).toFixed(1)}" y1="0" y2="${y - gap + 6}" class="g-base"/>`);
    return { svg: out.join(''), W, H: y - gap + 8, zones };
  }
  const line = g.kind === 'line', tk = ticks(Math.min(...vals), Math.max(...vals), !line), top = Math.max(...tk.map(Math.abs)), named = line && n > 1 && n <= 4, H = Math.round(Math.min(300, Math.max(210, W * 0.5)));
  const last = g.names.map((_, k) => { const i = g.data.findLastIndex(d => d.v[k] !== null); return { k, i, v: g.data[i]?.v[k] }; }), L = Math.max(...tk.map(t => wide(tickText(t, top), 12))) + 15, B = 28, t0 = 18, sy = v => t0 + (tk.at(-1) - v) / (tk.at(-1) - tk[0]) * (H - t0 - B);
  // 線の終わりに名前を書けるのは、終わりどうしが離れているときだけ。近ければ、上の凡例に任せる
  const ys = last.map(e => sy(e.v)).sort((a, b) => a - b), apart = named && ys.every((y, i) => !i || y - ys[i - 1] >= 17) && Math.max(...g.names.map(s => wide(s))) < W * 0.22, R = apart ? Math.max(...g.names.map(s => wide(s))) + 14 : line ? 22 : 8, plot = W - L - R;
  for (const t of tk) out.push(`<line x1="${L}" x2="${W - R}" y1="${sy(t).toFixed(1)}" y2="${sy(t).toFixed(1)}" class="${t === 0 ? 'g-base' : 'g-grid'}"/>`, T(L - 7, sy(t) + 4, tickText(t, top), { a: 'end', z: 12 }));
  // 年の間が空いている所は、線でもそのぶん空ける。等間隔に並べると、変わり方の速さを取り違える
  const yr = g.data.map(d => +(d.label.match(/^\D{0,3}(\d{4})(年|年度)?$/)?.[1] ?? NaN)), real = line && yr.every((y, i) => y > (yr[i - 1] ?? -Infinity)), band = plot / g.data.length, cx = i => (line ? L + 6 + (plot - 12) * (g.data.length < 2 ? 0.5 : real ? (yr[i] - yr[0]) / (yr.at(-1) - yr[0]) : i / (g.data.length - 1)) : L + band * (i + 0.5));
  // 名前が重なるときは、間を空けて出す。最後の名前は必ず出す
  const end = g.data.length - 1, put = x => Math.min(Math.max(x, longest / 2), W - longest / 2); let edge = -Infinity;
  g.data.forEach((d, i) => { const x = put(cx(i)); if (i < end && (x < edge || x + longest + 10 > put(cx(end)))) return; edge = x + longest + 10; out.push(T(Math.min(Math.max(cx(i), wide(d.label) / 2), W - wide(d.label) / 2), H - 8, d.label, { z: 12 })); });
  if (line) {
    g.names.forEach((_, k) => { let pen = false; const p = g.data.map((d, i) => { if (d.v[k] === null) { pen = false; return ''; } const s = `${pen ? 'L' : 'M'}${cx(i).toFixed(1)} ${sy(d.v[k]).toFixed(1)}`; pen = true; return s; }).join(''); out.push(`<path class="l${k}" d="${p}"/>`); });
    for (const e of last) if (e.i >= 0) out.push(`<circle class="s${e.k} g-ring" cx="${cx(e.i).toFixed(1)}" cy="${sy(e.v).toFixed(1)}" r="4.5"/>`, apart ? T(W - R + 8, sy(e.v) + 4.5, g.names[e.k], { a: 'start', c: 'ink' }) : n === 1 ? T(Math.min(cx(e.i), W - wide(show(e.v)) / 2), sy(e.v) - 10, show(e.v), { c: 'ink' }) : '');
  } else {
    const bar = Math.min(24, (band * 0.72 - (n - 1) * 2) / n), group = n * bar + (n - 1) * 2, fits = n === 1 && Math.max(...vals.map(v => wide(show(v), 12))) < band - 2;
    g.data.forEach((d, i) => d.v.forEach((v, k) => { if (v === null) return; const x = +(cx(i) - group / 2 + k * (bar + 2)).toFixed(1); out.push(column(x, +sy(0).toFixed(1), sy(v), +bar.toFixed(1), k)); if (fits) out.push(T(cx(i), sy(v) + (v < 0 ? 15 : -5), show(v), { c: 'ink', z: 12 })); }));
  }
  g.data.forEach((d, i) => { const a = line ? (i ? (cx(i - 1) + cx(i)) / 2 : 0) : cx(i) - band / 2, w = (line ? (i < end ? (cx(i) + cx(i + 1)) / 2 : W) : cx(i) + band / 2) - a; zones.push({ d, x: a, y: 0, w, h: H - B, at: cx(i), dots: line ? d.v.map((v, k) => (v === null ? null : { k, y: sy(v) })).filter(Boolean) : [] }); });
  return { svg: out.join(''), W, H, zones, line, direct: apart };
}

const STYLE = '.g-ink{fill:var(--ink)}.g-soft{fill:var(--soft)}.g-grid{stroke:var(--g-grid);stroke-width:1}.g-base{stroke:var(--g-base);stroke-width:1}.g-ring{stroke:var(--panel);stroke-width:2}' + [0, 1, 2, 3, 4, 5].map(k => `.s${k}{fill:var(--g${k})}.l${k}{fill:none;stroke:var(--g${k});stroke-width:2;stroke-linejoin:round;stroke-linecap:round}`).join('');

if (globalThis.customElements && !customElements.get('kura-graph')) customElements.define('kura-graph', class extends HTMLElement {
  connectedCallback() {
    if (this.made) return; const g = parseGraph(this.dataset.src || ''); if (!g?.draw) return; this.made = true;
    const E = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; }, table = this.querySelector('.table'), src = this.querySelector('.graph-source');
    const plot = E('div', { className: 'graph-plot' }), tip = E('div', { className: 'graph-tip', hidden: true }), legend = g.names.length > 1 && E('ul', { className: 'graph-legend' }, ...g.names.map((s, k) => E('li', {}, E('i', { className: (g.kind === 'line' ? 'line ' : '') + 'k' + k }), s)));
    const shot = E('button', { type: 'button', textContent: '画像で保存', onclick: () => this.picture(g).catch(() => { shot.textContent = '保存できませんでした'; }) });
    this.replaceChildren(E('p', { className: 'graph-title', textContent: g.title + (g.unit ? `(${g.unit})` : '') }), ...(legend ? [legend] : []), plot, ...(src ? [src] : []), E('div', { className: 'graph-foot' }, E('details', {}, E('summary', { textContent: '数字を表で見る' }), table), shot));
    const paint = () => {
      const w = Math.round(plot.clientWidth); if (w < 120 || w === this.w) return; this.w = w; const d = drawGraph(g, w);
      plot.innerHTML = `<svg viewBox="0 0 ${w} ${d.H}" width="${w}" height="${d.H}" role="img" aria-label="${esc(g.title || 'グラフ')}">${d.svg}<g class="graph-cross"></g></svg>`; plot.append(tip); tip.hidden = true; if (legend) legend.hidden = !!d.direct; // 線の終わりに名前があれば、凡例は繰り返しになる
      const cross = plot.querySelector('.graph-cross'), off = () => { tip.hidden = true; cross.replaceChildren(); };
      const on = z => {
        cross.innerHTML = d.line ? `<line x1="${z.at.toFixed(1)}" x2="${z.at.toFixed(1)}" y1="0" y2="${z.h}" class="g-base"/>${z.dots.map(o => `<circle class="s${o.k} g-ring" cx="${z.at.toFixed(1)}" cy="${o.y.toFixed(1)}" r="4.5"/>`).join('')}` : `<rect x="${z.x.toFixed(1)}" y="${z.y}" width="${z.w.toFixed(1)}" height="${z.h}" class="graph-lift"/>`;
        tip.replaceChildren(E('span', { textContent: z.d.label }), ...g.names.map((s, k) => E('div', {}, E('i', { className: 'line k' + k }), E('strong', { textContent: show(z.d.v[k]) + (z.d.v[k] === null ? '' : g.unit) }), g.names.length > 1 ? ' ' + s : ''))); tip.hidden = false;
        const half = tip.offsetWidth / 2; tip.style.left = Math.min(Math.max(z.at, half), w - half) + 'px'; tip.style.top = (z.w === w && !d.line ? z.y + z.h : 0) + 'px';
      };
      const find = e => { const r = plot.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; return d.zones.find(z => x >= z.x && x < z.x + z.w && y >= z.y && y < z.y + z.h); };
      plot.onpointermove = plot.onpointerdown = e => { const z = find(e); z ? on(z) : off(); }; plot.onpointerleave = off;
      let at = -1; plot.tabIndex = 0; plot.onkeydown = e => { const s = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!s) return; e.preventDefault(); at = Math.min(d.zones.length - 1, Math.max(0, at + s)); on(d.zones[at]); }; plot.onblur = off;
    };
    this.watch = new ResizeObserver(paint); this.watch.observe(plot); paint();
  }
  disconnectedCallback() { this.watch?.disconnect(); }
  /** 題、凡例、出典も入れた1枚の画像にする。資料に貼るので、いつも明るい背景で描く。 */
  async picture(g) {
    const W = 900, d = drawGraph(g, W - 48), L = g.names.length > 1 ? 30 : 0, top = 58 + L, H = top + d.H + (g.source ? 40 : 18); let x = 24;
    const legend = L ? g.names.map((s, k) => { const o = `<rect class="s${k}" x="${x}" y="50" width="12" height="12" rx="2"/>` + T(x + 18, 61, s, { a: 'start', c: 'ink' }); x += 34 + wide(s); return o; }).join('') : '';
    const light = { '--ink': '#18202f', '--soft': '#56617a', '--panel': '#ffffff', '--g-grid': '#e7e7e7', '--g-base': '#c2c2c2', '--g0': '#257de0', '--g1': '#f47230', '--g2': '#00b894', '--g3': '#f2a600', '--g4': '#ee7fac', '--g5': '#008a17' };
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="'BIZ UDPGothic','Hiragino Sans','Noto Sans JP',sans-serif"><style>${STYLE.replace(/var\((--[\w-]+)\)/g, (_, v) => light[v])}</style><rect width="${W}" height="${H}" fill="#fff"/>${T(24, 32, g.title + (g.unit ? `(${g.unit})` : ''), { a: 'start', c: 'ink', z: 18, b: true })}${legend}<g transform="translate(24 ${top})">${d.svg}</g>${g.source ? T(24, H - 14, '出典: ' + g.source, { a: 'start', z: 12 }) : ''}</svg>`;
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await img.decode();
    const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2; const k = c.getContext('2d'); k.scale(2, 2); k.drawImage(img, 0, 0);
    const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = (g.title || 'グラフ').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 60) + '.png'; a.click();
  }
});
