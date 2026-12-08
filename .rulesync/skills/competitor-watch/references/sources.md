# Sources

Every source is an official API or a person forwarding what they saw. Respect each provider's terms and rate limits; store only links, metadata, public counts, and short excerpts. Request shapes were checked against the official docs linked below; when a provider changes them, update `scripts/competitor-watch.mjs` and its tests together.

## Meta Ad Library API

- Request: `GET https://graph.facebook.com/<version>/ads_archive` with `ad_type=ALL`, `ad_active_status=ALL`, `ad_delivery_date_min=<window start>`, `ad_reached_countries=["BR"]`, `publisher_platforms=["FACEBOOK","INSTAGRAM","THREADS"]` (from `networks`), and `search_page_ids` (up to 10 Page ids) or `search_terms` (at most 100 characters), `fields=id,ad_creation_time,ad_creative_bodies,ad_creative_link_titles,ad_delivery_start_time,ad_delivery_stop_time,languages,page_id,page_name,publisher_platforms`. Pages follow `paging.next`.
- Access: a Meta developer app and a user who confirmed their identity for the Ad Library API ([access](https://www.facebook.com/ads/library/api/)); terms in the [Ad Library API reference](https://developers.facebook.com/docs/graph-api/reference/ads_archive/).
- Limits: the API returns commercial ads only when they reached the EU (UK and EU ads); elsewhere, including Brazil, it returns only social issue, electoral, and political ads. For a Brazil-only competitor the API often returns nothing: forward the competitor's Ad Library page (`https://www.facebook.com/ads/library/?view_all_page_id=<id>`) or ad links through the inbox.
- Stored: the public Ad Library link `https://www.facebook.com/ads/library/?id=<ad id>`, never `ad_snapshot_url` (it carries the access token). The first creative body as the excerpt, the first link title, the Page name, platforms, whether it is still active, and the number of variants.

## Instagram Graph API business discovery

- Request: `GET https://graph.facebook.com/<version>/<INSTAGRAM_USER_ID>?fields=business_discovery.username(<username>){username,followers_count,media_count,media.limit(<n>){id,caption,comments_count,like_count,media_type,media_product_type,permalink,timestamp,view_count}}`.
- Access: your own Instagram professional account and a token with `instagram_basic`, `instagram_manage_insights`, and `pages_read_engagement` (plus `ads_management` or `ads_read` when the Page role came through Business Manager); [reference](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery/).
- Limits: only business and creator accounts; age-gated accounts return nothing; `like_count` may be hidden. Media older than the window is dropped.
- Stored: permalink, date, format (`reel` for `REELS`, else carousel, video, or image), caption excerpt, likes, comments, views; followers and media count per competitor.

## YouTube Data API v3

- Requests: `channels.list` (`part=contentDetails,statistics`, `forHandle=@handle`) for the uploads playlist, `playlistItems.list` (`part=contentDetails`, up to 50) filtered to the window, `search.list` (`part=snippet`, `q`, `type=video`, `order=date`, `publishedAfter`, `relevanceLanguage`, optional `regionCode`) for keywords, then `videos.list` (`part=snippet,contentDetails,statistics`, up to 50 ids per call).
- Quota: [costs](https://developers.google.com/youtube/v3/determine_quota_cost): 1 unit per call; `search.list` has its own small daily bucket (100 calls by default), so the watch makes one search per keyword. Terms: [YouTube API Services Terms](https://developers.google.com/youtube/terms/api-services-terms-of-service).
- Format: the API has no Shorts flag; videos up to 180 s count as `short` (`reels_shorts`), longer ones as `video` (`long_videos`).
- Stored: watch URL, date, title, description excerpt, views, likes, comments, duration; subscribers per competitor when public.

## X API v2 recent search

- Request: `GET https://api.x.com/2/tweets/search/recent` with `Authorization: Bearer <X_BEARER_TOKEN>`, `query` (`from:<handle> -is:retweet`, `"<keyword>" -is:retweet lang:<lang>`, `#<tag> -is:retweet lang:<lang>`), `start_time` (at most 7 days back; the watch clamps it and warns), `max_results` 10-100, `tweet.fields=created_at,public_metrics,lang,author_id`, `expansions=author_id`, `user.fields=username`. [Reference](https://docs.x.com/x-api/posts/search-recent-posts).
- Access: search needs a paid X API plan; a 401, 402, or 403 is reported as the source's error. Terms: [Developer Agreement and Policy](https://developer.x.com/en/developer-terms/agreement-and-policy).
- Stored: `https://x.com/<username>/status/<id>`, date, text excerpt, likes, replies, reposts, quotes, impressions.

## Threads keyword search

- Request: `GET https://graph.threads.com/v1.0/keyword_search` with `q`, `search_type=RECENT`, `search_mode=TAG` for hashtags, `author_username` for a competitor's handle (its `q` is `threads_query` or its name), `since` (Unix time), `limit` up to 100, `fields=id,text,media_type,permalink,timestamp,username,is_reply,is_quote_post`. [Reference](https://developers.facebook.com/docs/threads/keyword-search).
- Access: `threads_basic` and `threads_keyword_search`. Until Meta approves `threads_keyword_search` for the app, results include only the token owner's own posts. 2,200 queries per user per rolling 24 hours.
- Limits: no engagement counts for other people's posts; replies are dropped.

## Manual inbox

Links and screenshots a person forwarded, from the `inbox` folder or list. Use it for what no API covers: Facebook organic Page posts (reading other Pages needs Meta's restricted Page Public Content Access), LinkedIn company posts (LinkedIn's API only reads organizations you administer), Stories, Brazil-only commercial ads, and anything seen elsewhere. The watch never opens the links; the analysis may read a screenshot to describe the move, and the brief keeps only its path.

## Not used

Logged-in scraping, browser automation against a network, unofficial or reverse-engineered APIs, third-party scraping services, downloading competitor media, and storing full captions. A source without credentials is skipped, never replaced by one of these.
