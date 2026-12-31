# competitor-watch

Finds the product's competitors from its niche, keeps a scored registry of them, studies how they work on social networks from compliant sources only, and writes a competitive brief (Markdown and JSON) that `social-content-plan` reads: what each competitor posted, formats, hooks, offers, cadence, engagement signals, recurring themes, gaps, and counter-angles tied to the profile's allowed claims.

**Requires:** Node.js 22+ and a `competitor_watch` object in the [social profile](../social-content.md#profile) (`docs/ai/social-content.md`); start from [`references/profile-template.md`](../../.rulesync/skills/competitor-watch/references/profile-template.md). Credentials are optional per source: `BRAVE_SEARCH_API_KEY` (web search for discovery), `META_AD_LIBRARY_TOKEN`, `INSTAGRAM_USER_ID` with `INSTAGRAM_DISCOVERY_TOKEN` (or `FACEBOOK_PAGE_ACCESS_TOKEN`), `YOUTUBE_API_KEY` (or `GOOGLE_API_KEY`), `X_BEARER_TOKEN`, `THREADS_ACCESS_TOKEN`, optional `FACEBOOK_GRAPH_VERSION`.

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Profile | path | `docs/ai/social-content.md` |
| Networks, content types, keywords and hashtags, look-back window, max items, output dir, language, inbox | `competitor_watch` in the profile Parameters | see the profile template |
| Discovery (queries, description, audience terms, threshold, min sources, decay, weights), `allow`, `deny`, optional pinned `competitors` | `competitor_watch.discovery`, `allow`, `deny`, `competitors` | discovery on, no pins |
| Memory and ranking (Drive folder, thresholds) | `social_memory` in the profile Parameters | off |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/competitor-watch` |
| Codex CLI | `$competitor-watch for the last 14 days` |
| OpenCode | "use the competitor-watch skill to refresh the competitive brief" |

## What it does

1. `scripts/discover.mjs` builds search queries from the profile (keywords, description, Allowed claims, region, language) and finds candidates through web search (the Brave Search API with `BRAVE_SEARCH_API_KEY`, or the agent's own web search results passed with `--web`; app stores through `site:` queries), the candidates' public home pages (social handles from their links; robots.txt respected), the Meta Ad Library, YouTube search, Instagram hashtag search, and X and Threads search. It merges results that share a domain, handle, or Page id, scores each one on niche fit, audience overlap, recency, and activity, and updates `<output_dir>/competitors.json` (evidence links, confidence, first and last seen, handles): candidates join above the threshold from at least two sources, weak or unseen ones drop out and later decay out of the file, `deny` always wins.
2. `scripts/competitor-watch.mjs collect` runs on the pinned plus the active discovered competitors and queries the Meta Ad Library API (`ads_archive`), Instagram business discovery, the YouTube Data API v3, X recent search, Threads keyword search, and the manual inbox (a folder or list of forwarded links and screenshots). A source without credentials is skipped and reported; a failing request is reported and the rest go on. Only links, metadata, public counts, and short excerpts are stored, never media or full copy. Source limits are in [`references/sources.md`](../../.rulesync/skills/competitor-watch/references/sources.md).
3. The agent writes `analysis.json`: hooks, offers, and themes per item in its own words, recurring themes, gaps, and counter-angles, each tied to one Allowed claim and to the items it answers.
4. `build` computes formats, cadence, engagement averages, and ads per competitor, and rejects counter-angles whose claim is not allowed, that answer nothing collected, or that reuse five or more words of a competitor's text. It writes `<output_dir>/<date>/brief.{md,json}` and `<output_dir>/latest.{md,json}`, with the competitors discovery added and dropped.
5. `overlap --brief latest.json --manifest <batch>` fails when a batch's copy reuses a competitor phrase; it runs next to `copy-guard`.

With `social_memory` in the profile it also ranks the pieces: `rank` compares each one with the median of the same competitor, network, and format, corrected by age, and marks small samples. The analysis then classifies the pieces by the profile's `pains` and `story.structures` and describes the best ones, and the brief gives the week's patterns with evidence and how to adapt them, plus pains worth adding to the profile when an Allowed claim answers them. `social-memory.mjs record` and `rebuild` keep the week and rebuild the learnings the planner reads, and `push` and `pull` keep the latest brief and the registry there, so a run needs no commit ([`social-memory.md`](../../shared/references/social-memory.md)).

## Side effects

Writes the run folder, the `latest` brief, and `competitors.json` under `output_dir`. Reads public pages (home pages allowed by robots.txt, web search results) and official APIs; never posts, logs in, or scrapes social networks. With `social_memory`, writes the memory files, the brief, and the registry in that Drive folder.

Part of the [social content flow](../social-content.md#competitor-watch).
