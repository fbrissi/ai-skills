# x-publish

Deterministic X publisher (API v2): each run publishes the next due item of an approved batch, with media through the v2 media upload, an optional self-reply that carries the link, a read-back duplicate check, and idempotent state. In manual mode it writes a ready-to-paste package instead.

**Requires:** Node.js 22+, `X_CLIENT_ID`, `X_CLIENT_SECRET` (confidential OAuth 2.0 client), `X_REFRESH_TOKEN` (generated for the app owner's account in the X developer console, or with the optional `scripts/authorize-x.mjs`; scopes `tweet.read tweet.write users.read media.write offline.access`), and `X_REFRESH_TOKEN_OUT` (file that receives the rotated refresh token; the workflow stores it back in `X_REFRESH_TOKEN` after every run).

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Manifest | approved X batch | asks |
| Execute | `--execute` | dry run |
| Items per run | `--max` | 1 |
| Manual | `--manual`, or `--profile` with `platforms.x.publishing: "manual"` | API |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/x-publish publish the next approved item` |
| Codex CLI | `$x-publish dry run` |
| OpenCode | "use the x-publish skill for today's post" |

## What it does

1. Refreshes the OAuth 2.0 access token once per run and writes the rotated refresh token to `X_REFRESH_TOKEN_OUT` (never printed).
2. Picks the next approved, unpublished item whose date has come; uploads images (`POST /2/media/upload`) or a video (initialize, append, finalize, status) and posts with `POST /2/tweets`, sending `made_with_ai` for AI narration or footage.
3. With `options.link_in_reply` (from `platforms.x.link_in_reply`), posts without the link and replies to itself with it; an owed reply is retried by the next run.
4. Saves the item as `unknown` before the post; a lost response is resolved next run by reading the account's latest posts, so nothing is posted twice.

The first refresh token usually comes from the X developer console (the button that generates tokens for the app owner's account). `scripts/authorize-x.mjs` is an optional fallback for re-authorization or another account: it runs the PKCE authorization on `http://127.0.0.1:<port>/callback` and saves the refresh token to a file, printing only its path.

## Side effects

X posts and replies; manifest state; the refresh token file. Manual mode: package files and manifest state only.

Part of the [social content flow](../social-content.md).
