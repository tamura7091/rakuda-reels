# rakuda-reels

A daily Japanese explainer reel for the **@rakuda.studio** Instagram, made by the real Rakuda engine and posted with
nobody's computer on.

Every day a GitHub Action ([.github/workflows/reel.yml](.github/workflows/reel.yml)) runs on Naoki's
Claude plan for editing/review (`CLAUDE_CODE_OAUTH_TOKEN`), and OpenAI API for GPT-6.1 scripts (`OPENAI_API_KEY`); no Rakuda credits:

1. **Topic and script**: GPT-6.1 (`gpt-6.1-sol`, high reasoning) researches at least five overseas viral candidates
   with hosted web search, chooses a new source absent from [history.json](history.json), checks facts on primary
   sources, and writes the final spoken Japanese itself ([tools/script.mjs](tools/script.mjs), [prompts/script.md](prompts/script.md)).
   It reads fresh measured feedback, chooses one creative hypothesis/variable, compares three hook + picture pairs,
   and writes at least two connected **prediction → visible test → reveal → next question** beats. The selected opening
   and ordered visual tests go to the real editor, not just unused metadata. Every script must pass its contract before
   voice/rendering: 440–560 characters (the requested 90–120 seconds), exact CTA, eligible experiment reference, distinct
   hooks and complete beats. Source URLs must appear in actual research output. A rejected draft gets one GPT-6.1 repair;
   otherwise the run stops. Gemini does not rewrite the daily script. Manual committed scripts still run as supplied.
2. **Edit**: the Rakuda engine (private repo, checked out read-only with a deploy key) reads it with an ElevenLabs
   voice, exactly as 「AIに全部おまかせ」 does ([tools/project.mjs](tools/project.mjs)), then `pipeline.py hear` (plan,
   design, every section's visual built and reviewed by its director, captions, sound) and `export`.
   Every reel has BGM, as every Rakuda video does: the engine picks one instrumental from Openverse (CC0 or CC BY),
   only a track with a heard beat or melody, ducked under the voice (the run prints the track and its pulse, and stops
   when there is no music). A CC BY track's credit is added to the caption ([tools/credit.mjs](tools/credit.mjs)). The engine's
   local "Claude Code" mode sends every model call to the claude CLI.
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
   「エディターのリンクが欲しい方は「Rakuda」とコメントしてね。DMでお送りします。」 under it (the API cannot pin a
   comment; pin it in the app if wanted). A reel that passed review but was not posted fails the run and opens a
   GitHub issue saying how to post it by hand.

Each run's summary has a timing table (model calls per engine step, export frames and encode), from the engine's own
`events.jsonl` and `trace/calls.jsonl`, which are kept in the run's artifact ([tools/timing.mjs](tools/timing.mjs)).

The repo is public so Actions minutes are free; nothing private is in it.

## Performance feedback (2026-12-09)

[Reel performance](.github/workflows/performance.yml) runs independently every four hours and on manual dispatch,
including while a reel waits in the posting queue. It uses the existing `IG_TOKEN` to read Instagram `views`, likes and
comments for automation posts from history, verifies the owning account, and commits only [timestamped public-facing
observations](performance/snapshots.json). No private saves, shares, reach or watch-time data, tokens, or raw API errors
are written to this public repository. Instagram API views can differ from UI counts, Facebook totals and boosted views.

- Checkpoints at 24h, 72h and 7d retain the first actual observation within six hours after the target. Schedules can be
  late: actual age and timestamp are always retained; missed historical checkpoints stay missing. Meta metrics can lag
  up to 48h. Missing counts never become zero; a failed lookup keeps the earlier observation with its original timestamp.
- Comparisons require at least three current-length (440–560 characters), same-account automation posts in a matching
  checkpoint window; stale observations, declared collaborations and old shorter scripts are excluded. Without that
  cohort, 7–28-day lifetime totals are exploratory context only, never an age-normalized success claim. Old shorter
  outliers such as the quartz reel remain separately labeled creative context. Hacozy is not a Rakuda numeric baseline.
- Before generation, `node tools/performance.mjs brief` derives ignored `performance/brief.md` and `selection.json`.
  The script receives measured upper/lower examples and recorded experiment outcomes, with sample-size and uncertainty
  caveats. The published-post sequence reserves one in four slots for exploration; the rest test one variable when comparable evidence exists. Views alone
  do not prove retention, a causal winning hook, or conversion.
- `node tools/performance.mjs apply <channel.json>` replaces the frozen learning text in the CI copy of `CHANNEL_JSON`
  with current observations/caveats (under the engine's 3000-character limit), preserving channel rules and settings.
  Thus script and editing read the same feedback. It does not modify the production channel or a queued reel.

Test without posting: `node --test tests/*.test.mjs`; with `IG_TOKEN`, `node tools/performance.mjs`; then
`node tools/performance.mjs brief` and `OPENAI_API_KEY=… node tools/script.mjs work/preview` (OpenAI API usage applies).
[Check reel tools](.github/workflows/check.yml) runs contracts and JS syntax checks on code changes. A full render is
still checked by the existing final-review gate. API references: [Meta media insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights),
[OpenAI web search](https://developers.openai.com/api/docs/guides/tools-web-search).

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

## The ending and comment DMs

Every reel ends with 「この動画は全て、AI動画編集ツール「Rakuda」で編集しました。ツールが気になる方は、「Rakuda」とコメントしてください。」
and the caption says the same plus 「DMでリンクをお送りします。」 ([prompts/script.md](prompts/script.md); the review fails a reel
without it). The DM itself is sent by the Rakuda server, not this repo: whoever comments Rakuda / ラクダ / らくだ on a
post from the last 7 days gets one private reply with the link (rakuda `web/lib/comment-dm.ts`, docs/hosting.md ›
Comment DMs). It uses the same system user token as `IG_TOKEN` here, and skips the account's own comments (the one
post.mjs leaves under each reel). `node tools/post.mjs --comment <media_id>` adds that comment to a reel posted by hand.

## Secrets (Settings → Secrets and variables → Actions)

| Secret | What | Where it came from |
|---|---|---|
| `OPENAI_API_KEY` | GPT-6.1 research and final script via Responses API (API usage billed separately) | Kaminari `OPENAI_API_KEY`, encrypted GitHub Actions secret |
| `CLAUDE_CODE_OAUTH_TOKEN` | Claude Code on the Claude plan (1 year) | `claude setup-token` ([tools/connect.sh](tools/connect.sh)) |
| `IG_TOKEN` | Meta system user "Rakuda Reels Publisher" (Rakuda business), app "Rakuda Reels", never expires; also Kaminari `RAKUDA_IG_TOKEN` and the Rakuda server's Fly secret `IG_TOKEN` (comment DMs) | Business settings → System users → トークンを生成 ([tools/connect.sh](tools/connect.sh) `ig`) |
| `ELEVENLABS_API_KEY` | the voice | Kaminari `RAKUDA_ELEVENLABS_API_KEY` |
| `RAKUDA_DEPLOY_KEY` | read-only deploy key of tamura7091/rakuda | generated for this repo |
| `CHANNEL_JSON` | channel identity/rules; CI learning text is refreshed from measured performance | rakuda/data/channels/6c5e10a070d9/channel.json |

## Run by hand

Actions → **Daily reel** → Run workflow. Leave "publish" off to make and review a reel without posting (the mp4 is in
the run's artifacts); tick it to post.

Not in CI: Blender hero shots (they need a GPU; Rakuda's own server runs without them too).
