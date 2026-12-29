// Word・Excel・PowerPointを端末の中だけで読み書きする。中身を外へ送らない
const unesc = s => s.replace(/&(?:(lt|gt|quot|apos|amp)|#(x?)([0-9a-f]+));/gi, (_, n, x, d) => (n ? { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[n.toLowerCase()] : String.fromCodePoint(parseInt(d, x ? 16 : 10))));
export const xesc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---- 読む ---- */
/** zipの中から、名前の合うファイルだけを文字で取り出す。 */
async function unzip(buf, want) {
  const v = new DataView(buf), dec = new TextDecoder(), out = {}; let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('ファイルが壊れているか、パスワードがかかっています');
  for (let i = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true); i > 0; i--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), name = dec.decode(new Uint8Array(buf, p + 46, nl)), at = v.getUint32(p + 42, true);
    if (want.test(name)) {
      const raw = new Blob([new Uint8Array(buf, at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), size)]);
      out[name] = method ? await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : await raw.text();
    }
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
const relsOf = xml => Object.fromEntries([...(xml || '').matchAll(/<Relationship\b[^>]*>/g)].map(([r]) => [r.match(/\bId="([^"]+)"/)?.[1], r.match(/\bTarget="([^"]+)"/)?.[1]]));

function wordText(f) {
  const level = Object.fromEntries([...(f['word/styles.xml'] || '').matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[\s\S]*?<\/w:style>/g)].map(m => [m[1], m[0].match(/<w:name w:val="heading (\d)"/i)?.[1] || (/<w:name w:val="Title"/i.test(m[0]) ? '1' : '')]));
  const listed = new Set([...(f['word/styles.xml'] || '').matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[\s\S]*?<\/w:style>/g)].filter(m => /<w:numPr>/.test(m[0])).map(m => m[1]));
  const line = p => { const s = p.match(/<w:pStyle w:val="([^"]+)"/)?.[1], h = level[s], num = /<w:numPr>/.test(p) || listed.has(s);
    const t = [...p.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/, '').matchAll(/<w:t(?: [^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>|<w:footnoteReference\b[^>]*w:id="(\d+)"/g)].map(m => (m[2] ? (m[2] === 'tab' ? '\t' : '\n') : m[3] ? `[注${m[3]}]` : unesc(m[1]))).join('');
    return t.trim() ? (h ? '#'.repeat(h) + ' ' : num ? '- ' : '') + t : ''; };
  const paras = xml => [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map(m => line(m[0]));
  const doc = (f['word/document.xml'] || '').replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '')
    .replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, t => [...t.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map(r => `<w:p><w:t>| ${xesc([...r[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map(c => paras(c[0]).filter(Boolean).join(' ')).join(' | '))} |</w:t></w:p>`).join(''));
  const notes = [...(f['word/footnotes.xml'] || '').matchAll(/<w:footnote\b[^>]*w:id="(\d+)"[^>]*>([\s\S]*?)<\/w:footnote>/g)].map(m => [m[1], paras(m[2]).join(' ').trim()]).filter(n => n[1]);
  return paras(doc).join('\n').replace(/\n{3,}/g, '\n\n').trim() + (notes.length ? '\n\n' + notes.map(([n, t]) => `[注${n}] ${t}`).join('\n') : '');
}

const texts = xml => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?: [^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unesc(m[1])).join(''); // ふりがな(rPh)は除く
function excelText(f) {
  const shared = [...(f['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map(m => texts(m[1] || '')), book = f['xl/workbook.xml'] || '', st = f['xl/styles.xml'] || '', rels = relsOf(f['xl/_rels/workbook.xml.rels']);
  const codes = Object.fromEntries([...st.matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)].map(m => [m[1], unesc(m[2]).replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')]));
  const dates = [...(st.match(/<cellXfs[\s\S]*?<\/cellXfs>/)?.[0] || '').matchAll(/<xf\b[^>]*numFmtId="(\d+)"/g)].map(([, n]) => (codes[n] !== undefined ? /[ymdhs]/i.test(codes[n]) && !/general/i.test(codes[n]) : (n >= 14 && n <= 22) || (n >= 27 && n <= 36) || (n >= 45 && n <= 47) || (n >= 50 && n <= 58)));
  const day = n => { const s = new Date(Math.round((n + (/date1904="(1|true)"/.test(book) ? 1462 : 0) - 25569) * 86400) * 1000).toISOString(); return n < 1 ? s.slice(11, 16) : n % 1 ? s.slice(0, 16).replace('T', ' ') : s.slice(0, 10); };
  return [...book.matchAll(/<sheet\b[^>]*>/g)].map(([s]) => {
    const path = rels[s.match(/r:id="([^"]+)"/)?.[1]] || '', xml = f[path.startsWith('/') ? path.slice(1) : 'xl/' + path]; if (!xml) return '';
    const rows = [...xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].slice(0, 20000).map(r => {
      const cells = [];
      for (const c of (r[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = c[1].match(/\br="([A-Z]+)/)?.[1], t = c[1].match(/\bt="(\w+)"/)?.[1], v = c[2]?.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        cells[ref ? [...ref].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1 : cells.length] = t === 'inlineStr' ? texts(c[2] || '') : v === undefined ? '' : t === 's' ? shared[v] ?? '' : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : t && t !== 'n' ? unesc(v) : dates[c[1].match(/\bs="(\d+)"/)?.[1] || 0] ? day(Number(v)) : v;
      }
      return Array.from(cells, x => String(x ?? '').replace(/[\t\n]+/g, ' ')).join('\t').trimEnd();
    });
    return `--- シート「${unesc(s.match(/\bname="([^"]*)"/)?.[1] || '')}」(列はタブ区切り)\n${rows.join('\n').trim()}`;
  }).filter(Boolean).join('\n\n');
}

function slidesText(f) {
  const rels = relsOf(f['ppt/_rels/presentation.xml.rels']), lines = xml => [...(xml || '').matchAll(/<a:p>[\s\S]*?<\/a:p>|<a:p [\s\S]*?<\/a:p>/g)].map(p => [...p[0].matchAll(/<a:t>([\s\S]*?)<\/a:t>|<a:br\b/g)].map(m => (m[1] === undefined ? '\n' : unesc(m[1]))).join('').trim()).filter(Boolean);
  return [...(f['ppt/presentation.xml'] || '').matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"/g)].map((m, i) => {
    const path = 'ppt/' + (rels[m[1]] || ''), note = Object.values(relsOf(f[path.replace('slides/', 'slides/_rels/') + '.rels'])).find(t => /notesSlide/.test(t)), memo = note ? lines(f['ppt/' + note.replace('../', '')]).filter(t => !/^\d+$/.test(t)) : [];
    return `--- スライド${i + 1}\n${lines(f[path]).join('\n')}${memo.length ? '\n(メモ) ' + memo.join('\n') : ''}`;
  }).join('\n\n');
}

export const OFFICE = /\.(docx|xlsx|xlsm|pptx)$/i;
export async function readOffice(name, buf) {
  const kind = name.match(OFFICE)[1].toLowerCase()[0];
  const f = await unzip(buf, { d: /^word\/(document|styles|footnotes)\.xml$/, x: /^xl\/(workbook|sharedStrings|styles|worksheets\/[^/]+|_rels\/workbook)\.xml(\.rels)?$/, p: /^ppt\/(presentation\.xml|_rels\/|slides\/|notesSlides\/[^/]+\.xml$)/ }[kind]);
  const text = { d: wordText, x: excelText, p: slidesText }[kind](f);
  if (!text.trim()) throw new Error(`${name} から文字を取り出せませんでした`);
  return text;
}

/* ---- 書く ---- */
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
/** 圧縮なしのzipを作る。 */
export function zip(files) {
  const enc = new TextEncoder(), body = [], dir = []; let at = 0;
  const head = (n, set) => { const b = new Uint8Array(n), v = new DataView(b.buffer); set((o, x) => v.setUint32(o, x, true), (o, x) => v.setUint16(o, x, true)); return b; };
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), d = enc.encode(text), c = crc(d);
    body.push(head(30, (w, h) => { w(0, 0x04034b50); h(4, 20); h(6, 0x800); h(12, 33); w(14, c); w(18, d.length); w(22, d.length); h(26, n.length); }), n, d);
    dir.push(head(46, (w, h) => { w(0, 0x02014b50); h(4, 20); h(6, 20); h(8, 0x800); h(14, 33); w(16, c); w(20, d.length); w(24, d.length); h(28, n.length); w(42, at); }), n);
    at += 30 + n.length + d.length;
  }
  const size = dir.reduce((s, b) => s + b.length, 0), count = Object.keys(files).length;
  return new Blob([...body, ...dir, head(22, (w, h) => { w(0, 0x06054b50); h(8, count); h(10, count); w(12, size); w(16, at); })]);
}
export const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006/';
export const rels = list => `${XML}<Relationships xmlns="${PKG}relationships">${list.map(([id, type, target, ext]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${xesc(target)}"${ext ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
export const types = list => `${XML}<Types xmlns="${PKG}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${list.map(([p, t]) => `<Override PartName="${p}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`).join('')}</Types>`;

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="' + REL + '"';
const style = (id, name, ppr, rpr, base = 'Normal') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="${base}"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
const GOTHIC = '<w:rFonts w:ascii="Yu Gothic" w:hAnsi="Yu Gothic" w:eastAsia="游ゴシック"/>';
const STYLES = `${XML}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Century" w:hAnsi="Century" w:eastAsia="游明朝" w:cs="Times New Roman"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-US" w:eastAsia="ja-JP"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="340" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${style('Body', 'Body Text', '<w:ind w:firstLineChars="100" w:firstLine="210"/><w:jc w:val="both"/>', '')}${style('Title', 'Title', '<w:spacing w:before="0" w:after="360"/><w:jc w:val="center"/>', GOTHIC + '<w:b/><w:sz w:val="32"/>')}
${[[1, 28, 360], [2, 24, 280], [3, 21, 220]].map(([n, z, b]) => style('Heading' + n, 'heading ' + n, `<w:keepNext/><w:spacing w:before="${b}" w:after="100"/><w:outlineLvl w:val="${n - 1}"/>`, GOTHIC + `<w:b/><w:sz w:val="${z}"/>`)).join('')}
${style('ListParagraph', 'List Paragraph', '', '')}${style('Quote', 'Quote', '<w:ind w:left="420" w:right="420"/>', '<w:color w:val="444444"/>')}${style('Code', 'Code', '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:line="260" w:lineRule="auto"/>', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="ＭＳ ゴシック"/><w:sz w:val="18"/>')}
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="1F4E9E"/><w:u w:val="single"/></w:rPr></w:style></w:styles>`;
const levels = (fmt, text) => [0, 1, 2, 3, 4].map(i => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text(i)}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${420 * (i + 1)}" w:hanging="420"/></w:pPr></w:lvl>`).join('');

/** 画面と同じ見出し・表・箇条書きのまま、Wordの文書にする。html は md() が作ったもの。 */
export function toDocx(html) {
  const root = new DOMParser().parseFromString(html, 'text/html').body, links = [], nums = []; // nums は番号つき一覧ごとの始まりの番号
  const blocks = [...root.children], hs = blocks.filter(b => b.tagName === 'H2'), titled = hs.length === 1 && blocks[0] === hs[0], shift = titled ? 2 : 1;
  const run = (text, f = {}) => text.split('\n').map((t, i) => `<w:r><w:rPr>${f.link ? '<w:rStyle w:val="Hyperlink"/>' : ''}${f.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>' : ''}${f.b ? '<w:b/>' : ''}${f.i ? '<w:i/>' : ''}${f.del ? '<w:strike/>' : ''}</w:rPr>${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${xesc(t)}</w:t></w:r>`).join('');
  const inline = (node, f = {}) => [...node.childNodes].map(n => {
    if (n.nodeType === 3) return n.data ? run(n.data, f) : '';
    const t = n.tagName;
    if (t === 'BR') return '<w:r><w:br/></w:r>'; if (/^(UL|OL|BUTTON)$/.test(t)) return '';
    if (t === 'A') { links.push(n.href); return `<w:hyperlink r:id="L${links.length}">${inline(n, { ...f, link: true })}</w:hyperlink>`; }
    return inline(n, { ...f, b: f.b || t === 'STRONG', i: f.i || t === 'EM', del: f.del || t === 'DEL', code: f.code || t === 'CODE' });
  }).join('');
  const para = (s, content, ppr = '') => `<w:p><w:pPr><w:pStyle w:val="${s}"/>${ppr}</w:pPr>${content}</w:p>`;
  const list = (el, depth) => { let id = 1; if (el.tagName === 'OL') { nums.push(el.start || 1); id = nums.length + 1; }
    return [...el.children].map(li => para('ListParagraph', inline(li), `<w:numPr><w:ilvl w:val="${Math.min(depth, 4)}"/><w:numId w:val="${id}"/></w:numPr>`) + [...li.children].filter(c => /^(UL|OL)$/.test(c.tagName)).map(c => list(c, depth + 1)).join('')).join(''); };
  const table = t => { const rows = [...t.rows], cols = Math.max(...rows.map(r => r.cells.length)), w = Math.floor(8504 / cols), line = k => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`;
    return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(line).join('')}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${w}"/>`.repeat(cols)}</w:tblGrid>${rows.map((r, i) => `<w:tr>${i ? '' : '<w:trPr><w:tblHeader/></w:trPr>'}${Array.from({ length: cols }, (_, k) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${i ? '' : '<w:shd w:val="clear" w:color="auto" w:fill="E8ECF4"/>'}</w:tcPr>${para('Normal', r.cells[k] ? inline(r.cells[k], { b: !i }) : '')}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>${para('Normal', '')}`; };
  /** 灰色の枠。長い言葉でもページをまたげるように、1マスの表で作る。 */
  const box = body => `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblCellMar><w:top w:w="120" w:type="dxa"/><w:left w:w="200" w:type="dxa"/><w:bottom w:w="120" w:type="dxa"/><w:right w:w="200" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="8504"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="8504" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="EDEDED"/></w:tcPr>${body || para('Normal', '')}</w:tc></w:tr></w:tbl>${para('Normal', '')}`;
  const block = b => { const t = b.tagName, h = t.match(/^H(\d)$/)?.[1];
    if (h) return b === hs[0] && titled ? para('Title', inline(b)) : para('Heading' + Math.min(3, Math.max(1, h - shift)), inline(b));
    if (t === 'SECTION') return box([...b.children].map(block).join(''));
    if (t === 'KURA-GRAPH') return para('Normal', inline(b.querySelector('.graph-title'), { b: true }), '<w:keepNext/><w:jc w:val="center"/>') + table(b.querySelector('table')) + [...b.querySelectorAll('.graph-source')].map(s => para('Normal', inline(s))).join('');
    if (b.className === 'raw') return para('Normal', inline(b));
    if (/^(UL|OL)$/.test(t)) return list(b, 0); if (b.querySelector?.('table')) return table(b.querySelector('table'));
    if (t === 'BLOCKQUOTE') return [...b.children].map(c => (c.tagName === 'P' ? para('Quote', inline(c)) : block(c))).join('');
    if (b.className === 'code') return para('Code', run(b.querySelector('code').textContent)); if (t === 'HR') return para('Normal', '', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="808080"/></w:pBdr>');
    return para('Body', inline(b)); };
  const body = blocks.map(block).join('');
  return zip({
    '[Content_Types].xml': types([['/word/document.xml', 'wordprocessingml.document.main'], ['/word/styles.xml', 'wordprocessingml.styles'], ['/word/numbering.xml', 'wordprocessingml.numbering'], ['/word/footer1.xml', 'wordprocessingml.footer']]),
    '_rels/.rels': rels([['R1', 'officeDocument', 'word/document.xml']]),
    'word/document.xml': `${XML}<w:document ${W}><w:body>${body}<w:sectPr><w:footerReference w:type="default" r:id="F1"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1701" w:right="1701" w:bottom="1701" w:left="1701" w:header="851" w:footer="850" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    'word/styles.xml': STYLES,
    'word/numbering.xml': `${XML}<w:numbering ${W}><w:abstractNum w:abstractNumId="0">${levels('bullet', i => '・◦▪・◦'[i])}</w:abstractNum><w:abstractNum w:abstractNumId="1">${levels('decimal', i => `%${i + 1}.`)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${nums.map((s, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/>${[0, 1, 2, 3, 4].map(l => `<w:lvlOverride w:ilvl="${l}"><w:startOverride w:val="${s}"/></w:lvlOverride>`).join('')}</w:num>`).join('')}</w:numbering>`,
    'word/footer1.xml': `${XML}<w:ftr ${W}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`,
    'word/_rels/document.xml.rels': rels([['S1', 'styles', 'styles.xml'], ['N1', 'numbering', 'numbering.xml'], ['F1', 'footer', 'footer1.xml'], ...links.map((u, i) => ['L' + (i + 1), 'hyperlink', u, true])]),
  });
}

/** CSVを行と列に分ける。引用符の中の改行とカンマも正しく扱う。 */
export function parseCsv(src) {
  const rows = [[]]; let cell = '', q = false; const s = src.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) { const c = s[i];
    if (q) { if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"' && !cell) q = true; else if (c === ',' || c === '\t') { rows.at(-1).push(cell); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); } else cell += c; }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell); else rows.pop();
  return rows;
}
/** 行と列をExcelのブックにする。数は数として、0から始まる番号などは文字のまま入れる。 */
export function toXlsx(rows, name = 'Sheet1') {
  const col = n => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; }, num = v => /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(v);
  const wide = s => [...s].reduce((n, c) => n + (c > '\u00ff' ? 2 : 1), 0), cols = Math.max(1, ...rows.map(r => r.length)), M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  return zip({
    '[Content_Types].xml': types([['/xl/workbook.xml', 'spreadsheetml.sheet.main'], ['/xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet'], ['/xl/styles.xml', 'spreadsheetml.styles']]),
    '_rels/.rels': rels([['R1', 'officeDocument', 'xl/workbook.xml']]), 'xl/_rels/workbook.xml.rels': rels([['S1', 'worksheet', 'worksheets/sheet1.xml'], ['T1', 'styles', 'styles.xml']]),
    'xl/workbook.xml': `${XML}<workbook xmlns="${M}" xmlns:r="${REL}"><sheets><sheet name="${xesc(name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet1')}" sheetId="1" r:id="S1"/></sheets></workbook>`,
    'xl/styles.xml': `${XML}<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="游ゴシック"/></font><font><b/><sz val="11"/><name val="游ゴシック"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8ECF4"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0" fillId="0" borderId="0"/><xf fontId="1" fillId="2" borderId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `${XML}<worksheet xmlns="${M}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${Array.from({ length: cols }, (_, k) => `<col min="${k + 1}" max="${k + 1}" width="${Math.min(60, Math.max(8, ...rows.slice(0, 300).map(r => wide(r[k] || '') + 2)))}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, k) => (v === '' ? '' : num(v) ? `<c r="${col(k)}${i + 1}"${i ? '' : ' s="1"'}><v>${v}</v></c>` : `<c r="${col(k)}${i + 1}" t="inlineStr"${i ? '' : ' s="1"'}><is><t xml:space="preserve">${xesc(v)}</t></is></c>`)).join('')}</row>`).join('')}</sheetData></worksheet>`,
  });
}
