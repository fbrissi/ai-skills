---
name: facebook-publish
description: >-
  Deterministically schedule or publish an approved social batch on a Facebook
  Page through the official Graph API: text and link posts, photo and
  multi-photo posts (photos uploaded unpublished and attached), and Reels
  (video_state SCHEDULED), within the 10-minute to 30-day scheduling window,
  with idempotent state in the manifest. Use when an approved Facebook batch
  must be scheduled, or a workflow runs the Facebook publisher.
---

# Facebook publish

A script, not a judgment call: it validates, schedules, and records. Never change the copy or the media here.

## Inputs

- **Manifest**: an approved batch (`approval.status: approved`), with its media in place (`social-review` `fetch` restores them from Drive).
- **Env**: `FACEBOOK_PAGE_ID`, `FACEBOOK_PAGE_ACCESS_TOKEN` (a Page token; a user token is exchanged for the Page token through `/{page-id}?fields=access_token`), `FACEBOOK_GRAPH_VERSION` (default `v24.0`). The token needs `pages_manage_posts`, `pages_read_engagement`, and `pages_show_list`.

## Run

```bash
node <skill-dir>/scripts/publish-facebook.mjs <batch-dir>/manifest.json            # dry run: validate and list
node <skill-dir>/scripts/publish-facebook.mjs <batch-dir>/manifest.json --execute  # schedule
```

Flags: `--item <item-id>` (alias `--only`: that item now, see below), `--repeat` (with `--item`: post it again), `--retry <id,id>` (items left `unknown`, after a manual check), `--now <ISO>` (tests), `--profile <profile.md>`, `--manual`, `--package-dir <dir>`. What it does per item:

| Type | Graph calls |
|---|---|
| `post` | `POST /{page}/feed` with `message`, `link`, and `published=false`, `scheduled_publish_time`, `unpublished_content_type=SCHEDULED` (or `published=true` when `scheduled` is false) |
| `photo`, `carousel` | `POST /{page}/photos` per image (`published=false`, `temporary=true` when scheduled), then `/feed` with `attached_media[i]` |
| `reel` | `POST /{page}/video_reels` `upload_phase=start`, upload to `rupload.facebook.com`, then `upload_phase=finish` with `video_state=SCHEDULED` and `scheduled_publish_time` (or `PUBLISHED`) |

It checks the batch first (`validate --for-publish`): approval, the 10-minute to 30-day window, Reels 3–90 s and 9:16, at most 30 Reels a day. After each item it writes `state.<id>` (`scheduled`/`published`, the post or video id, URL) to the manifest, so a re-run skips done items and retries failed ones. The first API error stops the run, is recorded as `failed` (the next run retries it), and is printed with the Graph code and without the token. When the final call (`/feed` or the Reel `finish`) gets no response at all, the post may exist: the item becomes `unknown` and every later run skips it with `needs a manual check`. Look in Meta Business Suite > Planner; rerun with `--retry <id>` only if it is not there.

## Publish now and repeat

- `--item <id>` (alias `--only`) publishes that approved item now instead of scheduling it: `published=true` (a Reel `video_state=PUBLISHED`), and the 10-minute lead does not apply. When the item is already scheduled on the Page and its time has not come, the scheduled post is published now with `POST /{post-id}` `is_published=true` (Page Post update) instead of posting it again; the state becomes `published` with `extra.scheduled_for`. The Graph API has no documented call to publish a scheduled Reel early, so a scheduled Reel is refused: publish it from Meta Business Suite > Planner. An item already out (`published`, `manual`, or `scheduled` with a `publish_at` that has passed) is a no-op that prints `already published: <id>` and exits 0. An `unknown` item still needs `--retry <id>`.
- `--item <id> --repeat` posts an item that is already out again, as a new post. The item's own result stays; the repetition is appended to `state.<id>.history` (`{trigger: "repeat", status, post_id, url, published_at, error, extra}`) and printed as `repeat: <id> <url>`. Without `--item`, `--repeat` is an error. Each repetition is saved in the history as `pending` before the final call; a refusal marks it `failed` (with `error`), no answer marks it `unknown`: it may be live, so every later `--repeat` of the item prints `needs a manual check: <id> repeat ...` until a person checks the Page and reruns with `--item <id> --repeat --retry <id>`. After a workflow retry or a failed run, check the Page before running `--repeat` again. Facebook refuses copy identical to a recent post (error #506): such a repetition fails with `repeat refused: the platform rejects copy identical to an earlier post`, and the copy is never changed here; a batch already approved and published cannot be adjusted, so put the new copy in a new batch and publish it from there.
- An unapproved batch (or an approval of another revision) is still refused. In manual mode `--item` hands the item out now and `--repeat` hands it out again as `manual/<id>.repeat-<n>.json` and `.md`, recorded in the history with `package` and printed as `repeat: <id> <package path>`.

## Manual mode

With `platforms.facebook.publishing: "manual"` in the profile (read through `--profile docs/ai/social-content.md`) or `--manual`, the run calls no API and needs no credentials: for each pending item whose `publish_at` has passed (`--item <id>` hands one out now), so the person gets it at its planned time, it writes `<batch-dir>/manual/<item-id>.json` and `.md` (or `--package-dir <dir>`) with the final text, the link with its UTM and where it goes, the media paths and Drive links, and the AI label to switch on, records the item as `manual` (never handed out again), and prints `manual: <id> package <path>`. The workflow delivers the package to a person, who posts it by hand.

## Policy

- Meta labels AI content: when an item has `ai_audio` (TTS narration) or `synthetic_media` (realistic AI footage), the Reel's `finish` call sends `is_ai_generated=true`.
- Reels schedule up to 29 days ahead; feed posts up to 30 days (validated).
- Right after a Reel upload the script reads its `copyright_check_information` once (the check is often still running then, so no warning is no guarantee); matches (or a failed read) go to `state.<id>.extra.warnings`, never failing the publish. Check them in Meta Business Suite before the Reel goes out.

## Platform setup

- The Meta app must be in Live mode, with App Review approval for the permissions above. Use a system-user Page token (Business Manager > System users), not a user token: it does not expire with a person's session.

## After the run

Persist the updated manifest where the batch lives (the workflow updates the review issue body with `review-batch.mjs issue-body`). Scheduled posts can be edited or deleted in Meta Business Suite > Planner before they go out. Never retry with another token or endpoint after an error; report it.

## Output

```text
<scheduled|published|already ...>: <item-id> <at <publish_at>|now> (<id>)
repeat: <item-id> <url>
already published: <item-id>
needs a manual check: <item-id> repeat of <time> may already be live (...); ... --retry <item-id> ...
```
