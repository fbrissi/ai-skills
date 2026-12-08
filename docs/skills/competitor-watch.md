# competitor-watch

Studies how competitors work on social networks from compliant sources only and writes a competitive brief (Markdown and JSON) that `social-content-plan` reads: what each competitor posted, formats, hooks, offers, cadence, engagement signals, recurring themes, gaps, and counter-angles tied to the profile's allowed claims.

**Requires:** Node.js 22+ and a `competitor_watch` object in the [social profile](../social-content.md#profile) (`docs/ai/social-content.md`); start from [`references/profile-template.md`](../../.rulesync/skills/competitor-watch/references/profile-template.md). Credentials are optional per source: `META_AD_LIBRARY_TOKEN`, `INSTAGRAM_USER_ID` with `INSTAGRAM_DISCOVERY_TOKEN` (or `FACEBOOK_PAGE_ACCESS_TOKEN`), `YOUTUBE_API_KEY` (or `GOOGLE_API_KEY`), `X_BEARER_TOKEN`, `THREADS_ACCESS_TOKEN`, optional `FACEBOOK_GRAPH_VERSION`.

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Profile | path | `docs/ai/social-content.md` |
| Competitors, networks, content types, keywords and hashtags, look-back window, max items, output dir, language, inbox | `competitor_watch` in the profile Parameters | see the profile template |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/competitor-watch` |
| Codex CLI | `$competitor-watch for the last 14 days` |
| OpenCode | "use the competitor-watch skill to refresh the competitive brief" |

## What it does

1. `scripts/competitor-watch.mjs collect` queries the Meta Ad Library API (`ads_archive`), Instagram business discovery, the YouTube Data API v3, X recent search, Threads keyword search, and the manual inbox (a folder or list of forwarded links and screenshots). A source without credentials is skipped and reported; a failing request is reported and the rest go on. Only links, metadata, public counts, and short excerpts are stored, never media or full copy. Source limits are in [`references/sources.md`](../../.rulesync/skills/competitor-watch/references/sources.md).
2. The agent writes `analysis.json`: hooks, offers, and themes per item in its own words, recurring themes, gaps, and counter-angles, each tied to one Allowed claim and to the items it answers.
3. `build` computes formats, cadence, engagement averages, and ads per competitor, and rejects counter-angles whose claim is not allowed, that answer nothing collected, or that reuse five or more words of a competitor's text. It writes `<output_dir>/<date>/brief.{md,json}` and `<output_dir>/latest.{md,json}`.
4. `overlap --brief latest.json --manifest <batch>` fails when a batch's copy reuses a competitor phrase; it runs next to `copy-guard`.

## Side effects

Writes the run folder and the `latest` brief under `output_dir`. Reads public data through official APIs; never posts, logs in, or scrapes.

Part of the [social content flow](../social-content.md#competitor-watch).
