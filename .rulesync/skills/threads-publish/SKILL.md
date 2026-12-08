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
- **Env**: `THREADS_ACCESS_TOKEN` (a long-lived token with `threads_basic` and `threads_content_publish`), `THREADS_USER_ID`, optional `THREADS_GRAPH_URL` (default `https://graph.threads.com/v1.0`), and for images the bucket: `R2_ACCOUNT_ID` (or `R2_ENDPOINT`), `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL`, optional `R2_REGION`, `THREADS_MEDIA_PREFIX`.
- **Profile** (optional): `--profile docs/ai/social-content.md` reads `platforms.threads.publishing`.

Long-lived tokens last 60 days and can be refreshed once they are 24 hours old. `--refresh-token-out <file>` refreshes the token at the start of the run, uses the new one, and writes it to the file (mode 600, never printed) for the workflow to store back in `THREADS_ACCESS_TOKEN`; run it at least weekly so the token never lapses.

## Run

```bash
node <skill-dir>/scripts/publish-threads.mjs <batch-dir>/manifest.json             # dry run
node <skill-dir>/scripts/publish-threads.mjs <batch-dir>/manifest.json --execute
```

Flags: `--max N` (items per run, default 1), `--item <id>`, `--prefix <template>` (bucket key prefix, default `marketing/threads/{date}/{id}/`), `--poll-seconds`, `--timeout-seconds` (container wait, default 5 s and 300 s), `--now <ISO>`, `--profile <profile.md>`, `--manual`, `--package-dir <dir>`, `--refresh-token-out <file>`.

Per item: upload each JPEG to the bucket with a signed PUT; create the container (`POST /{user-id}/threads`: `media_type=TEXT` with `text`; `IMAGE` with `image_url` and `text`; a carousel's children with `is_carousel_item`, each polled, then `CAROUSEL` with `children` and `text`); poll `GET /{container-id}?fields=status,error_message` until `FINISHED`; save the container id with status `unknown`; `POST /{user-id}/threads_publish` with `creation_id`; read the permalink; write `state.<id>`. If the publish call gets no answer, the next run publishes the same container again: Threads answers with the existing post when it already went out, so a post never goes out twice. A container that ended in `ERROR` or `EXPIRED` is redone. Items with `ai_audio` or `synthetic_media` send `is_made_with_ai=true` on the top container (the carousel parent, never its children). Failures before the container is saved are `failed`; after 3 failed attempts cron runs skip the item (`--item <id>` forces it).

Limits (validated): text up to 500 characters (an emoji counts its UTF-8 bytes), JPEG images, carousels of 2 to 20 images. Profiles may publish 250 posts in 24 hours.

## Manual mode

With `platforms.threads.publishing: "manual"` (through `--profile`) or `--manual`, the run calls no API and needs no credentials: it writes `<batch-dir>/manual/<item-id>.json` and `.md` (or `--package-dir`) with the final text, link and UTM, media paths and Drive links, and the AI label to switch on, records the item as `manual`, and prints `manual: <id> package <path>` for the workflow to deliver.

## Rules

- The images must be public direct URLs: Drive links do not work. Keep the bucket path public only for this prefix.
- Never publish an unapproved batch, never publish twice (state decides), never print tokens or keys.

## Output

```text
published: <item-id> (<media id>) <permalink>
manual: <item-id> package <path>
nothing due
```
