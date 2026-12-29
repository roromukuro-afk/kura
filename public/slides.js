// Markdownから、PowerPointで直せる発表スライドを作る。端末の中だけで行い、中身を外へ送らない
import { graphTable, parseGraph } from './graph.js';
import { REL, XML, rels, types, xesc, zip } from './office.js';

const plain = s => s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(\*\*|__|`)/g, '').trim(), cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => plain(c));
/** 1枚ごとに分ける。「# 題」が表紙、「## 見出し」が1枚、「メモ:」のあとは話す内容。 */
export function slidesOf(src) {
  const out = []; let s = null, memo = false; const open = (title, cover) => { out.push(s = { title: plain(title), cover, lines: [], table: [], notes: [] }); memo = false; };
  for (const raw of src.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/^```graph\n([\s\S]*?)^```$/gm, (_, t) => { const g = parseGraph(t); return g ? graphTable(g) : t; }).split('\n')) {
    const l = raw.trimEnd(), h = l.match(/^(#{1,2})\s+(.+)/), note = l.match(/^\s*(?:[-*]\s*)?[*_]*(?:発表者)?(?:メモ|ノート|話すこと|話す内容)[*_]*\s*[:：]\s*[*_]*\s*(.*)$/);
    if (h) { open(h[2].replace(/^スライド\s*\d+\s*[:：.．、]\s*/, ''), h[1] === '#' && !out.length); continue; }
    if (!l.trim() || /^\s*(-{3,}|\*{3,}|```\w*)\s*$/.test(l)) continue;
    if (!s) open('', true);
    if (note) { memo = true; if (note[1]) s.notes.push(plain(note[1])); continue; }
    if (memo) { s.notes.push(plain(l.replace(/^\s*(?:[-*・>]|\d+[.．)])\s+/, ''))); continue; }
    if (/^\s*\|.*\|\s*$/.test(l)) { if (!/^[\s|:-]+$/.test(l)) s.table.push(cells(l)); continue; }
    const m = l.match(/^(\s*)([-*・]|\d+[.．)])\s+(.*)$/), sub = l.match(/^#{3,6}\s+(.+)/);
    s.lines.push(m ? { text: m[3], level: Math.min(2, Math.floor(m[1].replace(/\t/g, '  ').length / 2)), bullet: /\d/.test(m[2]) ? 'num' : 'dot' } : { text: sub ? sub[1] : l.replace(/^>\s?/, '').trim(), level: 0, head: !!sub });
  }
  return out.filter(x => x.title || x.lines.length || x.table.length);
}

/* ---- 大きさを決める ---- */
const wide = t => [...plain(t)].reduce((n, c) => n + (c > '\u00ff' ? 1 : 0.55), 0), BODY = { x: 640080, y: 1524000, w: 10911840, h: 4572000 }, PT = 12700, SIZES = [28, 26, 24, 22, 20, 18, 16];
const perLine = (l, z) => Math.floor((BODY.w / PT - 24 * (l.level + 1)) / z), heightOf = (lines, z) => lines.reduce((n, l) => n + Math.ceil(Math.max(1, wide(l.text)) / perLine(l, z)) * z * 1.25 + 8, 0);
/** 折り返した最後の行に、1〜3文字だけが残るか。 */
const stray = (lines, z) => lines.some(l => { const n = wide(l.text), k = perLine(l, z); return n > k - 1 && (n - k + 1) % k < 4.5; });
/** 枠に入る一番大きい字にする。16ポイントでも入らなければ、続きのスライドに分ける。 */
const rowsOf = n => Math.min(44, Math.floor(330 / n)); // 表の1行の高さ(ポイント)
export function fit(s, most = 28) {
  const room = BODY.h / PT - (s.table.length ? 30 + s.table.length * rowsOf(s.table.length + 2) : 0), ok = SIZES.filter(z => z <= most && heightOf(s.lines, z) <= room), size = ok.find(z => z >= 20 && !stray(s.lines, z)) || ok[0];
  if (size || s.cover || s.lines.length < 2) return [{ ...s, size: size || 14 }];
  let k = 1; while (k < s.lines.length - 1 && heightOf(s.lines.slice(0, k + 1), 18) <= BODY.h / PT) k++;
  return [{ ...s, lines: s.lines.slice(0, k), table: [], size: 18 }, ...fit({ ...s, title: s.title.replace(/(\(続き\))?$/, '(続き)'), lines: s.lines.slice(k), notes: [] }, 18)];
}

/* ---- 書く ---- */
const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
const runs = (t, rpr = '') => t.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/`/g, '').split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(x => { const b = /^\*\*.+\*\*$/.test(x); return `<a:r><a:rPr lang="ja-JP" altLang="en-US"${rpr}${b ? ' b="1"' : ''}/><a:t>${xesc(b ? x.slice(2, -2) : x)}</a:t></a:r>`; }).join('');
const GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const box = ([x, y, w, h]) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
const shape = (id, name, ph, at, paras, body = '<a:bodyPr/>') => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr>${at ? box(at) + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' : ''}</p:spPr><p:txBody>${body}<a:lstStyle/>${paras || '<a:p><a:endParaRPr lang="ja-JP"/></a:p>'}</p:txBody></p:sp>`;
const fill = c => `<a:solidFill><a:schemeClr val="${c}"/></a:solidFill>`, FONT = '<a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/>';
const theme = `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Kura"><a:themeElements><a:clrScheme name="Kura">${[['dk1', '1C2430'], ['lt1', 'FFFFFF'], ['dk2', '1B2A49'], ['lt2', 'EEF1F5'], ['accent1', '2F5FA8'], ['accent2', 'C2572B'], ['accent3', '3E7D5A'], ['accent4', '8A6BB0'], ['accent5', 'B8892B'], ['accent6', '5C6B7E'], ['hlink', '2F5FA8'], ['folHlink', '8A6BB0']].map(([n, c]) => `<a:${n}><a:srgbClr val="${c}"/></a:${n}>`).join('')}</a:clrScheme><a:fontScheme name="Kura"><a:majorFont><a:latin typeface="Yu Gothic"/><a:ea typeface="游ゴシック"/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Yu Gothic"/><a:ea typeface="游ゴシック"/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Kura"><a:fillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${[6350, 12700, 19050].map(w => `<a:ln w="${w}"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>`).join('')}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
const MAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
const TITLE = [640080, 457200, 10911840, 838200], NUM = [10820400, 6309360, 731520, 320040], bg = c => `<p:bg><p:bgPr>${fill(c)}<a:effectLst/></p:bgPr></p:bg>`;
const number = '<a:p><a:pPr algn="r"/><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="ja-JP" sz="1200"/><a:t>‹#›</a:t></a:fld></a:p>';
const lvl = (i, z) => `<a:lvl${i + 1}pPr marL="${342900 + i * 342900}" indent="-285750"><a:lnSpc><a:spcPct val="110000"/></a:lnSpc><a:spcBef><a:spcPts val="800"/></a:spcBef><a:buClr><a:schemeClr val="accent1"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="${'•–•'[i]}"/><a:defRPr sz="${z * 100}">${fill('tx1')}${FONT}</a:defRPr></a:lvl${i + 1}pPr>`;
const master = `${XML}<p:sldMaster ${NS}><p:cSld>${bg('bg1')}<p:spTree>${GROUP}${shape(2, 'Title', 'type="title"', TITLE, '', '<a:bodyPr anchor="b"><a:normAutofit/></a:bodyPr>')}${shape(3, 'Body', 'type="body" idx="1"', Object.values(BODY), '', '<a:bodyPr><a:normAutofit/></a:bodyPr>')}${shape(4, 'Number', 'type="sldNum" sz="quarter" idx="4"', NUM, number)}</p:spTree></p:cSld>${MAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="L1"/><p:sldLayoutId id="2147483650" r:id="L2"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="105000"/></a:lnSpc><a:buNone/><a:defRPr sz="3000" b="1">${fill('tx2')}<a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${lvl(0, 22)}${lvl(1, 20)}${lvl(2, 18)}</p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1200">${fill('accent6')}${FONT}</a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
const layout = (type, name, back, inner) => `${XML}<p:sldLayout ${NS} type="${type}" preserve="1"><p:cSld name="${name}">${back}<p:spTree>${GROUP}${inner}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
const coverText = (sz, c, b) => `<a:lvl1pPr marL="0" indent="0" algn="l"><a:buNone/><a:defRPr sz="${sz}" b="${b}">${fill(c)}</a:defRPr></a:lvl1pPr>`, withStyle = (s, st) => s.replace('<a:lstStyle/>', `<a:lstStyle>${st}</a:lstStyle>`);
const layout1 = layout('title', '表紙', bg('tx2'), withStyle(shape(2, 'Title', 'type="ctrTitle"', [914400, 1828800, 10363200, 1828800], '', '<a:bodyPr anchor="b"><a:normAutofit/></a:bodyPr>'), coverText(4000, 'bg1', 1)) + withStyle(shape(3, 'Subtitle', 'type="subTitle" idx="1"', [914400, 3840480, 10363200, 1371600], '', '<a:bodyPr><a:normAutofit/></a:bodyPr>'), coverText(2000, 'bg2', 0)));
const layout2 = layout('obj', '見出しと内容', '', shape(2, 'Title', 'type="title"') + shape(3, 'Body', 'idx="1"') + shape(4, 'Number', 'type="sldNum" sz="quarter" idx="4"', null, number));

function table(rows, y) { const tall = rowsOf(rows.length + 2) * PT;
  const cols = Math.max(...rows.map(r => r.length)), need = Array.from({ length: cols }, (_, k) => Math.min(30, Math.max(5, ...rows.map(r => wide(r[k] || ''))))), sum = need.reduce((a, b) => a + b, 0), w = need.map(n => Math.floor(BODY.w * n / sum));
  const size = rows.length > 11 ? 12 : rows.length > 8 ? 14 : rows.length > 5 ? 16 : 18, line = k => `<a:${k} w="6350">${fill('accent6')}</a:${k}>`;
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="表"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${BODY.x}" y="${y}"/><a:ext cx="${BODY.w}" cy="${rows.length * tall}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${w.map(x => `<a:gridCol w="${x}"/>`).join('')}</a:tblGrid>${rows.map((r, i) => `<a:tr h="${tall}">${Array.from({ length: cols }, (_, k) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${r[k] ? runs(r[k], ` sz="${size * 100}"${i ? '' : ' b="1"'}`) : ''}<a:endParaRPr lang="ja-JP" sz="${size * 100}"/></a:p></a:txBody><a:tcPr anchor="ctr"><a:lnL w="0"><a:noFill/></a:lnL><a:lnR w="0"><a:noFill/></a:lnR>${line('lnT')}${line('lnB')}${i ? '<a:noFill/>' : fill('bg2')}</a:tcPr></a:tc>`).join('')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}
const para = (l, size) => { const z = Math.max(12, size - l.level * 2) * 100, ind = 342900 + l.level * 342900; return `<a:p><a:pPr${l.level ? ` lvl="${l.level}"` : ''}${l.bullet ? (l.bullet === 'num' ? ` marL="${ind + 57150}" indent="-342900"><a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"/></a:pPr>` : '/>') : ' marL="0" indent="0"><a:buNone/></a:pPr>'}${runs(l.text, ` sz="${z}"${l.head ? ' b="1"' : ''}`)}</a:p>`; };
function slide(s) {
  if (s.cover) return [1, shape(2, '題', 'type="ctrTitle"', null, `<a:p>${runs(s.title)}</a:p>`) + (s.lines.length ? shape(3, '副題', 'type="subTitle" idx="1"', null, s.lines.map(l => `<a:p>${runs(l.text)}</a:p>`).join('')) : '')];
  const used = s.lines.length ? Math.round(heightOf(s.lines, s.size) * PT) + 200000 : 0, at = s.table.length && s.lines.length ? [BODY.x, BODY.y, BODY.w, used] : null;
  return [2, shape(2, '見出し', 'type="title"', null, `<a:p>${runs(s.title)}</a:p>`) + (s.lines.length ? shape(3, '内容', 'idx="1"', at, s.lines.map(l => para(l, s.size)).join('')) : '') + (s.table.length ? table(s.table, BODY.y + used) : '') + shape(4, '番号', 'type="sldNum" sz="quarter" idx="4"', null, number)];
}
const tree = (inner, back = '') => `<p:cSld>${back}<p:spTree>${GROUP}${inner}</p:spTree></p:cSld>`;
/** 発表スライドのファイル(.pptx)を作る。 */
export function toPptx(src) {
  const list = slidesOf(src).flatMap(x => fit(x)); if (!list.length) throw new Error('スライドの中身がありません');
  const files = {}, kinds = [], add = (path, kind, xml) => { files[path] = xml; kinds.push(['/' + path, kind]); }, talks = list.some(s => s.notes.length), P = 'presentationml.';
  add('ppt/presentation.xml', P + 'presentation.main', `${XML}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="M1"/></p:sldMasterIdLst>${talks ? '<p:notesMasterIdLst><p:notesMasterId r:id="N1"/></p:notesMasterIdLst>' : ''}<p:sldIdLst>${list.map((_, i) => `<p:sldId id="${256 + i}" r:id="S${i + 1}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
  files['ppt/_rels/presentation.xml.rels'] = rels([['M1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ['T1', 'theme', 'theme/theme1.xml'], ...(talks ? [['N1', 'notesMaster', 'notesMasters/notesMaster1.xml']] : []), ...list.map((_, i) => ['S' + (i + 1), 'slide', `slides/slide${i + 1}.xml`])]);
  add('ppt/theme/theme1.xml', 'theme', theme); add('ppt/slideMasters/slideMaster1.xml', P + 'slideMaster', master);
  files['ppt/slideMasters/_rels/slideMaster1.xml.rels'] = rels([['L1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['L2', 'slideLayout', '../slideLayouts/slideLayout2.xml'], ['T1', 'theme', '../theme/theme1.xml']]);
  [layout1, layout2].forEach((x, i) => { add(`ppt/slideLayouts/slideLayout${i + 1}.xml`, P + 'slideLayout', x); files[`ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`] = rels([['M1', 'slideMaster', '../slideMasters/slideMaster1.xml']]); });
  if (talks) { add('ppt/theme/theme2.xml', 'theme', theme); add('ppt/notesMasters/notesMaster1.xml', P + 'notesMaster', `${XML}<p:notesMaster ${NS}>${tree(`<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr>${box([685800, 1143000, 5486400, 3086100])}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>${shape(3, 'Notes', 'type="body" sz="quarter" idx="3"', [685800, 4400550, 5486400, 3600450])}`, bg('bg1'))}${MAP}</p:notesMaster>`); files['ppt/notesMasters/_rels/notesMaster1.xml.rels'] = rels([['T1', 'theme', '../theme/theme2.xml']]); }
  list.forEach((s, i) => { const [lay, inner] = slide(s), n = i + 1, note = s.notes.length;
    add(`ppt/slides/slide${n}.xml`, P + 'slide', `${XML}<p:sld ${NS}>${tree(inner)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`);
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = rels([['L1', 'slideLayout', `../slideLayouts/slideLayout${lay}.xml`], ...(note ? [['N1', 'notesSlide', `../notesSlides/notesSlide${n}.xml`]] : [])]);
    if (note) { add(`ppt/notesSlides/notesSlide${n}.xml`, P + 'notesSlide', `${XML}<p:notes ${NS}>${tree(`<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>${shape(3, 'メモ', 'type="body" idx="1"', null, s.notes.map(t => `<a:p>${runs(t)}</a:p>`).join(''))}`)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`); files[`ppt/notesSlides/_rels/notesSlide${n}.xml.rels`] = rels([['S1', 'slide', `../slides/slide${n}.xml`], ['M1', 'notesMaster', '../notesMasters/notesMaster1.xml']]); }
  });
  return zip({ '[Content_Types].xml': types(kinds), '_rels/.rels': rels([['R1', 'officeDocument', 'ppt/presentation.xml']]), ...files });
}
