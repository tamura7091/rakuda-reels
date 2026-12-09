import test from 'node:test';
import assert from 'node:assert/strict';
import { END } from '../tools/script-contract.mjs';
import { validateScript, visualInstructions } from '../tools/script-contract.mjs';

const fixture = () => ({
  title: '球が逆へ進む理由', topic: 'A rolling ball', instruction: '球を動かして向きを比べる。',
  lines: ['この球はどこへ行く。', ...Array(18).fill('ここで向きを変えると、球は反対側へ進みます。'), ...END],
  opening: {
    candidates: [
      { hook: 'この球はどこへ行く。', visual: '球を左右へ動かす' },
      { hook: '先に着くのはどちら。', visual: '二つの道を比較する' },
      { hook: '曲がると逆に進みます。', visual: '曲がる前後を比較する' },
    ], selected_index: 0, reason: 'Test the visible prediction opening against the supplied reference',
  },
  experiment: { hypothesis: 'A visible prediction should improve views', variable: 'opening', family: 'prediction-test', reference_slug: 'eligible' },
  beats: [
    { question: 'どこへ進む？', prediction: '左', visual_test: '向きを変える', reveal: '右へ進む', next_question: '速さも変わる？' },
    { question: '速さも変わる？', prediction: '速くなる', visual_test: '時間をそろえて比較', reveal: '速さは同じ', next_question: null },
  ],
  inspiration: { url: 'https://example.com/short' }, sources: [{ title: 'Source', url: 'https://example.com/source' }],
});
const selection = { references: [{ slug: 'eligible' }], low_references: [{ slug: 'weak' }] };

test('accepts a complete generated script and an exploration without a reference', () => {
  const reel = fixture();
  assert.deepEqual(validateScript(reel, selection), []);
  reel.experiment.reference_slug = null;
  assert.deepEqual(validateScript(reel, {}), []);
});

test('rejects unsupported reference, mismatched chosen hook and missing causal bridge', () => {
  const reel = fixture();
  reel.experiment.reference_slug = 'weak';
  reel.lines[0] = '別の冒頭。';
  delete reel.beats[0].next_question;
  const errors = validateScript(reel, selection);
  for (const fragment of ['reference_slug', 'selected hook', 'beat 1 requires next_question']) {
    assert.ok(errors.some((error) => error.includes(fragment)), fragment);
  }
});

test('rejects short scripts, altered CTA, duplicate hooks and missing visible tests', () => {
  const reel = fixture();
  reel.lines = ['短い。'];
  reel.opening.candidates[1].hook = reel.opening.candidates[0].hook;
  reel.beats[1].visual_test = '';
  const errors = validateScript(reel, selection);
  for (const fragment of ['440', 'CTA', 'distinct', 'beat 2 requires visual_test']) {
    assert.ok(errors.some((error) => error.includes(fragment)), fragment);
  }
  assert.ok(validateScript({}, {}).length > 0);
});

test('passes the selected opening and causal steps to visual instructions; exempts legacy scripts', () => {
  const notes = visualInstructions(fixture());
  for (const fragment of ['冒頭の画：球を左右へ動かす', '問い「どこへ進む？」', '予想「左」', '画面で検証「向きを変える」', '結果「右へ進む」', '次の問い「速さも変わる？」', '中心の問いを回収してCTAへ']) {
    assert.ok(notes.includes(fragment), fragment);
  }
  assert.ok(notes.indexOf('展開1') < notes.indexOf('展開2'));
  assert.equal(visualInstructions({ lines: ['manual'] }), '');
  assert.equal(visualInstructions({ beats: fixture().beats }), '');
});


test('requires the display title, topic, visual instruction and a connected next question', () => {
  const reel = fixture();
  delete reel.title; delete reel.topic; delete reel.instruction;
  reel.beats[0].next_question = '無関係な質問';
  const errors = validateScript(reel, selection);
  for (const key of ['requires title', 'requires topic', 'requires instruction', 'must equal the next beat']) assert.ok(errors.some(e => e.includes(key)));
  const exploratory = fixture(); exploratory.experiment.reference_slug = null;
  assert.ok(validateScript(exploratory, { ...selection, mode: 'test' }).some(e => e.includes('test mode')));
});
