import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { containerFields, main, publish } from "../../.rulesync/skills/threads-publish/scripts/publish-threads.mjs";
import { refreshIfDue, refreshToken, ThreadsClient, threadsEnv } from "../../.rulesync/skills/threads-publish/scripts/threads.mjs";
import { threadsLength, validateManifest } from "../../shared/scripts/social-manifest.mjs";
import { fakeFetch, item, jpeg, json, manifest, NOW, sink, tempDir, writeManifest } from "./helpers.mjs";

const BASE = "https://graph.threads.com/v1.0";
const img = { path: "media/a.jpg", kind: "image", width: 1080, height: 1350, alt: "Tela" };
const th = (id, date, extra = {}) => item({ id, date, publish_at: null, scheduled: false, caption: "Fechou o mês? Emita o lote.", hashtags: [], media: [img], ...extra });
const s3 = { endpoint: "https://acc.r2.cloudflarestorage.com", accessKeyId: "AK", secretAccessKey: "SK", bucket: "b", publicBaseUrl: "https://cdn.example", region: "auto" };

function setup(items) {
  const dir = tempDir({ "media/a.jpg": jpeg(1080, 1350), "media/b.jpg": jpeg(1080, 1350) });
  const data = manifest("threads", items);
  return { dir, data, path: writeManifest(dir, data) };
}

function api({ publishFails = null, status = "FINISHED" } = {}) {
  let containers = 0;
  return fakeFetch([
    [(url) => url.startsWith("https://acc.r2.cloudflarestorage.com/"), () => new Response("", { status: 200 })],
    [(url, call) => url === `${BASE}/U1/threads` && call.method === "POST", () => ({ id: `C${++containers}` })],
    [(url) => url.startsWith(`${BASE}/C`), () => ({ status })],
    [(url) => url === `${BASE}/U1/threads_publish`, () => (publishFails === "network" ? Promise.reject(new Error("ECONNRESET")) : publishFails ? json({ error: { message: publishFails } }, 400) : { id: "T1" })],
    [(url) => url.startsWith(`${BASE}/T1?`), () => ({ permalink: "https://www.threads.com/@acme/post/T1" })],
  ]);
}

const run = (s, fetchImpl, extra = {}) => publish(s.data, { manifestDir: s.dir, manifestPath: s.path, client: new ThreadsClient({ token: "th-token", fetchImpl }), userId: "U1", s3, execute: true, now: NOW, fetchImpl, pollMs: 1, timeoutMs: 1000, out: sink(), ...extra });
const state = (s) => JSON.parse(readFileSync(s.path, "utf8")).state;
const forms = (fetchImpl, url) => fetchImpl.calls.filter((call) => call.url === url).map((call) => Object.fromEntries(call.body));

test("Threads counts an emoji by its UTF-8 bytes and allows 500", () => {
  assert.equal(threadsLength("abc"), 3);
  assert.equal(threadsLength("ok 👍"), 3 + 4);
  const dir = tempDir({ "media/a.jpg": jpeg(1080, 1350) });
  const errors = (entry) => validateManifest(manifest("threads", [entry]), { manifestDir: dir, now: NOW });
  assert.deepEqual(errors(th("a", "2026-11-27")), []);
  assert.ok(errors(th("a", "2026-11-27", { caption: "a".repeat(501) })).some((e) => e.includes("501 of 500")));
  assert.ok(errors(th("a", "2026-11-27", { type: "reel" })).some((e) => e.includes("not supported on threads")));
});

test("a photo goes to the bucket, a container with is_made_with_ai, then threads_publish", async () => {
  const s = setup([th("a", "2026-11-27", { ai_audio: true })]);
  const fetchImpl = api();
  assert.deepEqual(await run(s, fetchImpl), ["a"]);
  const [container] = forms(fetchImpl, `${BASE}/U1/threads`);
  assert.deepEqual(container, { media_type: "IMAGE", image_url: "https://cdn.example/marketing/threads/2026-11-27/a/a.jpg", text: "Fechou o mês? Emita o lote.", is_made_with_ai: "true", access_token: "th-token" });
  assert.deepEqual(forms(fetchImpl, `${BASE}/U1/threads_publish`), [{ creation_id: "C1", access_token: "th-token" }]);
  assert.equal(state(s).a.status, "published");
  assert.equal(state(s).a.url, "https://www.threads.com/@acme/post/T1");
});

test("text posts need no bucket; carousels label only the parent", () => {
  assert.deepEqual(containerFields(th("p", "2026-11-27", { type: "post", media: [] }), [], "Oi").top, { media_type: "TEXT", text: "Oi" });
  const { children, top } = containerFields(th("c", "2026-11-27", { type: "carousel", synthetic_media: true, media: [img, img] }), ["u1", "u2"], "Oi");
  assert.deepEqual(children, [{ media_type: "IMAGE", image_url: "u1", is_carousel_item: "true" }, { media_type: "IMAGE", image_url: "u2", is_carousel_item: "true" }]);
  assert.equal(top.is_made_with_ai, "true");
  assert.ok(children.every((child) => !child.is_made_with_ai));
});

test("a lost publish answer republishes the saved container, never a new one", async () => {
  const s = setup([th("a", "2026-11-27")]);
  await assert.rejects(run(s, api({ publishFails: "network" })), /ECONNRESET/);
  assert.equal(state(s).a.status, "unknown");
  assert.equal(state(s).a.extra.creation_id, "C1");
  s.data = JSON.parse(readFileSync(s.path, "utf8"));
  const fetchImpl = api({ status: "PUBLISHED" });
  assert.deepEqual(await run(s, fetchImpl), ["a"]);
  assert.equal(forms(fetchImpl, `${BASE}/U1/threads`).length, 0);
  assert.deepEqual(forms(fetchImpl, `${BASE}/U1/threads_publish`).map((form) => form.creation_id), ["C1"]);
});

test("an expired saved container is redone from scratch", async () => {
  const s = setup([th("a", "2026-11-27")]);
  await assert.rejects(run(s, api({ publishFails: "network" })), /ECONNRESET/);
  s.data = JSON.parse(readFileSync(s.path, "utf8"));
  let polls = 0;
  const fetchImpl = fakeFetch([
    [(url) => url.startsWith("https://acc.r2.cloudflarestorage.com/"), () => new Response("", { status: 200 })],
    [(url, call) => url === `${BASE}/U1/threads` && call.method === "POST", () => ({ id: "C9" })],
    [(url) => url.startsWith(`${BASE}/C1?`), () => ({ status: "EXPIRED" })],
    [(url) => url.startsWith(`${BASE}/C9?`), () => ((polls += 1), { status: "FINISHED" })],
    [(url) => url === `${BASE}/U1/threads_publish`, () => ({ id: "T2" })],
    [(url) => url.startsWith(`${BASE}/T2?`), () => ({})],
  ]);
  await run(s, fetchImpl);
  assert.equal(state(s).a.remote_id, "T2");
  assert.equal(state(s).a.extra.creation_id, "C9");
});

test("env names, the token never in errors, and the refreshed token only in the file", async () => {
  assert.throws(() => threadsEnv({}), /THREADS_ACCESS_TOKEN, THREADS_USER_ID/);
  const fetchImpl = async () => json({ error: { message: "Invalid OAuth access token." } }, 400);
  await assert.rejects(new ThreadsClient({ token: "secret-tok", fetchImpl }).post("U1/threads", {}), (error) => !error.message.includes("secret-tok"));
  const dir = tempDir({});
  const out = join(dir, "token");
  const refreshed = await refreshToken("old", out, async (url) => {
    assert.ok(String(url).startsWith("https://graph.threads.com/refresh_access_token?grant_type=th_refresh_token"));
    return json({ access_token: "new-long-lived", token_type: "bearer", expires_in: 5183944 });
  });
  assert.equal(refreshed.token, "new-long-lived");
  assert.equal(readFileSync(out, "utf8"), "new-long-lived\n");
  assert.equal(statSync(out).mode & 0o777, 0o600);
});

test("the token is refreshed only when at least 24 hours old, and a refused refresh keeps the current token", async () => {
  let calls = 0;
  const ok = async () => ((calls += 1), json({ access_token: "rotated-tok", token_type: "bearer", expires_in: 5184000 }));
  const fresh = await refreshIfDue({ token: "cur-tok", tokenOut: null, refreshedAt: new Date(NOW.getTime() - 3600 * 1000).toISOString() }, { now: NOW, fetchImpl: ok });
  assert.deepEqual([fresh.token, fresh.refreshed, calls], ["cur-tok", false, 0]);
  const noOut = await refreshIfDue({ token: "cur-tok", tokenOut: null, refreshedAt: "2026-11-01T00:00:00Z" }, { now: NOW, fetchImpl: ok });
  assert.equal(noOut.token, "rotated-tok");
  assert.match(noOut.message, /^warning: .*THREADS_ACCESS_TOKEN_OUT is not set/);
  const refused = await refreshIfDue({ token: "cur-tok", tokenOut: null, refreshedAt: null }, { now: NOW, fetchImpl: async () => json({ error: { message: "Token too new" } }, 400) });
  assert.deepEqual([refused.token, refused.refreshed], ["cur-tok", false]);
  assert.ok(![fresh, noOut, refused].some((result) => /cur-tok|rotated-tok/.test(result.message)));
  assert.throws(() => threadsEnv({ THREADS_ACCESS_TOKEN: "t", THREADS_USER_ID: "u", THREADS_TOKEN_REFRESHED_AT: "yesterday" }), /ISO 8601/);
});

test("an --execute run refreshes the token, writes it to THREADS_ACCESS_TOKEN_OUT, and posts with the new one", async () => {
  const s = setup([th("a", "2026-11-27", { type: "post", media: [] })]);
  const out = join(s.dir, "threads-token");
  const base = api();
  const fetchImpl = async (url, init) => (String(url).startsWith("https://graph.threads.com/refresh_access_token") ? json({ access_token: "rotated-tok", token_type: "bearer", expires_in: 5184000 }) : base(url, init));
  const output = sink();
  assert.deepEqual(await main([s.path, "--execute", "--now", NOW.toISOString()], { env: { THREADS_ACCESS_TOKEN: "cur-tok", THREADS_USER_ID: "U1", THREADS_ACCESS_TOKEN_OUT: out }, fetchImpl, out: output }), ["a"]);
  assert.equal(readFileSync(out, "utf8"), "rotated-tok\n");
  assert.equal(statSync(out).mode & 0o777, 0o600);
  assert.ok(base.calls.filter((call) => call.method === "POST").every((call) => call.body.get("access_token") === "rotated-tok"));
  assert.match(output.text(), /refreshed the Threads token for 60 days/);
  assert.ok(!/cur-tok|rotated-tok/.test(output.text()));
});
