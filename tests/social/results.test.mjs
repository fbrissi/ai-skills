import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { planSlots, skeletonManifest } from "../../.rulesync/skills/social-content-plan/scripts/plan-slots.mjs";
import { campaignConversions, compare, conversionsErrors, dueReading, GRACE_DAYS, main, publishedItems, READING_DAYS, resultsConfig } from "../../.rulesync/skills/social-results/scripts/collect-results.mjs";
import { count, METRICS, PLATFORMS } from "../../.rulesync/skills/social-results/scripts/platform-metrics.mjs";
import { issueBody } from "../../.rulesync/skills/social-review/scripts/review-batch.mjs";
import { itemLearnings, learnedLines } from "../../shared/scripts/social-learned.mjs";
import { validateManifest } from "../../shared/scripts/social-manifest.mjs";
import { decodeMarker, hasMarker } from "../../shared/scripts/social-marker.mjs";
import { isoWeek } from "../../shared/scripts/social-memory.mjs";
import { fakeDrive } from "./fake-drive.mjs";
import { item, json, manifest, sink, tempDir } from "./helpers.mjs";
import { params, profileText } from "./memory-inputs.mjs";

const DAY = 86400000;
const PUBLISHED = "2026-11-02T12:00:00.000Z";
const after = (days) => new Date(Date.parse(PUBLISHED) + days * DAY).toISOString();
const DRIVE = { GOOGLE_DRIVE_CLIENT_ID: "id", GOOGLE_DRIVE_CLIENT_SECRET: "secret", GOOGLE_DRIVE_REFRESH_TOKEN: "SECRET-REFRESH" };
const TOKENS = { FACEBOOK_PAGE_ID: "100", FACEBOOK_PAGE_ACCESS_TOKEN: "SECRET-META", YOUTUBE_API_KEY: "SECRET-YT", LINKEDIN_ACCESS_TOKEN: "SECRET-LI", LINKEDIN_ORGANIZATION_ID: "55", X_BEARER_TOKEN: "SECRET-X", THREADS_ACCESS_TOKEN: "SECRET-TH" };
const nulls = Object.fromEntries(METRICS.map((name) => [name, null]));
const memory = { social_memory: { drive_folder: "Acme/memory" } };

const post = (id, type, remote_id, extra = {}) => ({ content: item({ id, type, publish_at: null, scheduled: false, link: null, ...extra.item }), state: { status: "published", remote_id, url: null, publish_at: PUBLISHED, at: PUBLISHED, attempts: 1, ...extra.state } });
const batch = (platform, posts, extra = {}) => manifest(platform, posts.map(({ content }) => content), { state: Object.fromEntries(posts.map(({ content, state }) => [content.id, state])), ...extra });
const metaData = (values) => ({ data: Object.entries(values).map(([name, value]) => ({ name, period: "lifetime", values: [{ value }] })) });

const igFull = (views) => metaData({ views, likes: views, comments: views, shares: views, saved: views });
const metaError = (code, status = 400) => () => json({ error: { message: `(#${code}) refused`, code } }, status);

/** Runs the collector on manifests, with a fake Drive and platform routes [[url part, responder]]. */
async function run(manifests, { drive = fakeDrive(), routes = [], env = {}, now = after(7), config = params(memory), args = [], files = {}, clock = () => Date.parse(after(100)) } = {}) {
  const root = tempDir({ "p.md": profileText(config), ...files });
  const paths = manifests.map((data, index) => { const path = join(root, `m${index}.json`); writeFileSync(path, JSON.stringify(data)); return path; });
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    if (/googleapis\.com\/(token|drive|upload)|upload\.example/.test(url) || url.includes("oauth2.googleapis.com")) return drive.fetchImpl(input, init);
    calls.push({ url, method: init.method ?? "GET", headers: init.headers ?? {} });
    const route = routes.find(([part]) => url.includes(part));
    if (!route) throw new Error(`no route for ${url}`);
    const answer = typeof route[1] === "function" ? route[1](new URL(url), init) : route[1];
    return answer instanceof Response ? answer : json(answer);
  };
  const out = sink();
  const err = sink();
  const code = await main(["--profile", join(root, "p.md"), ...(paths.length ? ["--manifest", ...paths] : []), "--now", now, ...args.map((arg) => arg.replace("ROOT", root))], { out, err, env: { ...DRIVE, ...env }, fetchImpl, clock });
  assert.doesNotMatch(out.text() + err.text(), /SECRET-/, "no output ever has a credential");
  return { code, calls, drive, root, err: err.text(), result: out.text() ? JSON.parse(out.text()) : null };
}

test("due readings: 7 and 28 days, once per window, and never in the same ISO week", () => {
  const at = (days) => dueReading({ published_at: PUBLISHED }, new Date(after(days)));
  assert.deepEqual([6.9, 7, 20.9, 21, 27.9, 28, 41.9, 42].map(at), [null, 7, 7, null, null, 28, 28, null]);
  for (let start = 0; start < 7; start += 1) {
    const date = (days) => isoWeek(new Date(Date.parse(PUBLISHED) + (start + days) * DAY).toISOString().slice(0, 10));
    assert.notEqual(date(READING_DAYS[0] + GRACE_DAYS), date(READING_DAYS[1]));
  }
});

test("every platform: documented requests, metrics by name, and null for what the API does not return", async () => {
  const manifests = [
    batch("facebook", [post("fb-photo", "photo", "100_1"), post("fb-reel", "reel", "900", { item: { media: [] } })]),
    batch("instagram", [post("ig-photo", "photo", "1790")]),
    batch("youtube", [post("yt-short", "short", "abcdefghijk")]),
    batch("linkedin", [post("li-post", "post", "urn:li:share:1"), post("li-video", "video", "urn:li:ugcPost:2"), post("li-quiet", "post", "urn:li:share:3")]),
    batch("x", [post("x-post", "post", "1234567890")]),
    batch("threads", [post("th-post", "post", "555")]),
  ];
  const routes = [
    ["/v24.0/100?", { access_token: "SECRET-PAGE", id: "100" }],
    ["/100_1/insights", metaData({ post_media_view: 900, post_clicks: 12 })],
    ["/100_1?", { reactions: { data: [], summary: { total_count: 30 } }, comments: { data: [], summary: { total_count: 0 } } }],
    ["/900/video_insights", metaData({ fb_reels_total_plays: 500, post_video_likes_by_reaction_type: { REACTION_LIKE: 4, REACTION_LOVE: 1 } })],
    ["/900?", { comments: { data: [], summary: { total_count: 2 } } }],
    ["/1790/insights", metaData({ views: 700, likes: 50, comments: 3, shares: 6, saved: 9 })],
    ["/youtube/v3/videos", { items: [{ id: "abcdefghijk", statistics: { viewCount: "1200", likeCount: "80", favoriteCount: "0" } }] }],
    ["organizationalEntityShareStatistics", (url) => ({ elements: url.search.includes("ugcPosts") ? [{ ugcPost: "urn:li:ugcPost:2", totalShareStatistics: { impressionCount: 40, likeCount: -1, commentCount: 0, shareCount: 0, clickCount: 3 } }] : [{ share: "urn:li:share:1", totalShareStatistics: { impressionCount: 5287, likeCount: 14, commentCount: 24, shareCount: 5, clickCount: 78 } }] })],
    ["api.x.com/2/tweets", { data: [{ id: "1234567890", public_metrics: { retweet_count: 2, reply_count: 1, like_count: 9, quote_count: 0, bookmark_count: 4, impression_count: 300 } }] }],
    ["/555/insights", metaData({ views: 60, likes: 5, replies: 2, reposts: 1, quotes: 0, shares: 3 })],
  ];
  const { code, calls, result, drive } = await run(manifests, { routes, env: TOKENS, config: params({ ...memory, social_results: { paid_reads: ["x"] } }) });
  assert.equal(code, 0);
  const metrics = Object.fromEntries(result.results.map((entry) => [entry.id, entry.metrics]));
  assert.deepEqual(metrics, {
    "facebook:fb-photo": { ...nulls, views: 900, likes: 30, comments: 0, clicks: 12 },
    "facebook:fb-reel": { ...nulls, views: 500, likes: 5, comments: 2 },
    "instagram:ig-photo": { ...nulls, views: 700, likes: 50, comments: 3, shares: 6, saves: 9 },
    "youtube:yt-short": { ...nulls, views: 1200, likes: 80 },
    "linkedin:li-post": { ...nulls, impressions: 5287, likes: 14, comments: 24, shares: 5, clicks: 78 },
    "linkedin:li-video": { ...nulls, impressions: 40, comments: 0, shares: 0, clicks: 3 },
    "x:x-post": { ...nulls, impressions: 300, likes: 9, comments: 1, reposts: 2, quotes: 0, saves: 4 },
    "threads:th-post": { ...nulls, views: 60, likes: 5, comments: 2, shares: 3, reposts: 1, quotes: 0 },
  });
  assert.deepEqual([result.status, result.warnings], ["partial", []]);
  assert.match(result.notes.join(), /linkedin:li-video: likes is negative/);
  assert.deepEqual(result.paid, { x: { posts_read: 1 } });
  assert.ok(calls.every(({ method, url }) => method === "GET" && !/oauth|refresh_token|refresh_access/.test(url)), "platforms get GET requests only, and no token is refreshed");
  assert.ok(calls.some(({ url }) => url.includes("shares=List(urn%3Ali%3Ashare%3A1,urn%3Ali%3Ashare%3A3)")));
  assert.equal(drive.json("Acme/memory/own-results/2026-W46.json").items.length, 8);
});

test("optional owner tokens add YouTube shares and X link clicks; a refused one only leaves null", async () => {
  const yt = batch("youtube", [post("yt-a", "short", "abcdefghijk")]);
  const x = batch("x", [post("x-a", "post", "12")]);
  const videos = ["/youtube/v3/videos", { items: [{ id: "abcdefghijk", statistics: { viewCount: "10", likeCount: "1", commentCount: "0" } }] }];
  const tweets = ["api.x.com", (url) => ({ data: [{ id: "12", public_metrics: { repost_count: 3, impression_count: 5, like_count: 0, reply_count: 0, quote_count: 0, bookmark_count: 0 }, ...(url.search.includes("non_public_metrics") ? { non_public_metrics: { url_link_clicks: 7 } } : {}) }] })];
  const env = { YOUTUBE_API_KEY: "SECRET-YT", YOUTUBE_ANALYTICS_ACCESS_TOKEN: "SECRET-YA", X_ACCESS_TOKEN: "SECRET-XU" };
  const config = params({ ...memory, social_results: { paid_reads: ["x"] } });
  const good = await run([yt, x], { env, config, routes: [videos, tweets, ["youtubeanalytics", { rows: [[6]] }]] });
  assert.deepEqual(good.result.results.map(({ metrics }) => [metrics.shares, metrics.reposts, metrics.link_clicks]), [[6, null, null], [null, 3, 7]]);
  assert.equal(good.result.status, "ok");
  const refused = await run([yt, x], { env, config, now: after(35), routes: [videos, tweets, ["youtubeanalytics", () => json({ error: { code: 403, message: "Insufficient Permission" } }, 403)]] });
  assert.deepEqual(refused.result.results.map(({ metrics }) => [metrics.shares, metrics.link_clicks]), [[null, null], [null, null]], "past 30 days X gives no private metrics, so they are not asked for");
  assert.equal(refused.result.status, "partial");
  assert.match(refused.result.warnings.join(), /yt-analytics\.readonly/);
});

test("the 7 and 28 day pair through record and rebuild: both kept, counted once with the 7-day lift, confirmation not renewed", async () => {
  const drive = fakeDrive();
  const posts = [100, 100, 100, 100, 300, 300, 300].map((views, index) => ({ views, ...post(`post-${index}`, "photo", String(index + 1), { item: { pain: index > 3 ? "month-end" : "wrong-tax" } }) }));
  const data = batch("instagram", posts);
  const routes = (scale) => [["/insights", (url) => igFull(posts[Number(url.pathname.split("/")[2]) - 1].views * scale)]];
  const env = { FACEBOOK_PAGE_ACCESS_TOKEN: "SECRET-META" };
  const first = await run([data], { drive, env, routes: routes(1) });
  assert.equal(first.result.status, "ok");
  assert.equal(first.result.recorded.added, 7);
  assert.equal(first.result.results[4].comparison.lift, 3);
  const learned = drive.json("Acme/memory/learnings.json").learnings.find(({ id }) => id === "own-results:pain:month-end");
  assert.deepEqual([learned.sample, learned.lift, learned.last_confirmed], [3, 3, "2026-W45"]);

  const again = await run([data], { drive, env, now: after(14) });
  assert.deepEqual([again.result.due, again.calls.length, again.result.status], [[], 0, "ok"], "a recorded reading is not taken again");

  for (const entry of posts) if (entry.views === 300) entry.views = 200;
  const second = await run([data], { drive, env, now: after(28), routes: routes(10) });
  assert.deepEqual(second.result.results.map(({ reading_days }) => reading_days), Array(7).fill(28));
  assert.equal(second.result.results[4].comparison.sample, 7, "compared with 28-day readings only");
  assert.equal(drive.json("Acme/memory/own-results/2026-W46.json").items[4].metrics.views, 300, "the 7-day reading stays");
  assert.equal(drive.json("Acme/memory/own-results/2026-W49.json").items[4].metrics.views, 2000);
  const doc = drive.json("Acme/memory/learnings.json");
  const later = doc.learnings.find(({ id }) => id === "own-results:pain:month-end");
  assert.deepEqual([later.sample, later.lift, later.first_confirmed, later.last_confirmed], [3, 3, "2026-W45", "2026-W45"], "at 28 days the lift is 2; the learning keeps the 7-day one");
  assert.equal(doc.sources["own-results"].items, 7);
  assert.equal(new Set(later.evidence).size, 3);
});

test("a stored result keeps structure, theme, format, slot, the learnings followed, and the campaign's conversions", async () => {
  const link = "https://example.com/?utm_source=instagram&utm_medium=social&utm_campaign=organic-month-end";
  const data = batch("instagram", [post("2026-11-02-month-end", "photo", "1", { item: { link, pain: "month-end", strength: "export", structure: "problem-first", selection: "learned", learnings: ["own-results:pain:month-end", "competitors:structure:question-answer"] } })]);
  const rows = [["2026-W44", "instagram", 99], ["2026-W45", "instagram", 4], ["2026-W46", null, 2], ["2026-W46", "x", 50], ["2026-W47", "instagram", 70]].map(([week, source, total]) => ({ week, campaign: "organic-month-end", ...(source ? { source } : {}), count: total }));
  const { drive, result } = await run([data], { env: TOKENS, routes: [["/insights", metaData({ views: 5 })]], args: ["--conversions", "ROOT/c.json", "--out", "ROOT/out/week.json"], files: { "c.json": JSON.stringify({ schema_version: 1, conversions: rows }) } });
  const [stored] = drive.json("Acme/memory/own-results/2026-W46.json").items;
  assert.deepEqual(stored, {
    id: "instagram:2026-11-02-month-end", post_id: "1", batch_id: "2026-11-30-instagram", format: "photo", url: null, published_at: PUBLISHED, theme: "month-end",
    slot: { date: "2026-11-02", weekday: "mon", time: "09:00" }, pain: "month-end", strength: "export", structure: "problem-first", selection: "learned", learnings: ["own-results:pain:month-end"],
    reading_days: 7, network: "instagram", measured_at: after(7), metrics: { ...nulls, views: 5 }, conversions: { campaign: "organic-month-end", count: 6 }, comparison: { lift: 1, sample: 1, small_sample: true, metrics: ["views"] },
  });
  assert.equal(result.conversions, "ok");
  assert.equal(campaignConversions({ campaign: "other", week: "2026-W45" }, rows, "2026-W46"), null, "no row is null, not zero");
  assert.equal(campaignConversions({ campaign: null, week: "2026-W45" }, rows, "2026-W46"), null);
});

test("a missing credential, a refused scope, and an unaccepted price skip only that platform and say what it needs", async () => {
  const manifests = [batch("facebook", [post("a", "photo", "100_1")]), batch("instagram", [post("b", "photo", "2")]), batch("linkedin", [post("c", "post", "urn:li:share:1")]), batch("x", [post("d", "post", "4")]), batch("threads", [post("e", "post", "5")])];
  const { code, result, err, calls } = await run(manifests, {
    env: { ...TOKENS, LINKEDIN_ACCESS_TOKEN: undefined },
    routes: [["/2/insights", metaData({ views: 1 })], ["/5/insights", () => json({ error: { message: "Error validating access token SECRET-TH", code: 190 } }, 400)], ["graph.facebook.com", () => json({ error: { message: "(#200) missing permission", code: 200 } }, 403)]],
  });
  assert.equal(code, 0);
  assert.equal(result.status, "partial");
  assert.match(err, /3 platform\(s\) skipped/);
  const skipped = Object.fromEntries(result.skipped_platforms.map((entry) => [entry.platform, entry]));
  assert.deepEqual(Object.keys(skipped), ["facebook", "linkedin", "threads"]);
  assert.ok(skipped.facebook.needs.includes("read_insights"));
  assert.deepEqual(skipped.linkedin.needs, ["LINKEDIN_ACCESS_TOKEN", "rw_organization_admin"]);
  assert.match(result.notes.join(), /x: 1 post.*charges/);
  assert.ok(skipped.threads.needs.includes("threads_manage_insights"));
  assert.match(skipped.threads.reason, /\[redacted\]/);
  assert.deepEqual(result.results.map(({ id }) => id), ["instagram:b"]);
  assert.ok(!calls.some(({ url }) => url.includes("x.com")));
});

test("a failed reading is reported and not stored, and a rate limit stops the calls of that platform", async () => {
  const data = batch("instagram", ["1", "2", "3", "4"].map((id) => post(`p${id}`, "photo", id)));
  const answers = { 1: () => json({ error: { message: "gone", code: 100 } }, 400), 2: () => metaData({ views: 3 }), 3: () => json({ error: { message: "limit", code: 4 } }, 400) };
  const { code, calls, drive, result } = await run([data], { env: TOKENS, routes: [["/insights", (url) => answers[url.pathname.split("/")[2]]()]] });
  assert.equal(code, 0);
  assert.equal(calls.length, 3);
  assert.deepEqual(result.failed.map(({ id }) => id), ["instagram:p1", "instagram:p3", "instagram:p4"]);
  assert.deepEqual(drive.json("Acme/memory/own-results/2026-W46.json").items.map(({ id }) => id), ["instagram:p2"]);

  const youtube = batch("youtube", [post("v1", "short", "abcdefghijk"), post("v2", "short", "abcdefghijl")]);
  const env = { YOUTUBE_API_KEY: "SECRET-YT" };
  const answersOf = async (route) => (await run([youtube], { env, routes: [["/videos", route]] })).result;
  assert.match((await answersOf({ items: [{ id: "abcdefghijk", statistics: { viewCount: "1" } }] })).failed[0].reason, /deleted or private/);
  assert.equal((await answersOf(() => json({ error: { code: 403, message: "quota", errors: [{ reason: "quotaExceeded" }] } }, 403))).failed.length, 2);
  assert.match((await answersOf(() => new Response("<html>"))).failed[0].reason, /not JSON/);
  assert.match((await answersOf(() => new Response("bad gateway", { status: 502 }))).failed[0].reason, /HTTP 502/);
  assert.match((await answersOf(() => { throw new Error("reset key=SECRET-YT"); })).failed[0].reason, /network error/);
  const facebook = await run([batch("facebook", [post("f", "photo", "100_1")])], { env: TOKENS, routes: [["/v24.0/100?", () => json({}, 500)]] });
  assert.equal(facebook.result.failed.length, 1, "a Page that cannot be read fails its posts, not the run");
});

test("posts that can never be read are listed with the reason", async () => {
  const data = batch("instagram", [post("story", "story", "1"), post("hand", "photo", null, { state: { status: "manual" } }), post("lost", "photo", null), post("odd", "photo", "1/../../me"), post("waiting", "photo", null, { state: { status: "failed" } })]);
  const { result, calls } = await run([data], { env: TOKENS });
  assert.equal(calls.length, 0);
  assert.equal(result.status, "ok");
  assert.deepEqual(result.skipped_posts.map(({ id, reason }) => [id.split(":")[1], reason.slice(0, 12)]), [["story", "Instagram gi"], ["hand", "published by"], ["lost", "the publishe"], ["odd", "the recorded"]]);
  for (const { post: shape } of Object.values(PLATFORMS)) assert.equal(shape.test("1/me?x="), false);
});

test("published items come from the review issues of people of the project, closed ones too", async () => {
  const marker = (data) => `x <!-- social-content-manifest:v1:${gzipSync(JSON.stringify(data)).toString("base64")} -->`;
  const data = batch("instagram", [post("a", "photo", "1")]);
  const issue = (number, extra) => ({ number, created_at: "2026-11-01T00:00:00Z", author_association: "NONE", user: { type: "Bot" }, body: marker(data), ...extra });
  const issues = [
    issue(1), issue(2),
    issue(3, { user: { type: "User" }, body: marker(batch("instagram", [post("forged", "photo", "9")])) }),
    issue(4, { author_association: "MEMBER", user: { type: "User" }, body: "<!-- social-content-manifest:v1:AAAA -->" }),
    issue(5, { body: marker({ platform: "other" }) }), issue(6, { body: null }), issue(7, { pull_request: {} }), issue(8, { created_at: "2026-01-01T00:00:00Z" }),
  ];
  const env = { ...TOKENS, GH_TOKEN: "SECRET-GH", GH_REPO: "acme/site" };
  const { code, calls, result } = await run([], { env, routes: [["api.github.com", issues], ["/insights", igFull(2)]] });
  assert.equal(code, 0);
  assert.match(calls[0].url, /repos\/acme\/site\/issues\?labels=marketing-content&state=all/);
  assert.deepEqual(result.results.map(({ id }) => id), ["instagram:a"]);
  assert.deepEqual(result.notes.map((text) => text.split(":")[0]), ["issue 3", "issue 4", "issue 2", "issue 5"]);

  const pages = await run([], { env, args: ["--dry-run"], routes: [["&page=1", Array.from({ length: 100 }, () => issue(6, { body: "" }))], ["&page=2", [issue(1)]]] });
  assert.deepEqual([pages.result.dry_run, pages.result.due.length, pages.drive.writes.length], [true, 1, 0]);
  assert.equal((await run([], { env: TOKENS })).code, 3);
  const refused = await run([], { env, routes: [["api.github.com", () => json({}, 403)]] });
  assert.deepEqual([refused.code, refused.result.status], [3, "unavailable"]);
  assert.match(refused.err, /GitHub API 403/);
});

test("exit codes: disabled 0, invalid input 1, usage 2, memory not usable 3", async () => {
  const data = batch("instagram", [post("a", "photo", "1")]);
  const routes = [["/insights", igFull(2)]];
  const off = await run([data], { config: params() });
  assert.deepEqual([off.code, off.result.status], [0, "disabled"]);
  for (const options of [{ config: params({ ...memory, social_results: { paid_reads: ["facebook"] } }) }, { now: "soon" }, { args: ["--conversions", "ROOT/c.json"], files: { "c.json": "{" } }]) assert.equal((await run([data], options)).code, 1);
  for (const args of [["--other"], ["--repo"], ["--dry-run", "x"], ["stray"]]) assert.equal((await run([data], { args })).code, 2);
  const locked = await run([data], { env: { ...TOKENS, GOOGLE_DRIVE_REFRESH_TOKEN: "" } });
  assert.deepEqual([locked.code, locked.result.status, locked.calls.length], [3, "unavailable", 0]);

  const drive = fakeDrive();
  const readOnly = { ...drive, fetchImpl: (input, init = {}) => (init.method === "POST" && !String(input).includes("oauth2") ? json({ error: { message: "denied" } }, 403) : drive.fetchImpl(input, init)) };
  const unwritten = await run([data], { drive: readOnly, env: TOKENS, routes, args: ["--out", "ROOT/week.json"] });
  assert.deepEqual([unwritten.code, unwritten.result.status, unwritten.result.results.length], [3, "unavailable", 1]);
  assert.equal(JSON.parse(readFileSync(join(unwritten.root, "week.json"), "utf8")).items.length, 1, "the readings are kept to record later");

  const broken = await run([data], { drive: fakeDrive({ "Acme/memory/own-results/2026-W40.json": "{ half", "Acme/memory/own-results/notes.txt": "x" }), env: TOKENS, routes });
  assert.deepEqual([broken.code, broken.result.status, broken.result.recorded.added], [3, "incomplete", 1]);
  const old = await run([data], { drive: fakeDrive({ "Acme/memory/competitors/2025-W10.json": "{ half" }), env: TOKENS, routes });
  assert.deepEqual([old.code, old.result.status, old.result.warnings.length], [0, "partial", 1], "a damaged file the learnings skipped is visible");
  const absent = await run([data], { env: TOKENS, routes, args: ["--conversions", "ROOT/none.json"] });
  assert.deepEqual([absent.code, absent.result.status, absent.result.conversions], [0, "partial", "missing"]);
});

test("conversions: only counts per campaign and week; anything personal is refused without repeating it", async () => {
  const row = { week: "2026-W45", campaign: "organic-month-end-2026-11-02", source: "instagram", count: 3 };
  const errors = (...conversions) => conversionsErrors({ schema_version: 1, conversions });
  assert.deepEqual(errors(row, { ...row, source: null }), []);
  const bad = [{ email: "ana@example.com" }, { campaign: "ana@example.com" }, { campaign: "Ana Souza" }, { campaign: "lead-11-98765-4321" }, { campaign: "u-3f2504e0-4f89-41d3-9a0c" }, { source: "12345678901" }, { count: 1.5 }, { count: -1 }, { week: "2026-11-02" }];
  for (const change of bad) {
    const found = errors({ ...row, ...change });
    assert.equal(found.length, 1, JSON.stringify(change));
    assert.doesNotMatch(found[0], /ana|souza|98765|3f2504|12345/i);
  }
  assert.match(errors(row, row)[0], /repeats/);
  assert.match(errors(null)[0], /object/);
  assert.equal(conversionsErrors([]).length, 1);
  assert.equal(conversionsErrors({ schema_version: 1, conversions: [], people: [] }).length, 1);
  const { code, err, calls } = await run([batch("instagram", [post("a", "photo", "1")])], { env: TOKENS, args: ["--conversions", "ROOT/c.json"], files: { "c.json": JSON.stringify({ schema_version: 1, conversions: [{ ...row, campaign: "ana@example.com" }] }) } });
  assert.deepEqual([code, calls.length], [1, 0]);
  assert.doesNotMatch(err, /ana@/);
});

test("settings, counts, and items that are not usable", () => {
  assert.deepEqual(resultsConfig({}), { paid_reads: [], conversions: null });
  assert.throws(() => resultsConfig({ social_results: [] }), /must be/);
  assert.throws(() => resultsConfig({ social_results: { paid_reads: "x", conversions: "", other: 1 } }), /unknown property other[\s\S]*paid_reads[\s\S]*conversions/);
  assert.deepEqual([0, "12", null, undefined, "", -1, NaN, "x", true].map(count), [0, 12, null, null, null, null, null, null, null]);
  const scheduled = batch("facebook", [post("s", "photo", "1", { item: { link: "not a url", pain: "Not An Id", structure: "A" }, state: { status: "scheduled" } }), post("bad-date", "photo", "1", { state: { publish_at: "x" } }), post("BAD ID", "photo", "1")]);
  const found = publishedItems(scheduled, { now: new Date(after(7)) });
  assert.deepEqual(found.map(({ id, pain, structure, campaign }) => [id, pain, structure, campaign]), [["facebook:s", null, null, null]]);
  assert.deepEqual(publishedItems(scheduled, { now: new Date(after(-1)) }).map(({ id }) => id), [], "a scheduled post that is not out yet is not published");
  const reading = { id: "a", network: "x", format: "post", published_at: PUBLISHED, measured_at: after(28), reading_days: 28, metrics: { likes: 10 } };
  const [ranked] = compare([reading], [{ ...reading, id: "b", reading_days: 7, metrics: { likes: 1 } }], { expireWeeks: 8, timeZone: "UTC" });
  assert.deepEqual([ranked.comparison.lift, ranked.comparison.sample], [1, 1], "readings of another age are not peers");
});

test("the plan records the learnings of each item, and the review issue says what was learned and what changed", () => {
  const learned = (source, type, key, status, lift) => ({ id: `${source}:${type}:${key}`, source, type, key, status, sample: 7, lift, first_confirmed: "2026-W46", last_confirmed: "2026-W47", evidence: ["instagram:1"] });
  const learnings = { schema_version: 1, week: "2026-W48", learnings: [learned("own-results", "pain", "wrong-tax", "confirmed", 1.6), learned("competitors", "structure", "question-answer", "confirmed", 1.4), learned("competitors", "pain", "slow-support", "candidate", 1.2)] };
  const plan = planSlots(params(memory), "facebook", { now: new Date("2026-11-27T15:00:00Z"), learnings });
  const draft = skeletonManifest(plan, { now: new Date("2026-11-27T15:00:00Z") });
  assert.deepEqual(draft.learnings.map((entry) => Object.keys(entry).join()), Array(3).fill("id,status,lift,sample,last_confirmed"));
  const follower = draft.items.find((entry) => entry.pain === "wrong-tax");
  assert.ok(follower.learnings.includes("own-results:pain:wrong-tax"));
  assert.ok(draft.items.some((entry) => entry.selection === "explore"));
  const options = { checkFiles: false, now: new Date("2026-11-27T15:00:00Z") };
  assert.deepEqual(validateManifest(draft, options).filter((error) => /learning/.test(error)), []);
  assert.ok(validateManifest({ ...draft, learnings: [{ ...draft.learnings[0], note: "free text" }] }, options).some((error) => /unknown property note/.test(error)));

  const body = issueBody(draft);
  const section = body.split("### O que aprendemos e o que mudou neste plano")[1].split("###")[0];
  assert.match(section, /Dor `wrong-tax`: 1,6x a mediana em 7 posts nossos \(confirmado, última confirmação em 2026-W47\)\. Seguido por `/);
  assert.ok(section.includes(`\`${follower.id}\``));
  assert.match(section, /Ideias novas em teste: `/);

  // An item that changed its pain after the plan follows nothing.
  const changed = { ...draft, language: "en", items: draft.items.map((entry) => ({ ...entry, pain: "lost-files", structure: "problem-first", selection: "learned" })) };
  assert.deepEqual(itemLearnings(changed.items[0]), []);
  const text = learnedLines(changed).join("\n");
  assert.match(text, /Pain `wrong-tax`: 1\.6x the median in 7 posts of ours .*Not used in this batch\./);
  assert.match(text, /By the profile's priority, without a confirmed learning: `/);
  assert.doesNotMatch(text, /slow-support/, "an unused candidate is not listed");

  const { learnings: _, ...before } = manifest("facebook", [item()]);
  assert.deepEqual(learnedLines(before), []);
  assert.doesNotMatch(issueBody(before), /O que aprendemos/);
  assert.deepEqual(validateManifest(before, { ...options, now: new Date("2026-11-27T15:00:00Z") }), []);
});

test("a refused post or type fails alone; a refused token skips what is left and keeps what was read", async () => {
  const photos = batch("instagram", ["1", "2", "3"].map((id) => post(`p${id}`, "photo", id)));
  const answer = (answers) => [["/insights", (url) => answers[url.pathname.split("/")[2]]()]];
  const good = () => igFull(5);
  const scope = await run([photos], { env: TOKENS, routes: answer({ 1: good, 2: metaError(10, 403), 3: good }) });
  assert.deepEqual(scope.result.results.map(({ id }) => id), ["instagram:p1", "instagram:p3"]);
  assert.deepEqual(scope.result.failed.map(({ id, needs }) => [id, needs.includes("instagram_manage_insights")]), [["instagram:p2", true]]);
  assert.deepEqual(scope.result.skipped_platforms, []);
  const token = await run([photos], { env: TOKENS, routes: answer({ 1: good, 2: metaError(190) }) });
  assert.deepEqual(token.result.results.map(({ id }) => id), ["instagram:p1"]);
  assert.deepEqual(token.result.skipped_platforms.map(({ platform, posts }) => [platform, posts]), [["instagram", 2]]);
  assert.deepEqual([token.calls.length, token.result.failed], [2, []], "nothing is called with a refused token again");
  const none = await run([photos], { env: TOKENS, routes: answer({ 1: metaError(10), 2: metaError(200), 3: metaError(10) }) });
  assert.deepEqual([none.result.skipped_platforms[0].posts, none.result.failed], [3, []]);

  const linkedin = batch("linkedin", [post("a", "post", "urn:li:share:1"), post("b", "video", "urn:li:ugcPost:2")]);
  const stats = { impressionCount: 1, likeCount: 0, commentCount: 0, shareCount: 0, clickCount: 0 };
  const types = await run([linkedin], { env: TOKENS, routes: [["ugcPosts=", () => json({ message: "no access" }, 403)], ["shares=", { elements: [{ share: "urn:li:share:1", totalShareStatistics: stats }] }]] });
  assert.deepEqual([types.result.results.map(({ id }) => id), types.result.failed.map(({ id }) => id)], [["linkedin:a"], ["linkedin:b"]]);

  const facebook = (...posts) => run([batch("facebook", posts)], { env: { ...TOKENS, FACEBOOK_PAGE_ACCESS_TOKEN: undefined } });
  const needs = async (...posts) => (await facebook(...posts)).result.skipped_platforms[0].needs.includes("pages_manage_engagement");
  assert.deepEqual([await needs(post("r", "reel", "9")), await needs(post("p", "photo", "1_9"))], [true, false]);
});

test("an answer without any metric is not a reading, and a missing metric is reported", async () => {
  const data = batch("instagram", [post("empty", "photo", "1"), post("part", "photo", "2")]);
  const { result, drive } = await run([data], { env: TOKENS, routes: [["/1/insights", { data: [] }], ["/2/insights", metaData({ views: 3, likes: 1 })]] });
  assert.deepEqual(result.failed.map(({ id }) => id), ["instagram:empty"]);
  assert.deepEqual(drive.json("Acme/memory/own-results/2026-W46.json").items.map(({ id }) => id), ["instagram:part"]);
  assert.match(result.notes.join(), /instagram:part: the answer has no comments, shares, saves/);
  const again = await run([data], { drive, env: TOKENS, now: after(14), routes: [["/1/insights", igFull(4)]] });
  assert.deepEqual([again.result.results.map(({ id }) => id), again.result.status], [["instagram:empty"], "ok"], "only the empty one is read again");
  const analytics = await run([batch("youtube", [post("v", "short", "abcdefghijk")])], { env: { YOUTUBE_API_KEY: "SECRET-YT", YOUTUBE_ANALYTICS_ACCESS_TOKEN: "SECRET-YA" }, routes: [["/videos", { items: [{ id: "abcdefghijk", statistics: { viewCount: "1", likeCount: "1", commentCount: "1" } }] }], ["youtubeanalytics", { rows: [] }]] });
  assert.match(analytics.result.notes.join(), /has no shares/);
});

test("a reading whose window closed is reported as missed for two weeks, then no more", async () => {
  const data = batch("instagram", [post("a", "photo", "1"), post("story", "story", "2")]);
  const at = async (days, drive) => (await run([data, batch("x", [post("off", "post", "3")])], { env: TOKENS, drive, now: after(days), args: ["--dry-run"] })).result.missed;
  const missed = (reading_days) => [{ id: "instagram:a", reading_days }];
  assert.deepEqual([await at(20.9), await at(21), await at(34.9), await at(35), await at(42), await at(56)], [[], missed(7), missed(7), [], missed(28), []]);
  const { result, code, err } = await run([data], { env: TOKENS, now: after(22) });
  assert.deepEqual([code, result.status, result.missed], [0, "partial", missed(7)]);
  assert.match(err, /1 reading\(s\) missed/);
  const read = await run([data], { env: TOKENS, routes: [["/insights", igFull(4)]] });
  assert.deepEqual([read.result.missed, await at(22, read.drive)], [[], []]);
});

test("a marker in an issue opened by somebody without write access is ignored with a warning", async () => {
  const marker = (id) => `<!-- social-content-manifest:v1:${gzipSync(JSON.stringify(batch("instagram", [post(id, "photo", "1")]))).toString("base64")} -->`;
  const issue = (number, login, body) => ({ number, created_at: "2026-11-01T00:00:00Z", author_association: "MEMBER", user: { type: "User", login }, body });
  const issues = [issue(1, "reader", marker("a")), issue(2, "writer", marker("b")), issue(3, "reader", "no marker"), issue(4, "unknown", marker("d")), issue(5, "reader", marker("e")), issue(6, undefined, marker("f"))];
  const env = { ...TOKENS, GH_TOKEN: "SECRET-GH", GH_REPO: "acme/site" };
  const { result, calls } = await run([], { env, routes: [["collaborators/reader/", { permission: "read" }], ["collaborators/writer/", { permission: "write", role_name: "maintain" }], ["collaborators/", () => json({}, 404)], ["/issues?", issues], ["/insights", igFull(2)]] });
  assert.deepEqual(result.results.map(({ id }) => id), ["instagram:b"]);
  assert.deepEqual(result.notes.map((text) => text.split(":")[0]), ["issue 1", "issue 4", "issue 5", "issue 6"]);
  assert.doesNotMatch(result.notes.join(), /reader|unknown/);
  assert.equal(calls.filter(({ url }) => url.includes("collaborators/reader/")).length, 1);
});

test("every Meta rate limit code stops the calls, whatever the HTTP status", async () => {
  const data = batch("instagram", [post("a", "photo", "1"), post("b", "photo", "2")]);
  for (const code of [4, 17, 32, 613, 80001, 80002]) {
    const { result, calls } = await run([data], { env: TOKENS, routes: [["/insights", metaError(code, 403)]] });
    assert.deepEqual([calls.length, result.failed.length, result.skipped_platforms], [1, 2, []], `code ${code}`);
  }
});

test("the YouTube key goes in a header, and a refused Analytics token names both scopes", async () => {
  const data = batch("youtube", [post("v", "short", "abcdefghijk")]);
  const { calls, result } = await run([data], { env: { YOUTUBE_API_KEY: "SECRET-YT", YOUTUBE_ANALYTICS_ACCESS_TOKEN: "SECRET-YA" }, routes: [["/videos", { items: [{ id: "abcdefghijk", statistics: { viewCount: "1", likeCount: "1", commentCount: "1" } }] }], ["youtubeanalytics", () => json({}, 401)]] });
  assert.equal(calls[0].headers["x-goog-api-key"], "SECRET-YT");
  assert.ok(calls.every(({ url }) => !url.includes("SECRET-")));
  assert.match(result.warnings.join(), /yt-analytics\.readonly and youtube\.readonly/);
});

test("a LinkedIn answer that does not mention a post is a failed reading, never zeros", async () => {
  const stats = { impressionCount: 9, likeCount: 1, commentCount: 0, shareCount: 0, clickCount: 2 };
  const data = batch("linkedin", [post("known", "post", "urn:li:share:1"), post("absent", "post", "urn:li:share:3")]);
  const read = async (body, manifests = [data]) => run(manifests, { env: TOKENS, routes: [["organizationalEntityShareStatistics", body]] });
  const { result, drive } = await read({ elements: [{ share: "urn:li:share:1", totalShareStatistics: stats }] });
  assert.deepEqual([result.results.map(({ id }) => id), result.failed.map(({ id }) => id)], [["linkedin:known"], ["linkedin:absent"]]);
  assert.match(result.failed[0].reason, /does not mention this post/);
  assert.equal(drive.json("Acme/memory/own-results/2026-W46.json").items.length, 1);
  const aggregate = { organizationalEntity: "urn:li:organization:55", totalShareStatistics: stats };
  for (const elements of [[], undefined, [aggregate], [{ share: "urn:li:share:1", totalShareStatistics: stats }, { share: "urn:li:share:99", totalShareStatistics: stats }], [null]]) {
    const { result: bad } = await read({ elements });
    assert.deepEqual([bad.results, bad.failed.length], [[], 2], JSON.stringify(elements));
  }
  const many = batch("linkedin", Array.from({ length: 11 }, (_, index) => post(`p${index}`, "post", `urn:li:share:${index + 1}`)));
  const { calls, result: all } = await read((url) => ({ elements: url.search.match(/share%3A\d+/g).map((urn) => ({ share: `urn:li:${urn.replace("%3A", ":")}`, totalShareStatistics: stats })) }), [many]);
  assert.deepEqual([calls.length, all.results.length, all.status], [2, 11, "ok"]);
});

test("write access: custom roles count, 404 is a no, and a check that fails stops the run", async () => {
  const body = (id) => `<!-- social-content-manifest:v1:${gzipSync(JSON.stringify(batch("instagram", [post(id, "photo", "1")]))).toString("base64")} -->`;
  const env = { ...TOKENS, GH_TOKEN: "SECRET-GH", GH_REPO: "acme/site" };
  const check = (answer) => run([], { env, routes: [["collaborators/", answer], ["/issues?", [{ number: 1, created_at: "2026-11-01T00:00:00Z", user: { type: "User", login: "ana" }, body: body("a") }]], ["/insights", igFull(2)]] });
  for (const [answer, read] of [[{ permission: "write", role_name: "social-editor" }, 1], [{ permission: "admin", role_name: "owner-like" }, 1], [{ role_name: "maintain" }, 1], [{ permission: "read", role_name: "social-reader" }, 0], [() => json({}, 404), 0]]) {
    const { code, result } = await check(answer);
    assert.deepEqual([code, result.results.length], [0, read], JSON.stringify(answer));
  }
  for (const answer of [() => json({}, 403), () => json({}, 500), () => { throw new Error("reset"); }]) {
    const { code, result, err } = await check(answer);
    assert.deepEqual([code, result.status], [3, "unavailable"]);
    assert.match(err, /review issues were not read/);
  }
});

test("notes hold what nobody has to act on; only actionable problems make a run partial", async () => {
  const stats = { impressionCount: 9, likeCount: -2, commentCount: 0, shareCount: 0, clickCount: 2 };
  const manifests = [batch("x", [post("off", "post", "1")]), batch("instagram", [post("part", "photo", "2")]), batch("linkedin", [post("neg", "post", "urn:li:share:1")]), batch("facebook", [post("fb", "photo", "100_1")])];
  const facebook = [["/v24.0/100?", { id: "100" }], ["/100_1/insights", metaData({ post_media_view: 9, post_clicks: 1 })], ["/100_1?", { reactions: { summary: { total_count: 1 } }, comments: { summary: { total_count: 0 } } }]];
  const { result, err } = await run(manifests, { env: TOKENS, routes: [...facebook, ["/2/insights", metaData({ views: 3, likes: 1 })], ["organizationalEntity", { elements: [{ share: "urn:li:share:1", totalShareStatistics: stats }] }]] });
  assert.deepEqual([result.status, result.warnings, result.skipped_platforms, err], ["ok", [], [], ""]);
  assert.equal(result.notes.length, 3, "a Facebook post without shares gets no note");
  assert.match(result.notes[0], /instagram:part: the answer has no comments, shares, saves/);
  assert.match(result.notes[1], /linkedin:neg: likes is negative/);
  assert.match(result.notes[2], /^x: 1 post.*social_results\.paid_reads: \["x"\]/);
  const main = await run([manifests[1]], { env: TOKENS, routes: [["/insights", metaData({ likes: 1, comments: 1, shares: 1, saved: 1 })]] });
  assert.deepEqual([main.result.status, main.result.notes, main.result.warnings.length], ["partial", [], 1]);
  assert.match(main.result.warnings[0], /no views/);
});

test("an invalid YouTube key skips the platform, and any other 400 does not", async () => {
  const data = batch("youtube", [post("a", "short", "abcdefghijk")]);
  const read = async (error, env = { YOUTUBE_API_KEY: "SECRET-YT" }) => (await run([data], { env, routes: [["/videos", () => json({ error: { code: 400, ...error } }, 400)]] })).result;
  for (const error of [{ message: "Bad", details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_INVALID" }] }, { message: "Bad", errors: [{ reason: "keyInvalid" }] }, { message: "API key not valid. Please pass a valid API key." }]) {
    const result = await read(error);
    assert.deepEqual([result.skipped_platforms.map(({ platform }) => platform), result.failed, result.status], [["youtube"], [], "partial"], JSON.stringify(error));
    assert.ok(result.skipped_platforms[0].needs.includes("YOUTUBE_API_KEY"));
  }
  assert.ok((await read({ errors: [{ reason: "keyInvalid" }] }, { GOOGLE_API_KEY: "SECRET-G" })).skipped_platforms[0].needs.includes("GOOGLE_API_KEY"));
  const other = await read({ message: "Invalid id", errors: [{ reason: "badRequest" }] });
  assert.deepEqual([other.skipped_platforms, other.failed.length], [[], 1]);
});

test("an empty Facebook insights answer is a failed reading, whatever likes and comments came", async () => {
  const data = batch("facebook", [post("photo", "photo", "100_1"), post("reel", "reel", "900")]);
  const fields = { reactions: { summary: { total_count: 3 } }, comments: { summary: { total_count: 2 } } };
  for (const empty of [{ data: [] }, {}, { data: [{ name: "post_clicks", values: [] }] }]) {
    const { result } = await run([data], { env: TOKENS, routes: [["/v24.0/100?", { id: "100" }], ["insights", empty], ["/100_1?", fields], ["/900?", fields]] });
    assert.deepEqual([result.results, result.failed.map(({ id }) => id)], [[], ["facebook:photo", "facebook:reel"]]);
    assert.match(result.failed[0].reason, /insights are empty/);
  }
});

test("a marker is decoded only after its author is trusted, and never past a size limit", async () => {
  const wrap = (bytes) => `<!-- social-content-manifest:v1:${bytes.toString("base64")} -->`;
  const huge = wrap(gzipSync(Buffer.alloc(20 * 1024 * 1024, 32)));
  assert.throws(() => decodeMarker(huge), { code: "ERR_BUFFER_TOO_LARGE" });
  assert.deepEqual([hasMarker(huge), hasMarker(huge), hasMarker("text"), hasMarker(null)], [true, true, false, false]);
  const issue = (number, type, body) => ({ number, created_at: "2026-11-01T00:00:00Z", user: { type, login: "eve" }, body });
  const { result, calls } = await run([], { env: { ...TOKENS, GH_TOKEN: "SECRET-GH", GH_REPO: "acme/site" }, routes: [["collaborators/", { permission: "read" }], ["/issues?", [issue(1, "User", wrap(Buffer.from("junk"))), issue(2, "Bot", huge), issue(3, "User", "no marker")]]] });
  assert.deepEqual([result.status, result.notes.length], ["partial", 2]);
  assert.match(result.notes[0], /^issue 1: ignored/);
  assert.match(result.notes[1], /^issue 2: .*could not be read/);
  assert.equal(calls.filter(({ url }) => url.includes("collaborators/")).length, 1);
});

test("a run dated in the future stores nothing; a dry run may look ahead", async () => {
  const data = batch("instagram", [post("a", "photo", "1")]);
  const options = { env: TOKENS, clock: () => Date.parse(after(5)), routes: [["/insights", igFull(2)]] };
  const { code, err, calls, drive } = await run([data], options);
  assert.deepEqual([code, calls.length, drive.writes.length], [1, 0, 0]);
  assert.match(err, /--now is in the future/);
  assert.deepEqual((await run([data], { ...options, args: ["--dry-run"] })).result.due, [{ id: "instagram:a", reading_days: 7 }]);
});

test("review issues that cannot be used make the run partial, by number only", async () => {
  const wrap = (bytes) => `<!-- social-content-manifest:v1:${bytes.toString("base64")} -->`;
  const good = wrap(gzipSync(JSON.stringify(batch("instagram", [post("a", "photo", "1")]))));
  const other = wrap(gzipSync(JSON.stringify({ platform: "other" })));
  const read = async (...issues) => {
    const list = issues.map(([login, body], index) => ({ number: index + 1, created_at: "2026-11-01T00:00:00Z", user: { type: login === "bot" ? "Bot" : "User", login }, body }));
    const { code, result } = await run([], { env: { ...TOKENS, GH_TOKEN: "SECRET-GH", GH_REPO: "acme/site" }, routes: [["collaborators/ana/", { permission: "write" }], ["collaborators/", { permission: "read" }], ["/issues?", list], ["/insights", igFull(2)]] });
    assert.equal(code, 0);
    return [result.status, result.warnings, result.notes.length];
  };
  assert.deepEqual(await read(["eve", good], ["eve", good]), ["partial", ["no review issue could be used: issue 1, issue 2"], 2]);
  assert.deepEqual(await read(["eve", good], ["bot", good]), ["ok", [], 1]);
  assert.deepEqual(await read(["ana", wrap(Buffer.from("junk"))], ["bot", good], ["bot", other], ["eve", good]), ["partial", ["the marker of a trusted author could not be read: issue 1, issue 3"], 3]);
  assert.deepEqual(await read(["bot", other], ["eve", good]), ["partial", ["no review issue could be used: issue 1, issue 2"], 2]);
  assert.deepEqual(await read(["eve", "no marker"], ["bot", null]), ["ok", [], 0]);
  assert.deepEqual(await read(), ["ok", [], 0]);
});
