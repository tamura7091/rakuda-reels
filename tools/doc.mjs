// The admins' Google Doc for the reels (owned by team@hacozy.com, shared as Editor with the service account
// rakuda-reels-doc@rakuda-engine.iam.gserviceaccount.com). One tab per reel, plus a free 「アイデア」 tab where an admin
// writes ideas any time. Before each reel the agent reads all of it: the ideas, every comment and every suggestion.
// After each post it writes every recent reel's views into that reel's tab.
//
// GitHub Actions signs in keylessly (Workload Identity Federation, google-github-actions/auth) and passes the access
// token as GOOGLE_TOKEN; locally: GOOGLE_TOKEN=$(gcloud auth print-access-token --impersonate-service-account=… --scopes=…).
//
//   node tools/doc.mjs read                 the ideas, every reel tab, open comments and suggestions, as Markdown (stdout)
//   node tools/doc.mjs tab reels/<slug>     add the reel's tab (script, caption, sources), mark its アイデア line used and
//                                           answer the comments it acted on (reel.json `doc`); once, when it is staged
//   node tools/doc.mjs posted reels/<slug>  set the tab's 状態 to posted, with the link (history.json)
//   node tools/doc.mjs views [--all]        write views/reach/watch time/shares/saves of every reel posted in the last
//                                           30 days (or ever) into its tab (needs IG_TOKEN)
//   node tools/doc.mjs legacy               (re)write the 「自動化以前の動画」 tab: every other reel on @rakuda.studio,
//                                           with its views (needs IG_TOKEN)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOC = process.env.REELS_DOC_ID ?? '1iPSkb2w8Rx2sBUaukT2PK2z39AmcxjadlcAgL-J5lyw';
const IDEAS = 'アイデア';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const token = (process.env.GOOGLE_TOKEN ?? '').trim();
if (!token) throw new Error('GOOGLE_TOKEN is not set');

async function g(method, url, body) {
  const r = await fetch(url, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${url.split('?')[0]}: ${r.status} ${JSON.stringify(j.error ?? j).slice(0, 400)}`);
  return j;
}
const DOCS = `https://docs.googleapis.com/v1/documents/${DOC}`;
const get = (mode = 'SUGGESTIONS_INLINE') => g('GET', `${DOCS}?includeTabsContent=true&suggestionsViewMode=${mode}`);
const update = (requests) => requests.length ? g('POST', `${DOCS}:batchUpdate`, { requests }) : null;

const tabs = (doc) => { // every tab, child tabs included, in order
  const out = [];
  const walk = (list) => { for (const t of list ?? []) { out.push(t); walk(t.childTabs); } };
  walk(doc.tabs);
  return out;
};
// the tab's paragraphs: [{text, start, end, marked}] where `marked` shows suggested insertions/deletions
function paragraphs(tab) {
  const out = [];
  const walk = (content) => {
    for (const el of content ?? []) {
      if (el.paragraph) {
        let text = '', marked = '';
        for (const e of el.paragraph.elements ?? []) {
          const s = e.textRun?.content ?? '';
          text += e.textRun?.suggestedInsertionIds?.length ? '' : s;
          if (e.textRun?.suggestedInsertionIds?.length) marked += `〔提案・追加: ${s.replace(/\n$/, '')}〕`;
          else if (e.textRun?.suggestedDeletionIds?.length) marked += `〔提案・削除: ${s.replace(/\n$/, '')}〕`;
          else marked += s;
        }
        out.push({ text: text.replace(/\n$/, ''), marked: marked.replace(/\n$/, ''), start: el.startIndex, end: el.endIndex });
      } else if (el.table) for (const row of el.table.tableRows ?? []) for (const cell of row.tableCells ?? []) walk(cell.content);
    }
  };
  walk(tab.documentTab?.body?.content);
  return out;
}
const titleOf = (t) => t.tabProperties.title;
const reelTab = (doc, slug) => tabs(doc).find((t) => titleOf(t).startsWith(slug + ' ') || titleOf(t) === slug);

// replace the whole text of the first paragraph starting with `label` in the tab
function setLine(tab, label, text) {
  const p = paragraphs(tab).find((x) => x.text.startsWith(label));
  if (!p) return [];
  const tabId = tab.tabProperties.tabId;
  const reqs = [];
  if (p.end - 1 > p.start) reqs.push({ deleteContentRange: { range: { tabId, startIndex: p.start, endIndex: p.end - 1 } } });
  reqs.push({ insertText: { location: { tabId, index: p.start }, text } });
  return reqs;
}

const cmd = process.argv[2];
const n = (x) => Number(x ?? 0).toLocaleString('en');
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));

if (cmd === 'read') {
  const doc = await get();
  const all = tabs(doc);
  const ideas = all.find((t) => titleOf(t) === IDEAS);
  const out = [`# The admins' doc: ${doc.title}`, ''];
  out.push(`## ${IDEAS} tab (admins' free ideas, newest wishes first; a line ending 「→ 使用済み」 was already made)`, '');
  out.push(ideas ? paragraphs(ideas).map((p) => p.marked).join('\n').trim() || '(empty)' : '(no アイデア tab yet)', '');
  out.push('## Reel tabs (one per reel, newest first; 再生数 = Instagram numbers the agent wrote after posting)', '');
  for (const t of all.filter((t) => t !== ideas)) {
    out.push(`### ${titleOf(t)}`, paragraphs(t).map((p) => p.marked).join('\n').trim(), '');
  }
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

if (cmd === 'ensure') { // the アイデア tab exists, first (an admin writes there; the agent only appends 「→ 使用済み」)
  const doc = await get('PREVIEW_WITHOUT_SUGGESTIONS');
  if (tabs(doc).some((t) => titleOf(t) === IDEAS)) process.exit(0);
  const r = await update([{ addDocumentTab: { tabProperties: { title: IDEAS, index: 0 } } }]);
  const tabId = r.replies[0].addDocumentTab.tabProperties.tabId;
  await update([{ insertText: { location: { tabId, index: 1 }, text: 'ここに動画のアイデアを自由に書いてください（1行に1つ）。毎晩19時の投稿のあと、次の動画を作る前にエージェントがまずここを読みます。使ったアイデアには「→ 使用済み」が付きます。\n\n' } }]);
  console.log(`added the ${IDEAS} tab`);
  process.exit(0);
}

if (cmd === 'tab') {
  const dir = process.argv[3];
  const slug = path.basename(dir);
  const reel = read(path.join(dir, 'reel.json'));
  const caption = fs.readFileSync(path.join(root, dir, 'caption.txt'), 'utf8').trim();
  let doc = await get('PREVIEW_WITHOUT_SUGGESTIONS');
  if (reelTab(doc, slug)) { console.log(`${slug} already has its tab`); process.exit(0); } // so a rerun never replies twice
  {
    // newest first right after アイデア, wherever a backfill adds it: after every reel tab with a later slug
    const top = doc.tabs ?? [];
    const index = (top.some((t) => titleOf(t) === IDEAS) ? 1 : 0) + top.filter((t) => /^\d{4}-\d{2}-\d{2}/.test(titleOf(t)) && titleOf(t).split(' ')[0] > slug).length;
    const name = reel.title ?? reel.topic.split(/[(:（]/)[0].trim();
    const r = await update([{ addDocumentTab: { tabProperties: { title: [...`${slug} ${name}`].slice(0, 50).join('').trim(), index } } }]);
    const tabId = r.replies[0].addDocumentTab.tabProperties.tabId;
    const insp = reel.inspiration?.url ? `${reel.inspiration.url}${reel.inspiration.views ? `（${Number(reel.inspiration.views).toLocaleString('en')}回再生）` : ''}` : 'なし';
    const blocks = [
      ['状態: 投稿待ち（19:00 JSTに投稿）'],
      ['再生数: まだ投稿していません'],
      [`タイトル: ${reel.title ?? ''}`],
      [`元ネタ: ${insp}`],
      [`アイデア: ${reel.doc?.idea ? `アイデアタブの「${reel.doc.idea}」` : 'エージェントが海外のバズ動画から選択'}`],
      ['台本', ...reel.lines],
      ['キャプション', caption],
      ['出典', ...(reel.sources ?? []).map((s) => `${s.title}: ${s.url}`)],
      ['コメントや提案モードの修正はこのタブに直接どうぞ。次の動画を作る前にエージェントが読みます。'],
    ];
    const heads = ['台本', 'キャプション', '出典'];
    let text = '', styles = [];
    for (const b of blocks) for (const line of b) {
      const start = 1 + text.length;
      text += line + '\n';
      if (heads.includes(line)) styles.push({ updateParagraphStyle: { range: { tabId, startIndex: start, endIndex: start + line.length + 1 }, paragraphStyle: { namedStyleType: 'HEADING_2' }, fields: 'namedStyleType' } });
    }
    // indexes count UTF-16 code units, as JS string length does
    await update([{ insertText: { location: { tabId, index: 1 }, text } }, ...styles]);
    console.log(`added the tab for ${slug}`);
    doc = await get('PREVIEW_WITHOUT_SUGGESTIONS');
  }
  // the idea it used: 「→ 使用済み」 at the end of that line in アイデア, so no later reel makes it again
  const ideas = tabs(doc).find((t) => titleOf(t) === IDEAS);
  const want = reel.doc?.idea?.trim();
  if (ideas && want) {
    const p = paragraphs(ideas).find((x) => x.text.includes(want));
    if (p && !p.text.includes('→ 使用済み')) await update([{ insertText: { location: { tabId: ideas.tabProperties.tabId, index: p.end - 1 }, text: ` → 使用済み（${slug}）` } }]);
    else if (!p) console.log(`::warning::idea 「${want}」 not found in the ${IDEAS} tab`);
  }
  // a short answer under each comment it acted on, so the admin sees it was read
  for (const c of reel.doc?.replies ?? []) {
    try { await g('POST', `https://www.googleapis.com/drive/v3/files/${DOC}/comments/${c.comment_id}/replies?fields=id`, { content: c.text }); }
    catch (e) { console.log(`::warning::reply to ${c.comment_id} failed: ${e.message}`); }
  }
  process.exit(0);
}

if (cmd === 'posted') {
  const slug = path.basename(process.argv[3]);
  const row = read('history.json').find((r) => r.slug === slug);
  const tab = reelTab(await get('PREVIEW_WITHOUT_SUGGESTIONS'), slug);
  if (!row || !tab) { console.log(`no ${row ? 'tab' : 'history row'} for ${slug}`); process.exit(0); }
  const at = row.posted ? new Date(Date.parse(row.posted) + 9 * 36e5).toISOString().slice(0, 16).replace('T', ' ') + ' JST' : row.date; // early rows have only the date
  await update(setLine(tab, '状態:', `状態: 投稿済み ${at} ${row.permalink}`));
  console.log(`marked ${slug} posted`);
  process.exit(0);
}

if (cmd === 'views') {
  const ig = (process.env.IG_TOKEN ?? '').trim();
  if (!ig) throw new Error('IG_TOKEN is not set');
  const since = process.argv.includes('--all') ? 0 : Date.now() - 30 * 864e5;
  const rows = read('history.json').filter((r) => r.media_id && Date.parse(r.posted ?? r.date ?? '') >= since);
  const doc = await get('PREVIEW_WITHOUT_SUGGESTIONS');
  const now = new Date(Date.now() + 9 * 36e5).toISOString().slice(5, 16).replace('-', '/').replace('T', ' ');
  for (const r of rows) {
    const tab = reelTab(doc, r.slug);
    if (!tab) continue;
    const u = new URL(`https://graph.facebook.com/v23.0/${r.media_id}/insights`);
    u.searchParams.set('metric', 'views,reach,ig_reels_avg_watch_time,shares,saved');
    u.searchParams.set('access_token', ig);
    const j = await (await fetch(u)).json();
    if (j.error) { console.log(`::warning::${r.slug}: ${j.error.message}`); continue; }
    const v = Object.fromEntries((j.data ?? []).map((m) => [m.name, m.values?.[0]?.value ?? 0]));
    const line = `再生数: ${n(v.views)}（リーチ ${n(v.reach)}、平均視聴 ${(Number(v.ig_reels_avg_watch_time ?? 0) / 1000).toFixed(1)}秒、シェア ${n(v.shares)}、保存 ${n(v.saved)}）${now} JST時点`;
    // one tab at a time: each update moves the indexes of that tab only
    await update(setLine(tab, '再生数:', line));
    console.log(`${r.slug}: ${line}`);
  }
  process.exit(0);
}

if (cmd === 'legacy') { // every reel on the account that this pipeline did not post, newest first, with its views
  const ig = (process.env.IG_TOKEN ?? '').trim();
  if (!ig) throw new Error('IG_TOKEN is not set');
  const mine = new Set(read('history.json').map((r) => r.media_id).filter(Boolean));
  const fb = async (p, q) => { const u = new URL(`https://graph.facebook.com/v23.0/${p}`); for (const [k, v] of Object.entries({ ...q, access_token: ig })) u.searchParams.set(k, v); const j = await (await fetch(u)).json(); if (j.error) throw new Error(j.error.message); return j; };
  const media = [];
  for (let page = await fb('17841427417353234/media', { fields: 'id,caption,timestamp,permalink,media_product_type', limit: '100' }); ; ) {
    media.push(...page.data);
    if (!page.paging?.next) break;
    page = await (await fetch(page.paging.next)).json();
  }
  const lines = ['@rakuda.studio のリール のうち、自動化（2026-11）より前や手動で投稿したもの。新しい順。毎回の動画作成の前にエージェントが読みます。', ''];
  for (const m of media.filter((m) => m.media_product_type === 'REELS' && !mine.has(m.id))) {
    let v = {};
    try { v = Object.fromEntries((await fb(`${m.id}/insights`, { metric: 'views,reach,shares,saved' })).data.map((x) => [x.name, x.values?.[0]?.value ?? 0])); } catch {}
    const head = (m.caption ?? '').split('\n')[0].slice(0, 60);
    lines.push(`${m.timestamp.slice(0, 10)} ${head}　再生数 ${n(v.views)}、リーチ ${n(v.reach)}、シェア ${n(v.shares)}、保存 ${n(v.saved)}　${m.permalink}`);
  }
  const TITLE = '自動化以前の動画';
  let doc = await get('PREVIEW_WITHOUT_SUGGESTIONS');
  let tab = tabs(doc).find((t) => titleOf(t) === TITLE);
  if (!tab) {
    await update([{ addDocumentTab: { tabProperties: { title: TITLE, index: tabs(doc).length } } }]); // last
    doc = await get('PREVIEW_WITHOUT_SUGGESTIONS');
    tab = tabs(doc).find((t) => titleOf(t) === TITLE);
  }
  const tabId = tab.tabProperties.tabId;
  const end = tab.documentTab.body.content.at(-1).endIndex;
  await update([...(end > 2 ? [{ deleteContentRange: { range: { tabId, startIndex: 1, endIndex: end - 1 } } }] : []), { insertText: { location: { tabId, index: 1 }, text: lines.join('\n') } }]);
  console.log(`${TITLE}: ${lines.length - 2} reels`);
  process.exit(0);
}

console.error('usage: node tools/doc.mjs read | ensure | tab reels/<slug> | posted reels/<slug> | views');
process.exit(1);
