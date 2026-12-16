// The admins' Google Doc for the reels (owned by team@hacozy.com, shared as Editor with the service account
// rakuda-reels-doc@rakuda-engine.iam.gserviceaccount.com). A free 「アイデア」 tab first, where an admin writes ideas any
// time, then one tab per reel, newest first, then 「自動化以前の動画」. Before each reel the agent reads all of it: the
// ideas, every comment and every suggestion. After each post it writes every recent reel's numbers into its tab.
//
// Each reel tab is a small page: the title, one status line (date, posted or waiting, Instagram link), a borderless row
// of numbers (再生数, リーチ, 平均視聴, シェア, 保存), then 元ネタ, 台本, キャプション, 出典. The numbers row and the status line
// are updated in place, so comments and suggestions on the rest of the tab stay where they are.
//
// GitHub Actions signs in keylessly (Workload Identity Federation, google-github-actions/auth) and passes the access
// token as GOOGLE_TOKEN; locally: GOOGLE_TOKEN=$(gcloud auth print-access-token --impersonate-service-account=… --scopes=…).
//
//   node tools/doc.mjs read                 the ideas, every reel tab, open comments and suggestions, as Markdown (stdout)
//   node tools/doc.mjs ensure               the アイデア tab exists and is laid out: every idea a bullet, made ones struck
//                                           through and grey with 「→ 作成済み」
//   node tools/doc.mjs tab reels/<slug>     add the reel's tab, mark its アイデア line made and answer the comments it
//                                           acted on (reel.json `doc`); once, when it is staged
//   node tools/doc.mjs posted reels/<slug>  the tab's status line: posted, with the link (history.json)
//   node tools/doc.mjs views [--all]        the numbers of every reel posted in the last 30 days (or ever) (needs IG_TOKEN)
//   node tools/doc.mjs legacy               (re)write 「自動化以前の動画」: every other reel on @rakuda.studio (needs IG_TOKEN)
//   node tools/doc.mjs drop reels/<slug>    remove the reel's tab (then `tab` makes it again, e.g. with a new title)
//   node tools/doc.mjs unmade reels/<slug>  give the アイデア line that reel used back (its 「→ 作成済み（slug）」 removed), to be made again
//   node tools/doc.mjs restyle              lay every reel tab out again from its files (refused while the doc has open
//                                           comments: rewriting a tab would drop their anchors)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOC = process.env.REELS_DOC_ID ?? '1iPSkb2w8Rx2sBUaukT2PK2z39AmcxjadlcAgL-J5lyw';
const IDEAS = 'アイデア';
const LEGACY = '自動化以前の動画';
const MADE = '→ 作成済み';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const token = (process.env.GOOGLE_TOKEN ?? '').trim();
if (!token) throw new Error('GOOGLE_TOKEN is not set');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function g(method, url, body) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 429 && i < 6) { await wait(20000); continue; } // Docs allows 60 writes a minute
    if (!r.ok) throw new Error(`${method} ${url.split('?')[0]}: ${r.status} ${JSON.stringify(j.error ?? j).slice(0, 400)}`);
    return j;
  }
}
const DOCS = `https://docs.googleapis.com/v1/documents/${DOC}`;
const get = (mode = 'PREVIEW_WITHOUT_SUGGESTIONS') => g('GET', `${DOCS}?includeTabsContent=true&suggestionsViewMode=${mode}`);
const update = (requests) => requests.length ? g('POST', `${DOCS}:batchUpdate`, { requests }) : null;

const tabs = (doc) => { // every tab, child tabs included, in order
  const out = [];
  const walk = (list) => { for (const t of list ?? []) { out.push(t); walk(t.childTabs); } };
  walk(doc.tabs);
  return out;
};
const titleOf = (t) => t.tabProperties.title;
const tabById = (doc, id) => tabs(doc).find((t) => t.tabProperties.tabId === id);
const reelTab = (doc, slug) => tabs(doc).find((t) => titleOf(t).startsWith(slug + ' ') || titleOf(t) === slug);
const body = (tab) => tab.documentTab?.body?.content ?? [];
const runText = (p, marked) => (p.elements ?? []).map((e) => {
  const s = e.textRun?.content ?? '';
  if (!marked) return e.textRun?.suggestedInsertionIds?.length ? '' : s;
  if (e.textRun?.suggestedInsertionIds?.length) return `〔提案・追加: ${s.replace(/\n$/, '')}〕`;
  if (e.textRun?.suggestedDeletionIds?.length) return `〔提案・削除: ${s.replace(/\n$/, '')}〕`;
  return s;
}).join('').replace(/\n$/, '');
// the tab's paragraphs: [{text, marked, start, end, style}]; a table row comes as one entry, its cells joined by " | "
function paragraphs(tab) {
  const out = [];
  for (const el of body(tab)) {
    if (el.paragraph) out.push({ text: runText(el.paragraph), marked: runText(el.paragraph, true), start: el.startIndex, end: el.endIndex, style: el.paragraph.paragraphStyle?.namedStyleType, bullet: !!el.paragraph.bullet });
    else if (el.table) for (const row of el.table.tableRows ?? []) {
      const cells = row.tableCells.map((c) => c.content.filter((x) => x.paragraph).map((x) => [runText(x.paragraph), runText(x.paragraph, true)]));
      out.push({ text: cells.map((c) => c.map((x) => x[0]).join(' ')).join(' | '), marked: cells.map((c) => c.map((x) => x[1]).join(' ')).join(' | '), start: row.startIndex, end: row.endIndex, table: true });
    }
  }
  return out;
}

// ---- the look ------------------------------------------------------------------------------------------------------
const GREY = { red: 0.45, green: 0.47, blue: 0.51 };
const INK = { red: 0.1, green: 0.11, blue: 0.13 };
const LINE = { red: 0.89, green: 0.9, blue: 0.92 };
const color = (c) => ({ color: { rgbColor: c } });
const textStyle = (tabId, start, end, st) => {
  const s = {}, f = [];
  if (st.size) { s.fontSize = { magnitude: st.size, unit: 'PT' }; f.push('fontSize'); }
  if (st.bold !== undefined) { s.bold = st.bold; f.push('bold'); }
  if (st.color) { s.foregroundColor = color(st.color); f.push('foregroundColor'); }
  if (st.link) { s.link = { url: st.link }; f.push('link'); }
  if (st.strike !== undefined) { s.strikethrough = st.strike; f.push('strikethrough'); }
  return { updateTextStyle: { range: { tabId, startIndex: start, endIndex: end }, textStyle: s, fields: f.join(',') } };
};
const paraStyle = (tabId, start, end, st) => {
  const s = {}, f = [];
  if (st.named) { s.namedStyleType = st.named; f.push('namedStyleType'); }
  if (st.below !== undefined) { s.spaceBelow = { magnitude: st.below, unit: 'PT' }; f.push('spaceBelow'); }
  if (st.above !== undefined) { s.spaceAbove = { magnitude: st.above, unit: 'PT' }; f.push('spaceAbove'); }
  if (st.spacing) { s.lineSpacing = st.spacing; f.push('lineSpacing'); }
  return { updateParagraphStyle: { range: { tabId, startIndex: start, endIndex: end }, paragraphStyle: s, fields: f.join(',') } };
};

// Writes paragraphs at the start of an empty tab body: [{text, named, size, bold, color, link, links:[[from,to,url]],
// bullet, below, above, spacing}]. Returns the requests; indexes count UTF-16 code units, as JS string length does.
function write(tabId, paras, at = 1) {
  let text = '';
  const styles = [], bullets = [];
  for (const p of paras) {
    const start = at + text.length, end = start + p.text.length;
    text += p.text + '\n';
    styles.push(paraStyle(tabId, start, end + 1, { named: p.named ?? 'NORMAL_TEXT', below: p.below, above: p.above, spacing: p.spacing }));
    if (p.text && (p.size || p.bold !== undefined || p.color || p.link || p.strike)) styles.push(textStyle(tabId, start, end, p));
    for (const [a, b, url] of p.links ?? []) styles.push(textStyle(tabId, start + a, start + b, { link: url }));
    if (p.bullet) bullets.push([start, end + 1]);
  }
  return [{ insertText: { location: { tabId, index: at }, text } }, ...styles,
    ...bullets.map(([a, b]) => ({ createParagraphBullets: { range: { tabId, startIndex: a, endIndex: b }, bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE' } }))];
}
const clear = (tab) => {
  const end = body(tab).at(-1).endIndex;
  const tabId = tab.tabProperties.tabId;
  return end > 2 ? [{ deleteContentRange: { range: { tabId, startIndex: 1, endIndex: end - 1 } } }] : [];
};
// a hairline between rows (top and bottom: neighbouring cells share one border), never at the sides
const borders = (c, w) => Object.fromEntries(['borderTop', 'borderBottom', 'borderLeft', 'borderRight'].map((b) => { const on = w && (b === 'borderTop' || b === 'borderBottom'); return [b, { color: color(on ? c : { red: 1, green: 1, blue: 1 }), width: { magnitude: on ? w : 0, unit: 'PT' }, dashStyle: 'SOLID' }]; }));

// Puts a table at `index` of the tab, fills it with `rows` (strings, or {text, link}) and styles it: `look(r, c)` gives
// each cell's text style; `hairline` draws only a thin line under each row (otherwise no lines at all).
async function table(tabId, index, rows, look, hairline, widths) {
  await update([{ insertTable: { rows: rows.length, columns: rows[0].length, location: { tabId, index } } }]);
  const find = async () => body(tabById(await get(), tabId)).find((e) => e.table && e.startIndex >= index);
  let t = await find();
  const cells = t.table.tableRows.flatMap((row, r) => row.tableCells.map((cell, c) => ({ r, c, at: cell.content[0].startIndex, v: rows[r][c] })));
  await update(cells.filter((x) => (typeof x.v === 'object' ? x.v.text : x.v)).reverse().map((x) => ({ insertText: { location: { tabId, index: x.at }, text: String(typeof x.v === 'object' ? x.v.text : x.v) } })));
  t = await find();
  const reqs = [{ updateTableCellStyle: { tableStartLocation: { tabId, index: t.startIndex }, tableCellStyle: { ...borders(LINE, hairline ? 0.75 : 0), paddingTop: { magnitude: hairline ? 5 : 2, unit: 'PT' }, paddingBottom: { magnitude: hairline ? 5 : 2, unit: 'PT' }, paddingLeft: { magnitude: 0, unit: 'PT' } }, fields: 'borderTop,borderBottom,borderLeft,borderRight,paddingTop,paddingBottom,paddingLeft' } }];
  if (widths) widths.forEach((w, c) => reqs.push({ updateTableColumnProperties: { tableStartLocation: { tabId, index: t.startIndex }, columnIndices: [c], tableColumnProperties: { widthType: 'FIXED_WIDTH', width: { magnitude: w, unit: 'PT' } }, fields: 'widthType,width' } }));
  t.table.tableRows.forEach((row, r) => row.tableCells.forEach((cell, c) => {
    const p = cell.content[0], v = rows[r][c];
    if (p.endIndex - 1 > p.startIndex) reqs.push(textStyle(tabId, p.startIndex, p.endIndex - 1, { ...look(r, c), ...(typeof v === 'object' && v.link ? { link: v.link } : {}) }));
  }));
  await update(reqs);
}

// ---- a reel's tab --------------------------------------------------------------------------------------------------
const STATS = ['再生数', 'リーチ', '平均視聴', 'シェア', '保存'];
const jst = (iso) => new Date(Date.parse(iso) + 9 * 36e5).toISOString().slice(0, 16).replace('T', ' ');
function status(slug, row) { // [text, link range]
  if (!row) return [`${slug.slice(0, 10)}　·　19:00 JSTに投稿予定`, null];
  const when = row.posted ? jst(row.posted) : row.date;
  const t = `${when}　·　投稿済み　·　`;
  return [`${t}Instagramで見る`, [t.length, t.length + 'Instagramで見る'.length, row.permalink]];
}
async function renderReel(tab, dir) {
  const tabId = tab.tabProperties.tabId, slug = path.basename(dir);
  const reel = JSON.parse(fs.readFileSync(path.join(root, dir, 'reel.json'), 'utf8'));
  const caption = fs.readFileSync(path.join(root, dir, 'caption.txt'), 'utf8').trim();
  const row = JSON.parse(fs.readFileSync(path.join(root, 'history.json'), 'utf8')).find((r) => r.slug === slug && r.media_id);
  const [st, link] = status(slug, row);
  const insp = typeof reel.inspiration === 'string' ? { url: reel.inspiration } : reel.inspiration?.url ? reel.inspiration : null;
  const src = (reel.sources ?? []).map((s) => typeof s === 'string' ? { title: s, url: s.startsWith('http') ? s : null } : s);
  const lead = (label, rest) => ({ text: label + rest, bullet: true, links: [] });
  const ideaLine = lead('アイデア：', reel.doc?.idea ? `アイデアタブ「${reel.doc.idea}」` : 'エージェントが選んだテーマ');
  const inspLine = insp ? (() => { const v = insp.views ? `（${Number(insp.views).toLocaleString('en')}回再生${insp.days ? `、${insp.days}日` : ''}）` : ''; const name = insp.platform ?? '元の動画'; const l = lead('海外のバズ動画：', name + v); l.links.push(['海外のバズ動画：'.length, '海外のバズ動画：'.length + name.length, insp.url]); return l; })() : lead('海外のバズ動画：', 'なし');
  const paras = [
    { text: reel.title ?? reel.topic.split(/[(:（]/)[0].trim(), named: 'TITLE', below: 2 },
    { text: st, color: GREY, size: 10, links: link ? [link] : [], below: 14 },
    { text: '', size: 8, color: GREY, below: 4 }, // the numbers row goes above it; after a post it says when they were read
    { text: '元ネタ', named: 'HEADING_2', above: 18 }, inspLine, ideaLine,
    { text: '台本', named: 'HEADING_2', above: 18 },
    ...reel.lines.map((l) => ({ text: l, spacing: 140, below: 2 })),
    { text: 'キャプション', named: 'HEADING_2', above: 18 },
    ...caption.split('\n').map((l) => ({ text: l, color: GREY, size: 10, spacing: 130 })),
    ...(src.length ? [{ text: '出典', named: 'HEADING_2', above: 18 }, ...src.map((s) => { // only the source's name is the link; what it says follows in grey
      const cut = s.title.indexOf(': '), name = cut > 0 ? s.title.slice(0, cut) : s.title;
      return { text: s.title, bullet: true, size: 10, color: GREY, links: s.url ? [[0, name.length, s.url]] : [] };
    })] : []),
    { text: 'コメントや提案モードでの修正はこのタブに直接どうぞ。次の動画を作る前にエージェントが読みます。', color: GREY, size: 8, above: 24 },
  ];
  await update([...clear(tab), ...write(tabId, paras)]);
  const fresh = tabById(await get(), tabId);
  const spot = body(fresh).filter((e) => e.paragraph)[2].startIndex; // the empty paragraph after the status line
  await table(tabId, spot, [STATS, STATS.map(() => '—')], (r) => r === 0 ? { size: 8, color: GREY, bold: false } : { size: 18, bold: true, color: INK });
}
async function setStatus(tab, slug, row) {
  const tabId = tab.tabProperties.tabId;
  const p = paragraphs(tab).filter((x) => !x.table)[1]; // the line under the title
  if (!p || !/^\d{4}-\d{2}-\d{2}/.test(p.text)) return;
  const [st, link] = status(slug, row);
  await update([
    ...(p.end - 1 > p.start ? [{ deleteContentRange: { range: { tabId, startIndex: p.start, endIndex: p.end - 1 } } }] : []),
    { insertText: { location: { tabId, index: p.start }, text: st } },
    textStyle(tabId, p.start, p.start + st.length, { color: GREY, size: 10, bold: false }),
    ...(link ? [textStyle(tabId, p.start + link[0], p.start + link[1], { link: link[2] })] : []),
  ]);
}
async function setNumbers(tab, values, note) {
  const tabId = tab.tabProperties.tabId;
  const t = body(tab).find((e) => e.table);
  if (!t) return;
  const cells = t.table.tableRows[1].tableCells.map((c) => c.content[0]);
  await update(cells.map((p, i) => [p, values[i]]).reverse().flatMap(([p, v]) => [
    ...(p.endIndex - 1 > p.startIndex ? [{ deleteContentRange: { range: { tabId, startIndex: p.startIndex, endIndex: p.endIndex - 1 } } }] : []),
    { insertText: { location: { tabId, index: p.startIndex }, text: v } },
  ]));
  const fresh = tabById(await get(), tabId);
  const t2 = body(fresh).find((e) => e.table);
  const reqs = t2.table.tableRows[1].tableCells.map((c) => c.content[0]).map((p) => textStyle(tabId, p.startIndex, p.endIndex - 1, { size: 18, bold: true, color: INK }));
  const after = body(fresh).find((e) => e.paragraph && e.startIndex >= t2.endIndex);
  if (after) reqs.push(
    ...(after.endIndex - 1 > after.startIndex ? [{ deleteContentRange: { range: { tabId, startIndex: after.startIndex, endIndex: after.endIndex - 1 } } }] : []),
    { insertText: { location: { tabId, index: after.startIndex }, text: note } },
    textStyle(tabId, after.startIndex, after.startIndex + note.length, { color: GREY, size: 8 }));
  await update(reqs);
}

// ---- the アイデア tab -----------------------------------------------------------------------------------------------
// TITLE, a grey note, then every idea as a bullet: waiting ones in ink, made ones struck through and grey with
// 「→ 作成済み（slug）」. An admin writes anywhere in it, any way; this tidies it up before every read.
const IDEAS_NOTE = '※ 1行に1つ、自由に書いてください。毎晩19時の投稿のあと、次の動画を作る前にエージェントがまずここを読み、まだの案から作ります。作った案には線が引かれ「→ 作成済み」が付きます。';
async function tidyIdeas(doc) {
  let tab = tabs(doc).find((t) => titleOf(t) === IDEAS);
  if (!tab) {
    const r = await update([{ addDocumentTab: { tabProperties: { title: IDEAS, index: 0 } } }]);
    tab = tabById(await get(), r.replies[0].addDocumentTab.tabProperties.tabId);
  }
  const tabId = tab.tabProperties.tabId;
  let ps = paragraphs(tab);
  if (ps[0]?.text !== IDEAS || ps[0]?.style !== 'TITLE') { // the header, once, above whatever is there
    await update(write(tabId, [{ text: IDEAS, named: 'TITLE', below: 2 }, { text: IDEAS_NOTE, color: GREY, size: 9, below: 16 }]));
    tab = tabById(await get(), tabId); ps = paragraphs(tab);
  }
  const reqs = [];
  for (const p of ps.slice(2)) {
    if (p.table || !p.text.trim() || p.style?.startsWith('HEADING')) continue;
    const made = p.text.includes(MADE);
    if (!p.bullet) reqs.push({ createParagraphBullets: { range: { tabId, startIndex: p.start, endIndex: p.end }, bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE' } });
    reqs.push(paraStyle(tabId, p.start, p.end, { below: 6 }));
    reqs.push(textStyle(tabId, p.start, p.end - 1, made ? { color: GREY, strike: true, size: 11 } : { color: INK, strike: false, size: 11 }));
    if (made) { const i = p.text.indexOf(MADE); reqs.push(textStyle(tabId, p.start + i, p.end - 1, { strike: false, size: 9 })); }
  }
  await update(reqs);
}

// ---- commands ------------------------------------------------------------------------------------------------------
const cmd = process.argv[2];
const n = (x) => Number(x ?? 0).toLocaleString('en');
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const now = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(5, 16).replace('-', '/').replace('T', ' ');
const ig = async (p, q = {}) => {
  const key = (process.env.IG_TOKEN ?? '').trim();
  if (!key) throw new Error('IG_TOKEN is not set');
  const u = new URL(`https://graph.facebook.com/v23.0/${p}`);
  for (const [k, v] of Object.entries({ ...q, access_token: key })) u.searchParams.set(k, v);
  const j = await (await fetch(u)).json();
  if (j.error) throw new Error(j.error.message);
  return j;
};
const insights = async (id) => Object.fromEntries((await ig(`${id}/insights`, { metric: 'views,reach,ig_reels_avg_watch_time,shares,saved' })).data.map((m) => [m.name, m.values?.[0]?.value ?? 0]));

if (cmd === 'read') {
  await tidyIdeas(await get()).catch((e) => console.error(`::warning::アイデア tab not tidied: ${e.message}`));
  const doc = await get('SUGGESTIONS_INLINE');
  const all = tabs(doc);
  const ideas = all.find((t) => titleOf(t) === IDEAS);
  const out = [`# The admins' doc: ${doc.title}`, ''];
  out.push(`## ${IDEAS} tab (admins' free ideas; a line with 「${MADE}」 was already made)`, '');
  const list = ideas ? paragraphs(ideas).slice(2).map((p) => p.marked).filter((t) => t.trim() && !t.startsWith('※')) : [];
  out.push(list.length ? list.map((t) => `- ${t}`).join('\n') : '(no ideas)', '');
  out.push('## Reel tabs (one per reel, newest first; the numbers row = 再生数 | リーチ | 平均視聴 | シェア | 保存 on Instagram)', '');
  for (const t of all.filter((t) => t !== ideas)) out.push(`### ${titleOf(t)}`, paragraphs(t).map((p) => p.marked).join('\n').trim(), '');
  const { comments = [] } = await g('GET', `https://www.googleapis.com/drive/v3/files/${DOC}/comments?pageSize=100&includeDeleted=false&fields=comments(id,content,resolved,createdTime,author(displayName),quotedFileContent(value),replies(content,author(displayName),createdTime,deleted))`);
  const open = comments.filter((c) => !c.resolved);
  out.push(`## Open comments (${open.length}; resolved ones are done)`, '');
  for (const c of open) {
    out.push(`- [comment_id ${c.id}] ${c.author?.displayName ?? '?'} (${c.createdTime.slice(0, 10)})` + (c.quotedFileContent?.value ? ` on 「${c.quotedFileContent.value.slice(0, 200)}」` : '') + `: ${c.content}`);
    for (const r of (c.replies ?? []).filter((r) => !r.deleted)) out.push(`  - reply by ${r.author?.displayName ?? '?'}: ${r.content}`);
  }
  console.log(out.join('\n'));
  process.exit(0);
}

if (cmd === 'ensure') { await tidyIdeas(await get()); process.exit(0); }

if (cmd === 'tab') {
  const dir = process.argv[3];
  const slug = path.basename(dir);
  const reel = read(path.join(dir, 'reel.json'));
  let doc = await get();
  if (reelTab(doc, slug)) { console.log(`${slug} already has its tab`); process.exit(0); } // so a rerun never replies twice
  // newest first right after アイデア, wherever a backfill adds it: after every reel tab with a later slug
  const top = doc.tabs ?? [];
  const index = (top.some((t) => titleOf(t) === IDEAS) ? 1 : 0) + top.filter((t) => /^\d{4}-\d{2}-\d{2}/.test(titleOf(t)) && titleOf(t).split(' ')[0] > slug).length;
  const name = reel.title ?? reel.topic.split(/[(:（]/)[0].trim();
  const r = await update([{ addDocumentTab: { tabProperties: { title: [...`${slug} ${name}`].slice(0, 50).join('').trim(), index } } }]);
  await renderReel(tabById(await get(), r.replies[0].addDocumentTab.tabProperties.tabId), dir);
  console.log(`added the tab for ${slug}`);
  // the idea it used: 「→ 作成済み（slug）」 at the end of that line in アイデア, so no later reel makes it again
  doc = await get();
  const ideas = tabs(doc).find((t) => titleOf(t) === IDEAS);
  const want = reel.doc?.idea?.trim();
  if (ideas && want) {
    const p = paragraphs(ideas).find((x) => !x.table && x.text.includes(want));
    if (p && !p.text.includes(MADE)) { await update([{ insertText: { location: { tabId: ideas.tabProperties.tabId, index: p.end - 1 }, text: ` ${MADE}（${slug}）` } }]); await tidyIdeas(await get()); }
    else if (!p) console.log(`::warning::idea 「${want}」 not found in the ${IDEAS} tab`);
  }
  // a short answer under each comment it acted on, so the admin sees it was read
  for (const c of reel.doc?.replies ?? []) {
    try { await g('POST', `https://www.googleapis.com/drive/v3/files/${DOC}/comments/${c.comment_id}/replies?fields=id`, { content: c.text }); }
    catch (e) { console.log(`::warning::reply to ${c.comment_id} failed: ${e.message}`); }
  }
  process.exit(0);
}

if (cmd === 'restyle') {
  const { comments = [] } = await g('GET', `https://www.googleapis.com/drive/v3/files/${DOC}/comments?pageSize=100&fields=comments(resolved)`);
  if (comments.some((c) => !c.resolved)) throw new Error('the doc has open comments: rewriting tabs would drop their anchors');
  const only = process.argv[3];
  for (const t of tabs(await get())) {
    const slug = titleOf(t).split(' ')[0];
    if (only && slug !== only) continue;
    if (!fs.existsSync(path.join(root, 'reels', slug, 'reel.json'))) continue;
    await renderReel(t, `reels/${slug}`);
    console.log(`restyled ${slug}`);
  }
  await tidyIdeas(await get());
  process.exit(0);
}

if (cmd === 'unmade') { // an idea whose reel was thrown away: waiting again, made by the next run
  const slug = path.basename(process.argv[3]);
  const ideas = tabs(await get()).find((t) => titleOf(t) === IDEAS);
  const mark = ` ${MADE}（${slug}）`;
  const p = ideas && paragraphs(ideas).find((x) => !x.table && x.text.includes(mark));
  if (p) { const i = p.start + p.text.indexOf(mark); await update([{ deleteContentRange: { range: { tabId: ideas.tabProperties.tabId, startIndex: i, endIndex: i + mark.length } } }]); await tidyIdeas(await get()); }
  console.log(p ? `「${p.text.replace(mark, '')}」 is waiting again` : `no idea marked ${slug}`);
  process.exit(0);
}

if (cmd === 'drop') { // remove a reel's tab (to make it again with `tab`, e.g. after its title changed)
  const tab = reelTab(await get(), path.basename(process.argv[3]));
  if (tab) await update([{ deleteTab: { tabId: tab.tabProperties.tabId } }]);
  console.log(tab ? `dropped ${titleOf(tab)}` : 'no such tab');
  process.exit(0);
}

if (cmd === 'posted') {
  const slug = path.basename(process.argv[3]);
  const row = read('history.json').find((r) => r.slug === slug && r.media_id);
  const tab = reelTab(await get(), slug);
  if (!row || !tab) { console.log(`no ${row ? 'tab' : 'history row'} for ${slug}`); process.exit(0); }
  await setStatus(tab, slug, row);
  console.log(`marked ${slug} posted`);
  process.exit(0);
}

if (cmd === 'views') {
  const only = process.argv[3]?.startsWith('20') ? process.argv[3] : null;
  const since = process.argv.includes('--all') || only ? 0 : Date.now() - 30 * 864e5;
  const rows = read('history.json').filter((r) => r.media_id && Date.parse(r.posted ?? r.date ?? '') >= since && (!only || r.slug === only));
  const at = now();
  for (const r of rows) {
    const tab = reelTab(await get(), r.slug);
    if (!tab) continue;
    let v;
    try { v = await insights(r.media_id); } catch (e) { console.log(`::warning::${r.slug}: ${e.message}`); continue; }
    const values = [n(v.views), n(v.reach), `${(Number(v.ig_reels_avg_watch_time ?? 0) / 1000).toFixed(1)}秒`, n(v.shares), n(v.saved)];
    await setNumbers(tab, values, `${at} JST時点`);
    await setStatus(reelTab(await get(), r.slug), r.slug, r);
    console.log(`${r.slug}: ${values.join(' | ')}`);
  }
  process.exit(0);
}

if (cmd === 'legacy') { // every reel on the account that this pipeline did not post, newest first, with its numbers
  const mine = new Set(read('history.json').map((r) => r.media_id).filter(Boolean));
  const media = [];
  for (let page = await ig('17841427417353234/media', { fields: 'id,caption,timestamp,permalink,media_product_type', limit: '100' }); ;) {
    media.push(...page.data);
    if (!page.paging?.next) break;
    page = await (await fetch(page.paging.next)).json();
  }
  const rows = [['投稿日', '動画', '再生数', 'リーチ', '保存']];
  for (const m of media.filter((m) => m.media_product_type === 'REELS' && !mine.has(m.id))) {
    let v = {};
    try { v = await insights(m.id); } catch {}
    const head = (m.caption ?? '').split('\n')[0].replace(/\s+/g, ' ').slice(0, 40) || '（キャプションなし）';
    rows.push([m.timestamp.slice(0, 10), { text: head, link: m.permalink }, n(v.views), n(v.reach), n(v.saved)]);
  }
  const doc = await get();
  let tab = tabs(doc).find((t) => titleOf(t) === LEGACY);
  if (!tab) {
    const r = await update([{ addDocumentTab: { tabProperties: { title: LEGACY, index: (doc.tabs ?? []).length } } }]); // last
    tab = tabById(await get(), r.replies[0].addDocumentTab.tabProperties.tabId);
  }
  const tabId = tab.tabProperties.tabId;
  await update([...clear(tab), ...write(tabId, [
    { text: LEGACY, named: 'TITLE', below: 2 },
    { text: `@rakuda.studio のリールのうち、自動化（2026-11）より前や手で投稿したもの。新しい順。${now()} JST時点。`, color: GREY, size: 9, below: 14 },
    { text: '' },
  ])]);
  const spot = body(tabById(await get(), tabId)).filter((e) => e.paragraph)[2].startIndex;
  await table(tabId, spot, rows, (r, c) => r === 0 ? { size: 8, color: GREY, bold: false } : { size: 10, color: INK, bold: c === 2 }, true, [72, 228, 64, 64, 40]);
  console.log(`${LEGACY}: ${rows.length - 1} reels`);
  process.exit(0);
}

console.error('usage: node tools/doc.mjs read | ensure | tab reels/<slug> | posted reels/<slug> | views [--all|<slug>] | legacy | restyle [<slug>]');
process.exit(1);
