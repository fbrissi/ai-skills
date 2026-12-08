import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GraphClient } from "../../.rulesync/skills/facebook-publish/scripts/graph.mjs";
import { main as facebookMain, publish as publishFacebook } from "../../.rulesync/skills/facebook-publish/scripts/publish-facebook.mjs";
import { main as instagramMain, publish as publishInstagram } from "../../.rulesync/skills/instagram-publish/scripts/publish-instagram.mjs";
import { LinkedInClient } from "../../.rulesync/skills/linkedin-publish/scripts/linkedin.mjs";
import { main as linkedinMain, publish as publishLinkedin } from "../../.rulesync/skills/linkedin-publish/scripts/publish-linkedin.mjs";
import { main as threadsMain, publish as publishThreads } from "../../.rulesync/skills/threads-publish/scripts/publish-threads.mjs";
import { ThreadsClient } from "../../.rulesync/skills/threads-publish/scripts/threads.mjs";
import { main as xMain, publish as publishX } from "../../.rulesync/skills/x-publish/scripts/publish-x.mjs";
import { XClient } from "../../.rulesync/skills/x-publish/scripts/x.mjs";
import { main as youtubeMain, publish as publishYoutube, uploadsInLast24h } from "../../.rulesync/skills/youtube-publish/scripts/publish-youtube.mjs";
import { isPublished, itemFlags, recordRepeat, validateManifest } from "../../shared/scripts/social-manifest.mjs";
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
  assert.deepEqual(state.history, [{ trigger: "repeat", post_id: "123_new1", url: "https://www.facebook.com/123_new1", published_at: NOW.toISOString() }]);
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
    assert.deepEqual(state.history, [{ trigger: "repeat", post_id: null, url: null, published_at: NOW.toISOString(), package: "manual/a.repeat-1.json" }]);
    await assert.rejects(main([s.path, ...flags, "--repeat"], { env: {}, out: sink() }), /--repeat needs --item/);
  }
});

test("manual mode refuses --item on an unapproved batch", async () => {
  const s = setup("linkedin", [item({ id: "a", date: "2026-12-05", ...post })], unapproved);
  await assert.rejects(linkedinMain([s.path, "--execute", "--manual", "--item", "a"], { env: {}, out: sink() }), /not approved/);
  assert.ok(!existsSync(join(s.dir, "manual")));
});
