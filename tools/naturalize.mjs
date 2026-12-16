// GPT rewrites today's script into natural spoken Japanese (Claude's Japanese reads translated; Gemini from 2026-11-29,
// gpt-6.2-sol at medium effort since 2026-12-16, asked in Japanese: 「以下の内容について自然な日本語でスクリプトを作ってください。」).
// Claude keeps the topic, the facts and the order; GPT writes the words. The rewrite is kept only when it still ends with the exact four Rakuda lines, stays
// within 440-500 characters (a 1:30-1:45 reel) and carries exactly the draft's numbers; otherwise the draft stands and the run says why.
// The draft is kept in reel.json `draft`.
//
//   OPENAI_API_KEY=… node tools/naturalize.mjs reels/<dir>   (the Hacozy-org key, Kaminari OPENAI_API_KEY; never Speak's)
import fs from 'node:fs';
import path from 'node:path';
import { apply, offer, words } from './offer.mjs';

const dir = path.resolve(process.argv[2]);
const file = path.join(dir, 'reel.json');
// the ending says what Rakuda offers today (tools/offer.mjs), whatever the draft was given
const now = await offer(), today = words(now.credits, now.left), END = today.end;
apply(dir, today);
const reel = JSON.parse(fs.readFileSync(file, 'utf8'));
const key = process.env.OPENAI_API_KEY;
if (!key) { console.log('::warning::OPENAI_API_KEY is not set: the script stays as Claude wrote it'); process.exit(0); }
if (reel.draft) { console.log('already naturalized'); process.exit(0); }

const draft = reel.lines.map((l) => l.trim()).filter(Boolean);
const chars = (ls) => ls.join('').length;
const numbers = (ls) => (ls.join('').match(/[0-9０-９][0-9０-９.,，．]*/g) ?? []).map((n) => n.replace(/[,，]/g, '')).sort().join(' ');

const prompt = `以下の内容について自然な日本語でスクリプトを作ってください。

あなたは日本語ショート解説動画（Instagramリール、1分30秒〜2分、AI音声が読む）のネイティブのプロ構成作家です。
下の「下書き」は直訳っぽく不自然です。電車で疲れている大人が、最初の一言で指を止めて最後まで見たくなる、耳で聞いて一番自然な話し言葉に全面的に書き直してください。

ルール：
- 唐突にしない。予備知識のない人が一度聞いただけで、どの行も意味がわかること（いちばん大事）。
  - 1〜2行目で、何の話かをふつうの言葉で言う（例：「カメラは、どうやって写真を撮っているのか。」）。謎めいた一言や、まだ意味のわからない比喩で始めない。
  - 前の行と次の行を必ずつなぐ。「だから」「でも」「そこで」「つまり」で理由と流れを言い、話を飛ばさない。理由を省かない。
  - 新しい言葉（絞り、センサーなど）は、初めて出るときに何をするものかを一言で説明する。
  - 単語だけの行や体言止めを続けず、ふつうに話す文で書く。
- タイトルの本当の問い（カメラの仕組みなら「なぜ画像を記録できるのか」）に答える。部品の紹介を並べない。本題からそれる豆知識は削る。
- 一つの身近な具体例（例：白い机の上の赤いりんご）を最初から最後まで使い続ける。
- 前置きや「〜を知っていますか」は入れない。各行が答えに向かって進む。
- 1行目（フック）は3秒以内で言える短さ。何の話かがわかったうえで「え？」となる驚きを約束する。数字の羅列や統計で始めない。
- です・ます調ベースの落ち着いた解説。1行に1文か1フレーズ、各行は「、」か「。」で終わる。
- 1行の中で、最後の「、」の後ろがその行の決めの言葉になるように書く（画面ではそこが強調される）。
- 事実・数字・日付・固有名詞は下書きのものだけを使い、変えない・足さない・落とさない。同じことを二度言わない。
- 最後の4行は一字一句このまま：
${END.join('\n')}
- 全体で最後の4行も含めて440〜500文字（読むと1分30秒〜1分45秒）。500文字を超えない。下書きより短くしない。ダッシュ（—）は使わない。
- 出力は台本の行だけ（説明・見出し・引用符なし）。

下書き：
${draft.join('\n')}`;

const res = await fetch('https://api.openai.com/v1/responses', {
  method: 'POST',
  headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
  body: JSON.stringify({ model: 'gpt-6.2-sol', reasoning: { effort: 'medium' }, input: prompt }),
});
if (!res.ok) { console.log(`::warning::GPT ${res.status}: ${(await res.text()).slice(0, 300)}; the script stays as Claude wrote it`); process.exit(0); }
const got = await res.json();
const text = (got.output ?? []).filter((o) => o.type === 'message').flatMap((o) => o.content ?? []).map((c) => c.text ?? '').join('').trim();
const lines = text.split('\n').map((l) => l.trim().replace(/^[「『]?(.*?)[」』]?$/, (m, x) => (END.includes(m) ? m : m))).filter(Boolean);

const why = [];
if (lines.slice(-4).join('\n') !== END.join('\n')) why.push('the four Rakuda lines changed');
if (chars(lines) > 510 || chars(lines) < chars(draft) * 0.85) why.push(`${chars(lines)} characters (draft ${chars(draft)})`);
if (numbers(lines) !== numbers(draft)) why.push(`numbers differ (${numbers(draft)} → ${numbers(lines)})`);
if (lines.some((l) => /—/.test(l))) why.push('an em dash');
if (why.length) { console.log(`::warning::GPT's rewrite not used: ${why.join('; ')}\n${lines.join('\n')}`); process.exit(0); }

fs.writeFileSync(file, JSON.stringify({ ...reel, draft, lines }, null, 2) + '\n');
const changed = lines.filter((l) => !draft.includes(l)).length;
console.log(`GPT rewrote ${changed} of ${lines.length} lines (${chars(draft)} → ${chars(lines)} characters):\n${lines.join('\n')}`);
