# rakuda-reels

A daily Japanese explainer reel for the **@rakuda.studio** Instagram, made by the real Rakuda engine and posted with
nobody's computer on.

Every day a GitHub Action ([.github/workflows/reel.yml](.github/workflows/reel.yml)) runs on Naoki's
Claude plan (Claude Code, `CLAUDE_CODE_OAUTH_TOKEN`); no Rakuda credits and no model API keys:

1. **Topic and script**: Claude Code finds a short that went viral outside Japan in the last few weeks (views far above
   its channel's usual) and makes our own original version of it for Japanese viewers, localized and not yet seen in
   Japan; the topic need not be serious, virality is the point (Naoki 2026-12-06; `reel.json` `inspiration`, kept in
   history.json so a source is never reused). It picks a topic
   not in [history.json](history.json), writes the on-screen title (`title`, 「〜する方法」「〜の仕組み」), checks the facts on primary sources and writes the script by Rakuda's own
   script rules ([prompts/script.md](prompts/script.md)).
   Then GPT (gpt-6.2-sol at medium effort, asked in Japanese 「以下の内容について自然な日本語でスクリプトを作ってください。」; `OPENAI_API_KEY`, the Hacozy-org key) rewrites the lines into natural spoken
   Japanese ([tools/naturalize.mjs](tools/naturalize.mjs)); the rewrite is kept only when the facts' numbers, the four
   Rakuda lines and the length (440-560 characters, a 1:30-2:00 reel since 2026-11-29) hold, and the draft stays in reel.json `draft`.
   Then the critic layer ([tools/critic.mjs](tools/critic.mjs), every reel, since 2026-12-16): a separate gpt-6.2-sol
   call hears it as a tired first-time viewer, fails it where they would lose the thread or stop watching (abrupt lines,
   an opening that says nothing, a dull summary, the title's promise not kept) and rewrites, up to three times; its
   verdicts stay in reel.json `critic`. The rules on top of
   Rakuda's (2026-11-29): quality MUCH higher than past reels, cut to the chase (no context or set-up line), and a
   striking first 3 seconds showing the real subject moving.
2. **Edit**: the Rakuda engine (private repo, checked out read-only with a deploy key) reads it with an ElevenLabs
   voice, exactly as 「AIに全部おまかせ」 does ([tools/project.mjs](tools/project.mjs)), then `pipeline.py hear` (plan,
   design, every section's visual built and reviewed by its director, captions, sound) and `export`.
   Every reel has BGM, as every Rakuda video does: the engine picks one instrumental from Openverse (CC0 or CC BY),
   only a track with a heard beat or melody, ducked under the voice (the run prints the track and its pulse, and stops
   when there is no music). A CC BY track's credit is added to the caption ([tools/credit.mjs](tools/credit.mjs)). The engine's
   local "Claude Code" mode sends every model call to the claude CLI.
   Every Claude call is `claude-opus-5-6` (Naoki 2026-12-22): the script and review in reel.yml, the engine's plan,
   builds and tweaks through project.json `model` (tools/project.mjs).
   Every export's frames are rendered on 12 runners at once ([render.yml](.github/workflows/render.yml) started by
   [tools/render.sh](tools/render.sh)); a runner has no GPU and alone renders heavy scenes at about 1.5 frames/s,
   which made one export take 30 to 60 minutes. `export` then only encodes.
3. **Review**: Claude Code checks the export for blockers only ([prompts/review.md](prompts/review.md)): an empty
   stage for 4 s or more, unreadable or garbage text, a wrong fact, broken captions, the Rakuda ending missing, a bad
   file. Polish is the engine director's job, not this check's: the first version judged the reel as a creative
   director and failed 6 of 10, and Naoki approved all six it failed when he watched them (2026-11-19). A blocked
   section is redone with `pipeline.py revise` once and checked again. A
   small flaw is a `quick` revise (the component edited in place, minutes); only a wrong or broken visual is planned
   and built again. Every revise is `checked`: the engine's director looks at the section's frames after the change
   and has it fixed until they show it (unchecked quick tweaks left the same flaw standing for three rounds and
   failed 6 of 10 runs, 2026-11-09 to 11-18). A reel that does not pass is not posted (the run fails and GitHub mails the owner).
4. **Post**: the run stages a passing reel (`post.mjs --stage`: the mp4 as a release asset of this repo), and
   [post.yml](.github/workflows/post.yml) posts the oldest staged reel between 19:00 and 23:00 JST, one a day.
   GitHub starts its half-hourly schedule only a few times a day, so a run that starts from 13:30 JST on waits for
   19:00 JST and posts then. While a staged reel waits, the scheduled run
   makes no new one. A reel the review failed can be queued by hand: set `"pass": true` in its `review.json` (say who
   approved it), commit, and `node tools/post.mjs reels/<slug> --stage`.
   Making and posting are apart because GitHub starts the daily schedule 7 to 10 hours late: posting at the end of
   the run put the first six reels out at 1 to 3 AM JST. [tools/post.mjs](tools/post.mjs) checks every file and has
   Instagram fetch the mp4 by URL (`video_url`; the resumable upload kept stalling), publishes it
   (retried once), records it in history.json and comments
   the Rakuda comment (tools/offer.mjs: it promises free credits only while Rakuda is giving them) under it (the API cannot pin a
   comment; pin it in the app if wanted). A reel that passed review but was not posted fails the run and opens a
   GitHub issue saying how to post it by hand.

The system packages are cached per runner image version ([tools/apt.sh](tools/apt.sh)): GitHub's image got a newer Mesa
than the cached packages and every run from 2026-12-18 to 12-22 failed in setup. A run that makes no reel opens one
issue, "The daily reel could not be made", and the next reel made closes it.

Each run's summary has a timing table (model calls per engine step, export frames and encode), from the engine's own
`events.jsonl` and `trace/calls.jsonl`, which are kept in the run's artifact ([tools/timing.mjs](tools/timing.mjs)).

The repo is public so Actions minutes are free; nothing private is in it.

## The look: 上テキスト with a title (Rakuda's default since 2026-12-06)

The reels' look is every Rakuda video's default now (Naoki 2026-12-06: anyone using Rakuda gets the same experience),
so this repo sets none of it: the engine lays every voice-only video out 上テキスト (`pipeline.layout`, template.html),
holds every edit to the house bar (`QUALITY`: world-class finish, real photos and real data, measured lift-out
highlights with the rest dimmed, no yellow marker, no blue rim on the Earth) and always adds BGM with a heard beat.
On screen: the title big and bold at the top inside the Reels safe zone the whole reel (reel.json `title`, 「〜する方法」
「〜の仕組み」), the spoken line under it in white with its last phrase on a white bar, a black fade, the visual filling
the frame below (key objects in y 560-1500). reel.json `plugins` turns on more engine plugins for one reel.

## A script written by hand, and a set posting time

Actions → Daily reel → Run workflow with `reel_dir` (a committed folder with reel.json and caption.txt) makes that
script as it is and stages it. reel.json `post_at` (e.g. `2026-11-29T20:00:00+09:00`) sets the posting time for
that reel; otherwise it posts at 19:00 JST, one reel a day (`node tools/post.mjs --next` says which reel and when).

**Posting never waits on GitHub's schedule** (since 2026-11-29: no scheduled run started between 11:59 and 20:16 JST
that day and the 20:00 reel went out late by hand). post.yml relays itself: a run sleeps toward the posting time, at
most 5 hours, and if the time is still ahead it starts the next run with workflow_dispatch and ends. reel.yml starts
the relay the moment it stages a reel, a post starts it toward the next staged reel, and any scheduled run GitHub does
start joins it. Post at once by hand: Actions → Post reel → Run workflow with "now".

## The admins' doc: ideas, comments, views (since 2026-12-14)

The Google Doc [Rakuda reels](https://docs.google.com/document/d/1iPSkb2w8Rx2sBUaukT2PK2z39AmcxjadlcAgL-J5lyw/edit)
(owned by team@hacozy.com) is where admins steer the reels, any time ([tools/doc.mjs](tools/doc.mjs)):
- **「アイデア」 tab, first**: free ideas, one per line. The agent reads it before anything else and makes the first
  unused idea it can make well, as written: the idea's words are the reel's topic and title (「カメラの仕組み」 → a reel
  titled カメラの仕組み about how a camera works, not a narrower angle); then it appends 「→ 作成済み（slug）」 to that line and strikes it through, so no idea is made twice.
- **One tab per reel** (`<slug> <title>`, newest first): 状態, 再生数, title, source video, the idea used, script,
  caption, sources. Added when the reel is staged, so admins can comment on it before and after it posts.
- **Comments and suggestions** (suggestion mode) on any tab are instructions for the next reels. The agent answers
  each comment it acted on with a one-line reply.
- **When it reads**: at the start of every make run (step A0), which post.yml starts right after each 19:00 JST post
  (about 19:05 JST; the 04:30 JST cron is the fallback). Anything written before then shapes the next reel.
- **Views**: after each post, post.yml writes views, reach, average watch time, shares and saves of every reel posted
  in the last 30 days into its tab's 再生数 line (Admins' doc workflow with backfill: every reel ever) (so the previous night's reel shows its first-day numbers), and A0
  refreshes them before the read.
- **Past videos**: Actions → Admins' doc → backfill adds a tab for every reel this pipeline made, and one tab
  「自動化以前の動画」 listing every other reel on @rakuda.studio (hand-posted, before 2026-11) with its views.
- **The look** (2026-12-14, Naoki: "make it clean UI"): each reel tab is a page with the title, one grey status line
  (date, posted, Instagram link), a borderless row of big numbers, then 元ネタ, 台本, キャプション, 出典 under headings.
  The numbers and the status line are edited in place; `node tools/doc.mjs restyle` lays every tab out again (refused
  while comments are open, since rewriting a tab drops their anchors). In 「アイデア」 every idea is a bullet; made ones are
  struck through in grey with 「→ 作成済み（slug）」, tidied before every read.
- **No repeats**: topics and source videos in history.json and in every reel tab, and every 作成済み idea, are off limits.

Sign-in is keyless: the service account `rakuda-reels-doc@rakuda-engine.iam.gserviceaccount.com` (GCP project
rakuda-engine, team@hacozy.com; the org forbids SA keys) is reached from this repo's Actions through Workload Identity
Federation (pool `github`, provider `rakuda-reels`, limited to tamura7091/rakuda-reels) with
google-github-actions/auth. The doc must be shared with that address as Editor. Every doc step is
`continue-on-error`: the reel never waits on the doc. Locally:
`GOOGLE_TOKEN=$(gcloud auth print-access-token --impersonate-service-account=rakuda-reels-doc@rakuda-engine.iam.gserviceaccount.com --scopes=https://www.googleapis.com/auth/documents,https://www.googleapis.com/auth/drive) node tools/doc.mjs read`
(gcloud configuration `rakuda`, signed in as team@hacozy.com).

## The ending and comment DMs

Every reel ends with 「この動画は全て、AI編集サイト「Rakuda」で編集しました。「Rakuda」とコメントした方に、…をDMでお送りします。」
and the caption and the pinned comment say the same ([prompts/script.md](prompts/script.md); the review fails a reel
without it). What is sent follows Rakuda's free-credit offer (tools/offer.mjs asks https://www.rakuda.studio/api/offer):
「N円分の無料クレジット」 while Rakuda is giving credits, 「リンク」 otherwise. tools/naturalize.mjs sets the ending and
the caption's sentence to today's words whatever the draft said, and tools/post.mjs writes the comment the same way. The DM itself is sent
by the Rakuda server, not this repo: whoever comments Rakuda / ラクダ / らくだ on a post from the last 7 days gets one
private reply with the link, and the credits while an offer is open (rakuda `web/lib/comment-dm.ts`, docs/hosting.md ›
Comment DMs). It uses the same system user token as `IG_TOKEN` here, and skips the account's own comments (the one
post.mjs leaves under each reel). `node tools/post.mjs --comment <media_id>` adds that comment to a reel posted by hand.

## Secrets (Settings → Secrets and variables → Actions)

| Secret | What | Where it came from |
|---|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | Claude Code on the Claude plan (1 year) | `claude setup-token` ([tools/connect.sh](tools/connect.sh)) |
| `IG_TOKEN` | Meta system user "Rakuda Reels Publisher" (Rakuda business), app "Rakuda Reels", never expires; also Kaminari `RAKUDA_IG_TOKEN` and the Rakuda server's Fly secret `IG_TOKEN` (comment DMs) | Business settings → System users → トークンを生成 ([tools/connect.sh](tools/connect.sh) `ig`) |
| `ELEVENLABS_API_KEY` | the voice | Kaminari `RAKUDA_ELEVENLABS_API_KEY` |
| `RAKUDA_DEPLOY_KEY` | read-only deploy key of tamura7091/rakuda | generated for this repo |
| `CHANNEL_JSON` | the channel's learnings (what worked on our reels), for the engine | rakuda/data/channels/6c5e10a070d9/channel.json |

## Run by hand

Actions → **Daily reel** → Run workflow. Leave "publish" off to make and review a reel without posting (the mp4 is in
the run's artifacts); tick it to post.

Not in CI: Blender hero shots (they need a GPU; Rakuda's own server runs without them too).
