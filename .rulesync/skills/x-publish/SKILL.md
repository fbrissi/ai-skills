---
name: x-publish
description: >-
  Deterministically publish the next approved item of an X batch with the X API
  v2: media through the v2 media upload (simple for images, chunked for video),
  POST /2/tweets with the AI label, an optional self-reply that carries the
  link, a read-back duplicate check, and idempotent state; or, in manual mode,
  a ready-to-paste package. X has no scheduling API, so a cron runs it. Use
  when a scheduled job or the user publishes approved X content.
---

# X publish

Each run publishes the next due item (one by default) and records it. The consumer's cron decides when.

## Inputs

- **Manifest**: an approved X batch with its media in place (`social-review` `fetch`).
- **Env**: `X_CLIENT_ID`, `X_CLIENT_SECRET` (a confidential OAuth 2.0 client), `X_REFRESH_TOKEN`, and `X_REFRESH_TOKEN_OUT` (a file path). The app needs OAuth 2.0 user authentication with the scopes `tweet.read tweet.write users.read media.write offline.access`; OAuth 1.0a is not available to apps created since December 2026.
- **Profile** (optional): `--profile docs/ai/social-content.md` reads `platforms.x.publishing`.

Every run refreshes the access token once (it lasts about two hours and serves every item of the run). X returns a new refresh token on each refresh and the old one stops working, so the script writes the new one to `X_REFRESH_TOKEN_OUT` (mode 600) before posting anything, and the workflow must store it back in the `X_REFRESH_TOKEN` secret after every run, also a failed one. The value never appears in the output. Without `X_REFRESH_TOKEN_OUT` the run stops before the refresh.

## Initial refresh token

The usual source is the X developer console: its button that generates an OAuth 2.0 access token and refresh token for the app owner's own account gives the first `X_REFRESH_TOKEN` (the app must have the scopes above). After that, every run rotates it through `X_REFRESH_TOKEN_OUT`.

The PKCE helper is an optional fallback, for re-authorizing after the token chain broke (a run whose new token was not stored) or for posting as another account than the app owner. On a machine with a browser, register `http://127.0.0.1:8723/callback` as a callback URL of the X app, then:

```bash
X_CLIENT_ID=... X_CLIENT_SECRET=... node <skill-dir>/scripts/authorize-x.mjs [--port 8723] [--out <file>]
```

It prints the authorization URL (PKCE S256), waits for the callback, exchanges the code, and writes the refresh token to `--out` (default `X_REFRESH_TOKEN_OUT`, else `.x-refresh-token`), printing only the path. Store the file's content in `X_REFRESH_TOKEN` and delete the file. Sign in as the account that posts.

## Run

```bash
node <skill-dir>/scripts/publish-x.mjs <batch-dir>/manifest.json             # dry run
node <skill-dir>/scripts/publish-x.mjs <batch-dir>/manifest.json --execute
```

Flags: `--max N` (items per run, default 1), `--item <id>` (that item now, even if not yet due), `--repeat` (with `--item`: post it again), `--timeout-seconds` (video processing wait, default 600), `--now <ISO>`, `--profile <profile.md>`, `--manual`, `--package-dir <dir>`.

Due items, in manifest order: not yet published, and with `date` on or before today in the batch time zone (or `publish_at` passed when it is set).

| Type | Calls |
|---|---|
| `post` | `POST /2/tweets` with the text |
| `photo`, `carousel` | `POST /2/media/upload` (multipart, `media_category=tweet_image`) per image, then the post with `media.media_ids` (1 image; 2 to 4 for a carousel) |
| `video` | `POST /2/media/upload/initialize` (`tweet_video`), `append` in 4 MB segments, `finalize`, `GET /2/media/upload?command=STATUS` until `succeeded`, then the post |

The text is the item's composed text (caption, link, credits, hashtags) and must fit 280 characters as X counts them (each link 23, CJK and emoji 2). Items with `ai_audio` or `synthetic_media` send `made_with_ai: true`.

**Link in a self-reply**: X charges more for a post that contains a URL. When the profile sets `platforms.x.link_in_reply: true`, the plan marks every item `options.link_in_reply`: the post goes out without the link and the publisher replies to it right away with `options.reply_text` (optional) and the link. The item is `published` once the post is out; the reply is tracked in `state.<id>.extra.reply` (`pending`, `published`, `failed`, `unknown`) and an owed reply is sent by the next run before anything new, never reposting the post.

**Duplicate check**: before `POST /2/tweets` the item is saved as `unknown`. If the call gets no response (or a 5xx), the next run reads the account's last 20 posts (`GET /2/users/:id/tweets`) and marks the item published when one has the same text (links compared masked, since X returns `t.co` links) and was created after the attempt's first send; otherwise it posts again. A reply left `unknown` is resolved the same way, by a post that replies to the item's post and carries the link. A 4xx answer is a refusal and is recorded as `failed`; after 3 failed attempts cron runs skip the item (`--item <id>` forces it).

## Publish now and repeat

- `--item <id>` publishes that approved item now, whatever its `date` or `publish_at`. An item that is already out (`published`, or handed out as `manual`) is a no-op that prints `already published: <id>` and exits 0. A `skipped` or `failed` item is published.
- `--item <id> --repeat` posts an item that is already out again, as a new post. The item's own result stays; the repetition is appended to `state.<id>.history` (`{trigger: "repeat", status, post_id, url, published_at, error, extra}`) and printed as `repeat: <id> <url>`; with `link_in_reply` the repetition gets its own self-reply (`history[].extra.reply_id`; a failed one is `reply_error`, reported, and not retried). Without `--item`, `--repeat` is an error. Each repetition is saved in the history as `pending` (with its checkpoint, such as the container id or media URNs) before the final publish call; a refusal marks it `failed` (with `error`), and no answer marks it `unknown`: it may be live, so the next `--repeat` reads the account's recent posts back and records the post it finds instead of posting again. After a workflow retry or a failed run, check the platform before running `--repeat` again. X refuses copy identical to a recent post (403 duplicate content): such a repetition fails with `repeat refused: the platform rejects copy identical to an earlier post`, and the copy is never changed here; a batch already approved and published cannot be adjusted, so put the new copy in a new batch and publish it from there.
- An unapproved batch (or an approval of another revision) is still refused. In manual mode `--item` hands the item out now and `--repeat` hands it out again as `manual/<id>.repeat-<n>.json` and `.md`, recorded in the history with `package` and printed as `repeat: <id> <package path>`.

## Manual mode

With `platforms.x.publishing: "manual"` (read through `--profile`) or `--manual`, the run calls no API and needs no credentials: for each due item it writes `<batch-dir>/manual/<item-id>.json` and `.md` (or `--package-dir`) with the final text, the self-reply, the link with its UTM, the media paths and Drive links, and the AI label to switch on, records the item as `manual`, and prints `manual: <id> package <path>`. The workflow delivers the package to a person; the item is not handed out again.

## Rules

- Never publish an unapproved batch, never publish twice (state decides), never print tokens.
- Keep `platforms.x.enabled` false until the app has write access and the scopes above.

## Output

```text
published: <item-id> (<post id>) https://x.com/i/web/status/<id>
replied: <item-id> (<reply id>) with the link
repeat: <item-id> <url>
already published: <item-id>
manual: <item-id> package <path>
nothing due
```
