import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { correctionLimit, gateManifest, historyHeadlines, main as guardMain, restoreItem, reviewFindings } from "../../.rulesync/skills/copy-guard/scripts/copy-guard.mjs";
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
  assert.match(read(b.report).error, /max_corrections/);
  assert.equal(run(b, "--gate", "--max-corrections", "0").code, 0);
  assert.equal("error" in read(b.report), false);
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
  const error = (id) => ({ item: id, where: `${id}.title`, rule: "reused-headline", level: "error", reason: "r", excerpt: "" });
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
  assert.match(body, /\| 2026-11-30 \| photo \| `b` \| 0 \| `em-dash`: .*—/);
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
  const check = (batchNow) => batchNow.items.filter((entry) => entry.id === "s").map(() => ({ item: "s", where: "s.text", rule: "em-dash", level: "error", reason: "r", excerpt: "" }));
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
  assert.deepEqual([read(b.report).status, read(b.report).attempts], ["correcting", {}]);
  for (const command of ["upload", "issue-body", "revision-comment"]) await assert.rejects(review(b, command), /copy guard gate is correcting/, command);
  const waiting = readFileSync(b.report);
  rmSync(b.report); // The documented way out when the copy-guard skill is not installed.
  await review(b, "issue-body");
  writeFileSync(b.report, waiting);
  const both = read(b.path);
  writeFileSync(b.path, JSON.stringify({ ...both, items: both.items.filter(({ id }) => id === "a") }));
  assert.equal(run(b, "--gate").code, 0);
  await review(b, "issue-body");
  const twice = { ...both, failed_items: [{ id: "b", item: {} }] };
  assert.throws(() => restoreItem(twice, "b"), /already in items/);
});

test("a publisher run saves the state of an approved batch it restored, on every platform", async () => {
  const photo = { publish_at: null, scheduled: false, media: [{ path: "media/a.jpg", kind: "image", width: 1080, height: 1350 }] };
  const short = { type: "short", caption: null, description: "Emita o lote.", title: "Lote", publish_at: null, scheduled: false, media: [{ path: "media/v.mp4", kind: "video", width: 1080, height: 1920, duration: 20 }] };
  const cases = [["facebook", facebookMain, { publish_at: null, scheduled: false }], ["youtube", youtubeMain, short], ["instagram", instagramMain, photo], ["linkedin", linkedinMain, photo], ["x", xMain, photo], ["threads", threadsMain, photo]];
  for (const [platform, main, extra] of cases) {
    const dir = tempDir({ "media/card.png": png(1080, 1350), "media/a.jpg": jpeg(1080, 1350), "media/v.mp4": "video", "a.cards.json": "{}" });
    const data = manifest(platform, [item({ id: "a", date: "2026-11-26", hashtags: [], ...extra, spec: "a.cards.json" })]);
    const body = join(dir, "body.md");
    const path = join(dir, "manifest.json");
    writeFileSync(body, encodeMarker(data));
    await reviewMain(["marker", body, "--out", path], { out: sink() });
    assert.equal(read(join(dir, "copy-guard.json")).status, "correcting", platform);
    assert.deepEqual(await main([path, "--execute", "--manual", "--now", NOW.toISOString()], { env: {}, fetchImpl: () => assert.fail("no API call"), out: sink() }), ["a"], platform);
    // The action writes the merged manifest next to the restored one and renders the body from it.
    const b = { path: join(dir, "merged.json") };
    writeFileSync(b.path, readFileSync(path));
    assert.equal(decodeMarker(await review(b, "issue-body")).state.a.status, "manual", platform);
    for (const command of ["upload", "revision-comment"]) await assert.rejects(review(b, command), /copy guard gate is correcting/, `${platform} ${command}`);
    const saved = read(b.path);
    const text = saved.items[0].caption ? "caption" : "description";
    const refused = {
      "changed copy": { ...saved, items: [{ ...saved.items[0], [text]: "Outro texto." }] },
      "new revision": { ...saved, review: { ...saved.review, revision: 2 } },
      "no approval": { ...saved, approval: pending.approval },
      "another batch": { ...saved, batch_id: "outro" },
    };
    for (const [why, changed] of Object.entries(refused)) {
      writeFileSync(b.path, JSON.stringify(changed));
      await assert.rejects(review(b, "issue-body"), /copy guard gate is correcting/, `${platform}: ${why}`);
    }
  }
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

// ---------- findings of the independent review ----------

const quiet = async (work) => {
  const write = process.stderr.write;
  process.stderr.write = () => true;
  try {
    return await work();
  } finally {
    process.stderr.write = write;
  }
};

test("--restore on an approved batch drops the approval, and a publisher refuses it", async () => {
  const b = batch({ a: "Emita as notas do mês em lote.", b: BAD }, "facebook", {});
  run(b, "--gate", "--max-corrections", "0");
  assert.equal(read(b.path).approval.status, "approved");
  assert.equal(run(b, "--restore", "b").code, 0);
  assert.equal(read(b.path).approval.status, "pending");
  const call = (...flags) => facebookMain([b.path, "--execute", "--now", NOW.toISOString(), ...flags], { env: {}, fetchImpl: () => assert.fail("no API call"), out: sink() });
  await assert.rejects(call("--manual", "--item", "b"), /not approved/);
  await assert.rejects(facebookPublish(read(b.path), { manifestDir: b.dir, manifestPath: b.path, execute: true, now: NOW, out: sink() }), /not approved/);
  assert.equal(existsSync(join(b.dir, "manual")), false);
});

test("an operational error exits 2 in gate and restore mode, and an earlier passed report stops counting", async () => {
  const profile = (dir, text) => {
    writeFileSync(join(dir, "p.md"), text);
    return join(dir, "p.md");
  };
  const cases = {
    "invalid manifest": (b) => (writeFileSync(b.path, "{"), []),
    "manifest without items": (b) => (writeFileSync(b.path, "{}"), []),
    "missing profile": (b) => ["--profile", join(b.dir, "none.md")],
    "profile without parameters": (b) => ["--profile", profile(b.dir, "# x\n")],
    "broken parameters": (b) => ["--profile", profile(b.dir, "## Parameters\n\n```json\n{\n```\n")],
    "broken pattern": (b) => ["--profile", profile(b.dir, '## Parameters\n\n```json\n{"copy_guard":{"forbidden":[{"pattern":"("}]}}\n```\n')],
  };
  await quiet(async () => {
    for (const [name, prepare] of Object.entries(cases)) {
      for (const mode of [["--gate"], ["--restore", "b"]]) {
        const b = batch({ a: "Emita as notas do mês em lote." });
        assert.equal(run(b, "--gate").code, 0);
        const good = read(b.path);
        const flags = prepare(b);
        if (name === "broken pattern" && mode[0] === "--restore") continue;
        assert.equal(run(b, ...mode, ...flags).code, 2, `${name} ${mode[0]}`);
        const report = read(b.report);
        assert.equal(report.status, "correcting", name);
        assert.ok(report.error, name);
        assert.equal(report.batch_id, good.batch_id);
        writeFileSync(b.path, JSON.stringify(good));
        await assert.rejects(review(b, "issue-body"), /copy guard gate is correcting/, name);
      }
    }
    const b = batch({ a: BAD });
    run(b, "--gate");
    assert.equal(run(b, "--gate", "--profile", join(b.dir, "none.md")).code, 2);
    assert.deepEqual(read(b.report).attempts, { a: 1 }, "an error does not reset the count");
    const first = batch({ a: BAD });
    assert.equal(run(first, "--gate", "--profile", join(first.dir, "none.md")).code, 2);
    await assert.rejects(review(first, "issue-body"), /copy guard gate is correcting/, "an error on the first gate blocks the review too");
    const gone = { path: join(tempDir({}), "no", "manifest.json") };
    assert.equal(run(gone, "--gate").code, 2);
    assert.equal(run(gone, "--restore", "a").code, 2);
    assert.equal(guardMain(["--gate"], { out: sink() }), 2);
    writeFileSync(first.report, "{");
    assert.equal(run(first, "--gate").code, 2, "a broken report is not a fresh start");
    await assert.rejects(review(first, "issue-body"), /a person must delete this file/);
  });
});

test("the review refuses copy edited after the gate, not what later steps write", async () => {
  const b = batch({ a: "Emita as notas do mês em lote.", b: "Guarde o recibo." });
  mkdirSync(join(b.dir, "specs"));
  const spec = join(b.dir, "specs/a.json");
  writeFileSync(spec, JSON.stringify({ cards: [{ headline: "Lote do mês" }] }));
  const change = (edit) => {
    const data = read(b.path);
    edit(data);
    writeFileSync(b.path, JSON.stringify(data));
  };
  change((data) => (data.items[0].spec = "specs/a.json"));
  const gate = () => assert.equal(run(b, "--gate").code, 0);
  gate();
  assert.match(read(b.report).content_sha256, /^[0-9a-f]{64}$/);
  change((data) => {
    Object.assign(data.items[0].media[0], { width: 1, height: 2, duration: 3 });
    data.items[0].drive = { folder_id: "F", files: {} };
    data.review = { revision: 2, history: [], issue_number: 1 };
    data.usage = [];
    data.state = {};
  });
  assert.match(await review(b, "issue-body"), /social-content:batch/);
  const edits = [(i) => (i.caption = BAD), (i) => (i.title = "x"), (i) => (i.media[0].alt = "x"), (i) => (i.hashtags = ["#x"]), (i) => (i.options = { first_comment: "x" })];
  for (const edit of edits) {
    gate();
    const before = read(b.path);
    change((data) => edit(data.items[0]));
    await assert.rejects(review(b, "issue-body"), /changed after the copy guard gate/, String(edit));
    writeFileSync(b.path, JSON.stringify(before));
  }
  writeFileSync(spec, JSON.stringify({ cards: [{ headline: "Outro" }] }));
  await assert.rejects(review(b, "issue-body"), /changed after the copy guard gate/);
  gate();
  change((data) => (data.batch_id = "other"));
  await assert.rejects(review(b, "issue-body"), /another batch/);
});

test("ids the gate cannot map stop it with exit 2, never passed", async () => {
  await quiet(async () => {
    for (const edit of [(items) => (items[0].id = "a.1"), (items) => delete items[0].id, (items) => (items[1].id = "a")]) {
      const b = batch({ a: BAD, b: "Guarde o recibo." });
      const data = read(b.path);
      edit(data.items);
      writeFileSync(b.path, JSON.stringify(data));
      assert.equal(run(b, "--gate").code, 2);
      assert.equal(read(b.report).status, "correcting");
    }
  });
  const data = manifest("facebook", [item({ id: "a" })]);
  for (const extra of [{}, { item: "zz" }]) assert.throws(() => gateManifest(data, { check: () => [{ where: "a.text", rule: "r", level: "error", reason: "x", excerpt: "", ...extra }] }), /no item of the batch/);
  const odd = manifest("facebook", [item({ id: "constructor" }), item({ id: "b" })]);
  const check = (now) => now.items.filter((entry) => entry.id === "constructor").map((entry) => ({ item: entry.id, where: "x", rule: "r", level: "error", reason: "x", excerpt: "" }));
  assert.deepEqual(gateManifest(odd, { check, maxCorrections: 0 }).report.passed, ["b"]);
});

test("a gate flag without a value is an error, not a default", async () => {
  await quiet(async () => {
    for (const flags of [["--max-corrections", ""], ["--max-corrections"], ["--max-corrections", "--json"], ["--review", ""], ["--review"], ["--review", "--json"], ["--profile"]]) {
      const b = batch({ a: "Emita em lote." });
      assert.equal(run(b, "--gate", ...flags).code, 2, flags.join(" "));
    }
    assert.equal(run(batch({ a: "Emita em lote." }), "--restore").code, 2);
  });
});

test("story links survive whichever side fails or is restored first, and the issue names orphan stories", () => {
  const story = { publish_at: null, scheduled: false };
  const make = () => manifest("instagram", [item({ id: "a", with_stories: ["s"], ...story }), item({ id: "s", type: "story", ...story }), item({ id: "z", ...story })]);
  const fail = (data, id) => gateManifest(data, { check: (now) => now.items.filter((entry) => entry.id === id).map(() => ({ item: id, where: `${id}.text`, rule: "r", level: "error", reason: "x", excerpt: "" })), maxCorrections: 0, now: NOW });
  for (const failOrder of [["a", "s"], ["s", "a"]]) {
    for (const restoreOrder of [["a", "s"], ["s", "a"]]) {
      const data = make();
      for (const id of failOrder) fail(data, id);
      for (const id of restoreOrder) {
        restoreItem(data, id);
        const ids = data.items.map((entry) => entry.id);
        for (const entry of data.items) for (const name of entry.with_stories ?? []) assert.ok(ids.includes(name), "no dangling story");
      }
      assert.deepEqual(data.items.find((entry) => entry.id === "a").with_stories, ["s"], `${failOrder} / ${restoreOrder}`);
    }
  }
  const data = make();
  fail(data, "a");
  assert.match(issueBody(data), /`s`[^\n]*sem o post/);
  assert.match(issueBody({ ...data, language: "en" }), /`s`[^\n]*without the post/);
  fail(data, "s");
  assert.doesNotMatch(issueBody(data), /sem o post/);
});

test("reasons and quotes cannot inject HTML, links, mentions, or table cells into the issue", () => {
  const data = manifest("facebook", [item({ id: "a" }), item({ id: "b" })], pending);
  const evil = "<img src=x> [y](http://e.vil) @someone `c` \\| d";
  gateManifest(data, { check: () => [], review: [{ item: "b", where: "b.review", rule: evil, level: "error", reason: evil, excerpt: evil }], maxCorrections: 0, now: NOW });
  const row = issueBody(data).split("\n").find((line) => line.startsWith("| 2026-11-30 | photo | `b`"));
  const outside = row.replace(/`[^`]*`/g, "").replaceAll("<br>", "");
  assert.doesNotMatch(outside, /[<>@[\]\\]|e\.vil/);
  assert.equal(row.split(/(?<!\\)\|/).length, 7);
  assert.doesNotMatch(row, /\\\\\|/);
});

test("a batch with no items takes no slot in the headline history", () => {
  const old = JSON.stringify({ items: [{ id: "o", title: "Um título antigo" }] });
  const dir = tempDir({ "facebook/2026-11-01/manifest.json": old, "facebook/2026-11-08/manifest.json": JSON.stringify({ items: [] }) });
  assert.deepEqual(historyHeadlines(dir, { perPlatform: 1 }).map((entry) => entry.text), ["Um título antigo"]);
});

test("an unreadable or non-object report says how to get out, and deleting it does", async () => {
  await quiet(async () => {
    for (const text of ["{", "null", "[]", "3"]) {
      const b = batch({ a: "Emita as notas do mês em lote." });
      writeFileSync(b.report, text);
      assert.equal(run(b, "--gate").code, 2, text);
      assert.equal(readFileSync(b.report, "utf8"), text, "left for a person");
      await assert.rejects(review(b, "issue-body"), /a person must delete this file and run copy-guard\.mjs --gate again/, text);
      rmSync(b.report);
      assert.equal(run(b, "--gate").code, 0);
    }
  });
});

test("an error never downgrades a failed batch", async () => {
  const b = batch({ a: BAD });
  assert.equal(run(b, "--gate", "--max-corrections", "0").code, 3);
  await quiet(() => assert.equal(run(b, "--restore", "typo").code, 2));
  const report = read(b.report);
  assert.deepEqual([report.status, report.error], ["failed", "typo is not in failed_items"]);
  assert.deepEqual(report.failed_items.map((entry) => entry.id), ["a"]);
});

test("a batch stopped by a broken spec names the file, and the gate resumes with its counts", async () => {
  const b = batch({ a: BAD });
  const data = read(b.path);
  data.items[0].spec = "a.json";
  writeFileSync(b.path, JSON.stringify(data));
  writeFileSync(join(b.dir, "a.json"), "{}");
  assert.equal(run(b, "--gate").code, 1);
  writeFileSync(join(b.dir, "a.json"), "{");
  await quiet(() => assert.equal(run(b, "--gate").code, 2));
  assert.match(read(b.report).error, /a\.json: invalid JSON/);
  writeFileSync(join(b.dir, "a.json"), "{}");
  assert.equal(run(b, "--gate").code, 1);
  assert.deepEqual(read(b.report).attempts, { a: 2 });
  b.edit("a", "Emita em lote.");
  assert.equal(run(b, "--gate").code, 0);
  assert.match(await review(b, "issue-body"), /social-content:batch/);
});

test("platform and batch_id are null when neither the manifest nor an earlier report can tell them", async () => {
  const b = batch({ a: BAD });
  writeFileSync(b.path, "{");
  await quiet(() => assert.equal(run(b, "--gate").code, 2));
  assert.deepEqual([read(b.report).platform, read(b.report).batch_id], [null, null]);
});

test("the review CLI exits 4 when the gate refuses the batch, and 1 on other errors", () => {
  const script = fileURLToPath(new URL("../../.rulesync/skills/social-review/scripts/review-batch.mjs", import.meta.url));
  const cli = (command, path, ...flags) => spawnSync(process.execPath, [script, command, path, ...flags], { encoding: "utf8", env: { PATH: process.env.PATH } });
  const refusals = {
    "did not pass": (b) => { b.edit("a", BAD); run(b, "--gate"); },
    "copy changed": (b) => b.edit("a", "Outro texto."),
    "another batch": (b) => writeFileSync(b.report, JSON.stringify({ ...read(b.report), batch_id: "other" })),
    unreadable: (b) => writeFileSync(b.report, "null"),
  };
  const commands = [["upload", "--root", "R"], ["issue-body"], ["revision-comment", "--changed", "a"]];
  for (const [name, refuse] of Object.entries(refusals)) {
    const b = batch({ a: "Emita as notas do mês em lote." });
    assert.equal(run(b, "--gate").code, 0);
    assert.equal(cli("issue-body", b.path).status, 0);
    refuse(b);
    for (const [command, ...flags] of commands) {
      const result = cli(command, b.path, ...flags);
      assert.equal(result.status, 4, `${name}: ${command}: ${result.stderr}`);
      assert.equal(result.stdout, "");
    }
  }
  const b = batch({ a: "Emita em lote." });
  assert.equal(cli("upload", b.path, "--root", "R").status, 1, "missing Drive credentials");
  assert.equal(cli("issue-body", join(b.dir, "none.json")).status, 1);
  assert.equal(cli("nope", b.path).status, 1);
});
