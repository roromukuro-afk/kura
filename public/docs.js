// 端末の中で資料を読み取る。PDFの文字は原文のまま取り出し、文字の無いページと写真だけをAIに読ませる
import { post, uid } from './api.js';
import { AUDIO, readAudio } from './listen.js';
import { OFFICE, readOffice } from './office.js';
const SUP = { '⻄': '西', '⻑': '長', '⺠': '民', '⺟': '母', '⻘': '青', '⻝': '食', '⻤': '鬼', '⻩': '黄', '⻫': '斉', '⻭': '歯', '⻯': '竜', '⻲': '亀', '⻅': '見', '⻋': '車', '⻌': '辶' };
/** PDFに多い部首用の文字だけを、普通の漢字に戻す。ほかの文字は変えない。 */
export const fixKanji = s => s.replace(/[\u2e80-\u2fdf]/g, c => SUP[c] || (c >= '\u2f00' ? c.normalize('NFKC') : c));

const shrink = (w, h, max = 1500) => Math.min(1, max / Math.max(w, h));
async function toJpeg(draw, w, h) {
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) }), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); await draw(x, c);
  for (const q of [.85, .7, .5, .35]) { const d = c.toDataURL('image/jpeg', q); if (d.length < 1.4e6) return d; }
  throw new Error('画像が大きすぎます');
}
const readImage = (name, data) => post('attachments/' + uid(), { name, data });
async function image(file) {
  const bmp = await createImageBitmap(file).catch(() => { throw new Error(`${file.name} はこの端末で開けない画像です`); }), k = shrink(bmp.width, bmp.height);
  return readImage(file.name || '画像', await toJpeg((x, c) => x.drawImage(bmp, 0, 0, c.width, c.height), bmp.width * k, bmp.height * k));
}
export async function pdf(file, status = () => {}) {
  const lib = await import('/vendor/pdf.min.mjs'); lib.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.mjs';
  const doc = await lib.getDocument({ data: await file.arrayBuffer(), cMapUrl: '/vendor/cmaps/', cMapPacked: true, isEvalSupported: false }).promise;
  const pages = []; let ocr = 0;
  for (let i = 1; i <= Math.min(doc.numPages, 200); i++) {
    status(`${file.name} を読んでいます(${i}/${doc.numPages})`);
    const p = await doc.getPage(i);
    let t = fixKanji((await p.getTextContent()).items.map(x => x.str + (x.hasEOL ? '\n' : '')).join('')).trim();
    if (t.replace(/\s/g, '').length < 20 && ocr < 12) {
      ocr++; const v1 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: 1500 / Math.max(v1.width, v1.height) });
      t = (await readImage(`${file.name} ${i}ページ`, await toJpeg(x => p.render({ canvasContext: x, viewport: v }).promise, v.width, v.height))).text;
    }
    pages.push(t);
  }
  return { id: uid(), name: file.name, text: pages.map((t, i) => (pages.length > 1 ? `--- ${i + 1}ページ\n` : '') + t).join('\n\n'), pages };
}
export async function readFile(file, status) {
  if (file.type.startsWith('audio/') || AUDIO.test(file.name)) { const text = await readAudio(file, status); if (!text.trim()) throw new Error(`${file.name} から声を聞き取れませんでした`); return { id: uid(), name: file.name, text }; }
  if (file.size > 30e6) throw new Error(`${file.name} は大きすぎます(30MBまで)`);
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return pdf(file, status);
  if (file.type.startsWith('image/')) { status?.(`${file.name || '画像'} を読んでいます`); return image(file); }
  if (OFFICE.test(file.name)) { status?.(`${file.name} を読んでいます`); return { id: uid(), name: file.name, text: await readOffice(file.name, await file.arrayBuffer()) }; }
  if (/\.(doc|xls|ppt)$/i.test(file.name)) throw new Error(`${file.name} は古い形式です。WordやExcelで「名前を付けて保存」から、新しい形式(.docx、.xlsx、.pptx)にしてください`);
  if (file.type.startsWith('text/') || /\.(txt|md|csv|json|ya?ml|html?|js|py|ts|css)$/i.test(file.name)) return { id: uid(), name: file.name, text: await file.text() };
  if (/\.zip$/i.test(file.name)) throw new Error('zipは、ここでは開けません。ChatGPTやClaudeの書き出しファイルなら、「私の推論」の「ほかのAIとの会話」から取り込めます');
  throw new Error(`${file.name} は読めない種類です。PDF、Word、Excel、PowerPoint、写真、録音、テキストに対応しています`);
}
