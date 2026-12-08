---
name: threads-publish
description: >-
  Deterministically publish the next approved item of a Threads batch with the
  Threads API: text posts, single images, and image carousels from a public
  S3-compatible bucket, as a media container that is polled and then published,
  with the AI label and idempotent state; or, in manual mode, a ready-to-paste
  package. Threads has no scheduling API, so a cron runs it. Use when a
  scheduled job or the user publishes approved Threads content.
---

# Threads publish

Each run publishes the next due item (one by default) and records it. The consumer's cron decides when.

## Inputs

- **Manifest**: an approved Threads batch with its media in place (`social-review` `fetch`).
- **Env**: `THREADS_ACCESS_TOKEN` (a long-lived token with `threads_basic` and `threads_content_publish`), `THREADS_USER_ID`, optional `THREADS_ACCESS_TOKEN_OUT` (file that receives the refreshed token), `THREADS_TOKEN_REFRESHED_AT` (ISO time of the token's last refresh, for example the secret's update time), `THREADS_GRAPH_URL` (default `https://graph.threads.com/v1.0`), and for images the bucket: `R2_ACCOUNT_ID` (or `R2_ENDPOINT`), `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL`, optional `R2_REGION`, `THREADS_MEDIA_PREFIX`.
- **Profile** (optional): `--profile docs/ai/social-content.md` reads `platforms.threads.publishing`.

Long-lived tokens last 60 days from their last refresh and can be refreshed once they are at least 24 hours old (`GET https://graph.threads.com/refresh_access_token?grant_type=th_refresh_token&access_token=…`). Every `--execute` run keeps the token alive: it skips the refresh when `THREADS_TOKEN_REFRESHED_AT` is less than 24 hours ago, else refreshes, uses the new token, and writes it alone on one line (mode 600, never printed) to `THREADS_ACCESS_TOKEN_OUT` for the workflow to store back in `THREADS_ACCESS_TOKEN` (and the time in `THREADS_TOKEN_REFRESHED_AT`). The old token keeps working until it expires, so a missing `THREADS_ACCESS_TOKEN_OUT`, or a refresh Threads refuses (a token under 24 hours old), is only a warning and the run continues. Run the cron at least weekly so the token never lapses.

## One-time setup

1. In the Meta app with the Threads use case, get a short-lived user token with `threads_basic` and `threads_content_publish` for the posting profile (the Threads authorization window described in Meta's Threads API get-started guide).
2. Exchange it for a long-lived token (60 days), keeping the values out of shell history (for example from environment variables): `curl -s "https://graph.threads.com/access_token?grant_type=th_exchange_token&client_secret=$THREADS_APP_SECRET&access_token=$SHORT_TOKEN"`. The answer has `access_token`, `token_type`, and `expires_in`; store `access_token` in `THREADS_ACCESS_TOKEN`.
3. Read the user id: `curl -s "https://graph.threads.com/v1.0/me?fields=id,username&access_token=$THREADS_ACCESS_TOKEN"`; store `id` in `THREADS_USER_ID`.

## Run

```bash
node <skill-dir>/scripts/publish-threads.mjs <batch-dir>/manifest.json             # dry run
node <skill-dir>/scripts/publish-threads.mjs <batch-dir>/manifest.json --execute
```

Flags: `--max N` (items per run, default 1), `--item <id>` (that item now, even if not yet due), `--repeat` (with `--item`: post it again), `--prefix <template>` (bucket key prefix, default `marketing/threads/{date}/{id}/`), `--poll-seconds`, `--timeout-seconds` (container wait, default 5 s and 300 s), `--now <ISO>`, `--profile <profile.md>`, `--manual`, `--package-dir <dir>`.

Per item: upload each JPEG to the bucket with a signed PUT; create the container (`POST /{user-id}/threads`: `media_type=TEXT` with `text`; `IMAGE` with `image_url` and `text`; a carousel's children with `is_carousel_item`, each polled, then `CAROUSEL` with `children` and `text`); poll `GET /{container-id}?fields=status,error_message` until `FINISHED`; save the container id with status `unknown`; `POST /{user-id}/threads_publish` with `creation_id`; read the permalink; write `state.<id>`. If the publish call gets no answer, the next run publishes the same container again: Threads answers with the existing post when it already went out, so a post never goes out twice. A container that ended in `ERROR` or `EXPIRED` is redone. Items with `ai_audio` or `synthetic_media` send `is_made_with_ai=true` on the top container (the carousel parent, never its children). Failures before the container is saved are `failed`; after 3 failed attempts cron runs skip the item (`--item <id>` forces it).

Limits (validated): text up to 500 characters (an emoji counts its UTF-8 bytes), JPEG images, carousels of 2 to 20 images. Profiles may publish 250 posts in 24 hours.

## Publish now and repeat

- `--item <id>` publishes that approved item now, whatever its `date` or `publish_at`. An item that is already out (`published`, or handed out as `manual`) is a no-op that prints `already published: <id>` and exits 0. A `skipped` or `failed` item is published.
- `--item <id> --repeat` posts an item that is already out again, as a new post. The item's own result stays; the repetition is appended to `state.<id>.history` (`{trigger: "repeat", status, post_id, url, published_at, error, extra}`) and printed as `repeat: <id> <url>`. Without `--item`, `--repeat` is an error. Each repetition is saved in the history as `pending` (with its checkpoint, such as the container id or media URNs) before the final publish call; a refusal marks it `failed` (with `error`), and no answer marks it `unknown`: it may be live, so the next `--repeat` publishes its saved container again (Threads answers with the existing post) before making a new one. After a workflow retry or a failed run, check the platform before running `--repeat` again. The platform may refuse a post identical to a recent one; the copy is never changed here.
- An unapproved batch (or an approval of another revision) is still refused. In manual mode `--item` hands the item out now and `--repeat` hands it out again as `manual/<id>.repeat-<n>.json` and `.md`, recorded in the history with `package` and printed as `repeat: <id> <package path>`.

## Manual mode

With `platforms.threads.publishing: "manual"` (through `--profile`) or `--manual`, the run calls no API and needs no credentials: it writes `<batch-dir>/manual/<item-id>.json` and `.md` (or `--package-dir`) with the final text, link and UTM, media paths and Drive links, and the AI label to switch on, records the item as `manual`, and prints `manual: <id> package <path>` for the workflow to deliver.

## Rules

- The images must be public direct URLs: Drive links do not work. Keep the bucket path public only for this prefix.
- Never publish an unapproved batch, never publish twice (state decides), never print tokens or keys.

## Output

```text
published: <item-id> (<media id>) <permalink>
repeat: <item-id> <url>
already published: <item-id>
manual: <item-id> package <path>
nothing due
```
