---
name: competitor-watch
description: >-
  Find the competitors of a product from its niche and study how they work on
  social networks, from public pages and official APIs only (web search, Meta
  Ad Library, Instagram, YouTube, X, Threads, a manual inbox); keeps a scored
  competitor registry and writes a competitive brief in Markdown and JSON with
  formats, hooks, offers, cadence, gaps, and counter-angles tied to the
  profile's allowed claims. Use when asked to find or watch competitors, run
  the competitor watch, or prepare the weekly competitive brief.
---

# Competitor watch

Find who competes in the product's niche, then turn what they published into a brief the social planner can act on. The brief informs angles, formats, and timing; posts still say only what the product does, under the profile's Allowed claims and the copy guard.

## Inputs

- **Profile**: default `docs/ai/social-content.md` (the social profile), with a `competitor_watch` object in its `## Parameters` JSON block and an `## Allowed claims` section. Without it, stop: in a non-interactive run say what is missing and point to [references/profile-template.md](references/profile-template.md); interactively, offer to add the section with the user's answers.
- **Credentials** (environment, each optional; a source without its credentials is skipped and reported): `BRAVE_SEARCH_API_KEY` (web search for discovery); `META_AD_LIBRARY_TOKEN`; `INSTAGRAM_USER_ID` with `INSTAGRAM_DISCOVERY_TOKEN` (or `FACEBOOK_PAGE_ACCESS_TOKEN`); `YOUTUBE_API_KEY` (or `GOOGLE_API_KEY`); `X_BEARER_TOKEN`; `THREADS_ACCESS_TOKEN`; optional `FACEBOOK_GRAPH_VERSION`. Never print them.
- **Run**: non-interactive in CI (`CI` or `GITHUB_ACTIONS` is `true`) or when the caller says so: never ask, report blockers.

Check the settings first: `node <skill-dir>/scripts/competitor-watch.mjs config --profile <profile>` prints the normalized `competitor_watch`, the Allowed claims it parsed, and `competitive_brief`. Fix every error it lists before collecting.

## 0. Discover

Discovery keeps the competitor list so nobody has to maintain handles; profile `competitors` are only optional pins. Skip this step when `discovery.enabled` is false.

1. **Web search.** With `BRAVE_SEARCH_API_KEY` set, the script searches the web itself. Without it, run your own web search tool for each query `discover.mjs --profile <profile> --queries` prints (it searches nothing; app store queries with `site:` are included when `discovery.app_stores` is true), in the profile's language and region. Save every result as `[{ "query", "url", "title", "description", "region": true|false }]` in `<output_dir>/<YYYY-MM-DD>/web.json` (`region` true only when the search was limited to the profile's region). Never open logged-in pages. Without either, web search is skipped and the other sources still run.
2. Run:

```bash
node <skill-dir>/scripts/discover.mjs --profile <profile> [--web <dir>/web.json]
```

It searches the Meta Ad Library (`search_terms`), YouTube (`search.list`), Instagram hashtags (`ig_hashtag_search`, then `top_media`; accounts come from @mentions because owners are not returned), and X and Threads when their credentials exist; merges results that share a domain, handle, Page id, or channel; reads the public home page of the strongest sites (only when robots.txt allows `/`) for their name and social handles; and scores each candidate from 0 to 1 on niche fit, audience overlap, recency, and activity (`discovery.weights`). It updates `<output_dir>/competitors.json`: a candidate joins when its score reaches `discovery.threshold` with evidence from at least `discovery.min_sources` sources, stays until it falls below `drop_below` or goes unseen for `stale_days`, and decays out of the file after twice `stale_days`; the profile's `deny` list always wins, `allow` joins on sight, and pins stay pinned. It prints the queries, each source's status, the competitors added and dropped this run, the active ones, and the best remaining candidates, and writes `<dir>/discovery.json`.

Review the added competitors: a result that is not a competitor (a marketplace, a news site, a customer) goes on the report as a suggestion for the profile's `deny` or `discovery.ignore_domains`; do not edit the registry by hand.

## 1. Collect

```bash
node <skill-dir>/scripts/competitor-watch.mjs collect --profile <profile> [--out <items.json>]
```

It collects from the profile's pinned competitors plus the registry's active ones (minus `deny`), queries each source for the look-back window, and writes `<output_dir>/<YYYY-MM-DD>/items.json`: one item per post, ad, or forwarded link with its id (`<source>:<native id>`), competitor (or the keyword that found it), network, URL, date, format, content type, a short excerpt, and public engagement counts when the source returns them. It prints each source's status: `ok`, `partial`, `error` (with the API message), or `skipped` (with the reason, such as a missing token). Exit 1 when no source returned anything. What each source returns and its limits (Ad Library only shows non-political ads that reached the EU; X search covers 7 days; Threads search needs `threads_keyword_search` approval; LinkedIn and Facebook organic posts come only from the inbox) are in [references/sources.md](references/sources.md): load it when a source is skipped, errors, or returns less than expected.

Never add another way to read a network: no logged-in pages, no scraping, no browser automation against a network, no unofficial APIs. A source without credentials stays skipped. Never download or store competitor media or full copy; the items keep links, metadata, and excerpts only.

## 2. Analyze

Read `items.json` (and look at inbox screenshots by their path) and write `analysis.json` next to it, in the profile's language, following [references/brief-input.md](references/brief-input.md) (load it now):

- per item, the **hook** (how it opens, in a few of your own words, at most 120 characters), the **offer** when there is one, and the **theme**;
- recurring **themes** across competitors and keyword results, each with its evidence item ids;
- **gaps**: what the audience needs that nobody covers, with evidence;
- **counter-angles**: how to answer a competitor move, each tied to one Allowed claim quoted exactly from the profile and to the item ids it answers, with a suggested format, network, and timing.

A counter-angle answers with what the product really does. Never answer with a claim the profile does not list, a comparison with a named competitor, a price war the Offer does not hold, or a competitor's own words, hooks, or layouts: describe their move, then write the angle from the product side.

## 3. Build

```bash
node <skill-dir>/scripts/competitor-watch.mjs build --profile <profile> --items <dir>/items.json --analysis <dir>/analysis.json
```

It writes `<dir>/brief.json` and `<dir>/brief.md` (with the competitors discovery added and dropped, and whether each competitor is pinned or discovered with its confidence), and copies them to `<output_dir>/latest.json` and `latest.md` (point the profile's `competitive_brief` at `latest.md`). It computes formats, cadence per week, engagement averages, ads and active ads per competitor, and keeps the analysis. It moves to `rejected_angles` (with the reason) every counter-angle whose claim is not an Allowed claim, that answers no collected item, or that repeats five or more words of a competitor's excerpt, title, hook, or offer. Rewrite or drop rejected angles and build again until none is left. Without `--analysis` the brief is `stats-only`.

## 4. Copy check

After the planner's copy is written, a batch that used the brief passes:

```bash
node <skill-dir>/scripts/competitor-watch.mjs overlap --brief <output_dir>/latest.json --manifest <batch-dir>/manifest.json
```

Exit 1 lists each item field that reuses a five-word phrase of a competitor; rewrite it. This runs together with the `copy-guard` skill, never instead of it. If this skill is not installed where the copy is written, compare the copy with the brief's excerpts by hand.

## Output

```text
Competitor watch: <window since>..<until> (<n> items)
Discovery: added <name (confidence)>; dropped <name (reason)>; active <n>; deny suggestions <name: why>
Sources: <source: status (count | reason)>
| Competitor | Items | Ads (active) | Formats | Cadence/week | Top hook |
|---|---|---|---|---|---|
Counter-angles: <id: angle (claim) -> answers>
Rejected: <id: reason>
Brief: <output_dir>/latest.md
```
