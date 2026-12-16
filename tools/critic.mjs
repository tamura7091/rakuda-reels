// The critic layer (Naoki 2026-12-16: 「we need to add the critic layer every time」), run on every reel's script after
// the GPT writing pass. A separate gpt-6.2-sol call reads the script as a tired adult hearing it once on the train and
// judges it (up to four reviews, at most three rewrites; the last rewrite is always reviewed): does every line make sense with no prior knowledge (never abrupt), does the opening make them stay, does
// it keep the title's promise, is there a real surprise. When it fails, the critic rewrites it and is asked again. A rewrite is kept only with the exact four Rakuda lines, 440-505 characters, no number the draft did
// not have, and no em dash. Each round's verdict is kept in reel.json `critic`.
//
//   OPENAI_API_KEY=… node tools/critic.mjs reels/<dir>   (the Hacozy-org key, Kaminari OPENAI_API_KEY; never Speak's)
import fs from 'node:fs';
import path from 'node:path';
import { words, offer } from './offer.mjs';

const dir = path.resolve(process.argv[2]);
const file = path.join(dir, 'reel.json');
const reel = JSON.parse(fs.readFileSync(file, 'utf8'));
const key = process.env.OPENAI_API_KEY;
if (!key) { console.log('::warning::OPENAI_API_KEY is not set: no critic pass'); process.exit(0); }
if (reel.critic) { console.log('already through the critic'); process.exit(0); }
const now = await offer(), END = words(now.credits, now.left).end;
const chars = (ls) => ls.join('').length;
const nums = (ls) => new Set((ls.join('').match(/[0-9０-９][0-9０-９.,，．]*/g) ?? []).map((n) => n.replace(/[,，]/g, '')));
const known = nums([...(reel.draft ?? []), ...reel.lines]);
const check = (ls) => {
  const why = [];
  if (ls.slice(-4).join('\n') !== END.join('\n')) why.push('the four Rakuda lines changed');
  if (chars(ls) > 505 || chars(ls) < 440) why.push(`${chars(ls)} characters (needs 440-500)`);
  const extra = [...nums(ls)].filter((n) => !known.has(n));
  if (extra.length) why.push(`numbers not in the draft: ${extra.join(' ')}`);
  if (ls.some((l) => /—/.test(l))) why.push('an em dash');
  return why;
};

const schema = {
  type: 'object', additionalProperties: false, required: ['pass', 'problems', 'lines'],
  properties: {
    pass: { type: 'boolean' },
    problems: { type: 'array', items: { type: 'string' } },
    lines: { type: 'array', items: { type: 'string' } },
  },
};
const ask = async (lines, note) => {
  const prompt = `あなたは日本語ショート解説動画（Instagramリール、AI音声が読む、1分30秒〜1分45秒）の、いちばん厳しい批評家です。
視聴者は、電車で疲れている、予備知識のない大人。一度聞くだけで、巻き戻しません。その人になりきって、下の台本を1行ずつ聞いてください。

タイトル（画面上にずっと出る）：「${reel.title}」

視聴者が話を見失う、または見るのをやめる所があるときだけ pass は false。言い回しの好みや細かい磨き上げだけなら pass は true（problems に書くのはかまいません）。
次のどれかに当てはまれば pass は false：
1. 唐突：意味がすぐわからない行、理由や手順が抜けて話が飛ぶ所、説明なしの新しい言葉、謎めいた一言や比喩の書き出し、単語だけの行。
2. 冒頭：1〜2行目で何の話かがわからない、または「続きを見たい」と思わせる驚きや問いがない。
3. 退屈：教科書の要約のようで、「へえ！」となる意外な事実や身近な例がない。
4. タイトルの約束：「${reel.title}」と聞いて期待する内容に答えていない（一部しか説明していない等）。
5. 部品や用語の紹介を並べただけで、タイトルの本当の問い（カメラの仕組みなら「なぜ画像を記録できるのか」）に答えていない。本題からそれる豆知識がある。一つの具体例を通して説明していない。
6. 不自然な日本語、同じことの繰り返し、話し言葉として読みにくい所。

problems には、視聴者として引っかかった所を具体的に（何行目の何が、なぜ）書く。
pass が false なら、lines に全問題を直した台本を全行入れる。pass が true なら lines は空配列。
書き直しのルール：
- 事実・数字は台本と下の「材料」にあるものだけ。新しい数字や事実を足さない。
- 前置きや「〜を知っていますか」「〜って知っていましたか」で始めない。1〜2行目で何の話かを言い、驚きや問いで引き込む。
- 1行に1文か1フレーズ、各行は「、」か「。」で終わる。最後の「、」の後ろがその行の決めの言葉。です・ます調。ダッシュ（—）は使わない。
- 最後の4行は一字一句このまま：
${END.join('\n')}
- 最後の4行も含めて440〜500文字。
${note ? `\n前回の書き直しは採用できませんでした：${note}\n` : ''}
台本：
${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}

材料（以前の下書き。事実の確認用。言い回しや構成はまねしない）：
${(reel.draft ?? []).join('\n')}`;
  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-6.2-sol', reasoning: { effort: 'medium' }, input: prompt,
      text: { format: { type: 'json_schema', name: 'critic', strict: true, schema } } }),
    signal: AbortSignal.timeout(300000),
  });
  if (!res.ok) throw new Error(`GPT ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const got = await res.json();
  const text = (got.output ?? []).filter((o) => o.type === 'message').flatMap((o) => o.content ?? []).map((c) => c.text ?? '').join('');
  const out = JSON.parse(text);
  out.lines = out.lines.map((l) => l.trim().replace(/^\d+\.\s*/, '')).filter(Boolean);
  return out;
};

let lines = reel.lines, note = '';
const rounds = [];
for (let round = 1; round <= 4; round++) {
  let v;
  try { v = await ask(lines, note); } catch (e) { console.log(`::warning::critic failed: ${e.message}; the script stays`); break; }
  console.log(`critic round ${round}: ${v.pass ? 'PASS' : 'FAIL'}\n${v.problems.map((p) => '  - ' + p).join('\n')}`);
  rounds.push({ round, pass: v.pass, problems: v.problems });
  if (v.pass || round === 4) break;
  const why = check(v.lines);
  if (why.length) { note = why.join('; '); console.log(`  rewrite not used: ${note}`); continue; }
  lines = v.lines; note = '';
  console.log(`  rewrite (${chars(lines)} characters):\n${lines.map((l) => '    ' + l).join('\n')}`);
}
const passed = rounds.at(-1)?.pass === true;
if (!passed) console.log('::warning::the critic did not pass the script after three rewrites; it goes on with the last good version');
fs.writeFileSync(file, JSON.stringify({ ...reel, lines, critic: rounds }, null, 2) + '\n');
console.log(`final (${chars(lines)} characters, critic ${passed ? 'passed' : 'not passed'}):\n${lines.join('\n')}`);
