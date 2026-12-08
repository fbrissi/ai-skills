# threads-publish

Deterministic Threads publisher: each run publishes the next due item of an approved batch (text, one image, or an image carousel) as a media container that is polled and published, with idempotent state. In manual mode it writes a ready-to-paste package instead.

**Requires:** Node.js 22+, `THREADS_ACCESS_TOKEN` (long-lived; `threads_basic`, `threads_content_publish`), `THREADS_USER_ID`, and for images a public S3-compatible bucket (`R2_ACCOUNT_ID` or `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL`). Optional `THREADS_GRAPH_URL`, `THREADS_MEDIA_PREFIX`.

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Manifest | approved Threads batch | asks |
| Execute | `--execute` | dry run |
| Items per run | `--max` | 1 |
| Token refresh | `--refresh-token-out <file>` | off |
| Manual | `--manual`, or `--profile` with `platforms.threads.publishing: "manual"` | API |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/threads-publish publish the next approved item` |
| Codex CLI | `$threads-publish dry run` |
| OpenCode | "use the threads-publish skill for today's post" |

## What it does

1. Picks the next approved, unpublished item whose date has come and uploads its JPEGs to the bucket.
2. Creates the container (`TEXT`, `IMAGE`, or `CAROUSEL` with its children), polls it until `FINISHED`, and publishes it with `threads_publish`, sending `is_made_with_ai` for AI narration or footage.
3. Saves the container id as `unknown` before publishing; a lost response is resolved next run by publishing the same container, which Threads answers with the existing post.

## Side effects

Threads posts; bucket objects; manifest state; the refreshed token file when asked. Manual mode: package files and manifest state only.

Part of the [social content flow](../social-content.md).
