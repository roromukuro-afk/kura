import { HttpError } from './util.js';
const enc = encodeURIComponent, get = async (u, json = true) => { const r = await fetch(u, { headers: { 'user-agent': 'kura/0.1' }, signal: AbortSignal.timeout(25000) }).catch(() => { throw new HttpError(504, 'この情報源から返事がありませんでした。時間を置くか、web_search で調べてください'); }); if (!r.ok) throw new HttpError(502, `取得できませんでした (HTTP ${r.status})`); return json ? r.json() : r.text(); };
const tag = (s, t) => (s.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`))?.[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const WMO = { 0: '快晴', 1: '晴れ', 2: '一部くもり', 3: 'くもり', 45: '霧', 48: '霧', 51: '弱い霧雨', 53: '霧雨', 55: '強い霧雨', 61: '弱い雨', 63: '雨', 65: '強い雨', 71: '弱い雪', 73: '雪', 75: '強い雪', 80: 'にわか雨', 81: 'にわか雨', 82: '激しいにわか雨', 85: 'にわか雪', 86: '強いにわか雪', 95: '雷雨', 96: '雷雨とひょう', 99: '激しい雷雨' };

const PREF = ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県', '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'];
/** 気象庁の発表のうち、その県でいま続いているものの見出し。言葉は気象庁のまま。置き場所が変わって更新が止まったことがあるので(2026年5月)、全国の一番新しい発表が半日より古ければ「分からない」と返す。 */
export function warningsIn(list, pref, now = Date.now()) {
  const n = String(PREF.indexOf(pref) + 1).padStart(2, '0'), newest = Math.max(...list.map(x => Date.parse(x.reportDatetime)));
  if (n === '00' || !(now - newest < 12 * 3600e3)) return null;
  const areas = x => [...(x.warning?.class10Items || []), ...(x.warning?.class20Items || [])].filter(i => i.areaCode.startsWith(n));
  return [...new Set(list.filter(x => areas(x).some(i => i.kinds.some(k => ['発表', '継続'].includes(k.status)))).map(x => x.headlineText))];
}
const SEE = 'https://www.jma.go.jp/bosai/warning/';
const warned = pref => get('https://www.jma.go.jp/bosai/warning/data/r8/map.json').then(l => warningsIn(l, pref)).catch(() => null).then(w => `気象庁の警報・注意報(${pref}): ${w === null ? '確かめられませんでした。気象庁のページで見てください' : w.join(' ') || '出ていません'} ${SEE}`);

/** 世界銀行の指標。名前から番号を引く。 */
export const STATS = { 人口: 'SP.POP.TOTL', 一人当たりGDP: 'NY.GDP.PCAP.CD', GDP成長率: 'NY.GDP.MKTP.KD.ZG', GDP: 'NY.GDP.MKTP.CD', 物価上昇率: 'FP.CPI.TOTL.ZG', 失業率: 'SL.UEM.TOTL.ZS', 若者の失業率: 'SL.UEM.1524.ZS', 出生率: 'SP.DYN.TFRT.IN', 平均寿命: 'SP.DYN.LE00.IN', 高齢化率: 'SP.POP.65UP.TO.ZS', 都市人口の割合: 'SP.URB.TOTL.IN.ZS', ジニ係数: 'SI.POV.GINI', 女性の労働参加率: 'SL.TLF.CACT.FE.ZS', 女性議員の割合: 'SG.GEN.PARL.ZS', 大学などの進学率: 'SE.TER.ENRR', 教育への公的支出: 'SE.XPD.TOTL.GD.ZS', 医療費: 'SH.XPD.CHEX.GD.ZS', 研究開発費: 'GB.XPD.RSDV.GD.ZS', 軍事費: 'MS.MIL.XPND.GD.ZS', インターネット利用率: 'IT.NET.USER.ZS', 再生可能エネルギー: 'EG.FEC.RNEW.ZS', 森林の割合: 'AG.LND.FRST.ZS', 移民の割合: 'SM.POP.TOTL.ZS', 自殺率: 'SH.STA.SUIC.P5' };
const LAND = { 日本: 'JPN', 米国: 'USA', アメリカ: 'USA', 中国: 'CHN', 韓国: 'KOR', 英国: 'GBR', イギリス: 'GBR', フランス: 'FRA', ドイツ: 'DEU', イタリア: 'ITA', スウェーデン: 'SWE', フィンランド: 'FIN', ノルウェー: 'NOR', デンマーク: 'DNK', カナダ: 'CAN', オーストラリア: 'AUS', インド: 'IND', ブラジル: 'BRA', ロシア: 'RUS', スペイン: 'ESP', オランダ: 'NLD', スイス: 'CHE', シンガポール: 'SGP', ベトナム: 'VNM', タイ: 'THA', インドネシア: 'IDN', フィリピン: 'PHL', 世界: 'WLD' };

/** 書誌を、参考文献の1行にする。日本語の文献と外国語の文献で書き方を分ける。無い項目は作らず、抜けていることを書く。 */
export function citeLine({ authors = [], year, title, journal, volume, issue, pages, publisher, url }) {
  const ja = /[ぁ-んァ-ヶ一-龠]/.test(title + authors.join('')), lack = [!authors.length && '著者', !year && '年', !title && '題名'].filter(Boolean);
  const vol = [volume, issue && `(${issue})`].filter(Boolean).join(''), who = ja ? (authors.length > 3 ? authors[0] + 'ほか' : authors.join('・')) : authors.length > 2 ? authors.slice(0, -1).join(', ') + ', & ' + authors.at(-1) : authors.join(' & ');
  const line = ja ? `${who}(${year || '年不明'})${journal ? `「${title.replace(/「/g, '『').replace(/」/g, '』')}」『${journal}』${vol}${pages ? `, ${pages}頁` : ''}` : `『${title}』${publisher || ''}`}${url ? ` ${url}` : ''}`
    : `${who}${who ? ' ' : ''}(${year || 'n.d.'}). ${title}.${journal ? ` *${journal}*${vol ? `, ${vol}` : ''}${pages ? `, ${pages}` : ''}.` : publisher ? ` ${publisher}.` : ''}${url ? ` ${url}` : ''}`;
  return line + (lack.length ? `\n  (${lack.join('、')}は、書誌に載っていませんでした)` : '');
}
const arxiv = async q => [...(await get(`https://export.arxiv.org/api/query?search_query=${enc(q.split(/\s+/).map(w => `all:${w}`).join(' AND '))}&max_results=8&sortBy=relevance`, false)).matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => `- ${tag(e, 'title')} (${tag(e, 'published').slice(0, 10)})\n  ${tag(e, 'id')}\n  ${tag(e, 'summary').slice(0, 350)}`).join('\n') || '見つかりません';
const crossref = async q => (await get(`https://api.crossref.org/works?rows=8&select=DOI,title,author,issued,container-title,type,abstract&filter=has-abstract:true&query.bibliographic=${enc(q)}`)).message.items.filter(i => i.title?.[0]).map(i => `- ${clean(i.title[0])} (${(i.author || []).slice(0, 3).map(a => a.family || a.name).join(', ')} ${i.issued?.['date-parts']?.[0]?.[0] || ''} ${clean(i['container-title']?.[0])})\n  https://doi.org/${i.DOI}\n  ${clean(i.abstract).replace(/^Abstract:?\s*/i, '').slice(0, 350)}`).join('\n');
const clean = s => String(s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
async function byDoi(doi) {
  const c = await get('https://api.crossref.org/works/' + enc(doi)).then(r => r.message).catch(() => null);
  if (c) return citeLine({ authors: (c.author || []).map(a => (a.name ? a.name : /[ぁ-んァ-ヶ一-龠]/.test(a.family || '') ? `${a.family}${a.given || ''}` : [a.family, (a.given || '').split(/[\s-]+/).filter(Boolean).map(x => x[0] + '.').join(' ')].filter(Boolean).join(', '))), year: c.issued?.['date-parts']?.[0]?.[0], title: clean([c.title?.[0], c.subtitle?.[0]].filter(Boolean).join(': ')), journal: clean(c['container-title']?.[0]), volume: c.volume, issue: c.issue, pages: c.page, publisher: c.publisher, url: 'https://doi.org/' + c.DOI });
  const j = await get('https://api.japanlinkcenter.org/dois/' + enc(doi)).then(r => r.data).catch(() => null); if (!j) return `${doi}: 見つかりませんでした。DOIを確かめてください`;
  const pick = (l, k) => (l || []).find(x => x.lang === 'ja')?.[k] || l?.[0]?.[k], name = a => { const n = (a.names || []).find(x => x.lang === 'ja') || a.names?.[0] || {}; return `${n.last_name || ''}${n.lang === 'ja' ? '' : ' '}${n.first_name || ''}`.trim(); };
  return citeLine({ authors: (j.creator_list || []).map(name).filter(Boolean), year: j.publication_date?.publication_year, title: clean(pick(j.title_list, 'title')), journal: clean((j.journal_title_name_list || []).find(x => x.lang === 'ja' && x.type !== 'abbreviation')?.journal_title_name || j.journal_title_name_list?.[0]?.journal_title_name), volume: j.volume, issue: j.issue, pages: [...new Set([j.first_page, j.last_page].filter(Boolean))].join('-'), publisher: pick(j.publisher_list, 'publisher_name'), url: 'https://doi.org/' + j.doi });
}
async function byIsbn(isbn) {
  const r = (await get('https://api.openbd.jp/v1/get?isbn=' + isbn).catch(() => [null]))[0], b = r?.summary; if (!b) return `ISBN ${isbn}: 見つかりませんでした。番号を確かめてください`;
  const people = (r.onix?.DescriptiveDetail?.Contributor || []).filter(c => c.PersonName?.content), of = l => l.map(c => c.PersonName.content.replace(/^([^,]+),\s*([ぁ-んァ-ヶ一-龠].*)$/, '$1$2').replace(/,\s*\d{4}.*$/, '')), role = c => [].concat(c.ContributorRole || []).join(), first = people.filter(c => /A0|B0[1-3]/.test(role(c)));
  return citeLine({ authors: people.length ? of(first.length ? first : people) : [b.author].filter(Boolean), year: b.pubdate.slice(0, 4), title: b.title + (b.volume ? ` ${b.volume}` : ''), publisher: b.publisher });
}

const SOURCES = {
  async weather(q) {
    // 「北海道函館市」のように書かれても、県を手がかりに同じ名前の別の土地と区別する
    const [, pref = '', rest = ''] = q.replace(/[\s、,]/g, '').match(/^(北海道|東京都|(?:京都|大阪)府|.{2,3}県)?(.*)$/), base = rest || pref.replace(/[都府県]$/, '');
    const names = [...new Set([base, base + (base === '東京' ? '都' : '市'), base.replace(/[市区町村]$/, ''), base.match(/市(.+?区)$/)?.[1], base.replace(/市.+$/, '市')].filter(Boolean))];
    const found = (await Promise.all(names.map(n => get(`https://geocoding-api.open-meteo.com/v1/search?name=${enc(n)}&count=10&language=ja`)))).flatMap(r => r.results || []);
    const g = found.filter((x, i) => found.findIndex(y => y.id === x.id) === i && (!pref || x.admin1 === pref));
    if (!g.length) return `「${q}」という地名が見つかりません。県名と市区町村名、または近くの大きな市で試してください。`;
    const size = x => (x.population || 0) + (/^PPLA|ADM/.test(x.feature_code) ? 1e5 : 0) + (names[0] === x.name ? 5e4 : 0), p = [...g].sort((a, b) => size(b) - size(a))[0];
    const w = await get(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&hourly=temperature_2m,precipitation_probability,precipitation,weather_code&timezone=Asia%2FTokyo&forecast_days=7`);
    const d = w.daily, h = w.hourly, hour = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 13) + ':00', from = Math.max(0, h.time.indexOf(hour));
    // 傘が要るか、何時に寒いかは、1日1つの数字では分からないので、これから24時間を3時間おきに出す
    const near = [0, 3, 6, 9, 12, 15, 18, 21].map(k => from + k).filter(i => h.time[i]).map(i => `${+h.time[i].slice(8, 10)}日${+h.time[i].slice(11, 13)}時 ${WMO[h.weather_code[i]] || '不明'} ${h.temperature_2m[i]}℃ 降水確率${Math.max(...h.precipitation_probability.slice(i, i + 3))}%(${h.precipitation.slice(i, i + 3).reduce((a, b) => a + b, 0).toFixed(1)}mm)`).join('\n');
    return `${p.country} ${p.admin1 || ''} ${p.admin2 || ''} ${p.name}\n${PREF.includes(p.admin1) ? (await warned(p.admin1)) + '\n' : ''}# これから24時間(3時間ごと)\n${near}\n# 7日間\n` + d.time.map((t, i) => `${t}(${'日月火水木金土'[new Date(t).getUTCDay()]}) ${WMO[d.weather_code[i]] || '不明'} 最高${d.temperature_2m_max[i]}℃ 最低${d.temperature_2m_min[i]}℃ 降水確率${d.precipitation_probability_max[i]}%`).join('\n') + (g.length > 1 ? `\nほかの候補: ${g.filter(x => x !== p).map(x => `${x.admin1 || ''}${x.admin2 || ''}${x.name}`).join('、')}` : '') + '\n出典: https://open-meteo.com/';
  },
  async holidays(q) { const y = q.match(/20\d\d/)?.[0] || new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 4), d = await get('https://holidays-jp.github.io/api/v1/date.json'); return Object.entries(d).filter(([k]) => k.startsWith(y)).map(([k, v]) => `${k}(${'日月火水木金土'[new Date(k).getUTCDay()]}) ${v}`).join('\n') + '\n出典: https://holidays-jp.github.io/' || `${y}年のデータはありません`; },
  async exchange(q) {
    const [a = 'USD', b] = q.toUpperCase().match(/\b[A-Z]{3}\b/g) || [], to = (b ? [b] : ['JPY', 'USD', 'EUR', 'GBP', 'CNY', 'KRW']).filter(c => c !== a);
    const d = await get(`https://api.frankfurter.dev/v1/latest?base=${a}&symbols=${to}`);
    return `${d.date} 時点 1 ${d.base} = ${Object.entries(d.rates).map(([k, v]) => `${v} ${k}`).join(', ')}\n出典: https://frankfurter.dev/ (欧州中央銀行の参考値)`;
  },
  async law(q) { const d = await get(`https://laws.e-gov.go.jp/api/2/keyword?keyword=${enc(q)}&limit=8`); return d.items.map(i => `${i.revision_info.law_title}(${i.law_info.law_num}) https://laws.e-gov.go.jp/law/${i.law_info.law_id}\n${(i.sentences || []).slice(0, 2).map(s => '  ' + String(s.text).replace(/<[^>]+>/g, '').slice(0, 260)).join('\n')}`).join('\n') || '見つかりません'; },
  async books(q) { return ((await get(`https://cir.nii.ac.jp/opensearch/books?q=${enc(q)}&count=10&format=json`)).items || []).map(i => `- ${i.title} (${[].concat(i['dc:creator'] || []).slice(0, 3).join(', ')} ${[].concat(i['dc:publisher'] || [])[0] || ''} ${i['prism:publicationDate'] || i['dc:date'] || ''})\n  ${i.link?.['@id'] || i['@id']}`).join('\n') || '見つかりません'; },
  async papers_ja(q) {
    const [c, j] = await Promise.allSettled([get(`https://cir.nii.ac.jp/opensearch/articles?q=${enc(q)}&count=8&format=json`), get(`https://api.jstage.jst.go.jp/searchapi/do?service=3&text=${enc(q)}&count=8`, false)]);
    const a = c.status === 'fulfilled' ? (c.value.items || []).map(i => `- ${i.title} (${[].concat(i['dc:creator'] || []).slice(0, 3).join(', ')} ${i['prism:publicationDate'] || ''} ${i['prism:publicationName'] || ''})\n  ${i.link?.['@id'] || i['@id']}`) : [];
    const b = j.status === 'fulfilled' ? [...j.value.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => `- ${tag(e, 'article_title')} (${tag(e, 'author').slice(0, 60)} ${tag(e, 'pubyear')} ${tag(e, 'material_title')})\n  ${e.match(/<link[^>]*href="([^"]+)"/)?.[1] || tag(e, 'ja')}`) : [];
    return `# CiNii\n${a.join('\n') || 'なし'}\n# J-STAGE\n${b.join('\n') || 'なし'}`;
  },
  async papers_en(q) { const [x, c] = await Promise.allSettled([arxiv(q), crossref(q)]), t = (r, n) => `# ${n}\n${r.status === 'fulfilled' ? r.value || '見つかりません' : '取得できませんでした'}`; return t(c, 'Crossref(全分野の論文と本)') + '\n' + t(x, 'arXiv(理工系の公開前の論文)'); },
  async wiki(q) {
    const pages = Object.values((await get(`https://ja.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=3&prop=extracts%7Cinfo&exintro=1&explaintext=1&exlimit=4&inprop=url&gsrsearch=${enc(q)}`)).query?.pages || {}).sort((a, b) => a.index - b.index);
    return pages.map(p => `# ${p.title}\n${p.fullurl}\n${(p.extract || '').slice(0, 900)}`).join('\n\n') || '見つかりません';
  },
  async diet(q) {
    const [, who, rest] = q.match(/^(?:発言者|議員)[:：]\s*(\S+)\s*(.*)$/) || [, '', q], d = await get(`https://kokkai.ndl.go.jp/api/speech?maximumRecords=10&recordPacking=json${rest ? `&any=${enc(rest)}` : ''}${who ? `&speaker=${enc(who)}` : ''}`), words = rest.split(/\s+/).filter(Boolean);
    const part = s => { const t = s.replace(/\s+/g, ' '), i = Math.max(0, Math.min(...words.map(w => t.indexOf(w)).filter(i => i >= 0), t.length) - 120); return t.slice(i === t.length ? 0 : i, (i === t.length ? 0 : i) + 420); };
    return `全${d.numberOfRecords}件のうち、新しい順\n` + (d.speechRecord || []).filter(s => s.speaker !== '会議録情報').map(s => `- ${s.date} ${s.nameOfHouse} ${s.nameOfMeeting} ${s.speaker}(${s.speakerGroup || s.speakerPosition || '所属の記載なし'})\n  ${s.speechURL}\n  …${part(s.speech)}…`).join('\n') + '\n出典: 国会会議録検索システム';
  },
  async stats(q) {
    const name = Object.keys(STATS).sort((a, b) => b.length - a.length).find(k => q.includes(k)), code = q.match(/\b[A-Z]{2}(?:\.[A-Z0-9]{2,5}){1,5}\b/)?.[0] || STATS[name]; if (!code) return `その指標は番号が分かりません。使える名前: ${Object.keys(STATS).join('、')}。ほかは世界銀行の番号(例: SP.POP.TOTL)で指定してください`;
    const lands = [...new Set([...Object.keys(LAND).filter(k => q.includes(k)).map(k => LAND[k]), ...(q.replace(code, '').match(/\b[A-Z]{3}\b/g) || []).filter(x => x !== 'GDP')])], years = q.match(/(\d{4})\D+(\d{4})/), r = await get(`https://api.worldbank.org/v2/country/${(lands.length ? lands : ['JPN']).join(';')}/indicator/${code}?format=json&per_page=600${years ? `&date=${years[1]}:${years[2]}` : '&mrv=12'}`);
    const rows = (r[1] || []).filter(x => x.value !== null); if (!rows.length) return '値がありません。国の3文字の記号(例: JPN)と指標を確かめてください';
    const by = Map.groupBy(rows, x => x.country.value); return `${name || ''} ${rows[0].indicator.value} (${code})\n` + [...by].map(([c, l]) => `${c}: ${l.reverse().map(x => `${x.date}年 ${+x.value.toPrecision(6)}`).join(', ')}`).join('\n') + `\n出典: 世界銀行 https://data.worldbank.org/indicator/${code}`;
  },
  async cite(q) {
    const dois = [...new Set((q.match(/10\.\d{4,9}\/[^\s,、"'<>]+/g) || []).map(d => d.replace(/[.。)）]+$/, '')))].slice(0, 8), isbns = [...new Set((q.replace(/10\.\d{4,9}\/\S+/g, '').match(/(?:97[89][-\s]?)?\d(?:[-\s]?\d){8}[-\s]?[\dXx]/g) || []).map(x => x.replace(/[-\s]/g, '')))].filter(x => [10, 13].includes(x.length)).slice(0, 8);
    if (!dois.length && !isbns.length) return 'DOI(10. で始まる番号)か ISBN を渡してください。分からなければ、papers_en、papers_ja、books で題名を調べると番号が分かります';
    return `書誌の登録データから作った参考文献です。並べ方の決まりが指定されていれば、それに合わせて直してください。\n${(await Promise.all([...dois.map(byDoi), ...isbns.map(byIsbn)])).map(l => '- ' + l).join('\n')}`;
  },
  async earthquakes() { return (await get('https://www.jma.go.jp/bosai/quake/data/list.json')).filter(e => e.anm && e.maxi).slice(0, 12).map(e => `${e.at.slice(0, 16).replace('T', ' ')} ${e.anm} M${e.mag} 最大震度${e.maxi}`).join('\n') + '\n出典: 気象庁 https://www.jma.go.jp/bosai/map.html#contents=earthquake_map'; },
};
export const LOOKUPS = Object.keys(SOURCES);
export async function lookup(source, q) {
  if (!Object.hasOwn(SOURCES, source)) throw new HttpError(400, 'その情報源はありません');
  if (!String(q || '').trim() && !['holidays', 'earthquakes'].includes(source)) throw new HttpError(400, '調べる言葉が必要です');
  return SOURCES[source](String(q || '').trim().slice(0, 200));
}
