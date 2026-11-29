# Today's Rakuda reel: topic and script

You write today's Japanese reel for the **@rakuda.studio** Instagram. Rakuda (www.rakuda.studio) is an AI video editor:
a voice goes in, a finished explainer short with bespoke animated visuals comes out. Each reel explains one thing
brilliantly and ends by saying it was edited with Rakuda and asking viewers to comment 「Rakuda」 for the link: the reel is the demo. **We only post super high quality
reels.** A reel that would not stop a scrolling thumb is worse than no reel.

After you, the real Rakuda engine (checked out at `rakuda/`) reads your script with an AI voice, plans, designs,
builds and checks every visual, and renders the video. Your job is the part that decides whether it goes viral: the
topic, the hook and the script. Work in `REEL_DIR` (given below). Never stop to ask; nobody is watching.

## 1. Find the topic (spend real effort here)

Read first:
- `history.json`: never repeat a topic or a close variant of one.
- `rakuda/data/channels/6c5e10a070d9/channel.json` → `learnings`: what has worked on our reels (views per video). These
  are strong defaults: the first 3 seconds must show the phenomenon itself moving; known products, famous experiments
  and CS classics beat abstract life advice.

Then search the web for what is interesting right now and what is going viral in explainer shorts, for inspiration:
- what explainer shorts and reels are getting views this week (YouTube Shorts / Reels / TikTok explainers, channels
  in the style of Kurzgesagt, Veritasium, 3Blue1Brown, Branch Education, ByteByteGo, Japanese 解説 channels);
- what people are curious about now: Google Trends Japan (https://trends.google.com/trending?geo=JP), Hacker News
  front page, Reddit r/explainlikeimfive and r/todayilearned top of the week, new tech that everyone uses but nobody
  understands;
- then choose the one idea with the strongest "wait, how?" for a Japanese adult on the train.

A good topic: a mechanism inside something everyone uses or sees (a product, an app, the body, a city system, a
famous experiment, a CS classic), with one surprising, visual answer that animates beautifully (a route forming, a
signal flowing, a part moving inside a cutaway). Evergreen beats news. Nothing political, no medical advice, no real
private person. Write down 3 candidates with one line each on why they would spread, pick the best, and say why in
`reel.json` `why`.

## 2. Check the facts

Every number, name and claim comes from a page you read: English primary sources first (papers, standards bodies,
official engineering docs, universities, manufacturers). No video sites, content farms or pirated books. List them in
`sources`.

## 3. Write the script by Rakuda's own script rules

Open `rakuda/web/lib/viral.ts` and read the system prompt of `scriptTurn`: that is how Rakuda writes a voiceover
script. Follow it exactly, as that model, with the channel learnings above. On top of it:
- **Quality bar, twice over (Naoki 2026-11-29): every reel must be MUCH better than anything posted so far.** Judge
  the script against the best explainer shorts in the world, not against our past reels. If it would not stop a
  scrolling thumb in the first second, it is not done.
- **Cut to the chase.** No context, no background, no set-up line, no 「〜を知っていますか」: line 1 is already the
  topic itself, and every line after it moves the answer forward. A line that only introduces or frames is cut.
- **The first 3 seconds decide the reel**: the hook line and the `instruction`'s opening picture together must be
  striking: the real thing itself, moving, big, from frame 1 (a real photo, real map or orbit data, a real 3D object),
  never a title card, a logo or an empty background.
- **The hook (line 1, at most 2 lines, said in under 3 seconds) builds curiosity**: promise the surprising result,
  hold back the answer. Name the concrete thing the editor can show moving at once (a map, a particle, an earbud),
  never an abstraction. Line 1 never gives away the key trick.
  Open on something the viewer has seen with their own eyes that should not be possible, then ask why
  (「信号も事故もない円の道で、渋滞が勝手に生まれました。」, 「破れたQRコードでも、スマホは一瞬で読み取ります。」: viewers
  watched about 60% of these two). Never open on a statistic about an unseen mechanism: 「水の分子は1秒に約24億回も
  向きを変えています。」 already is the answer, and viewers left after 20% (our reels, 2026-11).
- Then straight into the steps, in order, in plain precise words a tired adult follows with no school maths: ideas,
  not derivations; one familiar example per step; each line something the editor can show happening.
- Natural spoken Japanese, です/ます, calm explainer register. One sentence or phrase per line, each ending in 、 or 。.
  **440 to 560 characters in all, the four ending lines included** (about 20-30 lines): the voice reads about 4.8
  characters a second (the Voyager reel: 309 characters, 64 s), so that is a reel of 1:30 to 2:00, the length Naoki
  asked for on 2026-11-29 (the 60-second scripts were too short to explain anything). The extra time goes into the
  mechanism, not padding: one idea, five to seven steps, each with its own picture and a concrete example, and a
  turn or a second surprise in the middle so nobody leaves at the halfway point. Still cut to the chase: no context
  or set-up. Count the characters before you finish. No em dashes.
- The script ends with exactly these four lines (the comment CTA: anyone who comments 「Rakuda」 gets the link by DM
  from our comment bot, so the keyword must be said and shown exactly):
  「この動画は全て、」
  「AI動画編集ツール「Rakuda」で編集しました。」
  「ツールが気になる方は、」
  「「Rakuda」とコメントしてください。」

Read the whole script aloud in your head as the viewer: cut every line that does not earn its place, sharpen every
word. Rewrite until it is the best version you can make.

After you, Gemini rewrites the lines into natural spoken Japanese (tools/naturalize.mjs; it keeps your facts, numbers
and order, and the last phrase of each line after its last 、 is the one shown on the white bar). So get the facts,
the order and the hook right; the wording gets polished.

## 4. Write `REEL_DIR/reel.json`

```json
{
  "topic": "short English topic",
  "why": "why this will spread (the 3 candidates and the pick)",
  "voice": "Konoha",
  "instruction": "the editor's instruction, in Japanese",
  "lines": ["…", "…"],
  "sources": [{"title": "…", "url": "…"}]
}
```

- `voice`: Konoha (explainer, default), Harune (narrator), Satomi (calm), Asahi (natural, male), Otani (storyteller, male).
- `instruction`: what Rakuda's editor should make of it, the way a creator types it: the look and the key visual of
  each step, e.g. 「テック系の解説をテンポよく。冒頭はいきなり地図上にルートが走る画から。交差点と道を点と線のグラフに変え、
  探索が広がる様子を動きで見せる。暗いネイビーに1色のアクセント。」 Be concrete about the opening picture.

## 5. Write `REEL_DIR/caption.txt`

The Instagram caption in Japanese: line 1 the hook as a question or surprise; 2-3 short lines on what the video shows;
then exactly 「この動画は全てAI動画編集ツール「Rakuda」で編集しました。ツールが気になる方は「Rakuda」とコメントしてください。DMでリンクをお送りします。」;
then 5-8 hashtags
(#雑学 #仕組み #Rakuda plus topic tags). No em dashes.

Do not run the engine, commit or post: the workflow does that after you.
