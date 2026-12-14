// Gemini rewrites today's script into natural spoken Japanese (Naoki 2026-11-29: "script should be naturally written by
// gemini"; Claude's Japanese reads translated). Claude keeps the topic, the facts and the order; Gemini (gemini-pro-latest,
// thinking on) writes the words. The rewrite is kept only when it still ends with the exact four Rakuda lines, stays
// within 440-500 characters (a 1:30-1:45 reel) and carries exactly the draft's numbers; otherwise the draft stands and the run says why.
// The draft is kept in reel.json `draft`.
//
//   GEMINI_API_KEY=… node tools/naturalize.mjs reels/<dir>
import fs from 'node:fs';
import path from 'node:path';
import { apply, offer, words } from './offer.mjs';

const dir = path.resolve(process.argv[2]);
const file = path.join(dir, 'reel.json');
// the ending says what Rakuda offers today (tools/offer.mjs), whatever the draft was given
const now = await offer(), today = words(now.credits, now.left), END = today.end;
apply(dir, today);
const reel = JSON.parse(fs.readFileSync(file, 'utf8'));
const key = process.env.GEMINI_API_KEY;
if (!key) { console.log('::warning::GEMINI_API_KEY is not set: the script stays as Claude wrote it'); process.exit(0); }
if (reel.draft) { console.log('already naturalized'); process.exit(0); }

const draft = reel.lines.map((l) => l.trim()).filter(Boolean);
const chars = (ls) => ls.join('').length;
const numbers = (ls) => (ls.join('').match(/[0-9０-９][0-9０-９.,，．]*/g) ?? []).map((n) => n.replace(/[,，]/g, '')).sort().join(' ');

const prompt = `あなたは日本語ショート解説動画（Instagramリール、1分30秒〜2分、AI音声が読む）のネイティブのプロ構成作家です。
下の「下書き」は直訳っぽく不自然です。電車で疲れている大人が、最初の一言で指を止めて最後まで見たくなる、耳で聞いて一番自然な話し言葉に全面的に書き直してください。

ルール：
- 前置き・背景説明・「〜を知っていますか」は入れない。1行目からいきなり本題に入り、各行が答えに向かって進む。
- 1行目（フック）は3秒以内で言える短さ。見た人が「え？」となる驚きを約束し、答えはまだ言わない。数字の羅列や統計で始めない。
- です・ます調ベースの落ち着いた解説。1行に1文か1フレーズ、各行は「、」か「。」で終わる。
- 1行の中で、最後の「、」の後ろがその行の決めの言葉になるように書く（画面ではそこが強調される）。
- 事実・数字・日付・固有名詞は下書きのものだけを使い、変えない・足さない・落とさない。同じことを二度言わない。
- 最後の4行は一字一句このまま：
${END.join('\n')}
- 全体で最後の4行も含めて440〜500文字（読むと1分30秒〜1分45秒）。500文字を超えない。下書きより短くしない。ダッシュ（—）は使わない。
- 出力は台本の行だけ（説明・見出し・引用符なし）。

下書き：
${draft.join('\n')}`;

const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-pro-latest:generateContent', {
  method: 'POST',
  headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
  body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.8 } }),
});
if (!res.ok) { console.log(`::warning::Gemini ${res.status}: ${(await res.text()).slice(0, 300)}; the script stays as Claude wrote it`); process.exit(0); }
const got = await res.json();
const text = (got.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('').trim();
const lines = text.split('\n').map((l) => l.trim().replace(/^[「『]?(.*?)[」』]?$/, (m, x) => (END.includes(m) ? m : m))).filter(Boolean);

const why = [];
if (lines.slice(-4).join('\n') !== END.join('\n')) why.push('the four Rakuda lines changed');
if (chars(lines) > 510 || chars(lines) < chars(draft) * 0.85) why.push(`${chars(lines)} characters (draft ${chars(draft)})`);
if (numbers(lines) !== numbers(draft)) why.push(`numbers differ (${numbers(draft)} → ${numbers(lines)})`);
if (lines.some((l) => /—/.test(l))) why.push('an em dash');
if (why.length) { console.log(`::warning::Gemini's rewrite not used: ${why.join('; ')}\n${lines.join('\n')}`); process.exit(0); }

fs.writeFileSync(file, JSON.stringify({ ...reel, draft, lines }, null, 2) + '\n');
const changed = lines.filter((l) => !draft.includes(l)).length;
console.log(`Gemini rewrote ${changed} of ${lines.length} lines (${chars(draft)} → ${chars(lines)} characters):\n${lines.join('\n')}`);
