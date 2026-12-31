# Social content batch manifest

One `manifest.json` describes one batch for one platform. Content agents write it, `social-review` stores it in the review issue, and the publishers read it and record their results in it. The schema is [`social-manifest.schema.json`](social-manifest.schema.json); `scripts/social-manifest.mjs validate` checks the schema plus the platform rules below.

## Batch directory

```text
<batches-dir>/<platform>/<batch_id>/
  manifest.json
  media/            images and videos named in items[].media, thumbnails, caption files
  copy-guard.json   result of the copy guard's gate (`status`, `failed_items` with reasons), for automation
  usage.jsonl       paid generation calls of this run (voice.mjs --usage); merged into `usage` on upload
  specs/            generation specs (cards JSON, video JSON) named in items[].spec
```

Every path in the manifest is relative to its directory and must stay inside it. `<batches-dir>` comes from the profile (`batches_dir`, default `social/batches`). The batch directory may be temporary: the review issue marker and Google Drive hold the durable copy, and `review-batch.mjs marker` plus `review-batch.mjs fetch` restore it.

## Top level

| Field | Meaning |
|---|---|
| `schema_version` | `1` |
| `platform` | `facebook`, `instagram`, `youtube`, `linkedin`, `x`, or `threads` |
| `batch_id` | `<publication_date>-<platform>`, kebab-case |
| `publication_date` | first planned date (`YYYY-MM-DD`) |
| `timezone`, `language` | IANA zone and `pt-BR`/`en`-style language of the copy |
| `items` | the content, in publication order |
| `failed_items` | optional: items the copy guard rejected after the last allowed correction, moved out of `items` by `copy-guard.mjs --gate`: `[{id, type, date, corrections, at, failures: [{where, rule, reason, excerpt}], attached_to, item}]` (`item` is the draft, `attached_to` the items whose `with_stories` named it). Listed in the review issue; never uploaded, approved, or published, and an id in both lists is refused |
| `approval` | `{status: pending|approved|rejected, by, at, revision}`; only the approval step sets `approved` |
| `review` | `{issue_number, issue_url, revision, drive_root_id, drive_run_folder, history[]}`; `drive_run_folder` is `{id, name, url}` of the batch's Drive run folder (`<root>/<Platform>/<YYYY-MM-DD HH-mm>`, the `created_at` time in `timezone`), written by the first `social-review` upload and reused by every later one (a same-minute folder of another batch gets a ` (2)` suffix) |
| `usage` | ledger of paid generation calls (`{id, at, service, unit, quantity, revision, voice, spec, scene, item, detail}`), merged by `social-review` from `<batch-dir>/usage.jsonl` and tagged with the revision that spent it; feeds the generation-cost comment and the run README. Never AI harness tokens, subscriptions, or infrastructure |
| `cost_prices` | snapshot of the profile's `costs.prices`, recorded by `social-review` when it runs with `--profile`, so README and costs rendered without the profile keep the prices |
| `learnings` | optional: the learnings the plan read (`{id, status, lift, sample, last_confirmed}`), so the review issue says what was learned without reading the memory |
| `state` | `{<item id>: {status: scheduled|published|failed|unknown|skipped|manual, remote_id, url, publish_at, at, attempts, error, media_urls, extra, history}}`, written only by publishers. `failed`: the platform refused it (safe to retry). `unknown`: the final publish call got no response, so it may be live; never retried blindly (Instagram and Threads resolve it from the saved container, LinkedIn and X by reading recent posts back). `manual`: handed to a person as a ready-to-paste package (`extra.package`), never handed out again by a cron run. `history`: repetitions appended by `--item <id> --repeat`, `[{trigger: "repeat", status, post_id, url, published_at, error, package, extra}]`; `status` is `pending` (saved before the final publish call, with its checkpoint in `extra`), `unknown` (no answer: may be live, resolved by the next `--repeat` or, on Facebook and YouTube, after `--retry <id>`), `published`, `failed` (refused, nothing went out), or `manual` (handed out again, with `package`); the item's own result never changes |

## Item

| Field | Meaning |
|---|---|
| `id` | kebab-case, unique in the batch, usually `<date>-<slug>` |
| `type` | `post`, `photo`, `carousel`, `reel` (Facebook); `photo`, `carousel`, `reel`, `story` (Instagram); `short`, `video` (YouTube: Short and long-form); `post`, `photo`, `carousel`, `video` (LinkedIn, X); `post`, `photo`, `carousel` (Threads) |
| `date` | planned date; names the item's Drive subfolder inside the run folder and the bucket folder |
| `publish_at` | ISO 8601 with offset, or `null` for "the next publisher run" (Instagram) |
| `scheduled` | `true`: the platform schedules it at `publish_at`; `false`: published when the publisher runs |
| `visibility` | `public`, `private`, `unlisted` (YouTube only; Facebook and Instagram are public) |
| `title` | YouTube title (100 characters, no `<` or `>`); optional elsewhere (Facebook Reel title) |
| `caption` | the post text on every platform but YouTube |
| `description` | YouTube description |
| `hashtags` | `#Tag` list appended to the text when the text does not already have them |
| `tags` | YouTube tags (500 characters in total) |
| `link` | URL with UTM; Facebook `post` sends it as the link preview, other types append it to the text (not on Instagram, where links do not work) |
| `media` | `[{path, kind: image|video, width, height, duration, alt}]`; `social-manifest.mjs probe` fills sizes and durations |
| `thumbnail` | YouTube custom thumbnail (JPEG or PNG) |
| `credits` | credit lines appended to the text (voice and music licenses) |
| `ai_audio` | `true` when the narration is AI-generated (TTS); Meta posts get `is_ai_generated`, LinkedIn a text disclosure |
| `ai_audio_engine` | TTS engine of the narration, `piper` (default) or `azure`; picks the disclosure text ("Piper TTS" or "Azure AI Speech") |
| `voice` | narration voice id: assigned at planning when `video.tts` alternates voices, then the voice used (from the render output); the next batch of the platform starts from a different one |
| `music` | the track used, with `title`, `author`, `source`, `license`, `license_url`, `evidence` (Drive file id of the license evidence), `sha256`; shown in the review issue |
| `synthetic_media` | `true` when realistic AI-generated footage is used; YouTube gets `containsSyntheticMedia` |
| `sources` | where each claim came from (profile sources only) |
| `spec` | generation spec of the item, for adjust mode |
| `pain`, `strength`, `structure` | ids of the profile's `pains`, Strengths to feature, and `story.structures`, set by the plan; `validate --profile` checks them, and the beats of the item's spec against the structure |
| `selection` | set by the plan when it follows the learnings of the social memory: `learned` (a confirmed learning), `priority` (the profile's order), or `explore` (a new idea, recorded as an experiment) |
| `learnings` | set by the plan: ids of the learnings (`<source>:<type>:<key>`) behind the item's `pain` and `structure`. One whose pain or structure the item no longer has does not count |
| `with_stories` | Instagram: story item ids published in the same run as this item |
| `options` | `playlist_id`, `category_id`, `made_for_kids`, `default_language`, `captions` (file), `captions_language`, `share_to_feed`, `first_comment`, `paid_product_placement` (YouTube, default false), `ai_disclosure` (LinkedIn), `link_in_reply` and `reply_text` (X: the link goes in a self-reply) |
| `notes` | note for the reviewer |
| `drive` | `{folder_id, folder_url, files: {<path>: {id, url, md5}}}`, written by `social-review`; publishers restore media by these file ids (`review-batch.mjs fetch`), never by folder path |

The text a publisher sends is `composeText(item, platform)`: the caption (or description), then the link when it applies and is not in the text, then the credits, then the hashtags not already in the text. The review issue shows exactly this text. `linkPlacement(item, platform)` says where the link goes (`text`, `in_text`, `preview`, `reply`, `none`), and `replyText` gives the X self-reply.

## Platform rules

| Platform | Rules |
|---|---|
| Facebook | `post` has no media; `photo` has one image; `carousel` 2 to 10 images; `reel` one MP4, 9:16, 3 to 90 s, at most 30 per day. Scheduled items need `publish_at` at least 10 minutes and at most 30 days ahead (Reels: 29 days) when published. AI audio or footage sends `is_ai_generated` on Reels. |
| Instagram | No scheduling: `scheduled: false`, `publish_at: null` (or a time it must not go out before). JPEG images only, aspect 4:5 to 1.91:1 (stories excepted); `carousel` 2 to 20 items; `reel` one MP4, 9:16, 3 s to 15 min; `story` one image or video (60 s); caption 2,200 characters, 5 hashtags, 20 mentions. AI audio or footage sends `is_ai_generated`; images send `alt_text` from `media.alt`. Media must be at a public URL: the publisher uploads it to the bucket. The account's 24-hour publishing limit applies. |
| YouTube | One video per item; `short` is vertical or square and at most 180 s. `video` (long-form) is 16:9, has a custom `thumbnail`, and chapters in the description (first `0:00`, at least three, each at least 10 s); with `--profile`, its duration stays within `platforms.youtube.long_form.min_seconds` and `max_seconds`. Scheduled items upload as private with `publishAt` and must have `visibility: public` and at least 15 minutes of lead. 100 uploads per day by default. A Short with `music` is at most 60 s. Every upload declares paid product placement. |
| LinkedIn | No scheduling: `scheduled: false`, `publish_at: null`, `visibility: public`. Text up to 3,000 characters; `post` (a `link` becomes a link card), `photo` (one image), `carousel` (2 to 20 images), `video` (one MP4, 3 s to 30 min). Media goes through LinkedIn's Images and Videos APIs. AI audio or footage adds a plain-text disclosure. |
| X | No scheduling: `scheduled: false`, `visibility: public`. Text up to 280 characters as X counts them (each link 23, CJK and emoji 2), the self-reply too; `post`, `photo` (one image), `carousel` (2 to 4 images), `video` (one MP4, at most 20 min). `options.link_in_reply` needs a `link`. AI audio or footage sends `made_with_ai`. |
| Threads | No scheduling: `scheduled: false`, `visibility: public`. Text up to 500 characters (an emoji counts its UTF-8 bytes); `post`, `photo` (one JPEG), `carousel` (2 to 20 JPEGs); no video. Images go to the public bucket. AI audio or footage sends `is_made_with_ai`. |

## Lifecycle

1. Agent (generate): `plan-slots.mjs --init` writes the skeleton; the agent fills items and media, runs the copy guard as a gate (`copy-guard.mjs --gate`: corrections in the same run, what still fails goes to `failed_items`), `probe`, and `validate`.
2. `social-review`: uploads media to a new Drive run folder with a README, opens the issue with the marker. Adjust: `bump`, regenerate the changed items, upload again into the recorded run folder, update the issue body, comment.
3. Approval (a deterministic workflow, on a `/aprove` comment): `review-batch.mjs approve --issue <n> --comment-id <id> --out manifest.json` checks the comment (writer, not a bot, newer than the last revision) and that the issue body is at the same revision, then stamps `approval` with that revision. Publishers refuse an approval whose revision differs from `review.revision`.
4. Publishers: `validate --for-publish`, then publish and record `state`. Re-runs skip done items, retry `failed` ones, and skip `unknown` ones until a person checks the platform and passes `--retry <id>` (Facebook, YouTube). In manual mode (`platforms.<p>.publishing: "manual"`, read with `--profile`, or `--manual`) a publisher only checks the approval, takes the due items (`publish_at` passed, or `date` today or earlier in the batch time zone), writes `<batch-dir>/manual/<item-id>.json` and `.md` per item (`schema: social-manual-package/v1`: `text`, `reply`, `link`, `link_placement`, `utm`, `media[{path, file, drive_url, kind, alt}]`, `thumbnail`, `ai_label`, `publish_at`, `review_issue`), and records `manual`.
5. Exceptions, on any publisher: `--item <id>` (Facebook and YouTube also accept `--only <id>`) publishes that approved item now, whatever its `date` or `publish_at`; Facebook and YouTube publish it immediately instead of scheduling, and when it is already natively scheduled they publish that post now (Facebook `is_published=true` on the post, YouTube `privacyStatus: public` without `publishAt`) instead of creating another; Facebook refuses a scheduled Reel. An item already out (`published`, `manual`, or `scheduled` whose `publish_at` passed) is a no-op that prints `already published: <id>`. `--item <id> --repeat` publishes it again as a new post, appends `{trigger: "repeat", status, post_id, url, published_at}` to `state.<id>.history` (saved as `pending` before the final call, so a lost answer is resolved instead of posted twice), and prints `repeat: <id> <url>`; X, LinkedIn, and Facebook refuse identical copy, which fails with `<id>: repeat refused: ...` (an approved, published batch cannot be adjusted: put the new copy in a new batch and publish it from there); manual mode hands it out again as `manual/<id>.repeat-<n>.json` and prints the package path instead of a URL. `--repeat` without `--item` is an error, and an unapproved batch is refused either way.

## Issue marker

The review issue body ends with `<!-- social-content-manifest:v1:<base64(gzip(manifest JSON))> -->` and starts with `<!-- social-content:batch platform=<p> batch=<id> revision=<n> -->`. Revision comments start with `<!-- social-content:revision <n> -->`. The last marker in a text wins. `review-batch.mjs marker <body>` decodes it.
