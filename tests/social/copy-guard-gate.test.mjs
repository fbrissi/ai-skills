import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { correctionLimit, gateManifest, main as guardMain, restoreItem, reviewFindings } from "../../.rulesync/skills/copy-guard/scripts/copy-guard.mjs";
import { decodeMarker, encodeMarker, issueBody, main as reviewMain, revisionComment, upload } from "../../.rulesync/skills/social-review/scripts/review-batch.mjs";
import { main as facebookMain, publish as facebookPublish } from "../../.rulesync/skills/facebook-publish/scripts/publish-facebook.mjs";
import { main as instagramMain, publish as instagramPublish } from "../../.rulesync/skills/instagram-publish/scripts/publish-instagram.mjs";
import { main as linkedinMain, publish as linkedinPublish } from "../../.rulesync/skills/linkedin-publish/scripts/publish-linkedin.mjs";
import { main as threadsMain, publish as threadsPublish } from "../../.rulesync/skills/threads-publish/scripts/publish-threads.mjs";
import { main as xMain, publish as xPublish } from "../../.rulesync/skills/x-publish/scripts/publish-x.mjs";
import { main as youtubeMain, publish as youtubePublish } from "../../.rulesync/skills/youtube-publish/scripts/publish-youtube.mjs";
import { approveManifest, findItem, validateManifest } from "../../shared/scripts/social-manifest.mjs";
import { item, jpeg, manifest, NOW, png, sink, tempDir, writeManifest } from "./helpers.mjs";

const BAD = "Fecha o mês — emita.";
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const pending = { approval: { status: "pending", by: null, at: null, revision: null } };

function batch(captions, platform = "facebook", overrides = pending) {
  const dir = tempDir({ "media/card.png": png(1080, 1350) });
  const items = Object.entries(captions).map(([id, caption]) => item({ id, caption, hashtags: [] }));
  const path = writeManifest(dir, manifest(platform, items, overrides));
  return { dir, path, report: join(dir, "copy-guard.json"), edit(id, caption) {
    const data = read(path);
    data.items.find((entry) => entry.id === id).caption = caption;
    writeFileSync(path, JSON.stringify(data));
  } };
}
function run(b, ...flags) {
  const out = sink();
  return { code: guardMain(["--manifest", b.path, ...flags], { out }), text: out.text() };
}
const review = (b, command, ...flags) => {
  const out = sink();
  return reviewMain([command, b.path, ...flags], { out, driveFactory: () => assert.fail("no Drive call") }).then(() => out.text());
};

test("a rejected item that is corrected in the same run passes, with nothing left out", () => {
  const b = batch({ a: "Emita as notas do mês em lote.", b: BAD });
  const first = run(b, "--gate");
  assert.equal(first.code, 1);
  assert.match(first.text, /CORRECT b: 3 correction\(s\) left/);
  assert.equal(read(b.report).status, "correcting");
  assert.deepEqual(read(b.report).passed, ["a"]);
  b.edit("b", "Fecha o mês e emita.");
  assert.equal(run(b, "--gate").code, 0);
  assert.equal(read(b.report).status, "passed");
  assert.equal("failed_items" in read(b.path), false);
});

test("after the last allowed correction the item leaves items, with machine-readable reasons", () => {
  const b = batch({ a: "Emita as notas do mês em lote.", b: BAD });
  assert.deepEqual([1, 2, 3].map(() => run(b, "--gate").code), [1, 1, 1]);
  const last = run(b, "--gate", "--json");
  assert.equal(last.code, 0, "the others go to review");
  const report = read(b.report);
  assert.deepEqual(JSON.parse(last.text), report);
  assert.equal(report.schema, "social-copy-guard-report/v1");
  assert.equal(report.status, "passed");
  assert.deepEqual(report.passed, ["a"]);
  assert.deepEqual(report.rejected, []);
  const { at, failures, ...failed } = report.failed_items[0];
  assert.deepEqual(failed, { id: "b", type: "photo", date: "2026-11-30", corrections: 3 });
  assert.ok(!Number.isNaN(Date.parse(at)));
  assert.deepEqual([failures[0].where, failures[0].rule], ["b.text", "em-dash"]);
  assert.match(failures[0].excerpt, /—/);
  const data = read(b.path);
  assert.deepEqual(data.items.map((entry) => entry.id), ["a"]);
  assert.equal(data.failed_items[0].item.caption, BAD);
  assert.deepEqual(validateManifest(data, { manifestDir: b.dir, now: NOW }), []);
  assert.equal(run(b, "--gate").code, 0, "running again keeps the result");
  assert.deepEqual(read(b.report).failed_items, report.failed_items);
});

test("the limit comes from the flag, the profile, or the default, and must be sane", () => {
  assert.equal(correctionLimit(undefined, null), 3);
  assert.equal(correctionLimit(undefined, { copy_guard: { max_corrections: 1 } }), 1);
  assert.equal(correctionLimit("0", { copy_guard: { max_corrections: 1 } }), 0);
  for (const value of ["-1", "1.5", "x", "11"]) assert.throws(() => correctionLimit(value, null), /max_corrections must be/);
  const b = batch({ a: BAD, b: "Emita em lote." });
  assert.equal(run(b, "--gate", "--max-corrections", "x").code, 2);
  assert.equal(existsSync(b.report), false);
  assert.equal(run(b, "--gate", "--max-corrections", "0").code, 0);
  assert.deepEqual(read(b.path).failed_items.map((entry) => entry.id), ["a"]);
});

test("findings of the detect-only review count as rejections; a bad list is a usage error", () => {
  const b = batch({ a: "Emita as notas do mês em lote.", b: "Guarde o recibo." });
  const file = join(b.dir, "review.json");
  writeFileSync(file, JSON.stringify([{ item: "a", rule: "unsourced-claim", reason: "no source in sources", excerpt: "em lote" }]));
  assert.equal(run(b, "--gate", "--review", file, "--max-corrections", "1").code, 1);
  assert.equal(run(b, "--gate", "--review", file, "--max-corrections", "1").code, 0);
  assert.deepEqual(read(b.path).failed_items[0].failures, [{ where: "a.review", rule: "unsourced-claim", reason: "no source in sources", excerpt: "em lote" }]);
  const data = read(b.path);
  assert.throws(() => reviewFindings({}, data), /JSON list/);
  assert.throws(() => reviewFindings([{ item: "b", rule: "x" }], data), /reason must be/);
  assert.throws(() => reviewFindings([{ item: "zz", rule: "x", reason: "y" }], data), /unknown item zz/);
  assert.equal(run(b, "--gate", "--review", join(b.dir, "none.json")).code, 2);
});

test("an item rejected only because of one that left stays in the batch", () => {
  const data = manifest("facebook", [item({ id: "a" }), item({ id: "b" })]);
  const error = (id) => ({ where: `${id}.title`, rule: "reused-headline", level: "error", reason: "r", excerpt: "" });
  const check = (batchNow) => (batchNow.items.some((entry) => entry.id === "a") ? [error("a"), error("b")] : []);
  const { report } = gateManifest(data, { check, maxCorrections: 0, now: NOW });
  assert.deepEqual([report.status, report.passed, report.failed_items.map((entry) => entry.id)], ["passed", ["b"], ["a"]]);
});

test("a batch in which every item fails is a failure: exit 3, and no review", async () => {
  const b = batch({ a: BAD, b: BAD });
  assert.equal(run(b, "--gate", "--max-corrections", "0").code, 3);
  assert.equal(read(b.report).status, "failed");
  assert.equal(read(b.report).failed_items.length, 2);
  assert.equal(run(b, "--gate").code, 3, "it stays a failure");
  for (const command of ["issue-body", "upload"]) await assert.rejects(review(b, command), /copy guard gate is failed/);
  const data = read(b.path);
  assert.throws(() => issueBody(data), /every item failed the copy guard/);
  await assert.rejects(upload(data, { manifestDir: b.dir, root: "R" }), /every item failed the copy guard/);
  assert.throws(() => approveManifest(data, { by: "ana" }), /no items to approve/);
  assert.notDeepEqual(validateManifest(data, { manifestDir: b.dir }), []);
  assert.throws(() => issueBody({ ...data, failed_items: undefined }), /the batch has no items/);
});

test("the review refuses a batch still being corrected, and accepts one without a gate report", async () => {
  const b = batch({ a: BAD });
  assert.match(await review(b, "issue-body"), /social-content:batch/);
  run(b, "--gate");
  await assert.rejects(review(b, "issue-body"), /copy guard gate is correcting/);
  await assert.rejects(review(b, "revision-comment", "--changed", "a"), /copy guard gate is correcting/);
});

test("the review issue and the revision comment list failed items with their reasons", () => {
  const b = batch({ a: "Emita as notas do mês em lote.", b: `${BAD} \`x\`` });
  run(b, "--gate", "--max-corrections", "0");
  const data = read(b.path);
  const body = issueBody(data);
  assert.match(body, /lote de .* \(1 item\)/);
  assert.match(body, /### Itens fora do lote \(não passaram no copy guard\)/);
  assert.match(body, /\| 2026-11-30 \| photo \| `b` \| 0 \| em-dash: .*—/);
  assert.ok(!body.includes("#### `b`"), "its copy is not among the texts to approve");
  assert.deepEqual(decodeMarker(body), data);
  const comment = revisionComment(data, ["b"]);
  assert.match(comment, /### Itens fora do lote/);
  assert.ok(!comment.includes("Itens refeitos"));
  assert.match(issueBody({ ...data, language: "en" }), /### Items left out of the batch \(failed the copy guard\)/);
  assert.ok(!issueBody({ ...data, failed_items: undefined }).includes("Itens fora do lote"));
});

test("a failed story leaves its parent's with_stories, and a restore puts both back", () => {
  const data = manifest("instagram", [item({ id: "a", with_stories: ["s"], publish_at: null, date: "2026-11-30" }), item({ id: "s", type: "story", publish_at: null, date: "2026-11-30" }), item({ id: "z", publish_at: null, date: "2026-12-05" })]);
  const check = (batchNow) => batchNow.items.filter((entry) => entry.id === "s").map(() => ({ where: "s.text", rule: "em-dash", level: "error", reason: "r", excerpt: "" }));
  gateManifest(data, { check, maxCorrections: 0, now: NOW });
  assert.deepEqual(data.items[0].with_stories, []);
  assert.deepEqual(data.failed_items[0].attached_to, ["a"]);
  restoreItem(data, "s");
  assert.deepEqual(data.items.map((entry) => entry.id), ["a", "s", "z"]);
  assert.deepEqual(data.items[0].with_stories, ["s"]);
  assert.equal("failed_items" in data, false);
});

test("--restore needs a new gate before the review, and marker --out starts a new count", async () => {
  const b = batch({ a: "Emita as notas do mês em lote.", b: BAD });
  run(b, "--gate", "--max-corrections", "0");
  assert.equal(run(b, "--restore", "zz").code, 2);
  assert.equal(run(b, "--restore", "b").code, 0);
  assert.deepEqual(read(b.path).items.map((entry) => entry.id), ["a", "b"]);
  await assert.rejects(review(b, "issue-body"), /copy guard gate is correcting/);
  assert.equal(run(b, "--gate").code, 1);
  assert.deepEqual(read(b.report).attempts, { b: 1 });
  const body = join(b.dir, "body.md");
  writeFileSync(body, encodeMarker(read(b.path)));
  await reviewMain(["marker", body, "--out", b.path], { out: sink() });
  assert.equal(existsSync(b.report), false);
  const twice = { ...read(b.path), failed_items: [{ id: "b", item: {} }] };
  assert.throws(() => restoreItem(twice, "b"), /already in items/);
});

test("no publisher takes a failed item, and none accepts one listed again in items", async () => {
  const photo = { publish_at: null, scheduled: false, media: [{ path: "media/a.jpg", kind: "image", width: 1080, height: 1350 }] };
  const short = { type: "short", caption: null, description: "Emita o lote.", title: "Lote", media: [{ path: "media/v.mp4", kind: "video", width: 1080, height: 1920, duration: 20 }] };
  const cases = [["facebook", facebookMain, facebookPublish, {}], ["youtube", youtubeMain, youtubePublish, short], ["instagram", instagramMain, instagramPublish, photo], ["linkedin", linkedinMain, linkedinPublish, photo], ["x", xMain, xPublish, photo], ["threads", threadsMain, threadsPublish, photo]];
  for (const [platform, main, publish, extra] of cases) {
    const dir = tempDir({ "media/card.png": png(1080, 1350), "media/a.jpg": jpeg(1080, 1350), "media/v.mp4": "video" });
    const entry = (id) => item({ id, date: "2026-11-26", hashtags: [], ...extra, publish_at: null, scheduled: false });
    const failed = { id: "b", type: entry("b").type, date: "2026-11-26", corrections: 3, at: NOW.toISOString(), failures: [{ where: "b.text", rule: "em-dash", reason: "r" }], item: entry("b") };
    const data = manifest(platform, [entry("a")], { failed_items: [failed] });
    const path = writeManifest(dir, data);
    const call = (...flags) => main([path, "--execute", "--manual", "--now", NOW.toISOString(), ...flags], { env: {}, fetchImpl: () => assert.fail("no API call"), out: sink() });
    await assert.rejects(call("--item", "b"), /b failed the copy guard and is not part of batch/, platform);
    assert.deepEqual(await call(), ["a"], platform);
    assert.equal(existsSync(join(dir, "manual", "b.json")), false);
    writeManifest(dir, manifest(platform, [entry("a"), entry("b")], { failed_items: [failed] }));
    await assert.rejects(call(), /failed_items: b failed the copy guard and is also in items/, platform);
    await assert.rejects(call("--item", "b"), /failed_items: b failed/, platform);
    const api = { manifestDir: dir, manifestPath: path, execute: true, now: NOW, out: sink() };
    await assert.rejects(publish(read(path), api), /failed_items: b failed/, platform);
    await assert.rejects(publish(data, { ...api, item: "b" }), /b failed the copy guard and is not part of batch/, platform);
  }
  const both = manifest("facebook", [item({ id: "b" })], { failed_items: [{ id: "b" }] });
  assert.throws(() => approveManifest(both, { by: "ana" }), /also in items/);
  assert.throws(() => findItem(manifest("facebook", [item()]), "b"), /unknown item: b/);
});
