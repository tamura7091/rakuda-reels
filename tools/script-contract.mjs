// Validate newly generated scripts before spending on voice/rendering. Legacy/manual scripts are opt-in at the caller.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const END = ['この動画は全て、', 'AI動画編集ツール「Rakuda」で編集しました。', 'ツールが気になる方は、', '「Rakuda」とコメントしてください。'];

const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;
const publicUrl = (value) => {
  try { return ['https:', 'http:'].includes(new URL(value).protocol); } catch { return false; }
};

export function validateScript(reel, selection) {
  const errors = [];
  for (const field of ['title', 'topic', 'instruction']) {
    if (!nonempty(reel?.[field])) errors.push(`script requires ${field}`);
  }
  if (typeof reel?.title === 'string' && (reel.title.length > 12 || /[,，、?？:：]/.test(reel.title))) errors.push('title must be at most 12 characters without punctuation');
  const lines = reel?.lines;
  if (!Array.isArray(lines) || lines.some((line) => !nonempty(line))) errors.push('lines must be nonempty strings');
  const validLines = Array.isArray(lines) && lines.every((line) => typeof line === 'string');
  if (validLines) {
    const length = lines.join('').length;
    if (length < 440 || length > 560) errors.push(`script must contain 440–560 characters, got ${length}`);
    if (lines.slice(-4).join('\n') !== END.join('\n')) errors.push('script must end with the exact four Rakuda CTA lines');
  }

  const opening = reel?.opening;
  const candidates = opening?.candidates;
  if (!Array.isArray(candidates) || candidates.length !== 3) errors.push('opening requires three hook candidates');
  if (Array.isArray(candidates)) {
    if (candidates.some((candidate) => !nonempty(candidate?.hook) || !nonempty(candidate?.visual))) errors.push('each opening candidate requires a hook and visual');
    const hooks = candidates.map((candidate) => typeof candidate?.hook === 'string' ? candidate.hook.trim() : '');
    if (new Set(hooks).size !== candidates.length) errors.push('opening hook candidates must be distinct');
  }
  const index = opening?.selected_index;
  const selected = Number.isInteger(index) && index >= 0 && index < (candidates?.length ?? 0);
  if (!selected) errors.push('opening selected_index must identify a candidate');
  else if (candidates[index]?.hook !== lines?.[0]) errors.push('selected hook must equal lines[0]');
  if (!nonempty(opening?.reason)) errors.push('opening requires a selection reason');

  const experiment = reel?.experiment;
  for (const field of ['hypothesis', 'variable', 'family']) {
    if (!nonempty(experiment?.[field])) errors.push(`experiment requires ${field}`);
  }
  const reference = experiment?.reference_slug;
  if (selection?.mode === 'test' && reference === null) errors.push('test mode requires an eligible reference_slug');
  if (reference !== null && (!nonempty(reference) || !Array.isArray(selection?.references) || !selection.references.some((item) => item?.slug === reference))) {
    errors.push('experiment reference_slug must be null or an exact supplied references slug');
  }

  const beats = reel?.beats;
  if (!Array.isArray(beats) || beats.length < 2) errors.push('script requires at least two causal beats');
  if (Array.isArray(beats)) beats.forEach((beat, index) => {
    for (const field of ['question', 'prediction', 'visual_test', 'reveal']) {
      if (!nonempty(beat?.[field])) errors.push(`beat ${index + 1} requires ${field}`);
    }
    if (index < beats.length - 1 && nonempty(beat?.next_question) && beat.next_question !== beats[index + 1]?.question) errors.push(`beat ${index + 1} next_question must equal the next beat question`);
    if (!nonempty(beat?.next_question) && !(index === beats.length - 1 && beat?.next_question === null)) {
      errors.push(`beat ${index + 1} requires next_question (only the final beat may use null)`);
    }
  });
  if (!publicUrl(reel?.inspiration?.url)) errors.push('inspiration requires an http(s) URL');
  if (!Array.isArray(reel?.sources) || reel.sources.length === 0 || reel.sources.some((source) => !nonempty(source?.title) || !publicUrl(source?.url))) {
    errors.push('sources require at least one title and http(s) URL');
  }
  return errors;
}

export function visualInstructions(reel) {
  const beats = reel?.beats;
  const opening = reel?.opening;
  if (!Array.isArray(beats) || beats.length === 0 || !opening) return '';
  const selected = opening.candidates?.[opening.selected_index];
  if (!nonempty(selected?.visual)) return '';
  const notes = [`冒頭の画：${selected.visual}`];
  beats.forEach((beat, index) => {
    notes.push(`展開${index + 1}：問い「${beat.question}」→予想「${beat.prediction}」→画面で検証「${beat.visual_test}」→結果「${beat.reveal}」${nonempty(beat.next_question) ? `→次の問い「${beat.next_question}」` : '→中心の問いを回収してCTAへ'}`);
  });
  return notes.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) throw new Error('Usage: node tools/script-contract.mjs reels/<dir>');
  const reel = JSON.parse(fs.readFileSync(path.join(dir, 'reel.json'), 'utf8'));
  const selection = JSON.parse(fs.readFileSync('performance/selection.json', 'utf8'));
  const errors = validateScript(reel, selection);
  if (errors.length) {
    console.error(errors.map((error) => `Script contract: ${error}`).join('\n'));
    process.exitCode = 1;
  } else console.log('Script contract passed');
}
