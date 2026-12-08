import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { authorizeUrl, handleCallback, pkcePair } from "../../.rulesync/skills/x-publish/scripts/authorize-x.mjs";
import { comparable, dueItems, main, publish } from "../../.rulesync/skills/x-publish/scripts/publish-x.mjs";
import { refreshAccessToken, XClient, xEnv } from "../../.rulesync/skills/x-publish/scripts/x.mjs";
import { validateManifest, xLength } from "../../shared/scripts/social-manifest.mjs";
import { fakeFetch, item, jpeg, json, manifest, NOW, sink, tempDir, writeManifest } from "./helpers.mjs";

const LINK = "https://example.com/?utm_source=x&utm_medium=social&utm_campaign=organic-lote";
const img = { path: "media/a.jpg", kind: "image", width: 1600, height: 900, alt: "Tela" };
const xi = (id, date, extra = {}) => item({ id, date, publish_at: null, scheduled: false, caption: "Fechou o mês? Emita o lote.", hashtags: ["#NFSe"], media: [img], ...extra });

function setup(items, overrides) {
  const dir = tempDir({ "media/a.jpg": jpeg(1600, 900), "media/v.mp4": Buffer.alloc(10, 1) });
  const data = manifest("x", items, overrides);
  return { dir, data, path: writeManifest(dir, data) };
}

function api({ postFails = null, replyFails = null, posts = [] } = {}) {
  let created = 0;
  return fakeFetch([
    [(url) => url === "https://api.x.com/2/media/upload", () => ({ data: { id: "M1", media_key: "3_M1" } })],
    [(url) => url === "https://api.x.com/2/media/upload/initialize", () => ({ data: { id: "V1" } })],
    [(url) => url === "https://api.x.com/2/media/upload/V1/append", () => new Response(null, { status: 204 })],
    [(url) => url === "https://api.x.com/2/media/upload/V1/finalize", () => ({ data: { id: "V1", processing_info: { state: "pending", check_after_secs: 0 } } })],
    [(url) => url.startsWith("https://api.x.com/2/media/upload?command=STATUS"), () => ({ data: { processing_info: { state: "succeeded" } } })],
    [(url) => url === "https://api.x.com/2/users/me", () => ({ data: { id: "U1" } })],
    [(url) => url.startsWith("https://api.x.com/2/users/U1/tweets"), () => ({ data: posts })],
    [
      (url, call) => url === "https://api.x.com/2/tweets" && call.method === "POST",
      (url, call) => {
        const body = JSON.parse(call.body);
        if (body.reply) return replyFails === "network" ? Promise.reject(new Error("ECONNRESET")) : replyFails ? json({ detail: replyFails }, 403) : json({ data: { id: "R1", text: body.text } }, 201);
        if (postFails === "network") return Promise.reject(new Error("ECONNRESET"));
        if (postFails) return json({ detail: postFails }, 403);
        created += 1;
        return json({ data: { id: `P${created}`, text: body.text } }, 201);
      },
    ],
  ]);
}

const client = (fetchImpl) => new XClient({ token: "x-access", fetchImpl });
const run = (s, fetchImpl, extra = {}) => publish(s.data, { manifestDir: s.dir, manifestPath: s.path, client: client(fetchImpl), execute: true, now: NOW, timeoutMs: 1000, out: sink(), ...extra });
const state = (s) => JSON.parse(readFileSync(s.path, "utf8")).state;
const posts = (fetchImpl) => fetchImpl.calls.filter((call) => call.url === "https://api.x.com/2/tweets").map((call) => JSON.parse(call.body));

test("X counts each link as 23 and wide characters as 2", () => {
  assert.equal(xLength("abc"), 3);
  assert.equal(xLength(`ver ${LINK}`), 4 + 23);
  assert.equal(xLength("nota 日本"), 5 + 4);
  assert.ok(xLength("ok 👍") >= 5);
});

test("validation: 280 characters as X counts them, carousels of 2 to 4 images, no scheduling", () => {
  const dir = tempDir({ "media/a.jpg": jpeg(1600, 900) });
  const errors = (entry) => validateManifest(manifest("x", [entry]), { manifestDir: dir, now: NOW });
  assert.deepEqual(errors(xi("a", "2026-11-27")), []);
  assert.ok(errors(xi("a", "2026-11-27", { caption: "a".repeat(281), hashtags: [] })).some((e) => e.includes("281 of 280")));
  assert.ok(errors(xi("a", "2026-11-27", { type: "carousel", media: [img, img, img, img, img] })).some((e) => e.includes("2 to 4 images")));
  assert.ok(errors(xi("a", "2026-11-27", { scheduled: true, publish_at: "2026-11-27T12:00:00-03:00" })).some((e) => e.includes("no scheduling API")));
  assert.ok(errors(xi("a", "2026-11-27", { options: { link_in_reply: true } })).some((e) => e.includes("needs a link")));
});

test("a photo uploads through the v2 media upload and posts with a Bearer token and made_with_ai", async () => {
  const s = setup([xi("a", "2026-11-27", { ai_audio: true })]);
  const fetchImpl = api();
  assert.deepEqual(await run(s, fetchImpl), ["a"]);
  const upload = fetchImpl.calls.find((call) => call.url === "https://api.x.com/2/media/upload");
  assert.ok(upload.body instanceof FormData);
  assert.equal(upload.body.get("media_category"), "tweet_image");
  assert.equal(upload.headers.authorization, "Bearer x-access");
  assert.deepEqual(posts(fetchImpl), [{ text: "Fechou o mês? Emita o lote.\n\n#NFSe", media: { media_ids: ["M1"] }, made_with_ai: true }]);
  assert.equal(state(s).a.status, "published");
  assert.equal(state(s).a.url, "https://x.com/i/web/status/P1");
});

test("videos use initialize, append, finalize, and STATUS before the post", async () => {
  const video = xi("v", "2026-11-27", { type: "video", media: [{ path: "media/v.mp4", kind: "video", width: 1920, height: 1080, duration: 30 }] });
  const fetchImpl = api();
  await run(setup([video]), fetchImpl);
  const init = fetchImpl.calls.find((call) => call.url.endsWith("/initialize"));
  assert.deepEqual(JSON.parse(init.body), { media_type: "video/mp4", total_bytes: 10, media_category: "tweet_video" });
  assert.equal(fetchImpl.calls.find((call) => call.url.endsWith("/append")).body.get("segment_index"), "0");
  assert.ok(fetchImpl.calls.some((call) => call.url.includes("command=STATUS&media_id=V1")));
  assert.deepEqual(posts(fetchImpl)[0].media, { media_ids: ["V1"] });
});

test("link_in_reply posts without the link, then replies to itself with it", async () => {
  const s = setup([xi("a", "2026-11-27", { link: LINK, media: [], type: "post", options: { link_in_reply: true, reply_text: "Teste grátis:" } })]);
  const fetchImpl = api();
  await run(s, fetchImpl);
  const [post, reply] = posts(fetchImpl);
  assert.ok(!post.text.includes("example.com"));
  assert.deepEqual(reply, { text: `Teste grátis:\n\n${LINK}`, reply: { in_reply_to_tweet_id: "P1" } });
  assert.equal(state(s).a.extra.reply, "published");
  assert.equal(state(s).a.extra.reply_id, "R1");
});

test("a failed self-reply keeps the post published and the next run only retries the reply", async () => {
  const s = setup([xi("a", "2026-11-27", { link: LINK, media: [], type: "post", options: { link_in_reply: true } })]);
  await assert.rejects(run(s, api({ replyFails: "Forbidden" })), /self-reply/);
  assert.equal(state(s).a.status, "published");
  assert.equal(state(s).a.extra.reply, "failed");
  const again = api();
  s.data = JSON.parse(readFileSync(s.path, "utf8"));
  await run(s, again);
  assert.deepEqual(posts(again).map((body) => Boolean(body.reply)), [true]);
  assert.equal(state(s).a.extra.reply, "published");
});

test("a lost post response is resolved by read-back with t.co links masked, never posted twice", async () => {
  const s = setup([xi("a", "2026-11-27", { media: [], type: "post", caption: `Veja ${LINK}`, hashtags: [] })]);
  await assert.rejects(run(s, api({ postFails: "network" })), /ECONNRESET/);
  assert.equal(state(s).a.status, "unknown");
  s.data = JSON.parse(readFileSync(s.path, "utf8"));
  const sentAt = state(s).a.extra.sent_at;
  const fetchImpl = api({ posts: [{ id: "OLD", text: "Veja https://t.co/x", created_at: "2026-11-01T00:00:00Z" }, { id: "LIVE", text: "Veja https://t.co/abc", created_at: sentAt }] });
  assert.deepEqual(await run(s, fetchImpl), ["a"]);
  assert.equal(posts(fetchImpl).length, 0);
  assert.equal(state(s).a.remote_id, "LIVE");
  assert.equal(comparable("a &amp; b https://t.co/1"), "a & b <url>");
});

test("a refused post is failed, and cron runs give up after three attempts", async () => {
  const s = setup([xi("a", "2026-11-27", { media: [], type: "post" })]);
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    s.data = JSON.parse(readFileSync(s.path, "utf8"));
    await assert.rejects(run(s, api({ postFails: "duplicate content" })), /duplicate content/);
  }
  assert.equal(state(s).a.status, "failed");
  assert.equal(state(s).a.extra.failed_attempts, 3);
  assert.deepEqual(dueItems(JSON.parse(readFileSync(s.path, "utf8")), NOW).map((entry) => entry.id), []);
});

test("the refresh happens once per run and the rotated token goes to X_REFRESH_TOKEN_OUT, never to the output", async () => {
  const dir = tempDir({});
  const out = join(dir, "rt.txt");
  const env = { X_CLIENT_ID: "cid", X_CLIENT_SECRET: "csecret", X_REFRESH_TOKEN: "old-rt", X_REFRESH_TOKEN_OUT: out };
  assert.throws(() => xEnv({ ...env, X_REFRESH_TOKEN_OUT: "" }), /X_REFRESH_TOKEN_OUT/);
  const s = setup([xi("a", "2026-11-27", { media: [], type: "post" }), xi("b", "2026-11-27", { media: [], type: "post", caption: "Outro texto." })]);
  const base = api();
  let refreshes = 0;
  const fetchImpl = async (url, init) => {
    if (String(url) === "https://api.x.com/2/oauth2/token") {
      refreshes += 1;
      assert.equal(init.headers.authorization, `Basic ${Buffer.from("cid:csecret").toString("base64")}`);
      assert.equal(init.body.get("grant_type"), "refresh_token");
      assert.equal(init.body.get("refresh_token"), "old-rt");
      return json({ access_token: "access-value-9", refresh_token: "new-rt", expires_in: 7200 });
    }
    return base(url, init);
  };
  const output = sink();
  assert.deepEqual(await main([s.path, "--execute", "--max", "2", "--now", NOW.toISOString()], { env, fetchImpl, out: output }), ["a", "b"]);
  assert.equal(refreshes, 1);
  assert.equal(readFileSync(out, "utf8"), "new-rt\n");
  assert.equal(statSync(out).mode & 0o777, 0o600);
  assert.ok(!output.text().includes("new-rt") && !output.text().includes("access-value-9"));
  assert.ok(base.calls.filter((call) => call.url === "https://api.x.com/2/tweets").every((call) => call.headers.authorization === "Bearer access-value-9"));
});

test("refreshAccessToken surfaces OAuth errors without token values", async () => {
  const dir = tempDir({});
  const fetchImpl = async () => json({ error: "invalid_request", error_description: "Value passed for the token was invalid." }, 400);
  await assert.rejects(refreshAccessToken({ clientId: "c", clientSecret: "s", refreshToken: "secret-rt", refreshTokenOut: join(dir, "o") }, fetchImpl), (error) => /X OAuth 400: invalid_request/.test(error.message) && !error.message.includes("secret-rt"));
  assert.ok(!existsSync(join(dir, "o")));
});

test("the one-time authorization uses PKCE S256 on a 127.0.0.1 callback and saves only to the file", async () => {
  const { verifier, challenge } = pkcePair(Buffer.alloc(32, 7));
  assert.ok(verifier.length >= 43);
  const url = new URL(authorizeUrl({ clientId: "cid", redirectUri: "http://127.0.0.1:8723/callback", state: "st", challenge }));
  assert.equal(url.origin + url.pathname, "https://x.com/i/oauth2/authorize");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("scope"), "tweet.read tweet.write users.read media.write offline.access");
  const dir = tempDir({});
  const out = join(dir, "rt");
  const context = { state: "st", verifier, redirectUri: "http://127.0.0.1:8723/callback", clientId: "cid", clientSecret: "cs", out };
  const fetchImpl = async (_url, init) => {
    assert.equal(init.body.get("code_verifier"), verifier);
    assert.equal(init.body.get("grant_type"), "authorization_code");
    return json({ access_token: "a", refresh_token: "first-rt" });
  };
  assert.equal((await handleCallback("/callback?state=bad&code=c", { ...context, fetchImpl })).error, "state mismatch; ignored");
  const result = await handleCallback("/callback?state=st&code=c", { ...context, fetchImpl });
  assert.deepEqual(result, { status: 200, done: true, saved: out });
  assert.equal(readFileSync(out, "utf8"), "first-rt\n");
  await assert.rejects(handleCallback("/callback?state=st&code=c", { ...context, fetchImpl: async () => json({ access_token: "a" }) }), /offline\.access/);
});
