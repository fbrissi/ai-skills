# Social content flow

Generate organic content for Facebook, Instagram, YouTube (Shorts and long-form), LinkedIn, X, and Threads from a context the project provides, have a person review it, and publish it only after approval. Generation is done by an agent; review and publishing are deterministic scripts.

```mermaid
flowchart LR
  C["weekly cron"] --> A["facebook-content / instagram-content / youtube-content / linkedin-content / x-content / threads-content<br/>(generate)"]
  A --> R["social-review: Drive upload + review issue"]
  R --> H{"reviewer comment"}
  H -->|"/adjust ..."| A2["agent (adjust)"] --> R
  H -->|"/aprove"| P["approve + publisher<br/>facebook-publish / youtube-publish (scheduled)"]
  H -->|"/aprove"| Q["approve; Instagram, LinkedIn, X, and Threads crons run<br/>instagram-publish / linkedin-publish / x-publish / threads-publish, one item per run"]
```

## Pieces

| Piece | Kind | Job |
| --- | --- | --- |
| `facebook-content`, `instagram-content`, `youtube-content`, `linkedin-content`, `x-content`, `threads-content` | Agents | `generate`: plan, copy, media, copy guard, manifest, review issue. `adjust <issue>`: redo only what `/adjust` comments ask for. Never publish. |
| [`social-content-plan`](skills/social-content-plan.md) | Skill + script | Dated slots and sourced briefs; skeleton manifest |
| [`copy-guard`](skills/copy-guard.md) | Skill + script | Mandatory gate against AI tells, bait, unsupported claims |
| [`image-cards`](skills/image-cards.md) | Skill + script | Cards and thumbnails, Playwright in Docker, offline |
| [`video-shorts`](skills/video-shorts.md) | Skill + scripts + Remotion studio | 9:16 Shorts and Reels, or 16:9 long-form videos with chapters, with Piper or Azure AI Speech narration, music, credits |
| [`social-review`](skills/social-review.md) | Skill + script | Drive upload into one folder per generate run (`<root>/<Platform>/<YYYY-MM-DD HH-mm>/`, with a README), review issue with the manifest marker, `/adjust` requests |
| [`social-results`](skills/social-results.md) | Skill + script | Reads our published posts' metrics 7 and 28 days later into the social memory |
| [`facebook-publish`](skills/facebook-publish.md), [`instagram-publish`](skills/instagram-publish.md), [`youtube-publish`](skills/youtube-publish.md), [`linkedin-publish`](skills/linkedin-publish.md), [`x-publish`](skills/x-publish.md), [`threads-publish`](skills/threads-publish.md) | Deterministic publishers | Validate, publish or schedule, record idempotent state; or, in manual mode, write a ready-to-paste package |

The batch contract is one JSON manifest per platform and batch: [`social-manifest.md`](../shared/references/social-manifest.md) and its [JSON Schema](../shared/references/social-manifest.schema.json). Every social skill carries copies in `references/` and the validator in `scripts/social-manifest.mjs`.

## Profile

One profile per project at `docs/ai/social-content.md`, from [`social-profile-template.md`](../shared/references/social-profile-template.md): audience, goal, offer, allowed claims with sources, a ranked Strengths to feature table (strength, mechanism sentence, source, minimum share per batch) that every item's creative brief draws its `strength` and `mechanism` from, forbidden claims, sources and real screens, calendar hooks, voice, a Brand section (positioning, personality, audience pains in their words, messaging pillars, good and bad copy examples, visual direction) that drives the creative brief, and a JSON `## Parameters` block (time zone, UTM, blackout dates, brand, `screens` (the real screens with their `role`, hero or step, and `kind`), `cards` (`text_only` and the screenshot `disclaimer`), copy guard additions, review label and Drive root, per-platform days, times, formats, and visibility, and the video voice and music). An optional `campaign_brief` points to the current campaign's brief: its requests and the stock music, sound effects, photos, and clips the project chose, with license evidence and SHA-256 ([`campaign-assets.md`](../shared/references/campaign-assets.md)). The skills use those assets when they fit and never pick a provider themselves; stock assets set no AI flag.

## Running the agents

All of them are main agents (`mode: all` on OpenCode) that work headless.

```bash
claude -p --agent ai-skills:youtube-content "generate"
claude -p --agent ai-skills:instagram-content "adjust 42"
opencode run --agent facebook-content "generate"
```

With the `fbrissi/github-actions` `ai-harness` action, install the agent and the skills it uses: `agent: facebook-content`, `agents: facebook-content`, `skills: social-content-plan copy-guard image-cards video-shorts social-review` (YouTube, Instagram, LinkedIn, X, and Threads the same with their agent), `prompt: generate` or `prompt: adjust <issue>`.

## Script reference

All scripts are Node.js 22+ ES modules without dependencies, run from the consumer repository root as `node <skill-dir>/scripts/<script>`. Exit code 0 is success, 1 an error or failed check, 2 a usage error; `copy-guard.mjs --gate` and `review-batch.mjs` add the codes below.

| Script (skill) | Command |
| --- | --- |
| `social-manifest.mjs` (every social skill) | `validate <manifest> [--profile <md>] [--no-files] [--for-publish] [--now ISO]`; `probe <manifest>`; `approve <manifest> --by <login> [--at ISO]`; `text <manifest> [--item <id>]`; `config <profile> [--platform <p>] [--key <dotted.path>]` |
| `plan-slots.mjs` (social-content-plan) | `--profile <md> --platform <p> [--start YYYY-MM-DD] [--days N] [--now ISO] [--init <batch-dir>] [--previous <manifest> ...] [--themes-from <manifest>] [--learnings <learnings.json>]` |
| `social-memory.mjs` (competitor-watch, social-content-plan, social-results) | `config --profile <md>`; `record --profile <md> [--file <weekly.json>]`; `rebuild --profile <md> [--week YYYY-Www] [--now ISO]`; `learnings --profile <md> [--out <file>] [--now ISO]`; `experiments --profile <md> --manifest <manifest>`; `push --profile <md>`; `pull --profile <md> [--only brief,registry,learnings]` (exit 3 when `record`, `rebuild`, `experiments`, or `push` could not write; `learnings` and `pull` always exit 0: read `status`) |
| `copy-guard.mjs` (copy-guard) | `--manifest <file> | --text <file|->` `[--profile <md>] [--lang <code>] [--platform <p>] [--cron] [--json]`; `--manifest <file> --gate [--review <findings.json>] [--max-corrections <n>] [--profile <md>] [--json]` (exit 1: correct and run again; 2: error, fix it before running again; 3: every item failed); `--manifest <file> --restore <id>` |
| `render.sh` / `render-cards.mjs` (image-cards) | `--spec <cards.json> --out <dir> [--profile <md>] [--only <id>] [--type png|jpeg] [--quality N] [--html <dir>] [--allow-warnings] [--assets <brief>]` |
| `voice.mjs` (video-shorts) | `--spec <video.json> [--profile <md>] [--work <dir>] [--usage <batch-dir>/usage.jsonl] [--item <id>] [--revision <n>]` |
| `render.mjs` (video-shorts) | `--spec <video.json> --out <mp4> [--profile <md>] [--work <dir>] [--studio <dir>] [--no-music] [--allow-cut-edges] [--assets <brief>]` |
| `credits.mjs` (video-shorts) | `[--profile <md>] [--voice <id>] [--no-voice] [--music <file or title>] [--no-music] [--lang <code>] [--assets <brief>] [--spec <video.json>]` |
| `social-assets.mjs` (social-content-plan, image-cards, video-shorts, social-review) | `validate --assets <brief.md|assets.json> [--kind music|sfx|photo|video]` |
| `drive.mjs` (social-review, video-shorts) | `ensure-folder --path <A/B/C> [--share]`; `upload <file> --folder <id> [--name <n>] [--share]`; `list --folder <id>`; `download <id> --out <path>`; `download-folder --folder <id> --out <dir> [--match <regex>]`; `download-assets --assets <brief> [--out .cache/social-assets] [--kind <kind>]` (checks each asset's sha256) |
| `review-batch.mjs` (social-review) | `upload <manifest> [--profile <md>] [--root <name>] [--no-share]`; `issue-body <manifest> [--profile <md>]`; `set-issue <manifest> --issue <n> --url <url> [--profile <md>]` (also refreshes the run folder README); `readme <manifest> [--profile <md>]`; `costs <manifest> [--profile <md>] [--usage <file>] [--revision <n>]` (generation-cost comment); `revision-comment <manifest> --changed <ids> [--note <text>]`; `bump <manifest> --changed <ids> [--note <text>]`; `marker <body-file|-> [--out <file>]`; `adjust-requests --issue <n> [--repo <owner/name>]`; `approve --issue <n> --comment-id <id> --out <manifest> [--repo <owner/name>] [--profile <md>]`; `fetch <manifest>` |
| `collect-results.mjs` (social-results) | `--profile <md> [--repo <owner/name>] [--manifest <manifest> ...] [--conversions <json>] [--out <weekly.json>] [--now ISO] [--dry-run]` (exit 0 also when partial or disabled: read `status`; 3 when the review issues or the memory could not be used) |
| `publish-facebook.mjs` (facebook-publish) | `<manifest> [--execute] [--item <id> [--repeat]] [--retry <id,id>] [--now ISO]` (`--only` is an alias of `--item`) |
| `publish-instagram.mjs` (instagram-publish) | `<manifest> [--execute] [--max N] [--item <id> [--repeat]] [--prefix <template>] [--poll-seconds N] [--timeout-seconds N] [--now ISO]` |
| `publish-youtube.mjs` (youtube-publish) | `<manifest> [--execute] [--item <id> [--repeat]] [--retry <id,id>] [--daily-limit N] [--now ISO]` (`--only` is an alias of `--item`) |
| `publish-linkedin.mjs` (linkedin-publish) | `<manifest> [--execute] [--max N] [--item <id> [--repeat]] [--call-budget N] [--daily-calls N] [--poll-seconds N] [--timeout-seconds N] [--now ISO]` |
| `publish-x.mjs` (x-publish) | `<manifest> [--execute] [--max N] [--item <id> [--repeat]] [--timeout-seconds N] [--now ISO]` |
| `authorize-x.mjs` (x-publish) | `[--port 8723] [--out <file>]` (optional fallback: local PKCE re-authorization, with a browser) |
| `publish-threads.mjs` (threads-publish) | `<manifest> [--execute] [--max N] [--item <id> [--repeat]] [--prefix <template>] [--poll-seconds N] [--timeout-seconds N] [--now ISO]` (refreshes the token when due) |

Every publisher also takes `--profile <md>` (reads `platforms.<p>.publishing`), `--manual`, and `--package-dir <dir>`: see [Manual publishing](#manual-publishing).

## Environment

| Step | Variables |
| --- | --- |
| Generate and adjust (agent) | harness credentials; `GH_TOKEN` with issues write; `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN` (scope `drive.file`); optional `GOOGLE_API_KEY` (public music folder), `PIPER_PYTHON`, `PIPER_MODEL_DIR` |
| Social memory (competitor watch and plan, with `social_memory`) | the `GOOGLE_DRIVE_*` variables |
| Approve | `GH_TOKEN` to read the issue and check the commenter's permission |
| Restore media before publishing | the `GOOGLE_DRIVE_*` variables |
| Facebook | `FACEBOOK_PAGE_ID`, `FACEBOOK_PAGE_ACCESS_TOKEN`, optional `FACEBOOK_GRAPH_VERSION` |
| Instagram | `FACEBOOK_PAGE_ID`, `FACEBOOK_PAGE_ACCESS_TOKEN`, optional `FACEBOOK_GRAPH_VERSION`, `INSTAGRAM_USER_ID`, `INSTAGRAM_MEDIA_PREFIX`; `R2_ACCOUNT_ID` or `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL`, optional `R2_REGION` |
| YouTube | `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN`, optional `YOUTUBE_DAILY_UPLOAD_LIMIT` |
| LinkedIn | `LINKEDIN_ORGANIZATION_ID`, `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `LINKEDIN_REFRESH_TOKEN`, optional `LINKEDIN_API_VERSION` (default `202610`), `LINKEDIN_DAILY_CALLS` (default 500) |
| X | `X_CLIENT_ID`, `X_CLIENT_SECRET`, `X_REFRESH_TOKEN`, `X_REFRESH_TOKEN_OUT` (file the rotated refresh token is written to; store it back in `X_REFRESH_TOKEN` after every run, also a failed one) |
| Threads | `THREADS_ACCESS_TOKEN`, `THREADS_USER_ID`, optional `THREADS_ACCESS_TOKEN_OUT` (file that receives the refreshed token; store it back in `THREADS_ACCESS_TOKEN`), `THREADS_TOKEN_REFRESHED_AT`, `THREADS_GRAPH_URL`, `THREADS_MEDIA_PREFIX`; the `R2_*` bucket variables for images |
| Own results | `GH_TOKEN` with issues read, `GH_REPO`; the `GOOGLE_DRIVE_*` variables; per platform, `FACEBOOK_PAGE_ID` and `FACEBOOK_PAGE_ACCESS_TOKEN` (Facebook, Instagram), `YOUTUBE_API_KEY` (or `GOOGLE_API_KEY`) and optional `YOUTUBE_ANALYTICS_ACCESS_TOKEN`, `LINKEDIN_ACCESS_TOKEN` and `LINKEDIN_ORGANIZATION_ID`, `X_BEARER_TOKEN` or `X_ACCESS_TOKEN`, `THREADS_ACCESS_TOKEN` |
| Manual mode | none of a platform's credentials |

## Platform setup

- **Google (Drive, YouTube):** an OAuth consent screen in "Testing" mode issues refresh tokens that expire after 7 days. Publish the app to production; YouTube scopes are sensitive and need Google's verification. Ask only for `youtube.upload` unless batches use playlists (`youtube`) or captions (`youtube.force-ssl`). An expired or revoked token fails with `invalid_grant`, which a workflow should report as "authorize again and update the secret".
- **Meta (Facebook, Instagram):** the app must be in Live mode with App Review for its permissions, Instagram needs Page Publishing Authorization for the Page, and the token should be a system-user Page token rather than a user token. Instagram Stories published through the API cannot carry a link sticker.
- **LinkedIn:** the app needs the Community Management API product (scopes `w_organization_social` and `r_organization_social`), a Page admin's refresh token (access tokens last 60 days and are refreshed every run), and fits the Development tier's 500 calls per app per day. Until LinkedIn approves the product, publish manually (`platforms.linkedin.publishing: "manual"`).
- **X:** OAuth 2.0 user authentication (OAuth 1.0a is not offered to apps created since December 2026) with a confidential client and the scopes `tweet.read tweet.write users.read media.write offline.access`. Take the first refresh token from the X developer console (the button that generates tokens for the app owner's account); `authorize-x.mjs` (PKCE on `http://127.0.0.1:<port>/callback`) is an optional fallback for re-authorization or another account. Each refresh returns a new refresh token and spends the old one, so the workflow must save `X_REFRESH_TOKEN_OUT` into the `X_REFRESH_TOKEN` secret after every run (with a token that can write secrets). X charges more for posts with a URL: `platforms.x.link_in_reply` moves the link to a self-reply.
- **Threads:** a Meta app with the Threads use case, `threads_basic` and `threads_content_publish`, and a long-lived token (60 days) from the `th_exchange_token` exchange, with the user id from `GET /me` (steps in `threads-publish`). Each publisher run refreshes it once it is 24 hours old and writes the new one to `THREADS_ACCESS_TOKEN_OUT` for the workflow to store; the old token keeps working until it expires, so this never blocks a run. Images need the public bucket, like Instagram.

## AI and music labels

| Item flag | Facebook | Instagram | YouTube | LinkedIn | X | Threads |
| --- | --- | --- | --- | --- | --- | --- |
| `ai_audio` (TTS narration) | `is_ai_generated` on Reels | `is_ai_generated` | nothing (a non-identifiable synthetic voice needs no disclosure) | text disclosure | `made_with_ai` | `is_made_with_ai` |
| `synthetic_media` (realistic AI footage) | `is_ai_generated` on Reels | `is_ai_generated` | `containsSyntheticMedia` | text disclosure | `made_with_ai` | `is_made_with_ai` |
| `music` | copyright check read after upload, warnings in state | | Shorts with music at most 60 s | | | |

YouTube uploads always declare `paidProductPlacementDetails` (`options.paid_product_placement`, default false).

## Items the copy guard left out

The content agents correct a rejected item in the same run, at most `copy_guard.max_corrections` times (default 3). What still fails moves to `failed_items`, is listed in the review issue, and is never uploaded, approved, or published. When every item fails, no review is opened.

A workflow reads `<batch-dir>/copy-guard.json` after the agent, for example to notify a channel. The agent's own exit code does not tell a failed batch, so check `status`:

```json
{
  "schema": "social-copy-guard-report/v1",
  "status": "passed",
  "platform": "facebook",
  "batch_id": "2026-11-30-facebook",
  "max_corrections": 3,
  "passed": ["2026-11-30-item-a"],
  "rejected": [],
  "failed_items": [
    {
      "id": "2026-12-01-item-b", "type": "photo", "date": "2026-12-01", "corrections": 3, "at": "2026-11-27T12:00:00.000Z",
      "failures": [{ "where": "2026-12-01-item-b.text", "rule": "em-dash", "reason": "<message>", "excerpt": "<quote>" }]
    }
  ],
  "attempts": { "2026-12-01-item-b": 4 },
  "content_sha256": "<hash of the checked copy>"
}
```

`platform` and `batch_id` are `null` when the manifest could not be read and there was no earlier report. `status` is `passed` (review what is left), `correcting` (the run stopped before the corrections ended; the pending items are in `rejected`; an `error` field means the guard itself could not run; a batch already `failed` stays `failed` and gets the `error`), or `failed` (every item failed). `reason` and `excerpt` are text for people: never interpolate them into a shell command. `content_sha256` lets the review refuse copy changed after the gate. Later, the same `failed_items` are in the issue marker (`review-batch.mjs marker`).

`review-batch.mjs upload`, `issue-body`, and `revision-comment` exit 4 when the gate refuses the batch: it did not pass, its copy changed after the gate, or the report is unreadable or of another batch. Other errors exit 1. In a pipe (`issue-body … | gh issue edit …`) the code is lost without `set -o pipefail`; write the body to a file first.

The gate's exit 2 is an error, not a rejection. The agent fixes a file or value it wrote (manifest, spec, findings file, item id, flag) and runs the gate again, at most twice; for the profile, the environment, or an unreadable report, it stops and reports. To recover a batch that stopped with items and no review issue, fix the cause, run `--gate` again (the counts are kept), and go on to the review. When the message says `copy-guard.json` is unreadable, a person deletes that file and runs the gate again.

A batch in which every item failed keeps its directory with `items: []`, and a new run for the same date stops on it. Restore the items to work on (`copy-guard.mjs --restore <id>`), or delete or move the directory and generate again.

A publisher from a version without `failed_items` refuses such a manifest, so approve and publish with the same version that generated the batch, or a newer one.

## Approve and publish (for workflows)

A deterministic workflow handles `/aprove` (the command is `review.commands.approve` in the profile):

1. `node review-batch.mjs approve --issue <n> --comment-id <comment id> --out <dir>/manifest.json [--profile <md>]`. It fails unless the issue is open and is a review issue, the comment starts with the approve command, its author has write, maintain, or admin access and is not a bot, the comment is newer than the last revision comment (only revision comments from bots or writers count), and the body header, marker, and last revision comment agree on the revision. It writes the manifest with `approval` stamped with that revision.
2. `node review-batch.mjs fetch <dir>/manifest.json` (downloads media from Drive and checks checksums).
3. Facebook and YouTube: run the publisher with `--execute` right away (they schedule natively). Instagram, LinkedIn, X, and Threads: write the approved manifest to the issue body and let the platform's cron run `publish-instagram.mjs`, `publish-linkedin.mjs`, `publish-x.mjs`, or `publish-threads.mjs` with `--execute`, after restoring it with `marker` and `fetch`. Pass `--profile docs/ai/social-content.md` so a platform set to manual publishing hands its items to a person instead.
4. Persist the state after every publisher run, **including failed runs** (`if: always()`): `review-batch.mjs issue-body <manifest> | gh issue edit <n> --body-file -`, then optionally `review-batch.mjs readme <manifest> --profile <md>` so the run folder README shows the published status. Publishers save each success before moving on, so dropping the manifest of a failed run would publish the earlier items again on the next run. Close the issue when every item is `scheduled` or `published`, or was reported `stale` (stale items get no state; move them to a new batch).
5. Serialize everything that reads and writes one issue: a `concurrency` group per issue for the approve, adjust, and Instagram cron jobs, with `cancel-in-progress: false`. The last writer of the body wins, so two overlapping runs could otherwise lose each other's state.

```yaml
concurrency:
  group: social-content-${{ github.event.issue.number || inputs.issue }}
  cancel-in-progress: false
steps:
  - run: node "$SKILLS/social-review/scripts/review-batch.mjs" approve --issue "$ISSUE" --comment-id "$COMMENT_ID" --out batch/manifest.json
  - run: node "$SKILLS/social-review/scripts/review-batch.mjs" fetch batch/manifest.json
  - run: node "$SKILLS/youtube-publish/scripts/publish-youtube.mjs" batch/manifest.json --execute
  - if: always() && hashFiles('batch/manifest.json') != ''
    run: node "$SKILLS/social-review/scripts/review-batch.mjs" issue-body batch/manifest.json --profile docs/ai/social-content.md | gh issue edit "$ISSUE" --body-file -
```

## Publish now and republish (for workflows)

Two more review-issue commands, both from people with write access, publish outside the schedule (`review.commands.publish`, default `/publicar <id>`, and `review.commands.republish`, default `/republicar <id>`):

- `/publicar <id>` runs the platform's publisher with `--execute --item <id>`: the approved item goes out now, whatever its date. Facebook and YouTube publish immediately instead of scheduling, and an item they already scheduled goes out now (Facebook `is_published=true`, YouTube `privacyStatus: public` without `publishAt`) instead of a second post; a scheduled Facebook Reel is refused (publish it in Meta Business Suite). An item already out prints `already published: <id>` and exits 0.
- `/republicar <id>` runs it with `--execute --item <id> --repeat`: a new post of an item already out, appended to `state.<id>.history` and printed as `repeat: <id> <url>`. Each repetition is saved as `pending` before the final publish call. When that call gets no answer it stays `unknown` and may be live: X and LinkedIn read the account back, and Instagram and Threads resolve the saved container, on the next `--repeat` before posting again; Facebook and YouTube print `needs a manual check: <id> repeat ...` until a person checks the platform and reruns with `--retry <id>`, which the workflows expose as the comment `/republicar <id> retry`. After a workflow retry or a failed run, check the platform before running `/republicar` again.
- X, LinkedIn, and Facebook refuse copy identical to a recent post (X 403 duplicate content, LinkedIn 422 "Content is a duplicate", Facebook #506). A repetition refused that way fails with `<id>: repeat refused: the platform rejects copy identical to an earlier post`; the publisher never changes the copy. A batch already approved and published cannot be adjusted, so put the new copy in a new batch and publish it from there.
- An unapproved batch, or an approval of another revision, is refused. Persist the manifest after the run like any publisher run, and serialize these jobs in the issue's `concurrency` group.

## Manual publishing

A platform with `platforms.<p>.publishing: "manual"` is planned, generated, reviewed, and approved like any other; only the last step changes. Its publisher, run with `--profile` (or `--manual`), calls no API and needs no credentials: for each item it would have published it writes `<batch-dir>/manual/<item-id>.json` (`schema: social-manual-package/v1`: final `text`, the X `reply`, `link`, `link_placement`, `utm`, `media` with batch paths, absolute files, and Drive links, `thumbnail`, `ai_label`, `publish_at`, `review_issue`) and a Markdown rendering `<item-id>.md`, records the item as `manual`, and prints `manual: <item-id> package <path>`. The workflow delivers the package (for example to a chat channel) and persists the state like after any run; the item is not handed out again. LinkedIn is the first user, while its API access is pending. Every publisher hands out only due items: `publish_at` passed, or without it, `date` today or earlier in the batch time zone (the API-mode rule), so a scheduled cron run delivers each item at its time. Cron platforms also respect `--max`; `--item` (or `--only` on Facebook and YouTube) hands one out now, and `--item <id> --repeat` hands an item already out again as `manual/<id>.repeat-<n>.json`.

## Long-form YouTube

`platforms.youtube.long_form` adds 16:9 `video` slots (for example two per week) besides the Shorts. `youtube-content` writes them as tutorials for search: a title with the words viewers search for, a description with the chapters `video-shorts` prints (`chapter_lines`), a `yt-thumbnail`, real screen recordings, narration, and licensed music. `validate` checks 16:9, the thumbnail, the chapters, and (with `--profile`) the length bounds; `youtube-publish` uploads both formats the same way, scheduled at `publish_at`.

Items in `unknown` state (the final publish call got no response) need a person: the publisher prints `needs a manual check`; rerun with `--retry <id>` only after confirming the item is not live. Items whose `publish_at` passed before approval are skipped as `stale` and belong in a new batch.

## Competitor watch

The `social-competitor-watch` agent (skill [`competitor-watch`](skills/competitor-watch.md)) finds the competitors from the product's niche (web search, their public home pages, and the official APIs below) and keeps a scored registry in `competitors.json`, then writes a competitive brief from the Meta Ad Library API, Instagram business discovery, the YouTube Data API, X and Threads search, and a manual inbox, configured by `competitor_watch` in the profile Parameters (pinned `competitors` are optional; `allow` and `deny` lists steer discovery). Web search uses the Brave Search API with `BRAVE_SEARCH_API_KEY`, else the agent's own web search tool, else it is skipped. The brief lists the competitors added and dropped. Point the profile's `competitive_brief` at its `latest.md`: `social-content-plan` then uses the brief's counter-angles, gaps, formats, and timing, only through the profile's Allowed claims, and records `Counters: <angle id> (<competitor>: <item ids>)` in the notes of each item that answers a competitor move. The review issue shows those lines under each item ("Responde à concorrência" / "Answers a competitor move"). After the copy is written, `competitor-watch.mjs overlap` fails a batch that reuses a competitor's phrase, next to the copy guard. A stale brief (past its `valid_until`) or a missing one is reported and ignored.

## Social memory

Optional. With `social_memory` in the profile Parameters, the agents keep what worked in a Drive folder: one append-only file per week for competitors and for our own results, the learnings rebuilt from them by code, and the new ideas each plan tried. The competitor watch ranks each piece against its competitor's own median and records the week; `social-content-plan` reads only the learnings, prefers what is confirmed when `story.selection.order` is `performance`, and gives 30% of the slots to new ideas. A learning is confirmed with at least `confirm_items` posts (default 5) at `confirm_lift` times the median or more (default 1.1). Learnings change angle, structure, format, and timing only. A missing or unreadable memory is reported and the run goes on.

The watch needs no commit per run: `push` saves the latest brief (also kept per week) and the competitor registry in the same folder, and `pull` brings them and the learnings back to the paths the skills read. In a workflow, the watch agent reads public pages, so nothing its job leaves behind is trusted: run the commands with Drive credentials in separate jobs with a fresh checkout, `pull` before the agent's job and `record`, `rebuild`, and `push` after it, each as its own step, and hand over only `latest.json`, `latest-memory.json`, and `competitors.json` as data. `push` and `pull` check them against the profile, leave out any claim it does not allow, and render the Markdown themselves. The reference has a workflow example. Formats, ranking, and commands: [`social-memory.md`](../shared/references/social-memory.md).

## Own results

Optional, on top of the social memory. A weekly workflow runs `collect-results.mjs` ([`social-results`](skills/social-results.md)) before the next plan. It reads the published items from the review issues, takes their metrics 7 and 28 days after publication, and stores them as `own-results`; own learnings win over competitors' in the plan. Each item of the next manifest records the learnings it follows or that it tries a new idea, and the review issue says what was learned and what changed. Platform tokens are only read, X stays off until the profile accepts its price, and a platform without a scope is skipped and named. Metrics, scopes, and costs: [`platform-metrics.md`](../.rulesync/skills/social-results/references/platform-metrics.md).

```yaml
concurrency:
  group: social-memory
  cancel-in-progress: false
steps:
  - run: node "$SKILLS/social-results/scripts/collect-results.mjs" --profile docs/ai/social-content.md
```
