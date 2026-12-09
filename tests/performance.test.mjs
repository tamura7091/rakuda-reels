import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { insightValue, median, observe, selectEvidence, makeBrief, graph, refresh, applyLearnings, compactEngineBrief } from '../tools/performance.mjs';

const HOUR = 3600000;
const NOW = '2026-12-09T00:00:00.000Z';
const at = hours => new Date(Date.parse(NOW) + hours * HOUR).toISOString();
const checkpoint = (views, age = 168) => ({ at: at(age - 216), age_hours: age, views, likes: null, comments: null });
const post = (slug, views, extra = {}) => ({
  slug, media_id: slug, posted: at(-216), account: 'rakuda.studio', origin: 'automation', collaboration: false,
  script_chars: 480, title: slug, hook: ['Hook'], permalink: `https://example.com/${slug}`,
  checkpoints: { '7d': checkpoint(views) }, latest: { ...checkpoint(views, 216), at: NOW }, ...extra,
});
const stateOf = (...posts) => ({ posts: Object.fromEntries(posts.map(p => [p.media_id, p])) });
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
function temporaryRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rakuda-performance-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'performance'));
  return root;
}

test('missing metrics remain unknown while a measured zero is valid', () => {
  assert.equal(insightValue({ data: [] }), null);
  assert.equal(insightValue({ data: [{ name: 'views', values: [{ value: null }] }] }), null);
  assert.equal(insightValue({ data: [{ name: 'views', values: [{ value: 0 }] }] }), 0);
  const observed = observe(null, { posted: at(-24) }, { views: 0, likes: undefined, comments: 0 }, NOW);
  assert.equal(observed.latest.likes, null);
  assert.equal(observed.latest.comments, 0);
  assert.equal(observed.checkpoints['24h'].views, 0);
  assert.deepEqual(observe(null, { posted: at(-24) }, { views: null }, NOW).checkpoints, {});
});

test('checkpoint capture never fabricates history and preserves first capture with actual age', () => {
  const old = observe(null, { posted: at(-1000) }, { views: 10000 }, NOW);
  assert.deepEqual(old.checkpoints, {});
  const first = observe(null, { posted: at(-25.5) }, { views: 100 }, NOW);
  assert.equal(first.checkpoints['24h'].age_hours, 25.5);
  const retry = observe(first, { posted: at(-25.5) }, { views: 120 }, at(1));
  assert.deepEqual(retry.checkpoints['24h'], first.checkpoints['24h']);
  assert.equal(retry.latest.age_hours, 26.5);
  // Even an out-of-order retry must not replace a captured checkpoint.
  assert.deepEqual(observe(first, { posted: at(-25.5) }, { views: 90 }, at(-1)).checkpoints, first.checkpoints);
});

test('cohort requires sufficient fresh, same-account, same-format standalone observations', () => {
  const a = post('a', 10), b = post('b', 20);
  const excluded = [
    post('stale', 9000, { latest: { ...checkpoint(9000, 216), at: at(-49) } }),
    post('collab', 9000, { collaboration: true }), post('short', 9000, { script_chars: 300 }),
    post('hacozy', 9000, { account: 'hacozy' }), post('manual', 9000, { origin: 'manual' }),
    post('future', 9000, { latest: { ...checkpoint(9000, 216), at: at(1) } }),
  ];
  assert.equal(selectEvidence(stateOf(a, b, ...excluded), NOW).evidence.n, 0);
  const selection = selectEvidence(stateOf(a, b, post('c', 30), ...excluded), NOW);
  assert.equal(selection.evidence.n, 3);
  assert.deepEqual(selection.references.map(r => r.slug), ['c', 'b', 'a']);
});

test('median resists a viral outlier and every fourth selection explores', () => {
  assert.equal(median([10, 20, 30, 100000, null, -1]), 25);
  const state = stateOf(post('a', 10), post('b', 20), post('c', 30), post('viral', 100000));
  assert.equal(selectEvidence(state, NOW, 2).mode, 'test');
  const selection = selectEvidence(state, NOW, 3);
  assert.equal(selection.mode, 'explore');
  assert.equal(selection.evidence.median_views, 25);
  assert.equal(selection.references[0].relative_to_median, 4000);
});

test('bootstrap stays exploratory and never creates historical checkpoints', () => {
  const state = stateOf(...['a', 'b', 'c'].map((slug, i) => post(slug, 100 + i, { checkpoints: {} })));
  const before = structuredClone(state);
  const selection = selectEvidence(state, NOW);
  assert.equal(selection.evidence.window, 'bootstrap_7_28d');
  assert.equal(selection.mode, 'explore');
  assert.deepEqual(state, before);
});

test('experiment outcomes compare matching checkpoints and otherwise await evidence', () => {
  const experiment = { reference_slug: 'reference', hypothesis: 'Visible test improves views', variable: 'hook', family: 'prediction' };
  const reference = post('reference', 100);
  const candidate = post('candidate', 150, { experiment });
  let selection = selectEvidence(stateOf(reference, candidate), NOW);
  const outcome = selection.evaluations[0];
  assert.equal(outcome.status, 'matched_observation');
  assert.equal(outcome.window, '7d');
  assert.equal(outcome.delta_views, 50);
  assert.equal(outcome.relative_to_reference, 1.5);
  assert.ok(makeBrief(stateOf(reference, candidate), selection).includes('因果は未確定'));
  assert.ok(makeBrief(stateOf(reference, candidate), selection).includes('candidate vs reference'));
  candidate.checkpoints = { '72h': checkpoint(20, 72) };
  selection = selectEvidence(stateOf(reference, candidate), NOW);
  assert.equal(selection.evaluations[0].status, 'awaiting_matched_observation');
  assert.equal(selection.evaluations[0].views, null);
  reference.checkpoints['72h'] = checkpoint(0, 73);
  selection = selectEvidence(stateOf(reference, candidate), NOW);
  assert.equal(selection.evaluations[0].window, '72h');
  assert.equal(selection.evaluations[0].reference_views, 0);
  assert.equal(selection.evaluations[0].relative_to_reference, null);
  candidate.experiment.reference_slug = null;
  assert.equal(selectEvidence(stateOf(reference, candidate), NOW).evaluations[0].status, 'exploration_without_reference');
});

test('experiment evaluation excludes mismatched account, collaboration, format and invalid windows', () => {
  const candidate = post('candidate', 150, { experiment: { reference_slug: 'reference' } });
  for (const extra of [{ account: 'hacozy' }, { collaboration: true }, { script_chars: 300 }, { checkpoints: { '7d': checkpoint(100, 500) } }]) {
    const state = stateOf(post('reference', 100, extra), candidate);
    assert.equal(selectEvidence(state, NOW).evaluations[0].status, 'awaiting_matched_observation');
  }
});

test('per-post failures retain prior data, store safe reasons, and accept measured zero', async t => {
  const root = temporaryRoot(t);
  const before = stateOf(post('2', 200), post('3', 300));
  before.last_success = at(-1);
  write(path.join(root, 'performance/snapshots.json'), before);
  write(path.join(root, 'history.json'), [1, 2, 3, 4].map(id => ({ media_id: String(id), slug: String(id) })));
  const request = async (_token, endpoint) => {
    if (endpoint === '1324386664102091') return { instagram_business_account: { id: 'account' } };
    if (endpoint === 'account') return { username: 'rakuda.studio' };
    if (endpoint === '2') throw new Error('secret-token-in-network-error');
    if (endpoint === '3/insights') return { data: [] };
    if (endpoint.endsWith('/insights')) return { data: [{ name: 'views', values: [{ value: endpoint === '4/insights' ? 0 : 100 }] }] };
    return { username: 'rakuda.studio', timestamp: at(-216), permalink: 'https://example.com/post', like_count: null, comments_count: 0 };
  };
  const after = await refresh(root, 'secret-token', { now: NOW, request });
  assert.equal(after.status, 'partial');
  assert.equal(after.last_success, NOW);
  assert.deepEqual(after.posts['2'], before.posts['2']);
  assert.deepEqual(after.posts['3'], before.posts['3']);
  assert.equal(after.posts['4'].latest.views, 0);
  assert.equal(after.posts['1'].latest.likes, null);
  assert.deepEqual(after.failures, [{ slug: '2', reason: 'Observation unavailable' }, { slug: '3', reason: 'Views unavailable' }]);
  assert.ok(!fs.readFileSync(path.join(root, 'performance/snapshots.json'), 'utf8').includes('secret-token'));
});

test('zero successful observations is unavailable and does not advance last_success', async t => {
  const root = temporaryRoot(t);
  write(path.join(root, 'history.json'), []);
  write(path.join(root, 'performance/snapshots.json'), { posts: {}, last_success: at(-1) });
  const request = async (_token, endpoint) => endpoint === '1324386664102091'
    ? { instagram_business_account: { id: 'account' } } : { username: 'rakuda.studio' };
  const state = await refresh(root, 'token', { now: NOW, request });
  assert.equal(state.status, 'unavailable');
  assert.equal(state.last_success, at(-1));
});

test('auth failure leaves every persisted feedback file untouched and request errors are sanitized', async t => {
  const root = temporaryRoot(t);
  for (const name of ['snapshots.json', 'selection.json', 'brief.md']) fs.writeFileSync(path.join(root, 'performance', name), name === 'snapshots.json' ? '{"posts":{}}' : 'prior contents');
  const files = ['snapshots.json', 'selection.json', 'brief.md'].map(name => path.join(root, 'performance', name));
  const before = files.map(file => fs.readFileSync(file, 'utf8'));
  await assert.rejects(refresh(root, 'token', { now: NOW, request: async () => { throw new Error('Meta API 190'); } }), /Meta API 190/);
  assert.deepEqual(files.map(file => fs.readFileSync(file, 'utf8')), before);
  await assert.rejects(graph('secret-token', 'test', {}, async () => { throw new Error('secret-token'); }), error => error.message === 'Meta request failed');
});

test('applying learnings preserves all other channel settings', t => {
  const root = temporaryRoot(t);
  const channelFile = path.join(root, 'channel.json');
  const channel = { id: 'id', name: 'Rakuda', themes: ['science'], rules: { voice: 'Konoha' }, custom: 42, learnings: { text: 'old' } };
  write(channelFile, channel);
  applyLearnings(root, channelFile);
  const after = JSON.parse(fs.readFileSync(channelFile, 'utf8'));
  const { learnings: _before, ...settings } = channel;
  const { learnings, ...afterSettings } = after;
  assert.deepEqual(afterSettings, settings);
  assert.ok(learnings.text.includes('欠測は0ではない'));
  assert.ok(learnings.text.length <= 3000);
});


test('compact engine context reserves space for winners, counterexamples and recent matched outcomes', () => {
  const long = '詳しい仮説と説明'.repeat(3000);
  const row = slug => ({ slug, title: long, hook: [long], views: 1200, observed_age_hours: 170, relative_to_median: 1.2 });
  const selection = {
    mode: 'test', evidence: { window: '7d', n: 30, median_views: 1000 },
    references: [row('top-one'), row('top-two'), row('top-three')],
    low_references: [row('low-one'), row('low-two'), row('low-three')],
    evaluations: Array.from({ length: 28 }, (_, i) => ({ slug: `experiment-${i}`, reference_slug: 'reference', status: i === 0 ? 'awaiting_matched_observation' : 'matched_observation', window: '7d', views: 1200, reference_views: 1000, variable: long, hypothesis: long })),
  };
  const brief = compactEngineBrief(stateOf(post('old-context', 70000, { script_chars: 300 })), selection);
  assert.ok(brief.length <= 3000, brief.length);
  for (const text of ['top-one', 'top-two', 'low-one', 'low-two', 'experiment-1', 'experiment-2', '欠測は0ではない', '因果の証拠ではない']) {
    assert.ok(brief.includes(text), text);
  }
  assert.ok(!brief.includes('experiment-27'));
  assert.ok(!brief.includes('experiment-0'));
});

const performanceScript = fileURLToPath(new URL('../tools/performance.mjs', import.meta.url));
function runRefreshCli(root) {
  const mock = `globalThis.fetch = async url => {
    const p = new URL(url).pathname;
    if (p.endsWith('/2')) throw new Error('test-token-sensitive-error');
    let data;
    if (p.endsWith('/1324386664102091')) data = {instagram_business_account:{id:'account'}};
    else if (p.endsWith('/account')) data = {username:'rakuda.studio'};
    else if (p.endsWith('/insights')) data = {data:[{name:'views',values:[{value:100}]}]};
    else data = {username:'rakuda.studio',timestamp:new Date(Date.now()-216*3600000).toISOString(),permalink:'https://example.com/post',like_count:0,comments_count:0};
    return {ok:true,json:async()=>data};
  };`;
  return spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(mock)}`, performanceScript], {
    cwd: root, env: { ...process.env, IG_TOKEN: 'test-token' }, encoding: 'utf8', timeout: 10000,
  });
}

test('CLI reports zero-success failure after writing safe state; partial refresh stays successful', t => {
  const root = temporaryRoot(t);
  write(path.join(root, 'history.json'), []);
  const unavailable = runRefreshCli(root);
  assert.equal(unavailable.status, 1, unavailable.stderr);
  assert.ok(unavailable.stderr.includes('::error::Performance refresh has no successful observations'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'performance/snapshots.json'), 'utf8')).status, 'unavailable');
  write(path.join(root, 'history.json'), [{ media_id: '1', slug: 'one' }, { media_id: '2', slug: 'two' }]);
  const partial = runRefreshCli(root);
  assert.equal(partial.status, 0, partial.stderr);
  assert.ok(partial.stdout.includes('Performance: partial'));
  assert.ok(!`${partial.stdout}${partial.stderr}`.includes('test-token'));
});
