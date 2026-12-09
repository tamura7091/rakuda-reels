// Public-facing counts only: this public repository must never store private watch-time/saves/reach data.
// IG_TOKEN is used only for read requests; never log Meta's raw errors or token-bearing URLs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HOUR = 3600000;
export const WINDOWS = { '24h': 24, '72h': 72, '7d': 168 };
const count = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
export const median = values => {
  const a = values.filter(x => count(x) !== null).sort((a, b) => a - b);
  return a.length ? (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2 : null;
};
export function insightValue(result, metric = 'views') {
  const row = result.data?.find(x => x.name === metric);
  return count(row?.values?.[0]?.value ?? row?.total_value?.value);
}
export function observe(previous, metadata, metrics, at) {
  const age = (Date.parse(at) - Date.parse(metadata.posted)) / HOUR;
  if (!Number.isFinite(age) || age < 0) throw new Error('Invalid publication time');
  const observation = { at, age_hours: Math.round(age * 100) / 100,
    views: count(metrics.views), likes: count(metrics.likes), comments: count(metrics.comments) };
  const checkpoints = { ...previous?.checkpoints };
  for (const [name, hours] of Object.entries(WINDOWS)) {
    // Do not backfill missed checkpoints from today's lifetime total. Actual age is always retained.
    if (observation.views !== null && age >= hours && age <= hours + 6 &&
        !checkpoints[name]) checkpoints[name] = observation;
  }
  return { ...metadata, checkpoints, latest: observation };
}
function currentFormat(row) { return row.script_chars >= 440 && row.script_chars <= 560; }
function eligiblePost(post) {
  return post.account === 'rakuda.studio' && post.origin === 'automation' && !post.collaboration && currentFormat(post);
}
function matchedCheckpoint(post, window, now) {
  const observation = post?.checkpoints?.[window];
  const age = observation?.age_hours;
  return count(observation?.views) !== null && Number.isFinite(age) && age >= WINDOWS[window] &&
    age <= WINDOWS[window] + 6 && Date.parse(observation.at) <= Date.parse(now) ? observation : null;
}
export function evaluateExperiments(state, now = new Date().toISOString()) {
  const posts = Object.values(state.posts ?? {});
  return posts.filter(post => {
    const age = (Date.parse(now) - Date.parse(post.posted)) / HOUR;
    return eligiblePost(post) && post.experiment && age >= 0 && age < 672;
  }).sort((a, b) => Date.parse(b.posted) - Date.parse(a.posted) || a.slug.localeCompare(b.slug)).map(post => {
    const experiment = post.experiment;
    const result = { slug: post.slug, reference_slug: experiment.reference_slug ?? null,
      hypothesis: experiment.hypothesis ?? null, variable: experiment.variable ?? null, family: experiment.family ?? null,
      status: 'awaiting_matched_observation', window: null, views: null, reference_views: null,
      delta_views: null, relative_to_reference: null };
    if (experiment.reference_slug === null) return { ...result, status: 'exploration_without_reference' };
    const reference = posts.find(candidate => candidate.slug === experiment.reference_slug && eligiblePost(candidate) && candidate.slug !== post.slug);
    if (!reference) return result;
    for (const window of ['7d', '72h', '24h']) {
      const observation = matchedCheckpoint(post, window, now);
      const referenceObservation = matchedCheckpoint(reference, window, now);
      if (!observation || !referenceObservation) continue;
      return { ...result, status: 'matched_observation', window,
        views: observation.views, reference_views: referenceObservation.views,
        delta_views: observation.views - referenceObservation.views,
        relative_to_reference: referenceObservation.views > 0 ? Math.round(observation.views / referenceObservation.views * 100) / 100 : null,
        observed_at: observation.at, observed_age_hours: observation.age_hours,
        reference_observed_at: referenceObservation.at, reference_observed_age_hours: referenceObservation.age_hours };
    }
    return result;
  });
}
export function selectEvidence(state, now = new Date().toISOString(), sequence = 0) {
  const valid = Object.values(state.posts ?? {}).filter(p => eligiblePost(p) &&
    Date.parse(p.latest?.at) <= Date.parse(now) && Date.parse(now) - Date.parse(p.latest?.at) <= 48 * HOUR);
  let window = null, cohort = [];
  for (const name of ['7d', '72h', '24h']) {
    const rows = valid.filter(p => matchedCheckpoint(p, name, now));
    if (rows.length >= 3) { window = name; cohort = rows.map(p => ({ p, o: p.checkpoints[name] })); break; }
  }
  if (!window) {
    // Bootstrap is explicitly exploratory; lifetime views at different ages cannot prove a winning structure.
    cohort = valid.filter(p => p.latest.age_hours >= 168 && p.latest.age_hours < 672 && count(p.latest.views) !== null)
      .map(p => ({ p, o: p.latest }));
    if (cohort.length >= 3) window = 'bootstrap_7_28d'; else cohort = [];
  }
  const baseline = median(cohort.map(x => x.o.views));
  const ranked = cohort.map(({p, o}) => ({ slug: p.slug, title: p.title, hook: p.hook, views: o.views,
    permalink: p.permalink, observed_at: o.at, observed_age_hours: o.age_hours,
    relative_to_median: baseline > 0 ? Math.round(o.views / baseline * 100) / 100 : null,
    experiment: p.experiment ?? null })).sort((a, b) => b.views - a.views || a.slug.localeCompare(b.slug));
  const matched = window && window !== 'bootstrap_7_28d';
  return { generated_at: now, mode: matched && sequence % 4 !== 3 ? 'test' : 'explore',
    evidence: { window, n: cohort.length, median_views: baseline,
      confidence: matched ? 'observational' : 'exploratory' },
    evaluations: evaluateExperiments(state, now),
    references: ranked.slice(0, 3), low_references: ranked.length >= 6 ? ranked.slice(-3).reverse() : [],
    instruction: matched
      ? '同じ観測窓・現行文字数の自動投稿を比較。因果関係は未確定。上位の仕掛けから仮説を1つ選び、変える変数は1つ。4回に1回は別の仕掛けを探索する。'
      : '比較可能な観測窓が不足。累計の順位は仮説の材料だけに使い、勝ちパターンと断定しない。新しい仕掛けを1つ検証する。' };
}
export function makeBrief(state, selection) {
  const line = r => `- ${r.slug} | ${r.title} | views=${r.views} | 投稿後${r.observed_age_hours}h | 中央値比=${r.relative_to_median ?? '不明'} | 冒頭=${JSON.stringify(r.hook)} | 実験=${JSON.stringify(r.experiment)} | ${r.permalink}`;
  const context = Object.values(state.posts ?? {}).filter(p => p.latest?.views !== null && p.latest?.views !== undefined &&
    p.latest.age_hours >= 168 && p.account === 'rakuda.studio' && p.origin === 'automation' && !p.collaboration && !currentFormat(p))
    .sort((a,b) => b.latest.views - a.latest.views).slice(0, 2);
  return `# Rakuda performance feedback\n取得試行: ${state.last_attempt ?? '未取得'} / 最後の成功: ${state.last_success ?? 'なし'}\n` +
    `状態: ${state.status ?? 'unknown'} / 今回の取得失敗: ${state.failures?.length ?? 0}件\n` +
    `比較窓: ${selection.evidence.window ?? '不足'} / n=${selection.evidence.n} / views中央値=${selection.evidence.median_views ?? '不明'} / mode=${selection.mode}\n` +
    `${selection.instruction}\n\n` +
    'APIのviewsはInstagramの再生累計。UI表示・広告・Facebook合算とは一致しない場合がある。欠測は0ではない。APIは最大48時間遅れる場合があり、観測時刻と実際の投稿後時間を必ず読む。24h/72h/7dは各目標から6h以内で初めて取得した値。途中経過は復元しない。\n' +
    '同一アカウントの自動投稿・現行440〜560文字を比較する。Hacozyや共同投稿、短尺時代の再生数を同じ基準に混ぜない。再生数だけで離脱原因・因果・視聴維持率は分からない。保存・共有・平均視聴時間・完視聴率は未取得。\n\n' +
    `## 最近の実験結果（観測上の比較・因果は未確定）\n${(selection.evaluations ?? []).map(e => e.status === 'matched_observation'
      ? `- ${e.slug} vs ${e.reference_slug}: ${e.window} / ${e.views} vs ${e.reference_views} views / 差=${e.delta_views} / 比=${e.relative_to_reference ?? '不明'} / 観測時の投稿後時間=${e.observed_age_hours}h vs ${e.reference_observed_age_hours}h / 変数=${e.variable} / 仮説=${e.hypothesis}`
      : `- ${e.slug}: ${e.status} / 参照=${e.reference_slug ?? 'なし'} / 変数=${e.variable} / 仮説=${e.hypothesis}`).join('\n') || '対象の実験はまだない。'}\n同じ観測窓の再生数比較であり、題材・投稿時刻・配信条件などの違いは統制していない。仮説の証明や改善の原因とは断定しない。\n\n` +
    `## 上位の比較対象（仮説の材料）\n${selection.references.map(line).join('\n') || '比較可能な実績が足りない。'}\n\n` +
    `## 下位の比較対象\n${selection.low_references.map(line).join('\n') || '比較可能なサンプルが6件未満。下位の断定を避ける。'}\n\n` +
    `## 文字数が異なる過去例（順位・倍率の比較対象外）\n${context.map(p => `- ${p.slug}: ${p.title}, ${p.latest.views} views / 投稿後${p.latest.age_hours}h / ${p.script_chars}文字 / 冒頭=${JSON.stringify(p.hook)} / ${p.permalink}`).join('\n')}\n\n` +
    '台本を説明の羅列にしない。視聴者の予想→画面上の検証→意外な結果→次の疑問をつなぐ。既存ネタや海外ソースの再利用ではなく、仕掛けを別題材で試す。外部のバズ動画は企画の参考でありRakudaでの成功の証拠ではない。\n';
}
export async function graph(token, endpoint, params = {}, fetcher = fetch) {
  const u = new URL(`https://graph.facebook.com/v23.0/${endpoint}`);
  for (const [key, value] of Object.entries(params)) u.searchParams.set(key, value);
  try {
    const response = await fetcher(u, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
    const data = await response.json();
    if (!response.ok || data.error) throw new Error(`Meta API ${data.error?.code ?? response.status}`);
    return data;
  } catch (error) {
    // fetch exceptions may contain sensitive request details: propagate only our controlled error codes.
    throw new Error(/^Meta API \d+$/.test(error.message) ? error.message : 'Meta request failed');
  }
}
const readJSON = (file, fallback) => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback;
const writeJSON = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
export async function refresh(root, token, { now = new Date().toISOString(), request = graph } = {}) {
  const location = path.join(root, 'performance'); fs.mkdirSync(location, { recursive: true });
  const state = readJSON(path.join(location, 'snapshots.json'), { version: 1, posts: {} });
  const history = readJSON(path.join(root, 'history.json'), []);
  state.last_attempt = now; state.failures = [];
  let success = 0;
  if (token) {
    const page = await request(token, '1324386664102091', { fields: 'instagram_business_account' });
    const account = await request(token, page.instagram_business_account?.id, { fields: 'username' });
    if (account.username !== 'rakuda.studio') throw new Error('Unexpected Instagram account');
    for (const row of history.filter(r => /^\d+$/.test(r.media_id) && /^[\w-]+$/.test(r.slug))) {
      try {
        const media = await request(token, row.media_id, { fields: 'timestamp,like_count,comments_count,permalink,username' });
        if (media.username !== account.username) { state.failures.push({ slug: row.slug, reason: 'Different owner' }); continue; }
        const reel = readJSON(path.join(root, 'reels', row.slug, 'reel.json'), {});
        const metrics = await request(token, `${row.media_id}/insights`, { metric: 'views' });
        const views = insightValue(metrics);
        if (views === null) { state.failures.push({ slug: row.slug, reason: 'Views unavailable' }); continue; }
        state.posts[row.media_id] = observe(state.posts[row.media_id], {
          media_id: row.media_id, slug: row.slug, title: reel.title ?? row.title ?? row.topic ?? row.slug,
          posted: media.timestamp, permalink: media.permalink, account: account.username, origin: 'automation',
          collaboration: row.collaboration === true || reel.collaboration === true,
          script_chars: (reel.lines ?? []).join('').length, hook: (reel.lines ?? []).slice(0, 3),
          experiment: reel.experiment ?? null,
        }, { views, likes: media.like_count, comments: media.comments_count }, now);
        success++;
      } catch (error) { state.failures.push({ slug: row.slug, reason: /^Meta API \d+$/.test(error.message) ? error.message : 'Observation unavailable' }); }
    }
  }
  state.status = !token ? 'missing_token' : !success ? 'unavailable' : state.failures.length ? 'partial' : 'ok';
  if (success) state.last_success = now;
  const selection = selectEvidence(state, now, history.filter(r => r.media_id).length);
  writeJSON(path.join(location, 'snapshots.json'), state);
  writeJSON(path.join(location, 'selection.json'), selection);
  fs.writeFileSync(path.join(location, 'brief.md'), makeBrief(state, selection));
  return state;
}
// Engine context has a 3000-character cap. Budget each section so observations and counterexamples survive.
export function compactEngineBrief(state, selection) {
  const clip = (value, limit) => {
    const text = (typeof value === 'string' ? value : JSON.stringify(value ?? '不明')).replace(/\s+/g, ' ');
    return text.length > limit ? text.slice(0, limit - 1) + '…' : text;
  };
  const reference = row => `- ${clip(row.slug, 60)} | ${clip(row.title, 50)} | ${clip(row.views, 24)} views / 投稿後${clip(row.observed_age_hours, 12)}h / 中央値比${clip(row.relative_to_median, 12)} | 冒頭=${clip(row.hook, 100)}`;
  const matched = (selection.evaluations ?? []).filter(row => row.status === 'matched_observation').slice(0, 2);
  const sections = [
    `Rakuda生成フィードバック / mode=${clip(selection.mode, 12)} / 状態=${clip(state.status, 20)} / 比較窓=${clip(selection.evidence.window, 24)} / n=${clip(selection.evidence.n, 12)} / views中央値=${clip(selection.evidence.median_views, 24)}`,
    '同一アカウント・自動投稿・非共同・440〜560文字のみ比較。欠測は0ではない。24h/72h/7dは目標から6h以内の実測で、過去値を復元しない。APIは遅延し、UIや広告等の数と異なる場合がある。再生数だけで視聴維持・離脱原因は分からない。保存・共有・視聴時間・完視聴率は未取得。bootstrapは探索用。題材・時刻・配信条件は未統制で、順位や差は因果の証拠ではない。',
    `上位の比較対象（仮説の材料）\n${selection.references.slice(0, 2).map(reference).join('\n') || '比較可能な実績が不足。'}`,
    `下位の比較対象\n${selection.low_references.slice(0, 2).map(reference).join('\n') || '比較可能なサンプルが不足。'}`,
    `最近の同窓実験比較（因果未確定）\n${matched.map(row => `- ${clip(row.slug, 60)} vs ${clip(row.reference_slug, 60)} | ${clip(row.window, 8)} / ${clip(row.views, 24)} vs ${clip(row.reference_views, 24)} views | 変数=${clip(row.variable, 30)} | 仮説=${clip(row.hypothesis, 70)}`).join('\n') || '同じ観測窓がそろうまで結果の判断を待つ。'}`,
    '視聴者の予想→画面上の検証→意外な結果→次の疑問をつなぐ。上位から仮説を1つ選び、変える変数は1つ。4回に1回は別の仕掛けを探索。既存ネタ・海外ソースを再利用せず、別題材で仕掛けを試す。Hacozyや外部バズはRakudaでの成功の証拠ではない。',
  ];
  const old = Object.values(state.posts ?? {}).filter(post => post.account === 'rakuda.studio' && post.origin === 'automation' &&
    !post.collaboration && !currentFormat(post) && count(post.latest?.views) !== null && post.latest.age_hours >= 168)
    .sort((a, b) => b.latest.views - a.latest.views)[0];
  const context = old ? `文字数が異なる過去例（順位・倍率の比較対象外）: ${clip(old.slug, 60)} / ${clip(old.title, 50)} / ${clip(old.latest.views, 24)} views / ${clip(old.script_chars, 8)}文字 / 冒頭=${clip(old.hook, 70)}` : '';
  const brief = sections.join('\n\n');
  return context && brief.length + context.length + 2 <= 3000 ? `${brief}\n\n${context}` : brief;
}
export function applyLearnings(root, channelFile) {
  const state = readJSON(path.join(root, 'performance/snapshots.json'), { posts: {} });
  const history = readJSON(path.join(root, 'history.json'), []);
  const selection = selectEvidence(state, new Date().toISOString(), history.filter(r => r.media_id).length);
  const channel = readJSON(channelFile, null);
  if (!channel) throw new Error('Channel file missing');
  // Replace the old frozen learning snapshot; preserve channel identity, rules, themes and all other fields.
  // Keep below the engine's 3000-character channel_learnings limit, including caveats and observations.
  const brief = compactEngineBrief(state, selection);
  channel.learnings = { text: brief, at: new Date().toISOString(), n: selection.evidence.n, by: 'ai' };
  writeJSON(channelFile, channel);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  if (process.argv[2] === 'brief') {
    const state = readJSON(path.join(root, 'performance/snapshots.json'), { posts: {} });
    const history = readJSON(path.join(root, 'history.json'), []);
    const selection = selectEvidence(state, new Date().toISOString(), history.filter(r => r.media_id).length);
    fs.mkdirSync(path.join(root, 'performance'), { recursive: true });
    writeJSON(path.join(root, 'performance/selection.json'), selection);
    fs.writeFileSync(path.join(root, 'performance/brief.md'), makeBrief(state, selection));
  } else if (process.argv[2] === 'apply') applyLearnings(root, process.argv[3]);
  else {
    try {
      const state = await refresh(root, process.env.IG_TOKEN);
      console.log(`Performance: ${state.status}; ${Object.keys(state.posts).length} posts; ${state.failures.length} unavailable`);
      if (state.status !== 'ok') console.log('::warning::Performance incomplete; missing metrics are not zero.');
      if (['missing_token', 'unavailable'].includes(state.status)) {
        console.error('::error::Performance refresh has no successful observations; prior valid observations were retained.');
        process.exitCode = 1;
      }
    } catch (error) {
      // Account/auth failures must not overwrite a successful observation with zeros.
      console.error(`::warning::Performance refresh failed: ${/^Meta API \d+$/.test(error.message) ? error.message : 'check account/token/network'}`);
      process.exitCode = 1;
    }
  }
}
