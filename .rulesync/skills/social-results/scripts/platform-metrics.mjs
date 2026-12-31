// Reads the metrics of our own published posts from each platform's official API. GET requests only: no token is
// refreshed, rotated, or written here, because the publishing jobs own them. Endpoints, metric names, and scopes:
// references/platform-metrics.md.

/** Metrics of a reading. A metric the API does not return stays null, never zero. */
export const METRICS = ["views", "impressions", "likes", "comments", "shares", "reposts", "quotes", "saves", "link_clicks", "clicks"];
const TIMEOUT_MS = 30000;
const DAY = 86400000;
/** X returns the non-public metrics of a post only in its first 30 days. */
const X_PRIVATE_DAYS = 30;

/** kind: token (refused credential: stop calling), scope (no permission for this post or type), rate (stop calling), request (this post only). */
export class ReadError extends Error {
  constructor(message, kind = "request") {
    super(message);
    this.kind = kind;
  }
}

/** A count the API returned, or null. Counts below zero (LinkedIn's unliked sponsored posts) are not usable. */
export function count(value) {
  if (typeof value !== "number" && !(typeof value === "string" && /^\d+$/.test(value))) return null;
  return Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
}

/** The metrics a comparison rests on; a reading without one deserves attention. */
const MAIN_METRICS = ["views", "impressions"];

/**
 * A post's result from the metrics that were asked for. Without any of them it is not a reading, so the next run tries
 * again; with some missing it is one, with nulls and a warning for a main metric or a note for the others. `optional`
 * names metrics whose absence says nothing.
 */
function reading(ctx, label, values, { optional = [] } = {}) {
  const metrics = Object.fromEntries(METRICS.map((name) => [name, count(values[name])]));
  const missing = Object.keys(values).filter((name) => metrics[name] === null);
  if (missing.length === Object.keys(values).length) return { error: `${label}: the answer has no metrics` };
  const main = missing.filter((name) => MAIN_METRICS.includes(name));
  const negative = missing.filter((name) => values[name] < 0);
  const others = missing.filter((name) => ![...main, ...negative, ...optional].includes(name));
  if (main.length) ctx.warnings.push(`${label}: the answer has no ${main.join(", ")}; stored as null`);
  if (negative.length) ctx.notes.push(`${label}: ${negative.join(", ")} is negative in the answer; stored as null`);
  if (others.length) ctx.notes.push(`${label}: the answer has no ${others.join(", ")}; stored as null`);
  return { metrics };
}

/** App, user, Page, custom, and business use case limits (Pages 80001, Instagram 80002). */
const META_RATE_CODES = [4, 17, 32, 613, 80001, 80002];

function errorKind(status, body, meta) {
  const error = body?.error ?? {};
  const reasons = [error.errors, error.details].flatMap((list) => (Array.isArray(list) ? list : [])).map((entry) => entry?.reason);
  if (status === 429 || (meta && META_RATE_CODES.includes(error.code)) || reasons.some((reason) => /quota|rateLimit/i.test(reason))) return "rate";
  if (reasons.some((reason) => ["API_KEY_INVALID", "keyInvalid"].includes(reason)) || /^API key not valid/.test(error.message ?? "")) return "token";
  if (meta && error.code === 190) return "token";
  if (meta && (error.code === 10 || (error.code >= 200 && error.code <= 299))) return "scope";
  return { 401: "token", 403: "scope" }[status] ?? "request";
}

/** One GET request. Errors carry the API's message with every secret removed, never the URL. */
async function getJson({ fetchImpl, secrets }, url, { token, headers = {}, label, meta = false }) {
  const clean = (text) => secrets.reduce((result, secret) => result.split(secret).join("[redacted]"), String(text)).replace(/(access_token|key)=[^&\s"]+/g, "$1=[redacted]").slice(0, 300);
  let response;
  let text;
  try {
    response = await fetchImpl(String(url), { method: "GET", headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    text = await response.text();
  } catch (error) {
    throw new ReadError(`${label}: network error (${clean(error.message)})`);
  }
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    if (response.ok) throw new ReadError(`${label}: the answer is not JSON`);
  }
  if (response.ok && !(meta && body?.error)) return body ?? {};
  const message = body?.error?.message ?? body?.detail ?? body?.message ?? body?.title ?? "error without a message";
  throw new ReadError(`${label}: HTTP ${response.status}: ${clean(message)}`, errorKind(response.status, body, meta));
}

const withQuery = (url, params) => {
  const result = new URL(url);
  for (const [key, value] of Object.entries(params)) result.searchParams.set(key, value);
  return result;
};

/**
 * Reads posts in groups with one request each; `read` returns the [post id, result] pairs of its group. A failure is the
 * result of its group only, {error, kind}. After a rate limit or a refused token nothing else is called.
 */
async function grouped(posts, size, ctx, read) {
  const results = new Map();
  for (let at = 0; at < posts.length; at += size) {
    const group = posts.slice(at, at + size);
    try {
      if (ctx.stop) throw ctx.stop;
      for (const [id, result] of await read(group)) results.set(id, result);
    } catch (error) {
      if (!(error instanceof ReadError)) throw error;
      if (["rate", "token"].includes(error.kind)) ctx.stop = error;
      for (const post of group) results.set(post.id, { error: error.message, kind: error.kind });
    }
  }
  return results;
}

/** Reads posts one by one. */
const each = (posts, ctx, read) => grouped(posts, 1, ctx, async ([post]) => [[post.id, await read(post)]]);

/** Meta insights ({data: [{name, values: [{value}]}]}) as {name: value}. */
function insights(body) {
  return Object.fromEntries((body.data ?? []).map((entry) => [entry.name, entry.values?.[0]?.value ?? entry.total_value?.value]));
}

/** Sum of a breakdown such as {REACTION_LIKE: 3}; null when the API returned none. */
function breakdownTotal(value) {
  if (!value || typeof value !== "object") return count(value);
  const counts = Object.values(value).map(count);
  return counts.length && counts.every((entry) => entry !== null) ? counts.reduce((sum, entry) => sum + entry, 0) : null;
}

const graph = (env, path) => `https://graph.facebook.com/${env.FACEBOOK_GRAPH_VERSION || "v24.0"}/${path}`;

async function readFacebook(posts, ctx) {
  const { env } = ctx;
  let token = env.FACEBOOK_PAGE_ACCESS_TOKEN;
  // Page insights need a Page token. A system user or user token reads its own Page token, kept in memory only.
  const page = await getJson(ctx, withQuery(graph(env, encodeURIComponent(env.FACEBOOK_PAGE_ID)), { fields: "access_token" }), { token, label: "facebook page", meta: true });
  if (page.access_token) {
    token = page.access_token;
    ctx.secrets.push(token);
  }
  const get = (post, path, params) => getJson(ctx, withQuery(graph(env, path), params), { token, label: post.id, meta: true });
  const insightsOf = async (post, path, metric) => {
    const data = insights(await get(post, path, { metric }));
    if (Object.values(data).every((value) => value == null)) throw new ReadError(`${post.id}: the insights are empty`);
    return data;
  };
  return each(posts, ctx, async (post) => {
    const comments = "comments.summary(total_count).limit(0)";
    if (post.format === "reel") {
      const fields = await get(post, post.post_id, { fields: comments });
      const data = await insightsOf(post, `${post.post_id}/video_insights`, "fb_reels_total_plays,post_video_likes_by_reaction_type");
      return reading(ctx, post.id, { views: data.fb_reels_total_plays, likes: breakdownTotal(data.post_video_likes_by_reaction_type), comments: fields.comments?.summary?.total_count });
    }
    const fields = await get(post, post.post_id, { fields: `shares,reactions.summary(total_count).limit(0),${comments}` });
    const data = await insightsOf(post, `${post.post_id}/insights`, "post_media_view,post_clicks");
    return reading(ctx, post.id, { views: data.post_media_view, likes: fields.reactions?.summary?.total_count, comments: fields.comments?.summary?.total_count, shares: fields.shares?.count, clicks: data.post_clicks }, { optional: ["shares"] });
  });
}

async function readInstagram(posts, ctx) {
  return each(posts, ctx, async (post) => {
    const data = insights(await getJson(ctx, withQuery(graph(ctx.env, `${post.post_id}/insights`), { metric: "views,likes,comments,shares,saved" }), { token: ctx.env.FACEBOOK_PAGE_ACCESS_TOKEN, label: post.id, meta: true }));
    return reading(ctx, post.id, { views: data.views, likes: data.likes, comments: data.comments, shares: data.shares, saves: data.saved });
  });
}

const threadsBase = (env) => (env.THREADS_GRAPH_URL || "https://graph.threads.com/v1.0").replace(/\/$/, "");

async function readThreads(posts, ctx) {
  return each(posts, ctx, async (post) => {
    const url = withQuery(`${threadsBase(ctx.env)}/${post.post_id}/insights`, { metric: "views,likes,replies,reposts,quotes,shares", access_token: ctx.env.THREADS_ACCESS_TOKEN });
    const data = insights(await getJson(ctx, url, { label: post.id, meta: true }));
    return reading(ctx, post.id, { views: data.views, likes: data.likes, comments: data.replies, shares: data.shares, reposts: data.reposts, quotes: data.quotes });
  });
}

/** Lifetime shares of one video (YouTube Analytics API), or null with a note or a warning: this token is optional. */
async function youtubeShares(post, ctx) {
  const url = withQuery("https://youtubeanalytics.googleapis.com/v2/reports", { ids: "channel==MINE", metrics: "shares", filters: `video==${post.post_id}`, startDate: post.published_at.slice(0, 10), endDate: ctx.now.toISOString().slice(0, 10) });
  try {
    const shares = count((await getJson(ctx, url, { token: ctx.env.YOUTUBE_ANALYTICS_ACCESS_TOKEN, label: `youtube analytics ${post.id}` })).rows?.[0]?.[0]);
    if (shares === null) ctx.notes.push(`youtube analytics ${post.id}: the answer has no shares; stored as null`);
    return shares;
  } catch (error) {
    if (!(error instanceof ReadError)) throw error;
    ctx.warnings.push(`${error.message}; shares are null (needs YOUTUBE_ANALYTICS_ACCESS_TOKEN with the scopes yt-analytics.readonly and youtube.readonly)`);
    return null;
  }
}

async function readYouTube(posts, ctx) {
  const key = ctx.env.YOUTUBE_API_KEY || ctx.env.GOOGLE_API_KEY;
  const results = await grouped(posts, 50, ctx, async (group) => {
    const body = await getJson(ctx, withQuery("https://www.googleapis.com/youtube/v3/videos", { part: "statistics", id: group.map((post) => post.post_id).join(",") }), { headers: { "x-goog-api-key": key }, label: "youtube videos" });
    const found = new Map((body.items ?? []).map((video) => [video.id, video.statistics ?? {}]));
    return group.map((post) => {
      const stats = found.get(post.post_id);
      return [post.id, stats ? reading(ctx, post.id, { views: stats.viewCount, likes: stats.likeCount, comments: stats.commentCount }) : { error: `${post.id}: the API returned no such video (deleted or private)` }];
    });
  });
  if (ctx.env.YOUTUBE_ANALYTICS_ACCESS_TOKEN) for (const post of posts) {
    const { metrics } = results.get(post.id);
    if (metrics) metrics.shares = await youtubeShares(post, ctx);
  }
  return results;
}

async function readLinkedIn(posts, ctx) {
  const { env } = ctx;
  const organization = encodeURIComponent(`urn:li:organization:${env.LINKEDIN_ORGANIZATION_ID}`);
  const results = new Map();
  for (const [urnType, param] of [["share", "shares"], ["ugcPost", "ugcPosts"]]) {
    const ofType = posts.filter((post) => post.post_id.startsWith(`urn:li:${urnType}:`));
    for (const [id, result] of await grouped(ofType, 10, ctx, async (group) => {
      const url = `https://api.linkedin.com/rest/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${organization}&${param}=List(${group.map((post) => encodeURIComponent(post.post_id)).join(",")})`;
      const body = await getJson(ctx, url, { token: env.LINKEDIN_ACCESS_TOKEN, headers: { "linkedin-version": env.LINKEDIN_API_VERSION || "202610", "x-restli-protocol-version": "2.0.0" }, label: "linkedin share statistics" });
      if (!Array.isArray(body.elements)) throw new ReadError("linkedin share statistics: the answer has no list of elements");
      const asked = new Set(group.map((post) => post.post_id));
      if (body.elements.some((entry) => !asked.has(entry?.[urnType]))) throw new ReadError(`linkedin share statistics: the answer is not about the requested ${param}`);
      const found = new Map(body.elements.map((entry) => [entry[urnType], entry.totalShareStatistics ?? {}]));
      return group.map((post) => {
        const stats = found.get(post.post_id);
        // LinkedIn says such a post counts as 0, but a deleted post or a wrong organization would look the same.
        if (!stats) return [post.id, { error: `${post.id}: the answer does not mention this post (no activity yet, deleted, or of another organization)` }];
        return [post.id, reading(ctx, post.id, { impressions: stats.impressionCount, likes: stats.likeCount, comments: stats.commentCount, shares: stats.shareCount, clicks: stats.clickCount })];
      });
    })) results.set(id, result);
  }
  return results;
}

async function readX(posts, ctx) {
  const userToken = ctx.env.X_ACCESS_TOKEN;
  const recent = (post) => ctx.now.getTime() - Date.parse(post.published_at) < X_PRIVATE_DAYS * DAY;
  const read = (fields) => async (group) => {
    const body = await getJson(ctx, withQuery("https://api.x.com/2/tweets", { ids: group.map((post) => post.post_id).join(","), "tweet.fields": fields }), { token: userToken || ctx.env.X_BEARER_TOKEN, label: "x posts" });
    const found = new Map((body.data ?? []).map((post) => [post.id, post]));
    ctx.paid.posts_read = (ctx.paid.posts_read ?? 0) + found.size;
    return group.map((post) => {
      const { public_metrics: open, non_public_metrics: owner } = found.get(post.post_id) ?? {};
      return [post.id, open ? reading(ctx, post.id, { impressions: open.impression_count, likes: open.like_count, comments: open.reply_count, reposts: open.repost_count ?? open.retweet_count, quotes: open.quote_count, saves: open.bookmark_count, ...(fields.includes("non_public_metrics") ? { link_clicks: owner?.url_link_clicks } : {}) }) : { error: `${post.id}: the API returned no metrics for the post (deleted or not visible)` }];
    });
  };
  const owned = userToken ? posts.filter(recent) : [];
  return new Map([
    ...(await grouped(owned, 100, ctx, read("public_metrics,non_public_metrics"))),
    ...(await grouped(posts.filter((post) => !owned.includes(post)), 100, ctx, read("public_metrics"))),
  ]);
}

const META_POST = /^\d+$/;

/**
 * Per platform: `credentials` (each entry is a variable, or a list of alternatives), the `scopes` a skipped platform
 * is reported with (`reelScopes` when Reels are due), the shape of a `post` id (it goes into a URL), and whether reads are `paid`.
 */
export const PLATFORMS = {
  facebook: { read: readFacebook, credentials: [["FACEBOOK_PAGE_ACCESS_TOKEN"], ["FACEBOOK_PAGE_ID"]], scopes: ["read_insights", "pages_read_engagement"], reelScopes: ["pages_manage_engagement"], post: /^\d+(_\d+)?$/ },
  instagram: { read: readInstagram, credentials: [["FACEBOOK_PAGE_ACCESS_TOKEN"]], scopes: ["instagram_basic", "instagram_manage_insights", "pages_read_engagement"], post: META_POST },
  youtube: { read: readYouTube, credentials: [["YOUTUBE_API_KEY", "GOOGLE_API_KEY"]], scopes: ["API key with the YouTube Data API v3 enabled"], post: /^[\w-]{11}$/ },
  linkedin: { read: readLinkedIn, credentials: [["LINKEDIN_ACCESS_TOKEN"], ["LINKEDIN_ORGANIZATION_ID"]], scopes: ["rw_organization_admin"], post: /^urn:li:(share|ugcPost):\d+$/ },
  x: { read: readX, credentials: [["X_ACCESS_TOKEN", "X_BEARER_TOKEN"]], scopes: ["app-only bearer token, or a user token with tweet.read and users.read"], post: /^\d{1,19}$/, paid: true },
  threads: { read: readThreads, credentials: [["THREADS_ACCESS_TOKEN"]], scopes: ["threads_basic", "threads_manage_insights"], post: META_POST },
};

/** Variables a platform still needs, as messages; [] when it can be read. */
export const missingCredentials = (platform, env) => PLATFORMS[platform].credentials.filter((names) => !names.some((name) => env[name])).map((names) => names.join(" or "));

/** The scopes the posts due need. */
export const scopesOf = (platform, posts) => [...PLATFORMS[platform].scopes, ...(posts.some((post) => post.format === "reel") ? PLATFORMS[platform].reelScopes ?? [] : [])];

/** The variables whose credential a platform refused: the ones in use, without the ids. */
export const usedCredentials = (platform, env) => PLATFORMS[platform].credentials.map((names) => names.find((name) => env[name])).filter((name) => name && !name.endsWith("_ID"));

/** Every credential value of the environment, so no error message can carry one. */
export const secretsOf = (env) => ["FACEBOOK_PAGE_ACCESS_TOKEN", "YOUTUBE_API_KEY", "GOOGLE_API_KEY", "YOUTUBE_ANALYTICS_ACCESS_TOKEN", "LINKEDIN_ACCESS_TOKEN", "X_ACCESS_TOKEN", "X_BEARER_TOKEN", "THREADS_ACCESS_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"].map((name) => env[name]).filter(Boolean);
