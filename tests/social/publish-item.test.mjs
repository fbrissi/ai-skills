import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GraphClient } from "../../.rulesync/skills/facebook-publish/scripts/graph.mjs";
import { main as facebookMain, publish as publishFacebook } from "../../.rulesync/skills/facebook-publish/scripts/publish-facebook.mjs";
import { main as instagramMain, publish as publishInstagram } from "../../.rulesync/skills/instagram-publish/scripts/publish-instagram.mjs";
import { LinkedInClient, littleText } from "../../.rulesync/skills/linkedin-publish/scripts/linkedin.mjs";
import { callsInLast24h, main as linkedinMain, publish as publishLinkedin } from "../../.rulesync/skills/linkedin-publish/scripts/publish-linkedin.mjs";
import { main as threadsMain, publish as publishThreads } from "../../.rulesync/skills/threads-publish/scripts/publish-threads.mjs";
import { ThreadsClient } from "../../.rulesync/skills/threads-publish/scripts/threads.mjs";
import { main as xMain, publish as publishX } from "../../.rulesync/skills/x-publish/scripts/publish-x.mjs";
import { XClient } from "../../.rulesync/skills/x-publish/scripts/x.mjs";
import { main as youtubeMain, publish as publishYoutube, uploadsInLast24h } from "../../.rulesync/skills/youtube-publish/scripts/publish-youtube.mjs";
import { composeText, isDuplicateRefusal, isPublished, itemFlags, recordRepeat, validateManifest } from "../../shared/scripts/social-manifest.mjs";
import { fakeFetch, item, jpeg, json, manifest, NOW, png, sink, tempDir, writeManifest } from "./helpers.mjs";

const LATER = "2026-12-05T12:30:00-03:00";
const PAST = "2026-11-20T10:00:00.000Z";
const S3 = { endpoint: "https://acc.r2.cloudflarestorage.com", accessKeyId: "AK", secretAccessKey: "SK", bucket: "b", publicBaseUrl: "https://cdn.example", region: "auto" };

function setup(platform, items, overrides) {
  const dir = tempDir({ "media/card.png": png(1080, 1350), "media/a.jpg": jpeg(1080, 1350), "media/v.mp4": "video-bytes" });
  const data = manifest(platform, items, overrides);
  return { dir, data, path: writeManifest(dir, data) };
}
const saved = (s) => JSON.parse(readFileSync(s.path, "utf8"));
const done = (extra = {}) => ({ status: "published", remote_id: "orig", url: "https://example.com/orig", publish_at: PAST, at: PAST, attempts: 1, error: null, ...extra });
const unapproved = { approval: { status: "pending" } };

// ---------- shared ----------

test("--repeat needs --item, --only is an alias of --item, and an item id is required", () => {
  assert.deepEqual(itemFlags(["m.json", "--item", "a", "--repeat"]), { item: "a", repeat: true });
  assert.deepEqual(itemFlags(["m.json", "--only", "a"], ["--only"]), { item: "a", repeat: false });
  assert.deepEqual(itemFlags(["m.json"]), { item: null, repeat: false });
  assert.throws(() => itemFlags(["m.json", "--repeat"]), /--repeat needs --item <id>/);
  assert.throws(() => itemFlags(["m.json", "--item"]), /--item needs an item id/);
  assert.throws(() => itemFlags(["m.json", "--item", "a", "--only", "b"], ["--only"]), /name different items/);
});

test("an item is out when published, handed out, or natively scheduled for a time that has passed", () => {
  const data = manifest("facebook", [item({ id: "a" })]);
  assert.equal(isPublished(data, "a", NOW), false);
  data.state.a = done();
  assert.equal(isPublished(data, "a", NOW), true);
  data.state.a = { status: "scheduled", publish_at: LATER, at: PAST };
  assert.equal(isPublished(data, "a", NOW), false, "scheduled for later: --item publishes it now");
  assert.equal(isPublished(data, "a", new Date("2026-12-06T00:00:00Z")), true);
  data.state.a = { status: "manual", at: PAST };
  assert.equal(isPublished(data, "a", NOW), true);
  data.state.a = { status: "skipped", at: PAST };
  assert.equal(isPublished(data, "a", NOW), false);
});

test("repetitions are appended to the state history, keep the original result, and pass the schema", () => {
  const dir = tempDir({ "media/card.png": png(1080, 1350) });
  const data = manifest("facebook", [item({ id: "a" })], { state: { a: done() } });
  recordRepeat(data, "a", { post_id: "p2", url: "https://example.com/p2" }, NOW);
  recordRepeat(data, "a", { post_id: "p3", url: null, extra: { warnings: ["w"] } }, NOW);
  assert.equal(data.state.a.remote_id, "orig");
  assert.equal(data.state.a.attempts, 1);
  assert.deepEqual(data.state.a.history.map((entry) => [entry.trigger, entry.post_id, entry.published_at]), [["repeat", "p2", NOW.toISOString()], ["repeat", "p3", NOW.toISOString()]]);
  assert.deepEqual(validateManifest(data, { manifestDir: dir, now: NOW }), []);
  data.state.a.history.push({ trigger: "cron", published_at: "yesterday" });
  const errors = validateManifest(data, { manifestDir: dir, now: NOW });
  assert.ok(errors.some((error) => error.includes("history[2].trigger")));
  assert.ok(errors.some((error) => error.includes("history[2].published_at")));
});

// ---------- Facebook ----------

const facebookGraph = () => {
  let posts = 0;
  return fakeFetch([
    [(url) => url.endsWith("/123/photos"), () => ({ id: "photo" })],
    [(url) => url.endsWith("/123/feed"), () => ({ id: `123_new${++posts}` })],
    [(url) => url.endsWith("/123_sched"), () => ({ success: true })],
  ]);
};
const facebook = (s, fetchImpl, extra = {}) => publishFacebook(s.data, { manifestDir: s.dir, manifestPath: s.path, client: new GraphClient({ token: "page-token-value", fetchImpl }), pageId: "123", execute: true, now: NOW, out: sink(), ...extra });

test("Facebook --item publishes a not yet scheduled item now instead of scheduling it", async () => {
  const s = setup("facebook", [item({ id: "a", publish_at: LATER, date: "2026-12-05" }), item({ id: "b", publish_at: LATER, date: "2026-12-05" })]);
  const fetchImpl = facebookGraph();
  const out = sink();
  await facebook(s, fetchImpl, { item: "a", out });
  const feed = fetchImpl.calls.find((call) => call.url.endsWith("/feed"));
  assert.equal(new URLSearchParams(feed.body).get("published"), "true");
  assert.equal(new URLSearchParams(feed.body).get("scheduled_publish_time"), null);
  assert.match(out.text(), /^published: a now \(123_new1\)$/m);
  assert.equal(saved(s).state.a.status, "published");
  assert.equal(saved(s).state.b, undefined, "only the named item");
});

test("Facebook --item publishes an item already scheduled on the Page now, without a second post", async () => {
  const s = setup("facebook", [item({ id: "a", type: "post", media: [], publish_at: LATER, date: "2026-12-05" })], { state: { a: { status: "scheduled", remote_id: "123_sched", url: "https://www.facebook.com/123_sched", publish_at: LATER, at: PAST, attempts: 1 } } });
  const fetchImpl = facebookGraph();
  const out = sink();
  await facebook(s, fetchImpl, { item: "a", out });
  assert.equal(fetchImpl.calls.length, 1);
  assert.match(fetchImpl.calls[0].url, /\/v24\.0\/123_sched$/);
  assert.equal(fetchImpl.calls[0].body.get("is_published"), "true");
  assert.match(out.text(), /^published: a now \(123_sched\)$/m);
  const state = saved(s).state.a;
  assert.equal(state.status, "published");
  assert.equal(state.remote_id, "123_sched");
  assert.equal(state.extra.scheduled_for, LATER);
});

test("Facebook refuses to publish a scheduled Reel early, and calls nothing", async () => {
  const reel = item({ id: "r", type: "reel", publish_at: LATER, date: "2026-12-05", media: [{ path: "media/v.mp4", kind: "video", width: 1080, height: 1920, duration: 20 }] });
  const s = setup("facebook", [reel], { state: { r: { status: "scheduled", remote_id: "v1", publish_at: LATER, at: PAST, attempts: 1 } } });
  const fetchImpl = facebookGraph();
  await assert.rejects(facebook(s, fetchImpl, { item: "r" }), /Reel scheduled for .* Meta Business Suite/);
  assert.equal(fetchImpl.calls.length, 0);
});

test("Facebook --item on a published item is a no-op; --repeat posts it again into the history", async () => {
  const s = setup("facebook", [item({ id: "a", type: "post", media: [] })], { state: { a: done() } });
  const fetchImpl = facebookGraph();
  const out = sink();
  await facebook(s, fetchImpl, { item: "a", out });
  assert.equal(out.text(), "already published: a\n");
  assert.equal(fetchImpl.calls.length, 0);
  const again = sink();
  await facebook(s, fetchImpl, { item: "a", repeat: true, out: again });
  assert.equal(again.text(), "repeat: a https://www.facebook.com/123_new1\n");
  const state = saved(s).state.a;
  assert.equal(state.remote_id, "orig");
  assert.deepEqual(state.history, [{ trigger: "repeat", status: "published", post_id: "123_new1", url: "https://www.facebook.com/123_new1", published_at: NOW.toISOString() }]);
});

test("Facebook CLI: --only stays an alias, --repeat needs --item, and an unapproved batch is refused", async () => {
  const s = setup("facebook", [item({ id: "a" })], unapproved);
  await assert.rejects(facebookMain([s.path, "--repeat"], { env: {}, out: sink() }), /--repeat needs --item/);
  const dry = sink();
  await facebookMain([s.path, "--only", "a", "--now", NOW.toISOString()], { env: {}, out: dry });
  assert.equal(dry.text(), "dry run: a photo now\n");
  await assert.rejects(facebook(s, facebookGraph(), { item: "a" }), /not approved/);
  await assert.rejects(facebook(s, facebookGraph(), { item: "missing" }), /unknown item: missing/);
});

// ---------- YouTube ----------

const short = (id, extra = {}) => item({ id, type: "short", title: "Lote", caption: null, description: "Emita o lote.", publish_at: LATER, date: "2026-12-05", media: [{ path: "media/v.mp4", kind: "video", width: 1080, height: 1920, duration: 30 }], ...extra });
const youtubeApi = ({ stillPrivate = false } = {}) => {
  let videos = 0;
  return fakeFetch([
    [(url) => url.includes("/upload/youtube/v3/videos?uploadType=resumable"), () => new Response("", { status: 200, headers: { location: "https://upload.example/session" } })],
    [(url) => url === "https://upload.example/session", () => ({ id: `vid${++videos}` })],
    [(url, call) => url.includes("/youtube/v3/videos?part=status&id="), () => ({ items: [{ id: "sched", status: { uploadStatus: "processed", privacyStatus: "private", publishAt: "2026-12-05T15:30:00Z", license: "creativeCommon", embeddable: true, publicStatsViewable: false, madeForKids: false, selfDeclaredMadeForKids: false, containsSyntheticMedia: true } }] })],
    [(url, call) => url.endsWith("/youtube/v3/videos?part=status") && call.method === "PUT", (url, call) => ({ id: "sched", status: stillPrivate ? { privacyStatus: "private", publishAt: "2026-12-05T15:30:00Z" } : JSON.parse(call.body).status })],
  ]);
};
const youtube = (s, fetchImpl, extra = {}) => publishYoutube(s.data, { manifestDir: s.dir, manifestPath: s.path, api: { fetchImpl, token: "yt-token" }, execute: true, now: NOW, out: sink(), ...extra });

test("YouTube --item uploads a not yet scheduled item public now, without publishAt", async () => {
  const s = setup("youtube", [short("a")]);
  const fetchImpl = youtubeApi();
  const out = sink();
  await youtube(s, fetchImpl, { item: "a", out });
  const status = JSON.parse(fetchImpl.calls[0].body).status;
  assert.equal(status.privacyStatus, "public");
  assert.equal(status.publishAt, undefined);
  assert.equal(out.text(), "published: a public https://www.youtube.com/shorts/vid1\n");
  assert.equal(saved(s).state.a.status, "published");
});

test("YouTube --item makes a scheduled video public now and clears publishAt, keeping the other status fields", async () => {
  const s = setup("youtube", [short("a")], { state: { a: { status: "scheduled", remote_id: "sched", url: "https://www.youtube.com/shorts/sched", publish_at: LATER, at: PAST, attempts: 1 } } });
  const fetchImpl = youtubeApi();
  const out = sink();
  await youtube(s, fetchImpl, { item: "a", out });
  assert.equal(fetchImpl.calls.length, 2, "read the status, then update it; no upload");
  const update = JSON.parse(fetchImpl.calls[1].body);
  assert.deepEqual(update, { id: "sched", status: { privacyStatus: "public", license: "creativeCommon", embeddable: true, publicStatsViewable: false, selfDeclaredMadeForKids: false, containsSyntheticMedia: true } });
  assert.equal(out.text(), "published: a public https://www.youtube.com/shorts/sched\n");
  assert.equal(saved(s).state.a.status, "published");
  assert.equal(saved(s).state.a.remote_id, "sched");
});

test("YouTube reports a scheduled video that did not go public and keeps it scheduled", async () => {
  const s = setup("youtube", [short("a")], { state: { a: { status: "scheduled", remote_id: "sched", publish_at: LATER, at: PAST, attempts: 1 } } });
  await assert.rejects(youtube(s, youtubeApi({ stillPrivate: true }), { item: "a" }), /still private with publishAt/);
  assert.equal(saved(s).state.a.status, "scheduled");
});

test("YouTube --item on a published video is a no-op; --repeat uploads it again and counts toward the daily limit", async () => {
  const s = setup("youtube", [short("a")], { state: { a: done({ at: NOW.toISOString() }) } });
  const fetchImpl = youtubeApi();
  const out = sink();
  await youtube(s, fetchImpl, { item: "a", out });
  assert.equal(out.text(), "already published: a\n");
  const again = sink();
  await youtube(s, fetchImpl, { item: "a", repeat: true, out: again });
  assert.equal(again.text(), "repeat: a https://www.youtube.com/shorts/vid1\n");
  assert.equal(saved(s).state.a.history[0].post_id, "vid1");
  assert.equal(uploadsInLast24h(saved(s), NOW), 2);
  const limited = sink();
  await youtube(s, fetchImpl, { item: "a", repeat: true, dailyLimit: 2, out: limited });
  assert.match(limited.text(), /daily upload limit reached \(2\/2\): a waits/);
});

// ---------- cron publishers ----------

const xApi = () => {
  let created = 0;
  return fakeFetch([
    [(url) => url === "https://api.x.com/2/tweets", (url, call) => json({ data: { id: JSON.parse(call.body).reply ? "R1" : `P${++created}` } }, 201)],
  ]);
};
const linkedinApi = () =>
  fakeFetch([[(url, call) => url.endsWith("/rest/posts") && call.method === "POST", () => new Response("", { status: 201, headers: { "x-restli-id": "urn:li:share:7002" } })]]);
const threadsApi = () =>
  fakeFetch([
    [(url, call) => url === "https://graph.threads.com/v1.0/U1/threads" && call.method === "POST", () => ({ id: "C9" })],
    [(url) => url.startsWith("https://graph.threads.com/v1.0/C9"), () => ({ status: "FINISHED" })],
    [(url) => url === "https://graph.threads.com/v1.0/U1/threads_publish", () => ({ id: "T9" })],
    [(url) => url.startsWith("https://graph.threads.com/v1.0/T9?"), () => ({ permalink: "https://www.threads.com/@acme/post/T9" })],
  ]);
const instagramApi = () =>
  fakeFetch([
    [(url) => url.startsWith(S3.endpoint), () => new Response("", { status: 200 })],
    [(url) => url.includes("/content_publishing_limit"), () => ({ data: [{ quota_usage: 0, config: { quota_total: 100 } }] })],
    [(url, call) => url.endsWith("/ig1/media") && call.method === "POST", () => ({ id: "c9" })],
    [(url) => url.endsWith("/ig1/media_publish"), () => ({ id: "m9" })],
    [(url) => url.includes("/c9?fields=status_code"), () => ({ status_code: "FINISHED" })],
    [(url) => url.includes("/m9?fields=permalink"), () => ({ permalink: "https://instagram.com/p/m9" })],
  ]);
const post = { type: "post", media: [], publish_at: null, scheduled: false, hashtags: [], caption: "Fechou o mês?" };
const CRON = [
  ["x", publishX, xMain, xApi, (fetchImpl) => ({ client: new XClient({ token: "x", fetchImpl }) }), "https://x.com/i/web/status/P1", post],
  ["linkedin", publishLinkedin, linkedinMain, linkedinApi, (fetchImpl) => ({ client: new LinkedInClient({ token: "li", version: "202610", fetchImpl, organizationId: "42" }), pollMs: 1, timeoutMs: 1000 }), "https://www.linkedin.com/feed/update/urn:li:share:7002/", post],
  ["threads", publishThreads, threadsMain, threadsApi, (fetchImpl) => ({ client: new ThreadsClient({ token: "th", fetchImpl }), userId: "U1", s3: S3, fetchImpl, pollMs: 1, timeoutMs: 1000 }), "https://www.threads.com/@acme/post/T9", post],
  ["instagram", publishInstagram, instagramMain, instagramApi, (fetchImpl) => ({ client: new GraphClient({ token: "ig-token-value", fetchImpl }), igUserId: "ig1", s3: S3, fetchImpl, pollMs: 1, timeoutMs: 1000 }), "https://instagram.com/p/m9", { type: "photo", publish_at: null, scheduled: false, media: [{ path: "media/a.jpg", kind: "image", width: 1080, height: 1350 }] }],
];

for (const [platform, publish, , api, deps, url, shape] of CRON) {
  const run = (s, fetchImpl, extra) => publish(s.data, { manifestDir: s.dir, manifestPath: s.path, execute: true, now: NOW, out: sink(), ...deps(fetchImpl), ...extra });

  test(`${platform} --item publishes a future item now`, async () => {
    const s = setup(platform, [item({ id: "a", date: "2026-12-05", ...shape })]);
    const out = sink();
    assert.deepEqual(await run(s, api(), { item: "a", out }), ["a"]);
    assert.match(out.text(), /^published: a /m);
    assert.equal(saved(s).state.a.status, "published");
  });

  test(`${platform} --item on a published item prints already published; --repeat posts it again into the history`, async () => {
    const s = setup(platform, [item({ id: "a", date: "2026-11-20", ...shape })], { state: { a: done() } });
    const out = sink();
    const fetchImpl = api();
    assert.deepEqual(await run(s, fetchImpl, { item: "a", out }), []);
    assert.equal(out.text(), "already published: a\n");
    assert.equal(fetchImpl.calls.length, 0);
    const again = sink();
    assert.deepEqual(await run(s, fetchImpl, { item: "a", repeat: true, out: again }), ["a"]);
    assert.equal(again.text(), `repeat: a ${url}\n`);
    const state = saved(s).state.a;
    assert.equal(state.remote_id, "orig");
    assert.equal(state.status, "published");
    assert.equal(state.history.length, 1);
    assert.equal(state.history[0].trigger, "repeat");
    assert.equal(state.history[0].status, "published");
    assert.equal(state.history[0].url, url);
  });

  test(`${platform} refuses --item and --repeat on an unapproved batch`, async () => {
    const s = setup(platform, [item({ id: "a", date: "2026-11-20", ...shape })], { ...unapproved, state: { a: done() } });
    const fetchImpl = api();
    await assert.rejects(run(s, fetchImpl, { item: "a", repeat: true }), /not approved/);
    assert.equal(fetchImpl.calls.length, 0);
  });
}

// ---------- manual mode ----------

test("every publisher's manual mode honours --item (now) and --repeat (hand out again)", async () => {
  const cases = [
    ["facebook", facebookMain, { publish_at: LATER, scheduled: true }],
    ["youtube", youtubeMain, { type: "short", caption: null, description: "Emita o lote.", title: "Lote", publish_at: LATER, media: [{ path: "media/v.mp4", kind: "video", width: 1080, height: 1920, duration: 20 }] }],
    ["instagram", instagramMain, { publish_at: null, scheduled: false, media: [{ path: "media/a.jpg", kind: "image", width: 1080, height: 1350 }] }],
    ["linkedin", linkedinMain, { ...post }],
    ["x", xMain, { ...post }],
    ["threads", threadsMain, { ...post }],
  ];
  for (const [platform, main, extra] of cases) {
    const s = setup(platform, [item({ id: "a", date: "2026-12-05", caption: "Fechou o mês?", hashtags: [], ...extra })]);
    const flags = ["--execute", "--manual", "--now", NOW.toISOString()];
    const call = async (more) => {
      const out = sink();
      const result = await main([s.path, ...flags, ...more], { env: {}, fetchImpl: () => assert.fail("no API call in manual mode"), out });
      return { result, text: out.text() };
    };
    assert.deepEqual((await call([])).result, [], `${platform}: not due yet`);
    const first = await call(["--item", "a"]);
    assert.deepEqual(first.result, ["a"], `${platform}: --item hands it out now`);
    assert.match(first.text, /^manual: a package /m);
    const noop = await call(["--item", "a"]);
    assert.equal(noop.text, "already published: a\n", platform);
    const repeated = await call(["--item", "a", "--repeat"]);
    assert.equal(repeated.text, `repeat: a ${join(s.dir, "manual", "a.repeat-1.json")}\n`, platform);
    assert.ok(existsSync(join(s.dir, "manual", "a.repeat-1.md")));
    const state = saved(s).state.a;
    assert.equal(state.status, "manual");
    assert.equal(state.extra.package, "manual/a.json");
    assert.deepEqual(state.history, [{ trigger: "repeat", status: "manual", post_id: null, url: null, published_at: NOW.toISOString(), package: "manual/a.repeat-1.json" }]);
    await assert.rejects(main([s.path, ...flags, "--repeat"], { env: {}, out: sink() }), /--repeat needs --item/);
  }
});

test("manual mode refuses --item on an unapproved batch", async () => {
  const s = setup("linkedin", [item({ id: "a", date: "2026-12-05", ...post })], unapproved);
  await assert.rejects(linkedinMain([s.path, "--execute", "--manual", "--item", "a"], { env: {}, out: sink() }), /not approved/);
  assert.ok(!existsSync(join(s.dir, "manual")));
});

// ---------- open, refused, and duplicate repetitions ----------

const history = (s, id = "a") => saved(s).state[id].history ?? [];
const original = (s, id = "a") => {
  const { history: _, ...rest } = saved(s).state[id];
  return rest;
};
const fail = (mode) => (mode === "network" ? Promise.reject(new Error("ECONNRESET")) : null);

test("duplicate refusals are recognised by status and text, or by Facebook's #506", () => {
  assert.equal(isDuplicateRefusal({ status: 403, message: "X API 403 POST /2/tweets: You are not allowed to create a Tweet with duplicate content." }), true);
  assert.equal(isDuplicateRefusal({ status: 422, message: "LinkedIn API 422 POST /rest/posts: Content is a duplicate of urn:li:share:1" }), true);
  assert.equal(isDuplicateRefusal({ status: 400, code: 506, message: "Graph API 400 POST /123/feed: Duplicate status message (code 506, subcode ?)" }), true);
  assert.equal(isDuplicateRefusal({ status: 500, message: "duplicate" }), false);
  assert.equal(isDuplicateRefusal({ status: 403, message: "forbidden" }), false);
});

test("--item refuses an approval of another revision, before any call", async () => {
  const stale = { review: { revision: 2 }, approval: { status: "approved", by: "ana", at: PAST, revision: 1 } };
  const fb = setup("facebook", [item({ id: "a", type: "post", media: [] })], { ...stale, state: { a: done() } });
  const graph = facebookGraph();
  await assert.rejects(facebook(fb, graph, { item: "a", repeat: true }), /approval is for revision 1, but the batch is at revision 2/);
  const x = setup("x", [item({ id: "a", date: "2026-12-05", ...post })], stale);
  const api = xApi();
  await assert.rejects(publishX(x.data, { manifestDir: x.dir, manifestPath: x.path, client: new XClient({ token: "x", fetchImpl: api }), execute: true, now: NOW, item: "a", out: sink() }), /approval is for revision 1/);
  assert.equal(graph.calls.length + api.calls.length, 0);
});

test("Facebook: a failed publish-now of a scheduled post keeps it scheduled", async () => {
  const s = setup("facebook", [item({ id: "a", type: "post", media: [], publish_at: LATER, date: "2026-12-05" })], { state: { a: { status: "scheduled", remote_id: "123_sched", publish_at: LATER, at: PAST, attempts: 1 } } });
  const fetchImpl = fakeFetch([[() => true, () => json({ error: { message: "Unsupported post request", code: 100 } }, 400)]]);
  await assert.rejects(facebook(s, fetchImpl, { item: "a" }), /publishing the scheduled post now failed \(it stays scheduled for 2026-12-05T12:30:00-03:00\)/);
  assert.equal(saved(s).state.a.status, "scheduled");
  assert.equal(saved(s).state.a.remote_id, "123_sched");
});

test("Facebook repeat: a refusal is failed, a duplicate points to a new batch, and a lost answer waits for --retry", async () => {
  const s = setup("facebook", [item({ id: "a", type: "post", media: [] })], { state: { a: done() } });
  const before = original(s);
  let mode = "refuse";
  const fetchImpl = fakeFetch([[(url) => url.endsWith("/123/feed"), () => (mode === "network" ? fail("network") : mode === "dup" ? json({ error: { message: "Duplicate status message", code: 506 } }, 400) : mode === "refuse" ? json({ error: { message: "Invalid parameter", code: 100 } }, 400) : { id: "123_new" })]]);
  await assert.rejects(facebook(s, fetchImpl, { item: "a", repeat: true }), /a: repeat failed: Graph API 400/);
  assert.deepEqual(history(s).map((entry) => entry.status), ["failed"]);
  assert.match(history(s)[0].error, /Invalid parameter/);
  mode = "dup";
  await assert.rejects(facebook(s, fetchImpl, { item: "a", repeat: true }), /Error: a: repeat refused: the platform rejects copy identical .* put the new copy in a new batch and publish it from there$/);
  mode = "network";
  await assert.rejects(facebook(s, fetchImpl, { item: "a", repeat: true }), /without a response .* needs --retry a/);
  assert.deepEqual(history(s).map((entry) => entry.status), ["failed", "failed", "unknown"]);
  assert.deepEqual(original(s), before, "the item's own result never changes");
  mode = "ok";
  const calls = fetchImpl.calls.length;
  const blocked = sink();
  await facebook(s, fetchImpl, { item: "a", repeat: true, out: blocked });
  assert.match(blocked.text(), /^needs a manual check: a repeat of .* --item a --repeat --retry a if it is not$/m);
  assert.equal(fetchImpl.calls.length, calls, "no second post while the last repeat may be live");
  const out = sink();
  await facebook(s, fetchImpl, { item: "a", repeat: true, retry: ["a"], out });
  assert.equal(out.text(), "repeat: a https://www.facebook.com/123_new\n");
  assert.deepEqual(history(s).map((entry) => entry.status), ["failed", "failed", "failed", "published"]);
  assert.match(history(s)[2].error, /not live after a manual check/);
});

test("YouTube repeat: a refusal is failed, a lost upload waits for --retry, and publishing a scheduled video is no new upload", async () => {
  const s = setup("youtube", [short("a")], { state: { a: done() } });
  let mode = "refuse";
  const fetchImpl = fakeFetch([
    [(url) => url.includes("/upload/youtube/v3/videos?uploadType=resumable"), () => (mode === "refuse" ? json({ error: { message: "forbidden" } }, 403) : new Response("", { status: 200, headers: { location: "https://upload.example/session" } }))],
    [(url) => url === "https://upload.example/session", () => (mode === "network" ? fail("network") : { id: "vid9" })],
  ]);
  await assert.rejects(youtube(s, fetchImpl, { item: "a", repeat: true }), /a: repeat failed: YouTube upload start 403/);
  mode = "network";
  await assert.rejects(youtube(s, fetchImpl, { item: "a", repeat: true }), /the video may exist: check YouTube Studio; repeating again needs --retry a/);
  assert.deepEqual(history(s).map((entry) => entry.status), ["failed", "unknown"]);
  assert.equal(uploadsInLast24h(saved(s), NOW), 1, "the lost upload may have used quota; the refused one did not");
  mode = "ok";
  const blocked = sink();
  await youtube(s, fetchImpl, { item: "a", repeat: true, out: blocked });
  assert.match(blocked.text(), /^needs a manual check: a repeat of /m);
  await youtube(s, fetchImpl, { item: "a", repeat: true, retry: ["a"], out: sink() });
  assert.equal(history(s).at(-1).status, "published");
  assert.equal(history(s).at(-1).post_id, "vid9");

  const old = "2026-11-25T12:00:00.000Z";
  const p = setup("youtube", [short("b")], { state: { b: { status: "scheduled", remote_id: "sched", url: "https://www.youtube.com/shorts/sched", publish_at: LATER, at: old, attempts: 1 } } });
  await youtube(p, youtubeApi(), { item: "b" });
  assert.equal(saved(p).state.b.extra.uploaded_at, old);
  assert.equal(uploadsInLast24h(saved(p), NOW), 0, "going public early is not a new upload");
});

test("X repeat: a refusal is failed, a duplicate points to a new batch, and a lost answer is read back instead of posted twice", async () => {
  const s = setup("x", [item({ id: "a", date: "2026-11-20", ...post })], { state: { a: done() } });
  let mode = "refuse";
  const fetchImpl = fakeFetch([
    [(url) => url === "https://api.x.com/2/users/me", () => ({ data: { id: "U1" } })],
    [(url) => url.startsWith("https://api.x.com/2/users/U1/tweets"), () => ({ data: [{ id: "P7", text: "Fechou o mês?", created_at: NOW.toISOString() }] })],
    [(url) => url === "https://api.x.com/2/tweets", () => (mode === "network" ? fail("network") : mode === "dup" ? json({ detail: "You are not allowed to create a Tweet with duplicate content." }, 403) : json({ detail: "forbidden" }, 403))],
  ]);
  const run = (extra) => publishX(s.data, { manifestDir: s.dir, manifestPath: s.path, client: new XClient({ token: "x", fetchImpl }), execute: true, now: NOW, item: "a", repeat: true, out: sink(), ...extra });
  await assert.rejects(run(), /a: repeat failed: X API 403/);
  mode = "dup";
  await assert.rejects(run(), /repeat refused: the platform rejects copy identical/);
  mode = "network";
  await assert.rejects(run(), /without a response \(it may be live: the next --repeat reads the account back/);
  assert.deepEqual(history(s).map((entry) => entry.status), ["failed", "failed", "unknown"]);
  assert.ok(history(s)[2].extra.sent_at);
  const out = sink();
  const posts = fetchImpl.calls.filter((call) => call.url === "https://api.x.com/2/tweets").length;
  assert.deepEqual(await run({ out }), ["a"]);
  assert.equal(out.text(), "repeat: a https://x.com/i/web/status/P7\n");
  assert.equal(fetchImpl.calls.filter((call) => call.url === "https://api.x.com/2/tweets").length, posts, "resolved by read-back, not posted again");
  assert.deepEqual(history(s).map((entry) => entry.status), ["failed", "failed", "published"]);
  assert.equal(saved(s).state.a.remote_id, "orig");
});

test("LinkedIn repeat: failures keep their API calls, a duplicate points to a new batch, and a lost answer is read back", async () => {
  const s = setup("linkedin", [item({ id: "a", date: "2026-11-20", ...post })], { state: { a: done() } });
  let mode = "dup";
  const commentary = littleText(composeText(s.data.items[0], "linkedin", "pt-BR"));
  const fetchImpl = fakeFetch([
    [(url) => url.includes("/rest/posts?author="), () => ({ elements: [{ id: "urn:li:share:7009", commentary, createdAt: NOW.getTime() }] })],
    [(url, call) => url.endsWith("/rest/posts") && call.method === "POST", () => (mode === "network" ? fail("network") : json({ message: "Content is a duplicate of urn:li:share:1" }, 422))],
  ]);
  const run = (extra) => publishLinkedin(s.data, { manifestDir: s.dir, manifestPath: s.path, client: new LinkedInClient({ token: "li", version: "202610", fetchImpl, organizationId: "42" }), execute: true, now: NOW, item: "a", repeat: true, pollMs: 1, timeoutMs: 1000, out: sink(), ...extra });
  await assert.rejects(run(), /repeat refused: the platform rejects copy identical .*Content is a duplicate/);
  assert.equal(history(s)[0].status, "failed");
  assert.equal(history(s)[0].extra.api_calls, 1);
  assert.equal(callsInLast24h(saved(s), NOW), 1, "a refused repeat still spent its call");
  mode = "network";
  await assert.rejects(run(), /it may be live: the next --repeat reads the Page back/);
  assert.equal(history(s)[1].status, "unknown");
  const out = sink();
  assert.deepEqual(await run({ out }), ["a"]);
  assert.equal(out.text(), "repeat: a https://www.linkedin.com/feed/update/urn:li:share:7009/\n");
  assert.deepEqual(history(s).map((entry) => entry.status), ["failed", "published"]);
  assert.equal(fetchImpl.calls.filter((call) => call.method === "POST").length, 2, "no third post");
  assert.equal(callsInLast24h(saved(s), NOW), 3);
});

test("Instagram repeat: the quota refuses it, and a lost media_publish resumes the saved container", async () => {
  const full = setup("instagram", [item({ id: "a", date: "2026-11-20", ...CRON[3][6] })], { state: { a: done() } });
  const quota = fakeFetch([[(url) => url.includes("/content_publishing_limit"), () => ({ data: [{ quota_usage: 100, config: { quota_total: 100 } }] })]]);
  const limited = sink();
  const deps = (fetchImpl) => ({ client: new GraphClient({ token: "ig-token-value", fetchImpl }), igUserId: "ig1", s3: S3, fetchImpl, pollMs: 1, timeoutMs: 1000 });
  assert.deepEqual(await publishInstagram(full.data, { manifestDir: full.dir, manifestPath: full.path, execute: true, now: NOW, item: "a", repeat: true, out: limited, ...deps(quota) }), []);
  assert.match(limited.text(), /publishing limit reached \(100\/100 in 24 h\): a waits/);
  assert.deepEqual(history(full), []);

  const s = setup("instagram", [item({ id: "a", date: "2026-11-20", ...CRON[3][6] })], { state: { a: done() } });
  let lost = true;
  const base = instagramApi();
  const fetchImpl = async (url, init) => (String(url).endsWith("/ig1/media_publish") && lost ? Promise.reject(new Error("ECONNRESET")) : base(url, init));
  const run = (extra) => publishInstagram(s.data, { manifestDir: s.dir, manifestPath: s.path, execute: true, now: NOW, item: "a", repeat: true, out: sink(), ...deps(fetchImpl), ...extra });
  await assert.rejects(run(), /the next --repeat resolves its saved container/);
  assert.equal(history(s)[0].status, "unknown");
  assert.equal(history(s)[0].extra.creation_id, "c9");
  lost = false;
  const out = sink();
  assert.deepEqual(await run({ out }), ["a"]);
  assert.equal(out.text(), "repeat: a https://instagram.com/p/m9\n");
  assert.equal(base.calls.filter((call) => call.url.endsWith("/ig1/media") && call.method === "POST").length, 1, "the same container, not a new one");
  assert.deepEqual(history(s).map((entry) => entry.status), ["published"]);
  assert.equal(saved(s).state.a.remote_id, "orig");
});

test("Threads repeat: a refusal is failed, and a lost threads_publish publishes the saved container again", async () => {
  const s = setup("threads", [item({ id: "a", date: "2026-11-20", ...post })], { state: { a: done() } });
  let mode = "refuse";
  const base = threadsApi();
  const fetchImpl = async (url, init) => (String(url).endsWith("/U1/threads_publish") && mode !== "ok" ? (mode === "network" ? Promise.reject(new Error("ECONNRESET")) : json({ error: { message: "bad request" } }, 400)) : base(url, init));
  const run = (extra) => publishThreads(s.data, { manifestDir: s.dir, manifestPath: s.path, client: new ThreadsClient({ token: "th", fetchImpl }), userId: "U1", s3: S3, fetchImpl, execute: true, now: NOW, item: "a", repeat: true, pollMs: 1, timeoutMs: 1000, out: sink(), ...extra });
  await assert.rejects(run(), /a: repeat failed without a response/);
  assert.equal(history(s)[0].status, "unknown", "once the container is saved, only its status decides");
  mode = "network";
  await assert.rejects(run(), /the next --repeat publishes its saved container/);
  mode = "ok";
  const out = sink();
  assert.deepEqual(await run({ out }), ["a"]);
  assert.equal(out.text(), "repeat: a https://www.threads.com/@acme/post/T9\n");
  assert.deepEqual(history(s).map((entry) => entry.status), ["published"]);
  assert.equal(base.calls.filter((call) => call.url.endsWith("/U1/threads") && call.method === "POST").length, 1, "one container for the repeat");

  const r = setup("threads", [item({ id: "a", date: "2026-11-20", ...post })], { state: { a: done() } });
  const refused = fakeFetch([[(url, call) => url.endsWith("/U1/threads") && call.method === "POST", () => json({ error: { message: "text too long" } }, 400)]]);
  await assert.rejects(publishThreads(r.data, { manifestDir: r.dir, manifestPath: r.path, client: new ThreadsClient({ token: "th", fetchImpl: refused }), userId: "U1", s3: S3, fetchImpl: refused, execute: true, now: NOW, item: "a", repeat: true, pollMs: 1, timeoutMs: 1000, out: sink() }), /a: repeat failed: .*text too long/);
  assert.deepEqual(history(r).map((entry) => [entry.status, entry.post_id]), [["failed", null]]);
});

test("review commands accept publish and republish next to adjust and approve, with defaults", async () => {
  const { commands } = await import("../../.rulesync/skills/social-review/scripts/review-batch.mjs");
  assert.deepEqual(commands({}), { adjust: "/adjust", approve: "/aprove", publish: "/publicar", republish: "/republicar" });
  assert.deepEqual(commands({ commands: { publish: "/publish", republish: "/republish" } }), { adjust: "/adjust", approve: "/aprove", publish: "/publish", republish: "/republish" });
});

test("read-back of an open repeat never takes the item's own post or an earlier repetition for it", async () => {
  const x = setup("x", [item({ id: "a", date: "2026-11-20", ...post })], { state: { a: done({ history: [{ trigger: "repeat", status: "published", post_id: "P1", url: null, published_at: PAST }, { trigger: "repeat", status: "unknown", post_id: null, url: null, published_at: NOW.toISOString(), extra: { sent_at: NOW.toISOString() } }] }) } });
  const xFetch = fakeFetch([
    [(url) => url === "https://api.x.com/2/users/me", () => ({ data: { id: "U1" } })],
    [(url) => url.startsWith("https://api.x.com/2/users/U1/tweets"), () => ({ data: ["orig", "P1"].map((id) => ({ id, text: "Fechou o mês?", created_at: NOW.toISOString() })) })],
    [(url) => url === "https://api.x.com/2/tweets", () => json({ data: { id: "P8" } }, 201)],
  ]);
  const out = sink();
  await publishX(x.data, { manifestDir: x.dir, manifestPath: x.path, client: new XClient({ token: "x", fetchImpl: xFetch }), execute: true, now: NOW, item: "a", repeat: true, out });
  assert.equal(out.text(), "repeat: a https://x.com/i/web/status/P8\n");
  assert.deepEqual(history(x).map((entry) => [entry.status, entry.post_id]), [["published", "P1"], ["failed", null], ["published", "P8"]]);

  const li = setup("linkedin", [item({ id: "a", date: "2026-11-20", ...post })], { state: { a: done({ remote_id: "urn:li:share:1", history: [{ trigger: "repeat", status: "unknown", post_id: null, url: null, published_at: NOW.toISOString(), extra: { sent_at: NOW.toISOString() } }] }) } });
  const commentary = littleText(composeText(li.data.items[0], "linkedin", "pt-BR"));
  const liFetch = fakeFetch([
    [(url) => url.includes("/rest/posts?author="), () => ({ elements: [{ id: "urn:li:share:1", commentary, createdAt: NOW.getTime() }] })],
    [(url, call) => url.endsWith("/rest/posts") && call.method === "POST", () => new Response("", { status: 201, headers: { "x-restli-id": "urn:li:share:7010" } })],
  ]);
  await publishLinkedin(li.data, { manifestDir: li.dir, manifestPath: li.path, client: new LinkedInClient({ token: "li", version: "202610", fetchImpl: liFetch, organizationId: "42" }), execute: true, now: NOW, item: "a", repeat: true, pollMs: 1, timeoutMs: 1000, out: sink() });
  assert.deepEqual(history(li).map((entry) => [entry.status, entry.post_id]), [["failed", null], ["published", "urn:li:share:7010"]]);
});

test("X repeat: a self-reply without an answer says to check first; a refused one says to reply by hand", async () => {
  for (const [mode, message, reply] of [["network", /got no answer, so it may be live: check the replies/, "unknown"], ["refuse", /X refused the self-reply with the link \(reply to .* by hand\)/, "failed"]]) {
    const s = setup("x", [item({ id: "a", date: "2026-11-20", ...post, link: "https://example.com/?utm_source=x&utm_medium=social&utm_campaign=c", options: { link_in_reply: true } })], { state: { a: done() } });
    const fetchImpl = fakeFetch([[(url) => url === "https://api.x.com/2/tweets", (url, call) => (JSON.parse(call.body).reply ? (mode === "network" ? Promise.reject(new Error("ECONNRESET")) : json({ detail: "forbidden" }, 403)) : json({ data: { id: "P5" } }, 201))]]);
    await assert.rejects(publishX(s.data, { manifestDir: s.dir, manifestPath: s.path, client: new XClient({ token: "x", fetchImpl }), execute: true, now: NOW, item: "a", repeat: true, out: sink() }), message);
    assert.equal(history(s)[0].status, "published");
    assert.equal(history(s)[0].extra.reply, reply);
  }
});

test("YouTube does not count manual hand-outs toward the API upload limit", () => {
  const data = manifest("youtube", [short("a")], { state: { a: done({ status: "manual", at: PAST, history: [{ trigger: "repeat", status: "manual", post_id: null, url: null, published_at: NOW.toISOString(), package: "manual/a.repeat-1.json" }] }) } });
  assert.equal(uploadsInLast24h(data, NOW), 0);
});
