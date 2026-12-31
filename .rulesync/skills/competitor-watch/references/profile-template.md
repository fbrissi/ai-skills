# Competitor watch profile

The competitor watch reads the project's social profile (`docs/ai/social-content.md`, from the social skills' `social-profile-template.md`). Add these two keys to its `## Parameters` JSON block. The profile's top-level `site_domains` (your own sites) are never discovered as competitors. Counter-angles may only use the bullets of the profile's `## Allowed claims` section, quoted without their `(source: ...)` part.

```json
{
  "competitive_brief": "docs/ai/competitive/latest.md",
  "competitor_watch": {
    "language": "pt-BR",
    "lookback_days": 7,
    "max_items": 200,
    "max_items_per_source": 50,
    "excerpt_chars": 200,
    "output_dir": "docs/ai/competitive",
    "networks": ["facebook", "instagram", "youtube", "threads", "x", "linkedin"],
    "content_types": ["organic", "ads", "reels_shorts", "long_videos"],
    "ad_reached_countries": ["BR"],
    "region": "BR",
    "keywords": ["<niche term>"],
    "hashtags": ["#<tag>"],
    "discovery": {
      "enabled": true,
      "description": "<one sentence: what the product does and for whom>",
      "queries": ["<extra search query>"],
      "audience_terms": ["<word your audience uses for itself>"],
      "max_queries": 10,
      "max_hashtags": 5,
      "threshold": 0.6,
      "min_sources": 2,
      "drop_below": 0.4,
      "stale_days": 60,
      "max_competitors": 15,
      "fetch_sites": true,
      "app_stores": true,
      "weights": { "niche_fit": 0.4, "audience_overlap": 0.2, "recency": 0.2, "activity": 0.2 },
      "ignore_domains": ["<marketplace or news site that is not a competitor>"]
    },
    "allow": ["<domain, name, or @handle that joins as soon as it is found>"],
    "deny": ["<domain, name, or @handle never to watch>"],
    "competitors": [
      {
        "name": "<Competitor>",
        "site": "https://<competitor site>",
        "meta_page_id": "<numeric Facebook Page id, for the Ad Library>",
        "threads_query": "<optional: keyword for its Threads posts; default its name>",
        "handles": { "facebook": "<page>", "instagram": "<username>", "youtube": "@<handle>", "threads": "<username>", "x": "<username>", "linkedin": "<company>" }
      }
    ],
    "inbox": "docs/ai/competitive/inbox"
  }
}
```

## Field notes

- `competitive_brief`: the brief the `social-content-plan` skill reads before planning; point it at `<output_dir>/latest.md` (the JSON sits beside it as `latest.json`). Omit it to plan without competitor input.
- `language`: the brief's language (default the profile's `language`). `timezone` comes from the profile and names the run folder date.
- `lookback_days` (1-90, default 7): the window of each run; the brief is valid for `max(lookback_days, 7)` days. X recent search never goes past 7 days.
- `max_items` (default 200) caps the whole run, newest first; `max_items_per_source` (default 50) caps each query. `excerpt_chars` (40-500, default 200) caps each stored excerpt.
- `output_dir` (default `docs/ai/competitive`): each run writes `<output_dir>/<YYYY-MM-DD>/items.json`, `analysis.json`, `brief.json`, `brief.md`, and refreshes `latest.json` and `latest.md`.
- `networks`: which networks to watch. `content_types`: `organic` (feed posts, X and Threads posts), `ads` (Meta Ad Library), `reels_shorts` (Reels, and YouTube videos up to 180 s), `long_videos` (longer YouTube videos).
- `ad_reached_countries`: ISO codes for the Ad Library query (default `["BR"]`). `region`: optional YouTube `regionCode` for keyword search.
- `keywords` and `hashtags`: niche terms searched beyond the named competitors (Ad Library, YouTube, X, Threads topic tags). YouTube keyword search spends its own small daily quota: keep the list short.
- `competitors`: optional pins, always watched even when discovery does not find them. With discovery on, leave it empty unless a competitor must never drop out.
- `discovery`: finds and keeps the competitor list in `<output_dir>/competitors.json` (on by default). Queries come from `queries`, `keywords`, `description`, and the Allowed claims (first 8 words), at most `max_queries`. `audience_terms` raise the audience-overlap score when found in a candidate's evidence (with the region: a `.<region>` domain or a region-limited source). A candidate joins at `threshold` (0-1) with evidence from at least `min_sources` sources (web, site, ads, YouTube, Instagram, X, Threads), stays until its score falls below `drop_below` or it is unseen for `stale_days`, and leaves the file after twice `stale_days`. At most `max_competitors` are active (highest scores). `fetch_sites` reads candidates' public home pages for handles (robots.txt respected; https only, IP literals, local names, and names that resolve to private, loopback, or link-local addresses are refused, and at most 3 redirects are followed, each hop re-checked, with robots.txt checked again on a new origin); `app_stores` adds `site:apps.apple.com` and `site:play.google.com` web queries; `max_hashtags` caps Instagram hashtag searches (Instagram allows 30 unique hashtags per 7 days per account). `ignore_domains` adds to the built-in list of non-competitor sites (encyclopedias, search engines, forums, government).
- `allow` and `deny`: names, domains, or `@handles`. `deny` always wins, also over pins; `allow` joins a discovered candidate regardless of its score.
- `competitors[].meta_page_id`: the Page id the Ad Library uses (from the Page's Ad Library URL, `view_all_page_id=`). Without it the competitor's ads are found only by keyword.
- `inbox`: a folder (default layout `<inbox>/<competitor-slug>/...`: `.md` or `.txt` lines with a URL and an optional note, `.json` entries, and screenshots kept by path) or a list of entries `{ "url", "screenshot", "competitor", "network", "format", "note", "seen_at" }`. Entries older than the window (by `seen_at`, else the file date) are ignored. Keep screenshots out of public repositories when they show people.

## Memory and ranking

Set `social_memory` at the top level of the Parameters (its fields are in [social-profile-template.md](social-profile-template.md)) to rank the pieces against each competitor's own median and keep what worked, the latest brief, and the competitor registry between runs. The ranking classifies pieces by the profile's `pains` and `story.structures`, so list them. Without `social_memory` the watch works as described above.

## Environment

| Source | Variables | Notes |
| --- | --- | --- |
| Web search (discovery) | `BRAVE_SEARCH_API_KEY` | Brave Search API; without it the agent saves its own web search results to `web.json` |
| Meta Ad Library | `META_AD_LIBRARY_TOKEN`, optional `FACEBOOK_GRAPH_VERSION` | token of an app whose user confirmed identity for the Ad Library API |
| Instagram business discovery | `INSTAGRAM_USER_ID`, `INSTAGRAM_DISCOVERY_TOKEN` (falls back to `FACEBOOK_PAGE_ACCESS_TOKEN`) | your own Instagram professional account; competitors must be business or creator accounts |
| YouTube Data API v3 | `YOUTUBE_API_KEY` (falls back to `GOOGLE_API_KEY`) | an API key is enough for public data |
| Social memory | `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN` | only with `social_memory`; scope `drive.file` |
| X API v2 recent search | `X_BEARER_TOKEN` | app-only bearer token on a plan that includes search |
| Threads keyword search | `THREADS_ACCESS_TOKEN` | needs `threads_basic` and `threads_keyword_search` (approved, or it searches only your own posts) |
