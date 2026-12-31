# Platform metrics

What the collector reads, checked against each platform's official documentation in December 2026. Check the linked pages again before changing an endpoint or a metric: these APIs change often.

| Platform | Request | Metrics stored | Scope or permission | Credentials | Cost |
|---|---|---|---|---|---|
| Facebook post, photo, carousel | `GET /{post-id}?fields=shares,reactions.summary(total_count),comments.summary(total_count)` and `GET /{post-id}/insights?metric=post_media_view,post_clicks` | `views` (`post_media_view`), `likes` (all reactions), `comments`, `shares`, `clicks` (any click on the post) | `read_insights`, `pages_read_engagement` | `FACEBOOK_PAGE_ID`, `FACEBOOK_PAGE_ACCESS_TOKEN` | no charge documented |
| Facebook Reel | `GET /{video-id}?fields=comments.summary(total_count)` and `GET /{video-id}/video_insights?metric=fb_reels_total_plays,post_video_likes_by_reaction_type` | `views` (plays, replays included), `likes`, `comments` | the same, and `pages_manage_engagement`, which the video insights page names | the same | no charge documented |
| Instagram photo, carousel, Reel | `GET /{media-id}/insights?metric=views,likes,comments,shares,saved` | `views`, `likes`, `comments`, `shares`, `saves` | `instagram_basic`, `instagram_manage_insights`, `pages_read_engagement` | `FACEBOOK_PAGE_ACCESS_TOKEN` | no charge documented |
| YouTube | `GET youtube/v3/videos?part=statistics&id=` (up to 50), with the key in the `x-goog-api-key` header | `views`, `likes`, `comments` | none: an API key reads videos that are not private | `YOUTUBE_API_KEY` or `GOOGLE_API_KEY` | 1 unit of the daily quota a call |
| YouTube, optional | `GET youtubeanalytics.googleapis.com/v2/reports?metrics=shares&filters=video==` | `shares` | `yt-analytics.readonly` and `youtube.readonly` | `YOUTUBE_ANALYTICS_ACCESS_TOKEN` | no charge documented |
| LinkedIn | `GET /rest/organizationalEntityShareStatistics?q=organizationalEntity&shares=List()` or `ugcPosts=List()` (up to 10) | `impressions`, `likes`, `comments`, `shares`, `clicks` (all clicks) | `rw_organization_admin`, as a Page administrator | `LINKEDIN_ACCESS_TOKEN`, `LINKEDIN_ORGANIZATION_ID` | no charge documented |
| X | `GET /2/tweets?ids=&tweet.fields=public_metrics` (up to 100); with a user token, also `non_public_metrics` in a post's first 30 days | `impressions`, `likes`, `comments` (replies), `reposts`, `quotes`, `saves` (bookmarks), `link_clicks` (user token only) | app-only bearer token, or a user token with `tweet.read` and `users.read` | `X_BEARER_TOKEN` or `X_ACCESS_TOKEN` | **paid**: US$ 0.005 a post read; off by default |
| Threads | `GET /{media-id}/insights?metric=views,likes,replies,reposts,quotes,shares` | `views`, `likes`, `comments` (replies), `reposts`, `quotes`, `shares` | `threads_basic`, `threads_manage_insights` | `THREADS_ACCESS_TOKEN` | no charge documented |

Optional: `FACEBOOK_GRAPH_VERSION` (default `v24.0`), `LINKEDIN_API_VERSION` (default `202610`), `THREADS_GRAPH_URL`.

Every metric not listed for a platform is `null` in its results. A listed one that is missing from an answer is `null` too, with a warning for `views` or `impressions` and a note for the others (none for `shares` of a Facebook post). An answer without any metric, or with empty Facebook insights, is a failed reading, tried again by the next run.

## Tokens

The collector uses each token as it is. It never calls a refresh endpoint of a platform, because a refresh can replace the token a publishing job has stored (X spends the old one).

- **Meta**: the publishers' token, with the scopes above added. Page insights need a Page token, so the collector reads the Page's own (`GET /{page-id}?fields=access_token`), as the Facebook publisher does, and keeps it in memory.
- **Threads**: the publisher's long-lived token, as stored. The publisher's own runs renew it.
- **LinkedIn**: an access token (valid 60 days), not the refresh token the publisher uses. Statistics need a scope that publishing does not.
- **YouTube**: an API key is enough. An access token for the shares lasts about an hour, so a workflow that wants them creates it in an earlier step.
- **X**: an app-only bearer token is enough. `X_ACCESS_TOKEN` lasts about two hours; only a workflow that already has one should pass it.

## What cannot be read

- **Instagram stories**: their metrics exist for 24 hours only, so they are listed in `skipped_posts`.
- **Link clicks** on Facebook, Instagram, YouTube, LinkedIn, and Threads posts. Facebook and LinkedIn give `clicks`, which counts other clicks too. Meta documents `post_clicks_by_type` without the names of the types, so it is not used.
- **Shares of a Facebook Reel**: `post_video_social_actions` mixes comments and shares, and Meta does not document how it separates them.
- **Page insights** exist only for Pages with 100 or more likes, and Meta keeps them for two years.
- **LinkedIn** gives data for the last 12 months. It leaves posts without actions or impressions out of the answer, and its documentation says they "can be assumed to have counts of 0 for all statistics". The collector does not follow that rule: a deleted post, a wrong organization, or an ignored parameter gives the same answer, and a stored reading is never read again. Such a post is a failed reading, tried again while its window is open.
- **LinkedIn videos**: `ugcPosts=List(...)` follows the Rest.li 2.0 syntax the page shows for `shares`; for `ugcPosts` it shows only `ugcPosts[0]=`. It still needs one real call to confirm.
- **Posts without a recorded id**: posts published by hand (`manual`), and an Instagram item whose publish call got no answer and that a later run found already published (the publisher records no media id then).
- **Repetitions** (`--repeat`) are posts of their own; only the item's first post is read.

## Sources

- Facebook: [Page and post insights](https://developers.facebook.com/docs/graph-api/reference/insights/), [Page post](https://developers.facebook.com/docs/graph-api/reference/page-post/), [comments](https://developers.facebook.com/docs/graph-api/reference/post/comments/), [reactions](https://developers.facebook.com/docs/graph-api/reference/object/reactions/), [video insights](https://developers.facebook.com/docs/graph-api/reference/video/video_insights/), [errors](https://developers.facebook.com/docs/graph-api/guides/error-handling/), [rate limits](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/)
- Instagram: [media insights](https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/insights/)
- YouTube: [videos.list](https://developers.google.com/youtube/v3/docs/videos/list), [statistics](https://developers.google.com/youtube/v3/docs/videos), [quota](https://developers.google.com/youtube/v3/determine_quota_cost), [API keys](https://docs.cloud.google.com/docs/authentication/api-keys-use), [Analytics reports.query](https://developers.google.com/youtube/analytics/reference/reports/query), [Analytics metrics](https://developers.google.com/youtube/analytics/metrics)
- LinkedIn: [organization share statistics](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/share-statistics?view=li-lms-2026-10)
- X: [metrics](https://docs.x.com/x-api/fundamentals/metrics), [posts by ids](https://docs.x.com/x-api/posts/get-posts-by-ids), [pricing](https://docs.x.com/x-api/getting-started/pricing)
- Threads: [insights](https://developers.facebook.com/docs/threads/insights/)
