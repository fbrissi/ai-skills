#!/usr/bin/env node
// Competitor watch: collects what competitors published from compliant sources only (Meta Ad Library API, Instagram
// business discovery, YouTube Data API v3, X recent search, Threads keyword search, and a manual inbox), builds the
// competitive brief (JSON + Markdown) from the collected items and the agent's analysis, and checks copy for phrases
// reused from competitors. It stores links, metadata, and short excerpts only: never media and never full copy.
// Usage:
//   competitor-watch.mjs config --profile <md>
//   competitor-watch.mjs collect --profile <md> [--out <items.json>] [--registry <competitors.json>] [--now ISO]
//   competitor-watch.mjs rank --profile <md> --items <items.json>   (profiles with social_memory: the pieces to study)
//   competitor-watch.mjs build --profile <md> --items <items.json> [--analysis <analysis.json>] [--out-dir <dir>] [--now ISO]
//   competitor-watch.mjs overlap --brief <brief.json> (--manifest <manifest.json> | --text <file|->) [--n 5]
// Exit codes: 0 ok, 1 error or failed check, 2 usage.
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { allowedClaims, BRIEF_RULES, briefErrors, briefLimits, briefMarkdown, competitorPhrases, competitorStats, FIGURE, nameKey, NETWORKS, norm, overlaps, publishedBrief, rankPieces, SOURCES, topItems } from "./competitive-brief.mjs";
import { ANATOMY_KEYS, itemProblems, MEMORY_SCHEMA, memoryConfig, postTime, rankItems, weekOf } from "./social-memory.mjs";
import { storyProfile } from "./social-manifest.mjs";

export { allowedClaims, briefMarkdown, competitorPhrases, NETWORKS, ngrams, norm, overlaps, SOURCES, topItems } from "./competitive-brief.mjs";

export class WatchError extends Error {}

export const CONTENT_TYPES = ["organic", "ads", "reels_shorts", "long_videos"];
export const DEFAULT_GRAPH_VERSION = "v24.0";
const SHORT_MAX_SECONDS = 180;
const X_WINDOW_DAYS = 7;
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
const DAY = 86400000;

// ---------- profile ----------

/** The profile's Parameters JSON and its Allowed claims (each bullet without its "(source: ...)" part). */
export function readProfile(path) {
  const text = readFileSync(path, "utf8");
  const heading = text.search(/^##\s+Parameters\b/m);
  if (heading < 0) throw new WatchError(`${path}: missing "## Parameters" section`);
  const match = text.slice(heading).match(/```json\s*\n([\s\S]*?)\n```/);
  if (!match) throw new WatchError(`${path}: the Parameters section needs a \`\`\`json block`);
  let params;
  try {
    params = JSON.parse(match[1]);
  } catch (error) {
    throw new WatchError(`${path}: invalid JSON in Parameters (${error.message})`);
  }
  return { params, claims: allowedClaims(text) };
}

/** Validated competitor_watch settings with defaults, or a WatchError listing every problem. */
export function watchConfig(params) {
  const raw = params?.competitor_watch;
  if (!raw || typeof raw !== "object") throw new WatchError('the profile Parameters have no "competitor_watch" object');
  const errors = [];
  const list = (key, allowed, fallback) => {
    const value = raw[key] ?? fallback;
    if (!Array.isArray(value)) return errors.push(`competitor_watch.${key} must be an array`), fallback;
    const bad = value.filter((v) => !allowed.includes(v));
    if (bad.length) errors.push(`competitor_watch.${key}: unknown ${bad.join(", ")} (allowed: ${allowed.join(", ")})`);
    return value.filter((v) => allowed.includes(v));
  };
  const int = (key, fallback, min, max) => {
    const value = raw[key] ?? fallback;
    if (!Number.isInteger(value) || value < min || value > max) errors.push(`competitor_watch.${key} must be an integer from ${min} to ${max}`);
    return value;
  };
  const competitors = Array.isArray(raw.competitors) ? raw.competitors : [];
  if (raw.competitors !== undefined && !Array.isArray(raw.competitors)) errors.push("competitor_watch.competitors must be an array");
  const names = new Set();
  competitors.forEach((competitor, index) => {
    if (!competitor?.name) errors.push(`competitor_watch.competitors[${index}].name is required`);
    else if (names.has(norm(competitor.name))) errors.push(`competitor_watch.competitors[${index}].name is repeated`);
    else names.add(norm(competitor.name));
    for (const network of Object.keys(competitor?.handles ?? {})) if (!NETWORKS.includes(network)) errors.push(`competitor_watch.competitors[${index}].handles.${network}: unknown network`);
  });
  const config = {
    language: raw.language ?? params.language ?? "pt-BR",
    timezone: params.timezone ?? "UTC",
    lookback_days: int("lookback_days", 7, 1, 90),
    max_items: int("max_items", 200, 1, 2000),
    max_items_per_source: int("max_items_per_source", 50, 1, 500),
    excerpt_chars: int("excerpt_chars", 200, 40, 500),
    output_dir: raw.output_dir ?? "docs/ai/competitive",
    networks: list("networks", NETWORKS, NETWORKS),
    content_types: list("content_types", CONTENT_TYPES, CONTENT_TYPES),
    keywords: Array.isArray(raw.keywords) ? raw.keywords.filter((k) => typeof k === "string" && k.trim()) : [],
    hashtags: Array.isArray(raw.hashtags) ? raw.hashtags.filter((k) => typeof k === "string" && k.trim()).map((tag) => tag.replace(/^#/, "")) : [],
    ad_reached_countries: raw.ad_reached_countries ?? ["BR"],
    region: raw.region ?? null,
    competitors: competitors.map((c) => ({ name: c.name, site: c.site ?? null, meta_page_id: c.meta_page_id ? String(c.meta_page_id) : null, threads_query: c.threads_query ?? null, handles: c.handles ?? {} })),
    inbox: raw.inbox ?? null,
    site_domains: Array.isArray(params.site_domains) ? params.site_domains : [],
    allow: Array.isArray(raw.allow) ? raw.allow.map(String) : [],
    deny: Array.isArray(raw.deny) ? raw.deny.map(String) : [],
    discovery: discoveryConfig(raw.discovery, errors),
  };
  for (const key of ["allow", "deny"]) if (raw[key] !== undefined && !Array.isArray(raw[key])) errors.push(`competitor_watch.${key} must be an array of names, domains, or handles`);
  if (!competitors.length && !config.keywords.length && !config.hashtags.length && !config.inbox && !config.discovery.enabled) errors.push("competitor_watch needs competitors, keywords, hashtags, an inbox, or discovery");
  if (config.discovery.enabled && !config.keywords.length && !config.hashtags.length && !config.discovery.queries.length && !config.discovery.description) errors.push("competitor_watch.discovery needs keywords, hashtags, discovery.queries, or discovery.description to search with");
  if (raw.keywords !== undefined && !Array.isArray(raw.keywords)) errors.push("competitor_watch.keywords must be an array");
  if (!Array.isArray(config.ad_reached_countries) || !config.ad_reached_countries.length) errors.push("competitor_watch.ad_reached_countries must be a non-empty array of ISO country codes");
  if (config.inbox !== null && typeof config.inbox !== "string" && !Array.isArray(config.inbox)) errors.push("competitor_watch.inbox must be a folder path or a list of entries");
  if (errors.length) throw new WatchError(errors.join("\n"));
  return config;
}

export const DISCOVERY_WEIGHTS = { niche_fit: 0.4, audience_overlap: 0.2, recency: 0.2, activity: 0.2 };

/** Discovery settings with defaults; problems go to errors. */
export function discoveryConfig(raw = {}, errors = []) {
  const d = raw ?? {};
  const num = (key, fallback, min, max) => {
    const value = d[key] ?? fallback;
    if (typeof value !== "number" || Number.isNaN(value) || value < min || value > max) errors.push(`competitor_watch.discovery.${key} must be a number from ${min} to ${max}`);
    return value;
  };
  const weights = { ...DISCOVERY_WEIGHTS, ...(d.weights ?? {}) };
  if (Object.values(weights).some((w) => typeof w !== "number" || w < 0) || Object.values(weights).reduce((a, b) => a + b, 0) <= 0) errors.push("competitor_watch.discovery.weights must be non-negative numbers with a positive sum");
  const config = {
    enabled: d.enabled ?? true,
    description: d.description ?? null,
    queries: Array.isArray(d.queries) ? d.queries.filter((q) => typeof q === "string" && q.trim()) : [],
    audience_terms: Array.isArray(d.audience_terms) ? d.audience_terms.filter((q) => typeof q === "string" && q.trim()) : [],
    ignore_domains: Array.isArray(d.ignore_domains) ? d.ignore_domains : [],
    max_queries: num("max_queries", 10, 1, 50),
    max_hashtags: num("max_hashtags", 5, 0, 30),
    threshold: num("threshold", 0.6, 0, 1),
    min_sources: num("min_sources", 2, 1, 6),
    drop_below: num("drop_below", 0.4, 0, 1),
    stale_days: num("stale_days", 60, 7, 365),
    max_competitors: num("max_competitors", 15, 1, 100),
    fetch_sites: d.fetch_sites ?? true,
    app_stores: d.app_stores ?? true,
    weights,
  };
  if (config.drop_below > config.threshold) errors.push("competitor_watch.discovery.drop_below must not exceed threshold");
  return config;
}

/** Whether a deny or allow entry (name, domain, or @handle) matches a competitor; `key` is the form names are compared in. */
export function listMatches(entries, competitor, key = nameKey) {
  const domain = competitor.domain ?? (competitor.site ? hostOf(competitor.site) : null);
  const handles = Object.values(competitor.handles ?? {}).map((h) => norm(String(h).replace(/^@/, "")));
  return entries.some((entry) => {
    const e = norm(entry);
    if (!e) return false;
    if (e.startsWith("@")) return handles.includes(e.slice(1));
    if (domain && (domain === e.replace(/^www\./, "") || domain.endsWith(`.${e}`))) return true;
    return key(competitor.name) === key(entry) || handles.includes(e);
  });
}

/** Host of a URL without www., or null. */
export function hostOf(url) {
  try {
    return new URL(/^https?:\/\//.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** The profile pins that its deny list leaves. Both are written in the profile, so "C#" does not deny "C". */
export const watchedPins = (config) => config.competitors.filter((c) => !listMatches(config.deny, c, norm));

/**
 * The competitors to collect: the profile pins plus the registry's active competitors, minus the deny list.
 * Each has origin "pinned" or "discovered" and, for discovered ones, the registry confidence.
 */
export function effectiveCompetitors(config, registry) {
  const pinned = watchedPins(config).map((c) => ({ ...c, origin: "pinned" }));
  const names = new Set(pinned.map((c) => nameKey(c.name)));
  const domains = new Set(pinned.map((c) => (c.site ? hostOf(c.site) : null)).filter(Boolean));
  const discovered = (registry?.competitors ?? [])
    .filter((c) => c.status === "active" && !listMatches(config.deny, c) && !names.has(nameKey(c.name)) && !(c.domain && domains.has(c.domain)))
    .map((c) => ({ name: c.name, site: c.site ?? (c.domain ? `https://${c.domain}` : null), meta_page_id: c.meta_page_id ?? null, threads_query: null, handles: c.handles ?? {}, origin: "discovered", confidence: c.confidence ?? null }));
  return [...pinned, ...discovered];
}

// ---------- helpers ----------

/** A short excerpt: whitespace collapsed, at most `max` characters, cut at a word with an ellipsis. */
export function excerpt(text, max) {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function networkOf(url) {
  let host;
  try {
    host = new URL(url).hostname.replace(/^www\.|^m\./, "");
  } catch {
    return "web";
  }
  if (/(^|\.)(facebook\.com|fb\.com|fb\.watch)$/.test(host)) return "facebook";
  if (/(^|\.)instagram\.com$/.test(host)) return "instagram";
  if (/(^|\.)(youtube\.com|youtu\.be)$/.test(host)) return "youtube";
  if (/(^|\.)(x\.com|twitter\.com)$/.test(host)) return "x";
  if (/(^|\.)threads\.(net|com)$/.test(host)) return "threads";
  if (/(^|\.)linkedin\.com$/.test(host)) return "linkedin";
  return "web";
}

/** ISO 8601 duration (PT1M5S) in seconds. */
export function durationSeconds(iso) {
  const m = String(iso ?? "").match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return null;
  return Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
}

const contentTypeOf = (format, source) => (format === "ad" ? "ads" : format === "reel" || format === "short" ? "reels_shorts" : format === "video" && source === "youtube" ? "long_videos" : "organic");

function competitorByHandle(config, network, handle) {
  const wanted = norm(String(handle ?? "").replace(/^@/, ""));
  return config.competitors.find((c) => norm(String(c.handles?.[network] ?? "").replace(/^@/, "")) === wanted)?.name ?? null;
}

/** Fetch JSON; errors carry the status and the API's message, never the URL (it may hold a token). */
export async function getJson(fetchImpl, url, label) {
  const response = await fetchImpl(url, { headers: { accept: "application/json" } });
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const message = body?.error?.message ?? body?.detail ?? body?.title ?? body?.errors?.[0]?.message ?? "request failed";
    throw new WatchError(`${label}: HTTP ${response.status}: ${String(message).slice(0, 200)}`);
  }
  return body ?? {};
}

export const qs = (params) => Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");

function makeItem(config, fields) {
  const item = {
    id: fields.id,
    source: fields.source,
    network: fields.network,
    competitor: fields.competitor ?? null,
    query: fields.query ?? null,
    url: fields.url ?? null,
    published_at: fields.published_at ?? null,
    format: fields.format ?? "unknown",
    content_type: fields.content_type ?? contentTypeOf(fields.format, fields.source),
    title: fields.title ? excerpt(fields.title, Math.min(config.excerpt_chars, 120)) : null,
    excerpt: fields.text ? excerpt(fields.text, config.excerpt_chars) : null,
    metrics: Object.fromEntries(Object.entries(fields.metrics ?? {}).filter(([, v]) => Number.isFinite(v))),
    meta: fields.meta ?? {},
  };
  return item;
}

// ---------- sources ----------

/** Meta Ad Library API (ads_archive): ads by the competitors' Page ids and by keyword. */
export async function collectMetaAds(config, { env, fetchImpl, since, now }) {
  const token = env.META_AD_LIBRARY_TOKEN;
  if (!token) return { skipped: "META_AD_LIBRARY_TOKEN is not set" };
  if (!config.content_types.includes("ads")) return { skipped: "content_types has no ads" };
  const platforms = ["facebook", "instagram", "threads"].filter((p) => config.networks.includes(p));
  if (!platforms.length) return { skipped: "networks has no facebook, instagram, or threads" };
  const version = env.FACEBOOK_GRAPH_VERSION || DEFAULT_GRAPH_VERSION;
  const fields = "id,ad_creation_time,ad_creative_bodies,ad_creative_link_titles,ad_delivery_start_time,ad_delivery_stop_time,languages,page_id,page_name,publisher_platforms";
  const base = { access_token: token, ad_type: "ALL", ad_active_status: "ALL", ad_delivery_date_min: since.toISOString().slice(0, 10), ad_reached_countries: JSON.stringify(config.ad_reached_countries), publisher_platforms: JSON.stringify(platforms.map((p) => p.toUpperCase())), fields, limit: Math.min(config.max_items_per_source, 100) };
  const pageIds = config.competitors.filter((c) => c.meta_page_id).map((c) => c.meta_page_id);
  const queries = [];
  for (let i = 0; i < pageIds.length; i += 10) queries.push({ label: `pages ${pageIds.slice(i, i + 10).join(",")}`, params: { search_page_ids: JSON.stringify(pageIds.slice(i, i + 10)) } });
  for (const term of [...config.keywords, ...config.hashtags]) queries.push({ label: `keyword "${term}"`, query: term, params: { search_terms: term.slice(0, 100) } });
  if (!queries.length) return { skipped: "no competitor has meta_page_id and there are no keywords" };
  const items = [];
  const errors = [];
  for (const q of queries) {
    let url = `https://graph.facebook.com/${version}/ads_archive?${qs({ ...base, ...q.params })}`;
    let count = 0;
    try {
      while (url && count < config.max_items_per_source) {
        const body = await getJson(fetchImpl, url, `meta_ads ${q.label}`);
        for (const ad of body.data ?? []) {
          if (count >= config.max_items_per_source) break;
          count += 1;
          const adPlatforms = (ad.publisher_platforms ?? []).map((p) => String(p).toLowerCase());
          const competitor = config.competitors.find((c) => c.meta_page_id && c.meta_page_id === String(ad.page_id))?.name ?? null;
          const stop = ad.ad_delivery_stop_time ? new Date(ad.ad_delivery_stop_time) : null;
          items.push(makeItem(config, {
            id: `meta_ads:${ad.id}`,
            source: "meta_ads",
            network: adPlatforms.find((p) => platforms.includes(p)) ?? adPlatforms[0] ?? "facebook",
            competitor,
            query: competitor ? null : q.query ?? null,
            // Public Ad Library link; ad_snapshot_url is never stored because it carries the access token.
            url: `https://www.facebook.com/ads/library/?id=${encodeURIComponent(ad.id)}`,
            published_at: ad.ad_delivery_start_time ?? ad.ad_creation_time ?? null,
            format: "ad",
            text: ad.ad_creative_bodies?.[0],
            title: ad.ad_creative_link_titles?.[0],
            meta: { page_name: ad.page_name ?? null, platforms: adPlatforms, active: !stop || stop > now, variants: ad.ad_creative_bodies?.length ?? 0, languages: ad.languages ?? [] },
          }));
        }
        url = body.paging?.next ?? null;
      }
    } catch (error) {
      errors.push(error.message);
    }
  }
  return { items, errors };
}

const IG_FORMATS = { REELS: "reel", CAROUSEL_ALBUM: "carousel", VIDEO: "video", IMAGE: "image" };

/** Instagram Graph API business discovery: recent media of public business or creator accounts. */
export async function collectInstagram(config, { env, fetchImpl, since }) {
  const userId = env.INSTAGRAM_USER_ID;
  const token = env.INSTAGRAM_DISCOVERY_TOKEN || env.FACEBOOK_PAGE_ACCESS_TOKEN;
  if (!config.networks.includes("instagram")) return { skipped: "networks has no instagram" };
  if (!userId || !token) return { skipped: "INSTAGRAM_USER_ID and INSTAGRAM_DISCOVERY_TOKEN (or FACEBOOK_PAGE_ACCESS_TOKEN) are not set" };
  const targets = config.competitors.filter((c) => c.handles?.instagram);
  if (!targets.length) return { skipped: "no competitor has an instagram handle" };
  const version = env.FACEBOOK_GRAPH_VERSION || DEFAULT_GRAPH_VERSION;
  const limit = Math.min(config.max_items_per_source, 100);
  const items = [];
  const errors = [];
  const accounts = {};
  for (const competitor of targets) {
    const username = String(competitor.handles.instagram).replace(/^@/, "");
    const fields = `business_discovery.username(${username}){username,followers_count,media_count,media.limit(${limit}){id,caption,comments_count,like_count,media_type,media_product_type,permalink,timestamp,view_count}}`;
    try {
      const body = await getJson(fetchImpl, `https://graph.facebook.com/${version}/${encodeURIComponent(userId)}?${qs({ fields, access_token: token })}`, `instagram @${username}`);
      const account = body.business_discovery ?? {};
      accounts[competitor.name] = { followers: account.followers_count ?? null, media_count: account.media_count ?? null };
      for (const media of account.media?.data ?? []) {
        if (media.timestamp && new Date(media.timestamp) < since) continue;
        const format = media.media_product_type === "REELS" ? "reel" : IG_FORMATS[media.media_type] ?? "post";
        items.push(makeItem(config, {
          id: `instagram:${media.id}`,
          source: "instagram",
          network: "instagram",
          competitor: competitor.name,
          url: media.permalink ?? null,
          published_at: media.timestamp ?? null,
          format,
          text: media.caption,
          metrics: { likes: media.like_count, comments: media.comments_count, views: media.view_count },
        }));
      }
    } catch (error) {
      errors.push(error.message);
    }
  }
  return { items, errors, accounts };
}

/** YouTube Data API v3: channel uploads (channels.list forHandle, playlistItems.list) and keyword search (search.list). */
export async function collectYouTube(config, { env, fetchImpl, since }) {
  const key = env.YOUTUBE_API_KEY || env.GOOGLE_API_KEY;
  if (!config.networks.includes("youtube")) return { skipped: "networks has no youtube" };
  if (!config.content_types.includes("reels_shorts") && !config.content_types.includes("long_videos")) return { skipped: "content_types has no reels_shorts or long_videos" };
  if (!key) return { skipped: "YOUTUBE_API_KEY (or GOOGLE_API_KEY) is not set" };
  const api = "https://www.googleapis.com/youtube/v3";
  const max = Math.min(config.max_items_per_source, 50);
  const errors = [];
  const accounts = {};
  const found = [];
  for (const competitor of config.competitors.filter((c) => c.handles?.youtube)) {
    const handle = String(competitor.handles.youtube);
    try {
      const channels = await getJson(fetchImpl, `${api}/channels?${qs({ part: "contentDetails,statistics", forHandle: handle.startsWith("@") ? handle : `@${handle}`, key })}`, `youtube ${handle}`);
      const channel = channels.items?.[0];
      if (!channel) throw new WatchError(`youtube ${handle}: channel not found`);
      accounts[competitor.name] = { subscribers: channel.statistics?.hiddenSubscriberCount ? null : Number(channel.statistics?.subscriberCount ?? NaN) || null };
      const uploads = channel.contentDetails?.relatedPlaylists?.uploads;
      if (!uploads) continue;
      const list = await getJson(fetchImpl, `${api}/playlistItems?${qs({ part: "contentDetails", playlistId: uploads, maxResults: max, key })}`, `youtube ${handle} uploads`);
      for (const entry of list.items ?? []) {
        const at = entry.contentDetails?.videoPublishedAt;
        if (at && new Date(at) >= since) found.push({ id: entry.contentDetails.videoId, competitor: competitor.name });
      }
    } catch (error) {
      errors.push(error.message);
    }
  }
  for (const term of [...config.keywords, ...config.hashtags.map((tag) => `#${tag}`)]) {
    try {
      const search = await getJson(fetchImpl, `${api}/search?${qs({ part: "snippet", q: term, type: "video", order: "date", publishedAfter: since.toISOString(), maxResults: max, relevanceLanguage: config.language.slice(0, 2), regionCode: config.region, key })}`, `youtube search "${term}"`);
      for (const result of search.items ?? []) if (result.id?.videoId && !found.some((f) => f.id === result.id.videoId)) found.push({ id: result.id.videoId, competitor: null, query: term });
    } catch (error) {
      errors.push(error.message);
    }
  }
  const items = [];
  for (let i = 0; i < found.length; i += 50) {
    const batch = found.slice(i, i + 50);
    try {
      const videos = await getJson(fetchImpl, `${api}/videos?${qs({ part: "snippet,contentDetails,statistics", id: batch.map((f) => f.id).join(","), key })}`, "youtube videos");
      for (const video of videos.items ?? []) {
        const origin = batch.find((f) => f.id === video.id);
        const seconds = durationSeconds(video.contentDetails?.duration);
        const format = seconds !== null && seconds <= SHORT_MAX_SECONDS ? "short" : "video";
        const competitor = origin.competitor;
        items.push(makeItem(config, {
          id: `youtube:${video.id}`,
          source: "youtube",
          network: "youtube",
          competitor,
          query: competitor ? null : origin.query ?? null,
          url: `https://www.youtube.com/watch?v=${video.id}`,
          published_at: video.snippet?.publishedAt ?? null,
          format,
          title: video.snippet?.title,
          text: video.snippet?.description,
          metrics: { views: Number(video.statistics?.viewCount ?? NaN), likes: Number(video.statistics?.likeCount ?? NaN), comments: Number(video.statistics?.commentCount ?? NaN) },
          meta: { channel: video.snippet?.channelTitle ?? null, duration_seconds: seconds },
        }));
      }
    } catch (error) {
      errors.push(error.message);
    }
  }
  return { items: items.filter((item) => config.content_types.includes(item.content_type)), errors, accounts };
}

/** X API v2 recent search (last 7 days): posts from the competitors' handles and by keyword or hashtag. */
export async function collectX(config, { env, fetchImpl, since, now }) {
  const token = env.X_BEARER_TOKEN;
  if (!config.networks.includes("x")) return { skipped: "networks has no x" };
  if (!config.content_types.includes("organic")) return { skipped: "content_types has no organic" };
  if (!token) return { skipped: "X_BEARER_TOKEN is not set" };
  const floor = new Date(now.getTime() - X_WINDOW_DAYS * DAY + 60000);
  const start = since < floor ? floor : since;
  const warnings = since < floor ? [`x: recent search covers only the last ${X_WINDOW_DAYS} days; window starts ${start.toISOString()}`] : [];
  const lang = config.language.slice(0, 2);
  const queries = [
    ...config.competitors.filter((c) => c.handles?.x).map((c) => ({ q: `from:${String(c.handles.x).replace(/^@/, "")} -is:retweet`, competitor: c.name })),
    ...config.keywords.map((k) => ({ q: `"${k.replace(/"/g, "")}" -is:retweet lang:${lang}`, query: k })),
    ...config.hashtags.map((tag) => ({ q: `#${tag} -is:retweet lang:${lang}`, query: `#${tag}` })),
  ];
  if (!queries.length) return { skipped: "no competitor has an x handle and there are no keywords" };
  const items = [];
  const errors = [];
  for (const query of queries) {
    try {
      const url = `https://api.x.com/2/tweets/search/recent?${qs({ query: query.q, start_time: start.toISOString(), max_results: Math.max(10, Math.min(config.max_items_per_source, 100)), "tweet.fields": "created_at,public_metrics,lang,author_id", expansions: "author_id", "user.fields": "username" })}`;
      const response = await fetchImpl(url, { headers: { accept: "application/json", authorization: `Bearer ${token}` } });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new WatchError(`x "${query.q}": HTTP ${response.status}: ${String(body?.detail ?? body?.title ?? "request failed").slice(0, 200)}`);
      const users = new Map((body.includes?.users ?? []).map((u) => [u.id, u.username]));
      for (const post of (body.data ?? []).slice(0, config.max_items_per_source)) {
        const username = users.get(post.author_id) ?? null;
        const metrics = post.public_metrics ?? {};
        const competitor = query.competitor ?? (username ? competitorByHandle(config, "x", username) : null);
        items.push(makeItem(config, {
          id: `x:${post.id}`,
          source: "x",
          network: "x",
          competitor,
          query: competitor ? null : query.query ?? null,
          url: `https://x.com/${username ?? "i/web"}/status/${post.id}`,
          published_at: post.created_at ?? null,
          format: "post",
          text: post.text,
          metrics: { likes: metrics.like_count, comments: metrics.reply_count, reposts: metrics.retweet_count ?? metrics.repost_count, quotes: metrics.quote_count, views: metrics.impression_count },
        }));
      }
    } catch (error) {
      errors.push(error.message);
    }
  }
  return { items, errors, warnings };
}

const THREADS_FORMATS = { TEXT_POST: "post", IMAGE: "image", VIDEO: "video", CAROUSEL_ALBUM: "carousel" };

/** Threads API keyword search: public posts by keyword or topic tag, optionally from one author. */
export async function collectThreads(config, { env, fetchImpl, since }) {
  const token = env.THREADS_ACCESS_TOKEN;
  if (!config.networks.includes("threads")) return { skipped: "networks has no threads" };
  if (!config.content_types.includes("organic")) return { skipped: "content_types has no organic" };
  if (!token) return { skipped: "THREADS_ACCESS_TOKEN is not set" };
  const queries = [
    ...config.competitors.filter((c) => c.handles?.threads).map((c) => ({ q: c.threads_query ?? c.name, author: String(c.handles.threads).replace(/^@/, ""), competitor: c.name })),
    ...config.keywords.map((k) => ({ q: k, query: k })),
    ...config.hashtags.map((tag) => ({ q: tag, mode: "TAG", query: `#${tag}` })),
  ];
  if (!queries.length) return { skipped: "no competitor has a threads handle and there are no keywords" };
  const items = [];
  const errors = [];
  for (const query of queries) {
    try {
      const url = `https://graph.threads.com/v1.0/keyword_search?${qs({ q: query.q, search_type: "RECENT", search_mode: query.mode, author_username: query.author, since: Math.floor(since.getTime() / 1000), limit: Math.min(config.max_items_per_source, 100), fields: "id,text,media_type,permalink,timestamp,username,is_reply,is_quote_post", access_token: token })}`;
      const body = await getJson(fetchImpl, url, `threads "${query.q}"`);
      for (const post of body.data ?? []) {
        if (post.is_reply) continue;
        const competitor = query.competitor ?? competitorByHandle(config, "threads", post.username);
        items.push(makeItem(config, {
          id: `threads:${post.id}`,
          source: "threads",
          network: "threads",
          competitor,
          query: competitor ? null : query.query ?? null,
          url: post.permalink ?? null,
          published_at: post.timestamp ?? null,
          format: THREADS_FORMATS[post.media_type] ?? "post",
          content_type: "organic",
          text: post.text,
          meta: { username: post.username ?? null },
        }));
      }
    } catch (error) {
      errors.push(error.message);
    }
  }
  return { items, errors };
}

function inboxEntriesFromFolder(folder, root) {
  const entries = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      if (name.startsWith(".")) continue;
      const path = join(dir, name);
      const stats = statSync(path);
      if (stats.isDirectory()) {
        walk(path);
        continue;
      }
      const sub = relative(folder, dir);
      const competitorHint = sub ? sub.split(/[\\/]/)[0] : null;
      const ext = extname(name).toLowerCase();
      const seen = stats.mtime.toISOString();
      if (IMAGE_EXT.has(ext)) entries.push({ screenshot: relative(root, path), competitor: competitorHint, seen_at: seen });
      else if (ext === ".json") {
        const data = JSON.parse(readFileSync(path, "utf8"));
        for (const entry of Array.isArray(data) ? data : [data]) entries.push({ competitor: competitorHint, seen_at: seen, ...entry });
      } else if (ext === ".md" || ext === ".txt") {
        for (const line of readFileSync(path, "utf8").split("\n")) {
          const url = line.match(/https?:\/\/\S+/)?.[0]?.replace(/[)>\].,]+$/, "");
          if (!url) continue;
          const note = line.replace(url, "").replace(/^\s*[-*]\s*/, "").replace(/^[\s|:–-]+|[\s|:–-]+$/g, "");
          entries.push({ url, note: note || null, competitor: competitorHint, seen_at: seen });
        }
      }
    }
  };
  walk(folder);
  return entries;
}

/** Manual inbox: links and screenshots a person forwarded, from a folder or a list in the profile. */
export function collectInbox(config, { root, since }) {
  if (!config.inbox) return { skipped: "no inbox configured" };
  let entries;
  if (Array.isArray(config.inbox)) entries = config.inbox;
  else {
    const folder = resolve(root, config.inbox);
    if (!existsSync(folder)) return { skipped: `inbox folder ${config.inbox} does not exist` };
    entries = inboxEntriesFromFolder(folder, root);
  }
  const slugs = new Map(config.competitors.map((c) => [norm(c.name).replace(/[^a-z0-9]+/g, "-"), c.name]));
  const items = [];
  const errors = [];
  entries.forEach((entry, index) => {
    if (!entry?.url && !entry?.screenshot) return errors.push(`inbox entry ${index}: needs url or screenshot`);
    const seen = entry.seen_at ?? entry.published_at ?? null;
    if (seen && new Date(seen) < since) return;
    const hint = entry.competitor ? norm(entry.competitor).replace(/[^a-z0-9]+/g, "-") : null;
    const competitor = hint ? slugs.get(hint) ?? config.competitors.find((c) => norm(c.name) === norm(entry.competitor))?.name ?? null : null;
    const network = entry.network ?? (entry.url ? networkOf(entry.url) : "web");
    if (NETWORKS.includes(network) && !config.networks.includes(network)) return;
    items.push(makeItem(config, {
      id: `inbox:${entry.id ?? (entry.url || entry.screenshot)}`,
      source: "inbox",
      network,
      competitor,
      url: entry.url ?? null,
      published_at: entry.published_at ?? null,
      format: entry.format ?? (entry.screenshot ? "screenshot" : "unknown"),
      content_type: entry.content_type ?? (entry.format ? contentTypeOf(entry.format, network === "youtube" ? "youtube" : "inbox") : "organic"),
      text: entry.note ?? entry.excerpt ?? null,
      meta: { screenshot: entry.screenshot ?? null, seen_at: seen, forwarded_by: entry.forwarded_by ?? null },
    }));
  });
  return { items, errors };
}

const COLLECTORS = { meta_ads: collectMetaAds, instagram: collectInstagram, youtube: collectYouTube, x: collectX, threads: collectThreads, inbox: collectInbox };

/** Runs every source; a source without credentials is skipped, a failing request is reported and the rest go on. */
export async function collect(baseConfig, { env = process.env, fetchImpl = fetch, now = new Date(), root = process.cwd(), collectors = COLLECTORS, registry = null } = {}) {
  const config = { ...baseConfig, competitors: effectiveCompetitors(baseConfig, registry) };
  const since = new Date(now.getTime() - config.lookback_days * DAY);
  const sources = {};
  const accounts = {};
  const warnings = [];
  let items = [];
  for (const name of SOURCES) {
    try {
      const result = await collectors[name](config, { env, fetchImpl, since, now, root });
      if (result.skipped) {
        sources[name] = { status: "skipped", reason: result.skipped, count: 0 };
        continue;
      }
      const kept = (result.items ?? []).filter((item) => config.content_types.includes(item.content_type));
      sources[name] = { status: result.errors?.length ? (kept.length ? "partial" : "error") : "ok", count: kept.length, errors: result.errors ?? [] };
      warnings.push(...(result.warnings ?? []));
      for (const [competitor, stats] of Object.entries(result.accounts ?? {})) accounts[competitor] = { ...accounts[competitor], [name]: stats };
      items.push(...kept);
    } catch (error) {
      sources[name] = { status: "error", count: 0, errors: [error.message] };
    }
  }
  const seen = new Set();
  items = items.filter((item) => {
    const key = item.url ?? item.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  items.sort((a, b) => String(b.published_at ?? b.meta?.seen_at ?? "").localeCompare(String(a.published_at ?? a.meta?.seen_at ?? "")));
  if (items.length > config.max_items) {
    warnings.push(`kept the ${config.max_items} most recent of ${items.length} items (max_items)`);
    items = items.slice(0, config.max_items);
  }
  const last = registry?.history?.at(-1);
  const discovery = registry ? { updated_at: registry.updated_at ?? null, added: last && new Date(last.at) >= since ? last.added : [], dropped: last && new Date(last.at) >= since ? last.dropped : [], active: config.competitors.filter((c) => c.origin === "discovered").length } : null;
  const competitors = config.competitors.map((c) => ({ name: c.name, site: c.site ?? null, origin: c.origin, confidence: c.confidence ?? null }));
  return { schema_version: 1, generated_at: now.toISOString(), window: { since: since.toISOString(), until: now.toISOString(), lookback_days: config.lookback_days }, sources, accounts, warnings, competitors, discovery, items };
}

// ---------- brief ----------

// ---------- ranking and patterns (profiles with social_memory) ----------

/** What the ranking needs from the profile: its pains and structures, or null when the profile keeps no memory. */
export function studyConfig(params) {
  if (!memoryConfig(params).enabled) return null;
  const story = storyProfile(params);
  return { pains: story.pains.filter((pain) => pain?.id), structures: Object.keys(story.structures) };
}

/** Lift of each collected item over the median of the same competitor, network, and format, by item id. */
export const rankCollection = (collection) => rankPieces(collection.items, collection.window.until, rankItems);

/** Checks the analysis of the ranked pieces: classification, anatomy, patterns, and suggested pains. */
function study(collection, analysis, { pains, structures, claimSet, warnings }) {
  const ranks = rankCollection(collection);
  const top = topItems(ranks);
  const byId = new Map(collection.items.map((item) => [item.id, item]));
  const notes = new Map(Object.entries(analysis.items ?? {}).filter(([id]) => byId.has(id)));
  const known = { pain: pains.map((pain) => pain.id), structure: structures };
  const studied = new Map();
  for (const item of collection.items) {
    const note = notes.get(item.id);
    const entry = { ranking: ranks.get(item.id), pain: null, structure: null, anatomy: null };
    studied.set(item.id, entry);
    if (!note) continue;
    for (const key of ["pain", "structure"]) {
      if (note[key] === undefined) warnings.push(`analysis.items.${item.id}: no ${key}; use an id of the profile, or null when none fits`);
      else if (note[key] !== null && !known[key].includes(note[key])) warnings.push(`analysis.items.${item.id}: unknown ${key} ${JSON.stringify(note[key])}, ignored`);
      else entry[key] = note[key];
    }
    const anatomy = {};
    for (const key of ANATOMY_KEYS) {
      const text = note.anatomy?.[key];
      if (text === undefined || text === null || text === "") continue;
      if (overlaps([item.excerpt, item.title].filter(Boolean), [{ where: key, text }]).length) warnings.push(`analysis.items.${item.id}.anatomy.${key}: repeats the competitor's words, dropped; describe it in your own`);
      else anatomy[key] = excerpt(text, 120);
    }
    if (Object.keys(anatomy).length) entry.anatomy = anatomy;
  }
  for (const id of analysis.items ? top : []) {
    const missing = ANATOMY_KEYS.filter((key) => !Object.hasOwn(notes.get(id)?.anatomy ?? {}, key));
    if (missing.length) warnings.push(`analysis.items.${id}: top piece without anatomy.${missing.join(", ")} (null when the piece has none)`);
  }

  const theirs = competitorPhrases({ items: collection.items });
  const described = [...theirs, ...[...studied.values()].flatMap((entry) => Object.values(entry.anatomy ?? {})), ...[...notes.values()].flatMap((note) => [note.hook, note.offer]).filter(Boolean)];
  const evidenceOf = (entry) => {
    const ids = Array.isArray(entry.evidence) ? entry.evidence : [];
    const unknown = ids.filter((id) => !byId.has(id));
    const reasons = unknown.length ? [`cites unknown items ${unknown.join(", ")}`] : [];
    const evidence = ids.filter((id) => byId.has(id)).map((id) => ({ item: id, ...ranks.get(id) }));
    if (!evidence.some(({ lift }) => lift > 1)) reasons.push("no evidence item is above its median");
    return { evidence, reasons };
  };
  const reuse = (phrases, text) => overlaps(phrases, [{ where: "", text }]).slice(0, 1).map(({ phrase }) => `reuses competitor phrase "${phrase}"`);
  const claimOf = (claim) => claimSet.get(norm(claim)) ?? claim ?? null;
  const badClaim = (claim) => (claimSet.has(norm(claim)) ? [] : [`claim "${claim ?? ""}" is not an Allowed claim of the profile`]);
  const split = (list) => ({ kept: list.filter((entry) => !entry.reasons.length).map(({ reasons, ...entry }) => entry), rejected: list.filter((entry) => entry.reasons.length) });

  const patterns = split((analysis.patterns ?? []).map((entry, index) => {
    const { evidence, reasons } = evidenceOf(entry);
    if (!entry.pattern) reasons.push("no pattern");
    if (!entry.adapt) reasons.push("no adapt: say how our posts can use it");
    if (entry.claim != null) reasons.push(...badClaim(entry.claim));
    else if (FIGURE.test(`${entry.pattern ?? ""} ${entry.adapt ?? ""}`)) reasons.push("has a number, percentage, or price and no claim");
    reasons.push(...reuse(theirs, entry.pattern ?? ""), ...reuse(described, entry.adapt ?? ""));
    return { id: entry.id ?? `p-${index + 1}`, pattern: entry.pattern ?? null, adapt: entry.adapt ?? null, claim: claimOf(entry.claim), evidence, reasons };
  }));
  const suggestions = split((analysis.pain_suggestions ?? []).map((entry) => {
    const { evidence, reasons } = evidenceOf(entry);
    if (!entry.statement) reasons.push("no statement");
    if (pains.some((pain) => norm(pain.statement) === norm(entry.statement))) reasons.push("the profile already lists this pain");
    reasons.push(...badClaim(entry.claim), ...reuse(described, entry.statement ?? ""));
    return { statement: entry.statement ?? null, claim: claimOf(entry.claim), evidence, reasons };
  }));
  return { studied, sections: { top_items: top, patterns: patterns.kept, rejected_patterns: patterns.rejected, pain_suggestions: suggestions.kept, rejected_pain_suggestions: suggestions.rejected } };
}

/**
 * The week's competitor pieces as a weekly file of the social memory: links, counts, and our own words, no excerpts.
 * An item that would make the file invalid is left out with a warning, so one bad entry never costs the week.
 */
export function weeklyMemory(brief, timeZone) {
  const warnings = [];
  const items = new Map();
  for (const item of brief.competitors.flatMap((competitor) => competitor.observations)) {
    const at = postTime(item.published_at);
    if (item.published_at != null && !Number.isFinite(at)) warnings.push(`memory: ${item.id}: published_at is not a date, recorded without one`);
    const entry = { id: item.id, account: item.competitor, network: item.network, format: item.format, url: item.url, published_at: Number.isFinite(at) ? new Date(at).toISOString() : null, measured_at: brief.window.until, metrics: item.metrics, pain: item.pain, structure: item.structure, anatomy: item.anatomy };
    const problems = itemProblems(entry, "competitors");
    if (items.has(item.id)) warnings.push(`memory: ${item.id}: repeated id, left out`);
    else if (problems.length) warnings.push(`memory: ${item.id}: left out (${problems.join("; ")})`);
    else items.set(item.id, entry);
  }
  return { doc: { schema_version: MEMORY_SCHEMA, kind: "competitors", week: weekOf(new Date(brief.window.until), timeZone), items: [...items.values()] }, warnings };
}

/**
 * The competitive brief from a collection and the agent's analysis ({ items: {<id>: {hook, offer, theme}}, themes,
 * gaps, counter_angles }). Counter-angles whose claim is not an Allowed claim, that answer no collected item, or that
 * reuse a competitor phrase are moved to rejected_angles with the reason. With `ranking` (studyConfig: only profiles
 * with social_memory) each item also gets its ranking, pain, structure, and anatomy, and the brief its top items,
 * patterns, and suggested pains.
 */
export function buildBrief(collection, analysis, { config, claims, now = new Date(), ranking = null }) {
  const a = analysis ?? {};
  const warnings = [...(collection.warnings ?? [])];
  const ids = new Set(collection.items.map((item) => item.id));
  for (const id of Object.keys(a.items ?? {})) if (!ids.has(id)) warnings.push(`analysis.items.${id}: not in the collection, ignored`);
  const claimSet = new Map(claims.map((claim) => [norm(claim), claim]));
  const learned = ranking ? study(collection, a, { ...ranking, claimSet, warnings }) : null;
  const annotate = (item) => {
    const note = a.items?.[item.id] ?? {};
    return { ...item, hook: note.hook ? excerpt(note.hook, 120) : null, offer: note.offer ? excerpt(note.offer, 120) : null, theme: note.theme ?? null, ...learned?.studied.get(item.id) };
  };
  const items = collection.items.map(annotate);
  const roster = collection.competitors ?? config.competitors.map((c) => ({ name: c.name, site: c.site ?? null, origin: "pinned", confidence: null }));
  const competitors = roster.map(({ name, site, origin, confidence }) => {
    const own = items.filter((item) => item.competitor === name);
    return {
      name,
      site,
      origin,
      confidence,
      accounts: collection.accounts?.[name] ?? {},
      ...competitorStats(own, collection.window.lookback_days),
    };
  });
  const unattributed = items.filter((item) => !item.competitor);
  const phrases = competitorPhrases({ items });
  const counter_angles = [];
  const rejected_angles = [];
  (a.counter_angles ?? []).forEach((angle, index) => {
    const id = angle.id ?? `ca-${index + 1}`;
    const answers = Array.isArray(angle.answers) ? angle.answers : [];
    const reasons = [];
    if (!angle.angle) reasons.push("no angle");
    if (!claimSet.has(norm(angle.claim))) reasons.push(`claim "${angle.claim ?? ""}" is not an Allowed claim of the profile`);
    if (!answers.length) reasons.push("answers no collected item");
    const unknown = answers.filter((answer) => !ids.has(answer));
    if (unknown.length) reasons.push(`answers unknown items ${unknown.join(", ")}`);
    const reused = overlaps(phrases, [{ where: id, text: `${angle.angle ?? ""} ${angle.hook_idea ?? ""}` }]);
    if (reused.length) reasons.push(`reuses competitor phrase "${reused[0].phrase}"`);
    const entry = { id, angle: angle.angle ?? null, claim: claimSet.get(norm(angle.claim)) ?? angle.claim ?? null, answers, format: angle.format ?? null, network: angle.network ?? null, timing: angle.timing ?? null, hook_idea: angle.hook_idea ?? null };
    if (reasons.length) rejected_angles.push({ ...entry, reasons });
    else counter_angles.push({ ...entry, competitors: [...new Set(answers.map((answer) => items.find((item) => item.id === answer)?.competitor ?? "keyword"))] });
  });
  const validDays = Math.max(config.lookback_days, 7);
  return {
    schema_version: 1,
    generated_at: now.toISOString(),
    valid_until: new Date(now.getTime() + validDays * DAY).toISOString(),
    language: config.language,
    window: collection.window,
    status: analysis ? "analyzed" : "stats-only",
    sources: collection.sources,
    warnings,
    competitors,
    unattributed,
    discovery: collection.discovery ?? null,
    themes: (a.themes ?? []).map((theme) => ({ theme: theme.theme, competitors: theme.competitors ?? [], evidence: (theme.evidence ?? []).filter((id) => ids.has(id)) })),
    gaps: (a.gaps ?? []).map((gap) => ({ gap: gap.gap, evidence: (gap.evidence ?? []).filter((id) => ids.has(id)) })),
    counter_angles,
    rejected_angles,
    ...learned?.sections,
    rules: BRIEF_RULES,
  };
}

/** Local calendar date (YYYY-MM-DD) of an instant in a time zone. */
export function localDate(now, timeZone) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Writes <out>/<date>/brief.{json,md} and <out>/latest.{json,md}; returns the paths. */
export function writeBrief(brief, outDir, timeZone) {
  const day = join(outDir, localDate(new Date(brief.generated_at), timeZone));
  mkdirSync(day, { recursive: true });
  const json = `${JSON.stringify(brief, null, 2)}\n`;
  const md = briefMarkdown(brief);
  const paths = { json: join(day, "brief.json"), markdown: join(day, "brief.md"), latest_json: join(outDir, "latest.json"), latest_markdown: join(outDir, "latest.md") };
  writeFileSync(paths.json, json);
  writeFileSync(paths.markdown, md);
  writeFileSync(paths.latest_json, json);
  writeFileSync(paths.latest_markdown, md);
  return paths;
}

/** The copy of a batch manifest's items (caption, description, title, first comment) as overlap targets. */
export function manifestTexts(manifest) {
  return (manifest.items ?? []).flatMap((item) => [
    ["title", item.title],
    ["caption", item.caption],
    ["description", item.description],
    ["first_comment", item.options?.first_comment],
  ].filter(([, text]) => text).map(([field, text]) => ({ where: `${item.id}.${field}`, text })));
}

// ---------- CLI ----------

export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return false;
  }
}

const USAGE = "usage: competitor-watch.mjs config --profile <md> | collect --profile <md> [--out <items.json>] [--registry <competitors.json>] [--now ISO] | rank --profile <md> --items <items.json> | build --profile <md> --items <items.json> [--analysis <analysis.json>] [--out-dir <dir>] [--now ISO] | overlap --brief <brief.json> (--manifest <manifest.json> | --text <file|->) [--n 5]\n";

export async function main(argv, { out = process.stdout, err = process.stderr, env = process.env, fetchImpl = fetch, root = process.cwd(), stdin = () => readFileSync(0, "utf8") } = {}) {
  const [command] = argv;
  const value = (name) => {
    const index = argv.indexOf(`--${name}`);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const now = value("now") ? new Date(value("now")) : new Date();
  try {
    if (command === "config" && value("profile")) {
      const { params, claims } = readProfile(value("profile"));
      out.write(`${JSON.stringify({ config: watchConfig(params), allowed_claims: claims, competitive_brief: params.competitive_brief ?? null, ...(memoryConfig(params).enabled ? { social_memory: memoryConfig(params) } : {}) }, null, 2)}\n`);
      return 0;
    }
    if (command === "collect" && value("profile")) {
      const config = watchConfig(readProfile(value("profile")).params);
      const registryPath = value("registry") ?? join(root, config.output_dir, "competitors.json");
      const registry = existsSync(registryPath) ? JSON.parse(readFileSync(registryPath, "utf8")) : null;
      const collection = await collect(config, { env, fetchImpl, now, root, registry });
      const path = value("out") ?? join(root, config.output_dir, localDate(now, config.timezone), "items.json");
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, `${JSON.stringify(collection, null, 2)}\n`);
      out.write(`${JSON.stringify({ items: path, count: collection.items.length, sources: collection.sources, warnings: collection.warnings }, null, 2)}\n`);
      return Object.values(collection.sources).some((s) => s.status === "ok" || s.status === "partial") ? 0 : 1;
    }
    if (command === "rank" && value("profile") && value("items")) {
      const ranking = studyConfig(readProfile(value("profile")).params);
      const collection = JSON.parse(readFileSync(value("items"), "utf8"));
      const ranks = rankCollection(collection);
      const top = topItems(ranks).map((id) => ({ ...collection.items.find((item) => item.id === id), ranking: ranks.get(id) }));
      out.write(`${JSON.stringify(ranking ? { enabled: true, ...ranking, ranked: [...ranks.values()].filter(({ lift }) => lift !== null).length, items: ranks.size, top } : { enabled: false, reason: "the profile sets no social_memory" }, null, 2)}\n`);
      return 0;
    }
    if (command === "build" && value("profile") && value("items")) {
      const { params, claims } = readProfile(value("profile"));
      const config = watchConfig(params);
      const collection = JSON.parse(readFileSync(value("items"), "utf8"));
      const analysis = value("analysis") ? JSON.parse(readFileSync(value("analysis"), "utf8")) : null;
      const ranking = studyConfig(params);
      const brief = buildBrief(collection, analysis, { config, claims, now, ranking });
      const memory = ranking ? weeklyMemory(brief, config.timezone) : null;
      if (memory) {
        const limits = briefLimits(params, { claims, story: storyProfile(params), now });
        const errors = briefErrors(JSON.parse(JSON.stringify(brief)), limits);
        brief.warnings.push(...memory.warnings, ...(errors.length ? errors : publishedBrief(brief, limits, rankItems).warnings).map((line) => `memory: push: ${line}`));
      }
      const paths = writeBrief(brief, value("out-dir") ?? join(root, config.output_dir), config.timezone);
      if (memory) {
        paths.memory = join(dirname(paths.json), "memory.json");
        paths.latest_memory = join(dirname(paths.latest_json), "latest-memory.json");
        for (const path of [paths.memory, paths.latest_memory]) writeFileSync(path, `${JSON.stringify(memory.doc, null, 2)}\n`);
      }
      out.write(`${JSON.stringify({ ...paths, status: brief.status, counter_angles: brief.counter_angles.length, rejected_angles: brief.rejected_angles, ...(ranking ? { patterns: brief.patterns.length, rejected_patterns: brief.rejected_patterns, pain_suggestions: brief.pain_suggestions.length, rejected_pain_suggestions: brief.rejected_pain_suggestions, warnings: brief.warnings } : {}) }, null, 2)}\n`);
      return 0;
    }
    if (command === "overlap" && value("brief") && (value("manifest") || value("text"))) {
      const brief = JSON.parse(readFileSync(value("brief"), "utf8"));
      const texts = value("manifest") ? manifestTexts(JSON.parse(readFileSync(value("manifest"), "utf8"))) : [{ where: basename(value("text")), text: value("text") === "-" ? stdin() : readFileSync(value("text"), "utf8") }];
      const n = Number(value("n") ?? 5);
      const findings = overlaps(competitorPhrases(brief), texts, n);
      for (const finding of findings) out.write(`ERROR competitor-phrase ${finding.where}: "${finding.phrase}"\n`);
      out.write(findings.length ? `Competitor overlap: FAIL (${findings.length})\n` : "Competitor overlap: PASS\n");
      return findings.length ? 1 : 0;
    }
    err.write(USAGE);
    return 2;
  } catch (error) {
    err.write(`${error.message}\n`);
    return 1;
  }
}

if (isMain(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
