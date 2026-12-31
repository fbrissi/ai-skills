#!/usr/bin/env node
// Competitor discovery: finds the competitors from the profile's niche (keywords, hashtags, Allowed claims, description,
// region, language) through public web search (Brave Search API, or results the agent's own web search tool saved),
// the competitors' public home pages (social handles from their links, robots.txt respected), the Meta Ad Library,
// YouTube search, Instagram hashtag search, and X and Threads search, then scores each candidate (niche fit, audience
// overlap, recency, activity) and keeps the registry <output_dir>/competitors.json: new candidates join above the
// threshold, stale or weak ones decay out, the profile's deny list always wins and its pins stay.
// Usage: discover.mjs --profile <md> [--queries] [--web <results.json>] [--registry <competitors.json>] [--now ISO] [--dry-run]
// --queries prints the search queries (for the agent's own web search) and exits without searching.
// Exit codes: 0 ok, 1 error or no source ran, 2 usage.
import { lookup } from "node:dns/promises";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { BlockList, isIP } from "node:net";
import { dirname, join } from "node:path";
import { cleanEntry, cleanHistory, cleanName, isCleanEntry, nameKey, savableEntries } from "./competitive-brief.mjs";
import { excerpt, getJson, hostOf, isMain, listMatches, localDate, norm, qs, readProfile, watchConfig, watchedPins, DEFAULT_GRAPH_VERSION } from "./competitor-watch.mjs";

const DAY = 86400000;
const USER_AGENT = "ai-skills-competitor-watch/1 (public pages only)";
const BUILTIN_IGNORE = ["wikipedia.org", "google.com", "bing.com", "reddit.com", "quora.com", "medium.com", "gov.br", "gov", "github.com", "apple.com", "microsoft.com"];
const SOCIAL = { "instagram.com": "instagram", "youtube.com": "youtube", "x.com": "x", "twitter.com": "x", "threads.net": "threads", "threads.com": "threads", "facebook.com": "facebook", "fb.com": "facebook", "linkedin.com": "linkedin" };
const RESERVED = {
  instagram: ["p", "reel", "reels", "explore", "stories", "accounts", "tv", "about", "developer"],
  x: ["intent", "share", "home", "i", "search", "hashtag", "explore", "settings", "login", "signup", "tos", "privacy"],
  facebook: ["sharer", "sharer.php", "share", "plugins", "tr", "dialog", "profile.php", "groups", "events", "watch", "login", "help", "policies", "ads"],
  threads: [],
};
const EVIDENCE_CAP = 20;

// ---------- queries and parsing ----------

/** Search queries from the profile: explicit queries, keywords, the description, and the Allowed claims (first 8 words). */
export function discoveryQueries(config, claims) {
  const d = config.discovery;
  const queries = [
    ...d.queries.map((q) => ({ q, kind: "query" })),
    ...config.keywords.map((q) => ({ q, kind: "keyword" })),
    ...(d.description ? [{ q: d.description.split(/\s+/).slice(0, 10).join(" "), kind: "description" }] : []),
    ...claims.map((claim) => ({ q: claim.split(/\s+/).slice(0, 8).join(" "), kind: "claim" })),
  ];
  const seen = new Set();
  return queries.filter((query) => !seen.has(norm(query.q)) && seen.add(norm(query.q))).slice(0, d.max_queries);
}

/** The network and handle a social profile URL points to, or null (posts, share links, and reserved paths are null). */
export function handleFromUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^(www|m|mobile)\./, "");
  const network = SOCIAL[host];
  if (!network) return null;
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (!parts.length) return null;
  if (network === "youtube") return parts[0].startsWith("@") ? { network, handle: parts[0] } : parts[0] === "channel" && parts[1] ? { network, channel: parts[1] } : null;
  if (network === "linkedin") return parts[0] === "company" && parts[1] ? { network, handle: parts[1] } : null;
  if (network === "threads") return parts[0].startsWith("@") ? { network, handle: parts[0].slice(1) } : null;
  const handle = parts[0].replace(/^@/, "");
  if (RESERVED[network].includes(handle.toLowerCase()) || !/^[A-Za-z0-9._-]{2,64}$/.test(handle)) return null;
  if (network === "instagram" && parts.length > 1) return null;
  return { network, handle };
}

const decode = (text) => String(text ?? "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

/** Title, description, site name, and social handles from a public home page's HTML. */
export function parseHomePage(html, baseUrl) {
  const meta = (name) => decode(html.match(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']*)["']`, "i"))?.[1] ?? html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:name|property)=["']${name}["']`, "i"))?.[1] ?? "") || null;
  const handles = {};
  const channels = [];
  for (const [, href] of html.matchAll(/<a\b[^>]*\bhref=["']([^"'#]+)["']/gi)) {
    let url;
    try {
      url = new URL(decode(href), baseUrl).toString();
    } catch {
      continue;
    }
    const found = handleFromUrl(url);
    if (found?.handle && !handles[found.network]) handles[found.network] = found.handle;
    if (found?.channel) channels.push(found.channel);
  }
  return { title: decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]) || null, description: meta("description") ?? meta("og:description"), site_name: meta("og:site_name"), handles, channels };
}

/** Whether robots.txt lets any user agent fetch "/" (no "Disallow: /" in the "*" group, unless "Allow: /"). */
export function robotsAllowsRoot(text) {
  let applies = false;
  let inAgents = false;
  let disallowed = false;
  let allowed = false;
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.replace(/#.*/, "").trim();
    const [field, ...rest] = line.split(":");
    const key = field?.trim().toLowerCase();
    const value = rest.join(":").trim();
    if (key === "user-agent") {
      if (!inAgents) applies = false;
      inAgents = true;
      if (value === "*") applies = true;
      continue;
    }
    inAgents = false;
    if (!applies) continue;
    if (key === "disallow" && value === "/") disallowed = true;
    if (key === "allow" && value === "/") allowed = true;
  }
  return !disallowed || allowed;
}

const tidyName = (title, domain) => {
  const parts = String(title ?? "").replace(/\s*\(@[^)]*\)/g, "").replace(/\s*•.*$/, "").split(/\s+[|–—-]\s+/).map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return domain ? domain.split(".")[0].replace(/^./, (c) => c.toUpperCase()) : null;
  return parts.reduce((best, part) => (part.length < best.length ? part : best));
};

function candidate(fields) {
  const keys = new Set(fields.keys ?? []);
  if (fields.domain) keys.add(`domain:${fields.domain}`);
  for (const [network, handle] of Object.entries(fields.handles ?? {})) keys.add(`${network}:${norm(String(handle).replace(/^@/, ""))}`);
  // Threads accounts are Instagram accounts: the same username is the same competitor on both.
  for (const [from, to] of [["threads", "instagram"], ["instagram", "threads"]]) if (fields.handles?.[from]) keys.add(`${to}:${norm(fields.handles[from])}`);
  if (fields.meta_page_id) keys.add(`meta:${fields.meta_page_id}`);
  return { keys: [...keys], name: fields.name ?? null, domain: fields.domain ?? null, site: fields.site ?? (fields.domain ? `https://${fields.domain}` : null), handles: fields.handles ?? {}, meta_page_id: fields.meta_page_id ?? null, evidence: fields.evidence ?? [] };
}

const evidence = (source, url, { query = null, at, text = null, region = false, max = 200 }) => ({ source, url, query, at, text: text ? excerpt(text, max) : null, region });

const ignored = (config, domain) => !domain || [...BUILTIN_IGNORE, ...config.discovery.ignore_domains, ...config.site_domains].some((d) => domain === d.replace(/^www\./, "") || domain.endsWith(`.${d.replace(/^www\./, "")}`));

const domainLike = (text) => {
  const value = String(text ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(value) ? value : null;
};

// ---------- sources ----------

/** Candidates from web results ({query, url, title, description}): app store pages, social profiles, or sites. */
export function webCandidates(config, results, { now, source = "web", region = false }) {
  const list = [];
  const at = now.toISOString();
  for (const result of results) {
    if (!result?.url) continue;
    const ev = [evidence(source, result.url, { query: result.query ?? null, at, text: [result.title, result.description].filter(Boolean).join(": "), region })];
    const host = hostOf(result.url);
    const social = handleFromUrl(result.url);
    if (social?.handle) list.push(candidate({ name: tidyName(result.title, null) ?? social.handle, handles: { [social.network]: social.handle }, evidence: ev }));
    else if (host === "apps.apple.com" || host === "play.google.com") list.push(candidate({ keys: [`app:${result.url.split("?")[0]}`], name: tidyName(String(result.title ?? "").replace(/\s+(on the App Store|na App Store|- Apps (on|no) Google Play)$/i, ""), null), evidence: ev }));
    else if (host && !SOCIAL[host] && !ignored(config, host)) list.push(candidate({ name: tidyName(result.title, host), domain: host, evidence: ev }));
  }
  return list;
}

const BRAVE_LANGS = ["pt-br", "pt-pt", "en-gb", "zh-hans", "zh-hant"];

/** Brave Search API web search; app-store queries when discovery.app_stores is on. */
export async function discoverWeb(config, { env, fetchImpl, queries, now, webResults = [] }) {
  const results = [];
  const errors = [];
  const key = env.BRAVE_SEARCH_API_KEY;
  if (key) {
    const lang = config.language.toLowerCase();
    const searchLang = BRAVE_LANGS.includes(lang) ? lang : lang.slice(0, 2);
    const all = [...queries.map((q) => q.q), ...(config.discovery.app_stores ? queries.filter((q) => q.kind !== "claim").slice(0, 2).flatMap((q) => [`${q.q} site:apps.apple.com`, `${q.q} site:play.google.com`]) : [])];
    for (const q of all) {
      try {
        const url = `https://api.search.brave.com/res/v1/web/search?${qs({ q, country: config.region, search_lang: searchLang, count: 20 })}`;
        const response = await fetchImpl(url, { headers: { accept: "application/json", "X-Subscription-Token": key } });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(`web "${q}": HTTP ${response.status}: ${String(body?.error?.detail ?? body?.message ?? "request failed").slice(0, 200)}`);
        for (const r of body.web?.results ?? []) results.push({ query: q, url: r.url, title: r.title, description: r.description });
      } catch (error) {
        errors.push(error.message);
      }
    }
  }
  if (!key && !webResults.length) return { skipped: "BRAVE_SEARCH_API_KEY is not set and no --web results were given" };
  const agent = webResults.map((r) => ({ ...r, region: r.region === true }));
  return { candidates: [...webCandidates(config, results, { now, region: Boolean(config.region) }), ...agent.filter((r) => r.region).length ? webCandidates(config, agent.filter((r) => r.region), { now, region: true }) : [], ...webCandidates(config, agent.filter((r) => !r.region), { now })], errors };
}

/** Meta Ad Library keyword search: advertisers by Page, with their site from the ad's link caption. */
export async function discoverMetaAds(config, { env, fetchImpl, queries, now }) {
  const token = env.META_AD_LIBRARY_TOKEN;
  if (!token) return { skipped: "META_AD_LIBRARY_TOKEN is not set" };
  const version = env.FACEBOOK_GRAPH_VERSION || DEFAULT_GRAPH_VERSION;
  const since = new Date(now.getTime() - config.discovery.stale_days * DAY).toISOString().slice(0, 10);
  const candidates = [];
  const errors = [];
  for (const query of queries.filter((q) => q.kind !== "claim")) {
    try {
      const url = `https://graph.facebook.com/${version}/ads_archive?${qs({ access_token: token, ad_type: "ALL", ad_active_status: "ALL", search_terms: query.q.slice(0, 100), ad_reached_countries: JSON.stringify(config.ad_reached_countries), ad_delivery_date_min: since, fields: "id,page_id,page_name,ad_creative_bodies,ad_creative_link_captions,ad_delivery_start_time", limit: 50 })}`;
      const body = await getJson(fetchImpl, url, `meta_ads discovery "${query.q}"`);
      for (const ad of body.data ?? []) {
        if (!ad.page_id) continue;
        const domain = (ad.ad_creative_link_captions ?? []).map(domainLike).find((d) => d && !ignored(config, d)) ?? null;
        candidates.push(candidate({ name: ad.page_name ?? null, meta_page_id: String(ad.page_id), domain, evidence: [evidence("meta_ads", `https://www.facebook.com/ads/library/?id=${encodeURIComponent(ad.id)}`, { query: query.q, at: ad.ad_delivery_start_time ?? now.toISOString(), text: ad.ad_creative_bodies?.[0], region: true })] }));
      }
    } catch (error) {
      errors.push(error.message);
    }
  }
  return { candidates, errors };
}

/** YouTube search.list by keyword, then channels.list for each channel's handle and description links. */
export async function discoverYouTube(config, { env, fetchImpl, queries, now }) {
  const key = env.YOUTUBE_API_KEY || env.GOOGLE_API_KEY;
  if (!key) return { skipped: "YOUTUBE_API_KEY (or GOOGLE_API_KEY) is not set" };
  const api = "https://www.googleapis.com/youtube/v3";
  const since = new Date(now.getTime() - config.discovery.stale_days * DAY).toISOString();
  const errors = [];
  const videos = new Map();
  for (const query of queries.filter((q) => q.kind !== "claim").slice(0, 5)) {
    try {
      const body = await getJson(fetchImpl, `${api}/search?${qs({ part: "snippet", q: query.q, type: "video", order: "relevance", publishedAfter: since, maxResults: 25, relevanceLanguage: config.language.slice(0, 2), regionCode: config.region, key })}`, `youtube discovery "${query.q}"`);
      for (const result of body.items ?? []) {
        const channel = result.snippet?.channelId;
        if (!channel || !result.id?.videoId) continue;
        if (!videos.has(channel)) videos.set(channel, []);
        videos.get(channel).push(evidence("youtube", `https://www.youtube.com/watch?v=${result.id.videoId}`, { query: query.q, at: result.snippet.publishedAt ?? now.toISOString(), text: `${result.snippet.title ?? ""} ${result.snippet.description ?? ""}`, region: Boolean(config.region) }));
      }
    } catch (error) {
      errors.push(error.message);
    }
  }
  const candidates = [];
  const ids = [...videos.keys()];
  for (let i = 0; i < ids.length; i += 50) {
    try {
      const body = await getJson(fetchImpl, `${api}/channels?${qs({ part: "snippet,statistics", id: ids.slice(i, i + 50).join(","), key })}`, "youtube discovery channels");
      for (const channel of body.items ?? []) {
        const links = [...String(channel.snippet?.description ?? "").matchAll(/https?:\/\/[^\s)]+/g)].map((m) => m[0]);
        const domain = links.map(hostOf).find((d) => d && !SOCIAL[d] && !ignored(config, d)) ?? null;
        const handles = channel.snippet?.customUrl ? { youtube: channel.snippet.customUrl.startsWith("@") ? channel.snippet.customUrl : `@${channel.snippet.customUrl}` } : {};
        candidates.push(candidate({ keys: [`youtube_channel:${channel.id}`], name: channel.snippet?.title ?? null, handles, domain, evidence: videos.get(channel.id) ?? [] }));
      }
    } catch (error) {
      errors.push(error.message);
    }
  }
  return { candidates, errors };
}

/** Instagram hashtag search: top media of each hashtag; accounts come from @mentions in captions (owners are not returned). */
export async function discoverInstagram(config, { env, fetchImpl, now }) {
  const userId = env.INSTAGRAM_USER_ID;
  const token = env.INSTAGRAM_DISCOVERY_TOKEN || env.FACEBOOK_PAGE_ACCESS_TOKEN;
  if (!userId || !token) return { skipped: "INSTAGRAM_USER_ID and INSTAGRAM_DISCOVERY_TOKEN (or FACEBOOK_PAGE_ACCESS_TOKEN) are not set" };
  const tags = config.hashtags.slice(0, config.discovery.max_hashtags);
  if (!tags.length) return { skipped: "no hashtags (or discovery.max_hashtags is 0)" };
  const version = env.FACEBOOK_GRAPH_VERSION || DEFAULT_GRAPH_VERSION;
  const base = `https://graph.facebook.com/${version}`;
  const candidates = [];
  const errors = [];
  for (const tag of tags) {
    try {
      const search = await getJson(fetchImpl, `${base}/ig_hashtag_search?${qs({ user_id: userId, q: tag, access_token: token })}`, `instagram hashtag #${tag}`);
      const id = search.data?.[0]?.id;
      if (!id) continue;
      const media = await getJson(fetchImpl, `${base}/${encodeURIComponent(id)}/top_media?${qs({ user_id: userId, fields: "id,caption,comments_count,like_count,media_type,permalink,timestamp", limit: 50, access_token: token })}`, `instagram top_media #${tag}`);
      for (const post of media.data ?? []) {
        const mentions = [...new Set([...String(post.caption ?? "").matchAll(/(?:^|[^\w.])@([A-Za-z0-9._]{2,30})/g)].map((m) => m[1].replace(/\.$/, "")))];
        for (const username of mentions) candidates.push(candidate({ name: username, handles: { instagram: username }, evidence: [evidence("instagram", post.permalink ?? null, { query: `#${tag}`, at: post.timestamp ?? now.toISOString(), text: post.caption })] }));
      }
    } catch (error) {
      errors.push(error.message);
    }
  }
  return { candidates, errors };
}

/** X recent search by keyword: authors, with the site from their profile link. */
export async function discoverX(config, { env, fetchImpl, queries, now }) {
  const token = env.X_BEARER_TOKEN;
  if (!token) return { skipped: "X_BEARER_TOKEN is not set" };
  const lang = config.language.slice(0, 2);
  const candidates = [];
  const errors = [];
  for (const query of queries.filter((q) => q.kind !== "claim")) {
    try {
      const url = `https://api.x.com/2/tweets/search/recent?${qs({ query: `"${query.q.replace(/"/g, "")}" -is:retweet lang:${lang}`, max_results: 50, "tweet.fields": "created_at,author_id", expansions: "author_id", "user.fields": "username,name,url,entities" })}`;
      const response = await fetchImpl(url, { headers: { accept: "application/json", authorization: `Bearer ${token}` } });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(`x discovery "${query.q}": HTTP ${response.status}: ${String(body?.detail ?? body?.title ?? "request failed").slice(0, 200)}`);
      const users = new Map((body.includes?.users ?? []).map((u) => [u.id, u]));
      for (const post of body.data ?? []) {
        const user = users.get(post.author_id);
        if (!user?.username) continue;
        const site = user.entities?.url?.urls?.[0]?.expanded_url ?? null;
        const domain = site ? hostOf(site) : null;
        candidates.push(candidate({ name: user.name ?? user.username, handles: { x: user.username }, domain: domain && !SOCIAL[domain] && !ignored(config, domain) ? domain : null, evidence: [evidence("x", `https://x.com/${user.username}/status/${post.id}`, { query: query.q, at: post.created_at ?? now.toISOString(), text: post.text })] }));
      }
    } catch (error) {
      errors.push(error.message);
    }
  }
  return { candidates, errors };
}

/** Threads keyword search: authors of recent public posts. */
export async function discoverThreads(config, { env, fetchImpl, queries, now }) {
  const token = env.THREADS_ACCESS_TOKEN;
  if (!token) return { skipped: "THREADS_ACCESS_TOKEN is not set" };
  const candidates = [];
  const errors = [];
  for (const query of queries.filter((q) => q.kind !== "claim")) {
    try {
      const body = await getJson(fetchImpl, `https://graph.threads.com/v1.0/keyword_search?${qs({ q: query.q, search_type: "RECENT", limit: 50, fields: "id,text,permalink,timestamp,username,is_reply", access_token: token })}`, `threads discovery "${query.q}"`);
      for (const post of body.data ?? []) {
        if (post.is_reply || !post.username) continue;
        candidates.push(candidate({ name: post.username, handles: { threads: post.username }, evidence: [evidence("threads", post.permalink ?? null, { query: query.q, at: post.timestamp ?? now.toISOString(), text: post.text })] }));
      }
    } catch (error) {
      errors.push(error.message);
    }
  }
  return { candidates, errors };
}

const MAX_REDIRECTS = 3;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const PRIVATE = new BlockList();
for (const [net, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]]) PRIVATE.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [["::", 127], ["64:ff9b::", 96], ["100::", 64], ["2001:db8::", 32], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]]) PRIVATE.addSubnet(net, prefix, "ipv6");

class RefusedRequest extends Error {}

/** Whether an IP address is private, loopback, link-local, reserved, or multicast (IPv4-mapped IPv6 included). */
export function isPrivateAddress(address) {
  const mapped = String(address).toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  if (mapped) return isPrivateAddress(mapped);
  const family = isIP(address);
  return !family || PRIVATE.check(address, family === 4 ? "ipv4" : "ipv6");
}

/** Throws unless the host is a public multi-label name that resolves only to public addresses. */
export async function assertPublicHost(host, { lookupImpl = lookup } = {}) {
  const name = String(host ?? "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!name || isIP(name)) throw new RefusedRequest(`refused host ${host}: IP literal or empty`);
  if (!name.includes(".") || /(^|\.)(localhost|local|internal|localdomain|home|lan|intranet|corp)$/.test(name)) throw new RefusedRequest(`refused host ${host}: not a public name`);
  const addresses = await lookupImpl(name, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) throw new RefusedRequest(`refused host ${host}: resolves to a non-public address`);
}

/** GET over https only, following at most MAX_REDIRECTS hops by hand; each hop's host must be public, and onOrigin may veto a new origin. */
async function safeGet(url, accept, { fetchImpl, lookupImpl, onOrigin }) {
  let current = new URL(url);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (current.protocol !== "https:") throw new RefusedRequest(`refused ${current.protocol} redirect`);
    await assertPublicHost(current.hostname, { lookupImpl });
    if (hop > 0 && onOrigin) await onOrigin(current.origin);
    const response = await fetchImpl(current.href, { headers: { accept, "user-agent": USER_AGENT }, redirect: "manual", signal: AbortSignal.timeout(10000) });
    const location = REDIRECTS.has(response.status) ? response.headers.get("location") : null;
    if (!location) return response;
    current = new URL(location, current);
  }
  throw new RefusedRequest(`refused: more than ${MAX_REDIRECTS} redirects`);
}

/**
 * Reads a candidate's public home page (only when robots.txt allows "/") for its name and social handles. The domain
 * comes from third-party content, so every request and redirect hop goes only to a public host over https, and a
 * redirect to another origin needs that origin's robots.txt to allow "/" too.
 */
export async function enrichSite(entry, { fetchImpl, now, lookupImpl = lookup }) {
  const origin = `https://${entry.domain}`;
  const allowed = new Set();
  const robotsAllow = async (base) => {
    if (allowed.has(base)) return true;
    const robots = await safeGet(`${base}/robots.txt`, "text/plain", { fetchImpl, lookupImpl }).catch((error) => {
      if (error instanceof RefusedRequest) throw error;
      return null;
    });
    const ok = !robots?.ok || robotsAllowsRoot(await robots.text());
    if (ok) allowed.add(base);
    return ok;
  };
  try {
    if (!(await robotsAllow(origin))) return { skipped: "robots.txt disallows /" };
  } catch (error) {
    return { skipped: error.message };
  }
  const page = await safeGet(`${origin}/`, "text/html", {
    fetchImpl,
    lookupImpl,
    onOrigin: async (next) => {
      if (!(await robotsAllow(next))) throw new Error(`robots.txt of ${next} disallows /`);
    },
  });
  if (!page.ok) return { skipped: `home page HTTP ${page.status}` };
  const home = parseHomePage((await page.text()).slice(0, 500000), origin);
  entry.name = home.site_name ?? (entry.name && entry.name !== tidyName(null, entry.domain) ? entry.name : tidyName(home.title, entry.domain));
  entry.handles = { ...home.handles, ...entry.handles };
  entry.keys = [...new Set([...entry.keys, ...Object.entries(home.handles).map(([n, h]) => `${n}:${norm(String(h).replace(/^@/, ""))}`), ...home.channels.map((c) => `youtube_channel:${c}`)])];
  entry.evidence.push(evidence("site", `${origin}/`, { at: now.toISOString(), text: [home.title, home.description].filter(Boolean).join(": ") }));
  return { handles: home.handles };
}

// ---------- merge, score, registry ----------

function mergeInto(target, source) {
  target.keys = [...new Set([...target.keys, ...source.keys])];
  target.name = target.name ?? source.name;
  target.domain = target.domain ?? source.domain;
  target.site = target.site ?? source.site;
  target.handles = { ...source.handles, ...target.handles };
  target.meta_page_id = target.meta_page_id ?? source.meta_page_id;
  const seen = new Set();
  target.evidence = [...source.evidence, ...target.evidence].filter((e) => {
    const key = `${e.source}|${e.url}|${e.query}`;
    return !seen.has(key) && seen.add(key);
  });
  for (const field of ["first_seen", "status", "added_at", "dropped_at"]) if (target[field] === undefined && source[field] !== undefined) target[field] = source[field];
  return target;
}

/** Merges candidates that share any key (domain, handle, Page id, channel, app). */
export function mergeCandidates(list) {
  const merged = [];
  for (const item of list) {
    const matches = merged.filter((m) => m.keys.some((k) => item.keys.includes(k)));
    if (!matches.length) {
      merged.push({ ...item, keys: [...item.keys], handles: { ...item.handles }, evidence: [...item.evidence] });
      continue;
    }
    const [first, ...rest] = matches;
    mergeInto(first, item);
    for (const other of rest) {
      mergeInto(first, other);
      merged.splice(merged.indexOf(other), 1);
    }
  }
  return merged;
}

const STOP = new Set(["sobre", "para", "como", "with", "from", "that", "this", "your", "their", "voce", "você", "seus", "suas", "mais", "pelo", "pela", "entre", "sem", "todos", "todas"]);

/** Niche terms: phrases (keywords, hashtags, queries, description) and words of the Allowed claims. */
export function nicheTerms(config, claims) {
  const phrases = [...config.keywords, ...config.hashtags, ...config.discovery.queries].map(norm).filter(Boolean);
  const words = [...new Set([...claims, config.discovery.description ?? ""].flatMap((text) => norm(text).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/)).filter((w) => w.length >= 5 && !STOP.has(w)))];
  return { phrases, words };
}

const round2 = (value) => Math.round(value * 100) / 100;

/** Signals (0..1) and the weighted score of a candidate. */
export function scoreCandidate(entry, { config, terms, now }) {
  const d = config.discovery;
  const text = norm(entry.evidence.map((e) => `${e.text ?? ""} ${entry.name ?? ""}`).join(" "));
  const queries = new Set(entry.evidence.map((e) => e.query).filter(Boolean)).size;
  const phraseHits = terms.phrases.filter((p) => text.includes(p.replace(/^#/, ""))).length;
  const wordHits = terms.words.filter((w) => text.includes(w)).length;
  const niche_fit = Math.min(1, (queries * 0.5 + phraseHits + 0.25 * wordHits) / 2);
  const region = config.region ? String(config.region).toLowerCase() : null;
  const regional = (region && entry.domain?.endsWith(`.${region}`)) || entry.evidence.some((e) => e.region) ? 1 : 0;
  const audienceHits = d.audience_terms.filter((t) => text.includes(norm(t))).length;
  const audience_overlap = d.audience_terms.length ? (regional + Math.min(1, audienceHits / 2)) / 2 : regional;
  const newest = Math.max(...entry.evidence.map((e) => new Date(e.at).getTime()).filter(Number.isFinite), 0);
  const age = newest ? (now.getTime() - newest) / DAY : Infinity;
  const recency = age <= config.lookback_days ? 1 : Math.max(0, 1 - (age - config.lookback_days) / Math.max(1, d.stale_days - config.lookback_days));
  const sources = new Set(entry.evidence.map((e) => e.source)).size;
  const networks = Object.keys(entry.handles ?? {}).length;
  const activity = Math.min(1, sources / 3) * 0.4 + Math.min(1, entry.evidence.length / 6) * 0.3 + Math.min(1, networks / 3) * 0.3;
  const signals = { niche_fit: round2(niche_fit), audience_overlap: round2(audience_overlap), recency: round2(recency), activity: round2(activity) };
  const total = Object.values(d.weights).reduce((a, b) => a + b, 0);
  const score = round2(Object.entries(d.weights).reduce((sum, [key, weight]) => sum + (signals[key] ?? 0) * weight, 0) / total);
  return { signals, score };
}

/** Whether the deny list covers an entry: one with the name of a watched pin only when the names are written the same. */
function isDenied(config, entry) {
  const pinned = watchedPins(config).some((c) => nameKey(c.name) === nameKey(entry.name));
  return listMatches(config.deny, entry, pinned ? norm : nameKey);
}

/**
 * Merges this run's candidates into the registry, rescores every entry, and decides its status: denied (deny list),
 * pinned (a profile competitor), active (score at or above threshold, or on the allow list; an active entry stays
 * until its score falls below drop_below or it is not seen for stale_days), candidate, or dropped. Entries unseen for
 * twice stale_days decay out of the file. Returns the new registry, this run's added and dropped competitors, and a
 * warning, by position, for each saved entry it had to repair and each entry it left out.
 */
export function updateRegistry(previous, found, { config, claims, now }) {
  const d = config.discovery;
  const at = now.toISOString();
  const seenKeys = new Set(found.flatMap((c) => c.keys));
  const warnings = [];
  const strict = (list, where, saved) => list.flatMap((raw, index) => {
    const entry = cleanEntry(raw, now);
    const denied = raw?.status === "denied" ? " (it was denied: check the deny list)" : "";
    if (!entry) return warnings.push(`${where}[${index}]: left out, nothing valid identifies it${denied}`), [];
    if (saved && !isCleanEntry(raw, now)) warnings.push(`${where}[${index}]: repaired, part of it was not valid`);
    return [entry];
  });
  const saved = Array.isArray(previous?.competitors) ? previous.competitors : [];
  const entries = mergeCandidates([...strict(saved, "registry competitors", true), ...strict(found.map((c) => ({ ...c, first_seen: at })), "found", false)]);
  // The strict form may hold nothing of a name made of symbols only: a pin is also recognized in what was found.
  const pinnedNames = new Set(config.competitors.map((c) => nameKey(c.name)));
  const pinnedKeys = new Set(found.filter((c) => c.name && pinnedNames.has(nameKey(c.name))).flatMap((c) => c.keys));
  const terms = nicheTerms(config, claims);
  const horizon = now.getTime() - d.stale_days * DAY;
  const added = [];
  const dropped = [];
  for (const entry of entries) {
    const wasActive = entry.status === "active";
    if (entry.keys.some((k) => seenKeys.has(k))) entry.last_seen = at;
    entry.first_seen = entry.first_seen ?? at;
    entry.evidence = entry.evidence.filter((e) => new Date(e.at).getTime() >= horizon && new Date(e.at).getTime() <= now.getTime() + DAY).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, EVIDENCE_CAP);
    entry.keys = entry.keys.slice(0, 100);
    if (!entry.keys.includes(entry.id)) entry.id = null;
    entry.id = entry.id ?? entry.keys.find((k) => k.startsWith("domain:")) ?? entry.keys[0];
    entry.name = entry.name ?? cleanName(entry.id) ?? "unknown";
    Object.assign(entry, scoreCandidate(entry, { config, terms, now }));
    entry.confidence = entry.score;
    const lastSeen = new Date(entry.last_seen ?? entry.first_seen).getTime();
    const pinned = entry.keys.some((k) => pinnedKeys.has(k)) || config.competitors.some((c) => nameKey(c.name) === nameKey(entry.name) || (c.site && entry.domain && hostOf(c.site) === entry.domain) || Object.entries(c.handles ?? {}).some(([n, h]) => entry.keys.includes(`${n}:${norm(String(h).replace(/^@/, ""))}`)));
    let status;
    let reason = null;
    if (isDenied(config, entry)) [status, reason] = ["denied", "deny list"];
    else if (pinned) status = "pinned";
    else if (lastSeen < horizon) [status, reason] = [wasActive ? "dropped" : "candidate", `not seen for ${d.stale_days} days`];
    else if (listMatches(config.allow, entry) || wasActive || (entry.score >= d.threshold && new Set(entry.evidence.map((e) => e.source)).size >= d.min_sources)) status = entry.score >= d.drop_below || listMatches(config.allow, entry) ? "active" : "dropped";
    else status = "candidate";
    if (status === "dropped" && !reason) reason = `score ${entry.score} below ${d.drop_below}`;
    entry.status = status;
    if (status === "active" && !wasActive) added.push(entry);
    if (wasActive && status !== "active") dropped.push({ entry, reason: reason ?? status });
  }
  const active = entries.filter((e) => e.status === "active").sort((a, b) => b.score - a.score);
  for (const entry of active.slice(d.max_competitors)) {
    if (!listMatches(config.allow, entry)) {
      const idx = added.indexOf(entry);
      if (idx >= 0) added.splice(idx, 1);
      else dropped.push({ entry, reason: "max_competitors" });
      entry.status = "candidate";
    }
  }
  for (const entry of added) entry.added_at = at;
  for (const { entry } of dropped) {
    if (entry.status !== "denied") entry.status = "dropped";
    entry.dropped_at = at;
  }
  const keep = entries.filter((e) => e.status === "active" || e.status === "pinned" || e.status === "denied" || new Date(e.last_seen ?? e.first_seen).getTime() >= now.getTime() - 2 * d.stale_days * DAY);
  keep.sort((a, b) => (a.status === "active" ? 0 : 1) - (b.status === "active" ? 0 : 1) || b.score - a.score);
  const change = { at, added: added.map((e) => ({ name: e.name, confidence: e.confidence })), dropped: dropped.map(({ entry, reason }) => ({ name: entry.name, reason })) };
  const history = [...cleanHistory(previous?.history, now), change].slice(-20);
  const savable = savableEntries(keep, now);
  return { registry: { schema_version: 1, updated_at: at, competitors: savable.entries, history }, added: change.added, dropped: change.dropped, warnings: [...warnings, ...savable.warnings] };
}

const SOURCES = { web: discoverWeb, meta_ads: discoverMetaAds, youtube: discoverYouTube, instagram: discoverInstagram, x: discoverX, threads: discoverThreads };

/** Runs every discovery source, reads the strongest candidates' home pages, and updates the registry. */
export async function discover(config, { claims, env = process.env, fetchImpl = fetch, lookupImpl = lookup, now = new Date(), registry = null, webResults = [], sources = SOURCES } = {}) {
  const queries = discoveryQueries(config, claims);
  const status = {};
  let found = [];
  for (const [name, run] of Object.entries(sources)) {
    try {
      const result = await run(config, { env, fetchImpl, queries, now, webResults });
      if (result.skipped) status[name] = { status: "skipped", reason: result.skipped, count: 0 };
      else {
        status[name] = { status: result.errors?.length ? (result.candidates.length ? "partial" : "error") : "ok", count: result.candidates.length, errors: result.errors ?? [] };
        found.push(...result.candidates);
      }
    } catch (error) {
      status[name] = { status: "error", count: 0, errors: [error.message] };
    }
  }
  found = mergeCandidates(found).filter((c) => !isDenied(config, c));
  const site = { status: config.discovery.fetch_sites ? "ok" : "skipped", reason: config.discovery.fetch_sites ? null : "discovery.fetch_sites is false", count: 0, errors: [] };
  if (config.discovery.fetch_sites) {
    const terms = nicheTerms(config, claims);
    const ranked = found.filter((c) => c.domain).map((c) => [c, scoreCandidate(c, { config, terms, now }).score]).sort((a, b) => b[1] - a[1]).slice(0, config.discovery.max_competitors * 2);
    for (const [entry] of ranked) {
      try {
        const result = await enrichSite(entry, { fetchImpl, now, lookupImpl });
        if (result.skipped) site.errors.push(`${entry.domain}: ${result.skipped}`);
        else site.count += 1;
      } catch (error) {
        site.errors.push(`${entry.domain}: ${error.message}`);
      }
    }
    found = mergeCandidates(found);
  }
  if (config.discovery.fetch_sites) Object.assign(site, site.count ? { status: site.errors.length ? "partial" : "ok" } : site.errors.length ? { status: "error" } : { status: "skipped", reason: "no candidate with a site" });
  status.site = site;
  const ran = Object.values(status).some((s) => s.status === "ok" || s.status === "partial");
  const update = updateRegistry(registry, found, { config, claims, now });
  return { queries, sources: status, ran, ...update };
}

// ---------- CLI ----------

const USAGE = "usage: discover.mjs --profile <md> [--queries] [--web <results.json>] [--registry <competitors.json>] [--now ISO] [--dry-run]\n";

export async function main(argv, { out = process.stdout, err = process.stderr, env = process.env, fetchImpl = fetch, lookupImpl = lookup, root = process.cwd() } = {}) {
  const value = (name) => {
    const index = argv.indexOf(`--${name}`);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  if (!value("profile")) {
    err.write(USAGE);
    return 2;
  }
  try {
    const now = value("now") ? new Date(value("now")) : new Date();
    const { params, claims } = readProfile(value("profile"));
    const config = watchConfig(params);
    if (!config.discovery.enabled) {
      out.write(`${JSON.stringify({ skipped: "competitor_watch.discovery.enabled is false" })}\n`);
      return 0;
    }
    if (argv.includes("--queries")) {
      const queries = discoveryQueries(config, claims);
      const appStores = config.discovery.app_stores ? queries.filter((q) => q.kind !== "claim").slice(0, 2).flatMap((q) => [`${q.q} site:apps.apple.com`, `${q.q} site:play.google.com`]) : [];
      out.write(`${JSON.stringify({ queries: [...queries.map((q) => q.q), ...appStores], region: config.region, language: config.language }, null, 2)}\n`);
      return 0;
    }
    const registryPath = value("registry") ?? join(root, config.output_dir, "competitors.json");
    const registry = existsSync(registryPath) ? JSON.parse(readFileSync(registryPath, "utf8")) : null;
    const webResults = value("web") ? JSON.parse(readFileSync(value("web"), "utf8")) : [];
    if (!Array.isArray(webResults)) throw new Error("--web must be a JSON array of {query, url, title, description}");
    const result = await discover(config, { claims, env, fetchImpl, lookupImpl, now, registry, webResults });
    const report = { registry: registryPath, queries: result.queries.map((q) => q.q), sources: result.sources, added: result.added, dropped: result.dropped, ...(result.warnings.length ? { warnings: result.warnings } : {}), active: result.registry.competitors.filter((c) => c.status === "active").map((c) => ({ name: c.name, domain: c.domain, confidence: c.confidence, handles: c.handles })), candidates: result.registry.competitors.filter((c) => c.status === "candidate").slice(0, 10).map((c) => ({ name: c.name, domain: c.domain, confidence: c.confidence, signals: c.signals })) };
    if (!argv.includes("--dry-run")) {
      mkdirSync(dirname(registryPath), { recursive: true });
      writeFileSync(registryPath, `${JSON.stringify(result.registry, null, 2)}\n`);
      const runDir = join(root, config.output_dir, localDate(now, config.timezone));
      mkdirSync(runDir, { recursive: true });
      writeFileSync(join(runDir, "discovery.json"), `${JSON.stringify(report, null, 2)}\n`);
    }
    out.write(`${JSON.stringify(report, null, 2)}\n`);
    return result.ran ? 0 : 1;
  } catch (error) {
    err.write(`${error.message}\n`);
    return 1;
  }
}

if (isMain(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
