---
name: youtube-publish
description: >-
  Deterministically upload an approved batch of Shorts or videos with the
  YouTube Data API v3: resumable videos.insert scheduled as private with
  publishAt or published with the item's visibility, the synthetic media
  disclosure, and optional custom thumbnail, playlist, and captions, within a
  daily upload limit and with idempotent state. Use when an approved YouTube
  batch must be uploaded or scheduled, or a workflow runs the YouTube publisher.
---

# YouTube publish

Upload, schedule, record. The copy and media are final when this runs.

## Inputs

- **Manifest**: an approved YouTube batch with its media in place (`social-review` `fetch`).
- **Env**: `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN` (OAuth refresh token of the channel owner; ask only for `https://www.googleapis.com/auth/youtube.upload` unless the batches use playlists (`https://www.googleapis.com/auth/youtube`) or captions (`https://www.googleapis.com/auth/youtube.force-ssl`)), optional `YOUTUBE_DAILY_UPLOAD_LIMIT` (default 100).

## Run

```bash
node <skill-dir>/scripts/publish-youtube.mjs <batch-dir>/manifest.json             # dry run
node <skill-dir>/scripts/publish-youtube.mjs <batch-dir>/manifest.json --execute
```

Flags: `--item <item-id>` (alias `--only`: that item now, see below), `--repeat` (with `--item`: upload it again), `--retry <id,id>` (items left `unknown`, after a manual check), `--daily-limit N`, `--now <ISO>`, `--profile <profile.md>`, `--manual`, `--package-dir <dir>`.

Both formats go through the same upload: `short` (vertical, at most 180 s, Shorts URL) and `video` (long-form 16:9, watch URL). A long-form item is validated for its 16:9 frame, a custom thumbnail, and chapters in the description (first at `0:00`, at least three, each at least 10 s); with `--profile`, `validate` also checks `platforms.youtube.long_form.min_seconds` and `max_seconds`.

Per item: `videos.insert` (resumable, `part=snippet,status`) with the title, the composed description (description, link, credits, hashtags), tags, `categoryId` (default 22), default language, `selfDeclaredMadeForKids`, and `containsSyntheticMedia` from `synthetic_media`. Scheduled items upload with `privacyStatus=private` and `publishAt` (they go public then); others use the item's visibility. The state (`scheduled`/`published`, video id, Shorts or watch URL) is saved right after the insert, so a re-run never uploads twice. When the upload itself gets no response, the video may exist: the item becomes `unknown` and is skipped (`needs a manual check`) until you check YouTube Studio and rerun with `--retry <id>`. Then, when the item has them: `thumbnails.set` (needs a verified channel), `playlistItems.insert`, `captions.insert`. Their failures are warnings in `state.<id>.extra.warnings`, not a failed upload.

Limits: Shorts are vertical or square and at most 180 s (validated). The run stops (exit 0) when the uploads of the last 24 hours recorded in this manifest reach the daily limit (uploads from other batches or tools on the same project are not counted, so set `--daily-limit` to what is left for this batch), or when the API reports a quota error; the rest waits for the next run.

## Publish now and repeat

- `--item <id>` (alias `--only`) uploads that approved item now with its `visibility` instead of private until `publish_at`, and the 15-minute lead does not apply. When the video is already uploaded and scheduled and its time has not come, it is made public now instead of uploaded again: `videos.list part=status`, then `videos.update part=status` with `privacyStatus: public` and the other mutable status fields sent back unchanged (an update replaces the whole part, so the omitted `publishAt` is cleared while `embeddable`, `license`, and `publicStatsViewable` would reset if left out); the answer must show `public` with no `publishAt`. The state becomes `published` with `extra.scheduled_for`. An item already out (`published`, `manual`, or `scheduled` with a `publish_at` that has passed) is a no-op that prints `already published: <id>` and exits 0. An `unknown` item still needs `--retry <id>`.
- `--item <id> --repeat` uploads an item that is already out again, as a new video (with its thumbnail, playlist, and captions). The item's own result stays; the repetition is appended to `state.<id>.history` (`{trigger: "repeat", status, post_id, url, published_at, error, extra}`, warnings in `extra`) and printed as `repeat: <id> <url>`; it counts toward the daily upload limit. Without `--item`, `--repeat` is an error. Each repetition is saved in the history as `pending` before the final call; a refusal marks it `failed` (with `error`), no answer marks it `unknown`: it may be live, so every later `--repeat` of the item prints `needs a manual check: <id> repeat ...` until a person checks YouTube Studio and reruns with `--item <id> --repeat --retry <id>`. After a workflow retry or a failed run, check YouTube Studio before running `--repeat` again.
- An unapproved batch (or an approval of another revision) is still refused. In manual mode `--item` hands the item out now and `--repeat` hands it out again as `manual/<id>.repeat-<n>.json` and `.md`, recorded in the history with `package` and printed as `repeat: <id> <package path>`.

## Manual mode

With `platforms.youtube.publishing: "manual"` in the profile (read through `--profile docs/ai/social-content.md`) or `--manual`, the run calls no API and needs no credentials: for each pending item whose `publish_at` has passed (`--item <id>` hands one out now), with its title and thumbnail, it writes `<batch-dir>/manual/<item-id>.json` and `.md` (or `--package-dir <dir>`) with the final text, the link with its UTM and where it goes, the media paths and Drive links, and the AI label to switch on, records the item as `manual` (never handed out again), and prints `manual: <id> package <path>`. The workflow delivers the package to a person, who posts it by hand.

## Policy

- Every upload declares `paidProductPlacementDetails.hasPaidProductPlacement` (from `options.paid_product_placement`, default false): since the 2026-11-16 Data API revision an omitted field means "not declared".
- `containsSyntheticMedia` follows `synthetic_media` (realistic AI visuals). A synthetic narration voice that does not imitate a real person does not need it.
- A Short with music must stay at most 60 s (validated): a longer Short with a Content ID claim is blocked worldwide.
- `thumbnails.set` works only after processing finishes (2026-11-03 revision). A thumbnail that fails right after the upload is kept as `state.<id>.extra.pending_thumbnail` and retried on later runs (at most 5 attempts in all, then a warning to set it in YouTube Studio); the video is never uploaded again.

## Platform setup

- A Google OAuth consent screen in "Testing" mode issues refresh tokens that expire after 7 days; publish the app to production. YouTube scopes are sensitive, so production needs Google's verification. An expired or revoked refresh token fails with `invalid_grant`: authorize again and update `YOUTUBE_REFRESH_TOKEN`.

## Rules

- Never publish an unapproved batch, never print tokens, never delete videos.
- Synthetic media: set `synthetic_media` on the item whenever realistic AI-generated footage is in the video; the publisher declares it.

## Output

```text
<scheduled|published>: <item-id> <private until ...|visibility> <URL> [warnings: ...]
repeat: <item-id> <URL>
already published: <item-id>
warnings: <item-id> repeat <video id>: <warnings>
needs a manual check: <item-id> repeat of <time> may already be live (...); ... --retry <item-id> ...
```
