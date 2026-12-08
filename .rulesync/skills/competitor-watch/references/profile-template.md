# Competitor watch profile

The competitor watch reads the project's social profile (`docs/ai/social-content.md`, from the social skills' `social-profile-template.md`). Add these two keys to its `## Parameters` JSON block. Counter-angles may only use the bullets of the profile's `## Allowed claims` section, quoted without their `(source: ...)` part.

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
- `competitors[].meta_page_id`: the Page id the Ad Library uses (from the Page's Ad Library URL, `view_all_page_id=`). Without it the competitor's ads are found only by keyword.
- `inbox`: a folder (default layout `<inbox>/<competitor-slug>/...`: `.md` or `.txt` lines with a URL and an optional note, `.json` entries, and screenshots kept by path) or a list of entries `{ "url", "screenshot", "competitor", "network", "format", "note", "seen_at" }`. Entries older than the window (by `seen_at`, else the file date) are ignored. Keep screenshots out of public repositories when they show people.

## Environment

| Source | Variables | Notes |
| --- | --- | --- |
| Meta Ad Library | `META_AD_LIBRARY_TOKEN`, optional `FACEBOOK_GRAPH_VERSION` | token of an app whose user confirmed identity for the Ad Library API |
| Instagram business discovery | `INSTAGRAM_USER_ID`, `INSTAGRAM_DISCOVERY_TOKEN` (falls back to `FACEBOOK_PAGE_ACCESS_TOKEN`) | your own Instagram professional account; competitors must be business or creator accounts |
| YouTube Data API v3 | `YOUTUBE_API_KEY` (falls back to `GOOGLE_API_KEY`) | an API key is enough for public data |
| X API v2 recent search | `X_BEARER_TOKEN` | app-only bearer token on a plan that includes search |
| Threads keyword search | `THREADS_ACCESS_TOKEN` | needs `threads_basic` and `threads_keyword_search` (approved, or it searches only your own posts) |
