import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { checkManifest, checkText, main as guardMain } from "../../.rulesync/skills/copy-guard/scripts/copy-guard.mjs";
import { batchThemes, planSlots, skeletonManifest } from "../../.rulesync/skills/social-content-plan/scripts/plan-slots.mjs";
import { main as linkedinMain } from "../../.rulesync/skills/linkedin-publish/scripts/publish-linkedin.mjs";
import { main as youtubeMain } from "../../.rulesync/skills/youtube-publish/scripts/publish-youtube.mjs";
import { main as facebookMain } from "../../.rulesync/skills/facebook-publish/scripts/publish-facebook.mjs";
import { main as instagramMain } from "../../.rulesync/skills/instagram-publish/scripts/publish-instagram.mjs";
import { main as xMain } from "../../.rulesync/skills/x-publish/scripts/publish-x.mjs";
import { main as threadsMain } from "../../.rulesync/skills/threads-publish/scripts/publish-threads.mjs";
import { issueBody, linkLines, PLATFORM_NAMES } from "../../.rulesync/skills/social-review/scripts/review-batch.mjs";
import { FORMATS, sceneChapters, specErrors } from "../../.rulesync/skills/video-shorts/scripts/render.mjs";
import { chapterErrors, chapterLines, composeText, formatErrors, isDone, linkPlacement, main as manifestMain, manualPackage, parseChapters, publishingMode, validateManifest } from "../../shared/scripts/social-manifest.mjs";
import { item, jpeg, manifest, NOW, png, sink, tempDir, writeManifest } from "./helpers.mjs";

const LINK = "https://example.com/?utm_source=x&utm_medium=social&utm_campaign=organic-lote";
const CHAPTERS = "Aprenda a emitir notas recorrentes.\n\n0:00 Introdução\n0:20 Configure o cliente\n1:05 Emita o lote";

const config = {
  timezone: "America/Sao_Paulo",
  language: "pt-BR",
  platforms: {
    youtube: { days: ["thu"], times: ["18:00"], formats: ["short", "video"], long_form: { days: ["tue", "fri"], times: ["10:00"], per_batch: 2, min_seconds: 60, max_seconds: 600 } },
    x: { days: ["mon", "wed"], times: ["11:00"], link_in_reply: true },
    threads: { days: ["tue"], times: ["12:00"], formats: ["post", "photo"] },
    linkedin: { publishing: "manual", days: ["tue"], times: ["09:00"] },
  },
};

// ---------- planner ----------

test("YouTube long_form adds video slots at their own cadence besides the Shorts", () => {
  const plan = planSlots(config, "youtube", { now: NOW });
  assert.deepEqual(plan.slots.map((slot) => [slot.date, slot.time, slot.type ?? "rotation"]), [["2026-12-01", "10:00", "video"], ["2026-12-03", "18:00", "rotation"], ["2026-12-04", "10:00", "video"]]);
  assert.deepEqual(plan.defaults.formats, ["short"]);
  assert.deepEqual(plan.defaults.long_form, { min_seconds: 60, max_seconds: 600 });
  assert.deepEqual(skeletonManifest(plan, { now: NOW }).items.map((entry) => entry.type), ["video", "short", "video"]);
  assert.throws(() => planSlots({ platforms: { youtube: { long_form: { days: [] } } } }, "youtube", { now: NOW }), /long_form needs days and times/);
});

test("X and Threads plan unscheduled text posts; X marks link_in_reply from the profile", () => {
  const x = planSlots(config, "x", { now: NOW });
  assert.deepEqual(x.slots.map((slot) => [slot.date, slot.publish_at]), [["2026-11-30", null], ["2026-12-02", null]]);
  assert.equal(x.defaults.scheduled, false);
  assert.deepEqual(x.defaults.formats, ["post"]);
  const skeleton = skeletonManifest(x, { now: NOW });
  assert.ok(skeleton.items.every((entry) => entry.options?.link_in_reply === true && entry.caption === ""));
  const threads = skeletonManifest(planSlots(config, "threads", { now: NOW }), { now: NOW });
  assert.equal(threads.platform, "threads");
  assert.ok(threads.items.every((entry) => !entry.options));
  assert.throws(() => planSlots({ platforms: { threads: { formats: ["reel"] } } }, "threads", { now: NOW }), /not supported on threads/);
});

test("themes come from another platform's batch of the same window", () => {
  const other = manifest("linkedin", [item({ id: "2026-12-01-recorrencia", date: "2026-12-01", link: "https://example.com/r", sources: ["docs/site.md"] })]);
  assert.deepEqual(batchThemes(other), [{ date: "2026-12-01", theme: "recorrencia", item: "2026-12-01-recorrencia", platform: "linkedin", link: "https://example.com/r", sources: ["docs/site.md"] }]);
});

// ---------- copy guard ----------

test("copy guard flags X texts over 280 (links count 23) and Threads texts over 500, the self-reply included", () => {
  const rules = (text, platform) => checkText(text, { platform }).filter((finding) => finding.rule === "too-long").length;
  assert.equal(rules("a".repeat(256) + ` ${LINK}`, "x"), 0);
  assert.equal(rules("a".repeat(257) + ` ${LINK}`, "x"), 1);
  assert.equal(rules("a".repeat(500), "threads"), 0);
  assert.equal(rules("a".repeat(500), "x"), 1);
  assert.equal(rules("a".repeat(5000), "facebook"), 0);
  const batch = manifest("x", [item({ id: "a", publish_at: null, scheduled: false, caption: "Texto curto.", hashtags: [], media: [], type: "post", link: LINK, options: { link_in_reply: true, reply_text: "b".repeat(300) } })]);
  assert.ok(checkManifest(batch, {}).some((finding) => finding.where === "a.reply" && finding.rule === "too-long"));
  const out = sink();
  const file = join(tempDir({}), "t.txt");
  writeFileSync(file, "a".repeat(281));
  assert.equal(guardMain(["--text", file, "--platform", "x"], { out }), 1);
  assert.match(out.text(), /too-long/);
});

test("X and Threads items are cron-published, so relative days are errors", () => {
  const batch = manifest("threads", [item({ id: "a", publish_at: null, scheduled: false, caption: "Emita hoje o lote.", hashtags: [], media: [], type: "post" })]);
  assert.ok(checkManifest(batch, {}).some((finding) => finding.rule === "relative-day"));
});

// ---------- manifest ----------

test("the link goes in the text, as a preview, in an X self-reply, or nowhere", () => {
  const base = { link: LINK, caption: "Oi", media: [] };
  assert.equal(linkPlacement(item({ ...base, type: "post" }), "x"), "text");
  assert.equal(linkPlacement(item({ ...base, type: "post", options: { link_in_reply: true } }), "x"), "reply");
  assert.equal(linkPlacement(item({ ...base, type: "post" }), "linkedin"), "preview");
  assert.equal(linkPlacement(item({ ...base, type: "photo" }), "instagram"), "none");
  assert.equal(linkPlacement(item({ ...base, caption: `Oi ${LINK}` }), "threads"), "in_text");
  assert.equal(composeText(item({ ...base, hashtags: [], type: "post", options: { link_in_reply: true } }), "x"), "Oi");
});

test("social-manifest text prints the X self-reply after the post text", () => {
  const dir = tempDir({});
  const path = writeManifest(dir, manifest("x", [item({ id: "a", caption: "Oi", hashtags: [], media: [], type: "post", link: LINK, options: { link_in_reply: true } })]));
  const out = sink();
  assert.equal(manifestMain(["text", path, "--item", "a"], { out }), 0);
  assert.equal(out.text(), `## a\nOi\n\n### reply\n${LINK}\n\n`);
});

test("long-form YouTube videos are 16:9, have a thumbnail and chapters", () => {
  const dir = tempDir({ "media/v.mp4": "mp4", "media/t.jpg": jpeg(1280, 720) });
  const video = (extra = {}) => item({ id: "v", type: "video", title: "Como emitir notas recorrentes", caption: null, description: CHAPTERS, hashtags: [], publish_at: "2026-12-01T10:00:00-03:00", date: "2026-12-01", thumbnail: "media/t.jpg", media: [{ path: "media/v.mp4", kind: "video", width: 1920, height: 1080, duration: 180 }], ...extra });
  const errors = (entry) => validateManifest(manifest("youtube", [entry]), { manifestDir: dir, now: NOW });
  assert.deepEqual(errors(video()), []);
  assert.ok(errors(video({ media: [{ path: "media/v.mp4", kind: "video", width: 1080, height: 1920, duration: 180 }] })).some((e) => e.includes("must be 16:9")));
  assert.ok(errors(video({ thumbnail: null })).some((e) => e.includes("custom thumbnail")));
  assert.ok(errors(video({ description: "Sem capítulos." })).some((e) => e.includes("need chapters")));
  assert.deepEqual(chapterErrors("0:05 A\n0:20 B\n0:40 C", 60), ["chapters: the first timestamp must be 0:00"]);
  assert.deepEqual(chapterErrors("0:00 A\n0:05 B\n0:40 C", 60), ['chapters: "0:00 A" lasts less than 10 s or is out of order']);
  assert.deepEqual(chapterErrors("0:00 A\n0:20 B", 60), ["chapters: at least 3 timestamps (got 2)"]);
  assert.deepEqual(parseChapters("1:02:03 - Fim"), [{ at: 3723, title: "Fim" }]);
  assert.equal(chapterLines([{ at: 0, title: "A" }, { at: 75.4, title: "B" }, { at: 3723, title: "C" }]), "0:00 A\n1:15 B\n1:02:03 C");
});

test("the profile's long-form length bounds are checked with --profile", () => {
  const batch = manifest("youtube", [item({ id: "v", type: "video", media: [{ path: "media/v.mp4", kind: "video", duration: 30 }] }), item({ id: "s", type: "short", media: [{ path: "media/s.mp4", kind: "video", duration: 30 }] })]);
  assert.deepEqual(formatErrors(batch, config), ["v: long-form video of 30 s is shorter than platforms.youtube.long_form.min_seconds (60 s)"]);
  assert.deepEqual(formatErrors(batch, { platforms: { youtube: { long_form: { max_seconds: "ten" } } } }), ["platforms.youtube.long_form.max_seconds must be a number of seconds greater than 0"]);
});

test("publishing is api by default, manual on request, and anything else is an error", () => {
  assert.equal(publishingMode(config, "x"), "api");
  assert.equal(publishingMode(config, "linkedin"), "manual");
  assert.throws(() => publishingMode({ platforms: { x: { publishing: "slack" } } }, "x"), /platforms\.x\.publishing must be "api" or "manual"/);
});

// ---------- manual mode ----------

function linkedinBatch() {
  const dir = tempDir({ "media/a.jpg": jpeg(1200, 627), "docs/ai/social-content.md": `# P\n\n## Parameters\n\n\`\`\`json\n${JSON.stringify(config)}\n\`\`\`\n` });
  const entry = (id, date) => item({ id, date, publish_at: null, scheduled: false, type: "photo", caption: "Fechou o mês?", hashtags: ["#NFSe"], link: "https://example.com/?utm_source=linkedin&utm_medium=social&utm_campaign=organic-lote", ai_audio: true, media: [{ path: "media/a.jpg", kind: "image", width: 1200, height: 627, alt: "Tela" }], drive: { files: { "media/a.jpg": { id: "D1", url: "https://drive.example/D1" } } } });
  const data = manifest("linkedin", [entry("a", "2026-11-27"), entry("b", "2026-12-10")], { review: { issue_number: 7, issue_url: "https://github.com/acme/site/issues/7", revision: 1, history: [] } });
  return { dir, path: writeManifest(dir, data), profile: join(dir, "docs/ai/social-content.md") };
}

test("LinkedIn in manual mode writes a ready-to-paste package, records manual, and needs no credentials", async () => {
  const s = linkedinBatch();
  const out = sink();
  assert.deepEqual(await linkedinMain([s.path, "--execute", "--profile", s.profile, "--now", NOW.toISOString()], { env: {}, fetchImpl: () => assert.fail("no API call in manual mode"), out }), ["a"]);
  const pkg = JSON.parse(readFileSync(join(s.dir, "manual/a.json"), "utf8"));
  assert.equal(pkg.schema, "social-manual-package/v1");
  assert.equal(pkg.text, "Fechou o mês?\n\nhttps://example.com/?utm_source=linkedin&utm_medium=social&utm_campaign=organic-lote\n\nNarração com voz sintética (Piper TTS).\n\n#NFSe");
  assert.deepEqual(pkg.utm, { utm_source: "linkedin", utm_medium: "social", utm_campaign: "organic-lote" });
  assert.equal(pkg.link_placement, "text");
  assert.deepEqual(pkg.media, [{ path: "media/a.jpg", file: join(s.dir, "media/a.jpg"), drive_url: "https://drive.example/D1", kind: "image", alt: "Tela" }]);
  assert.equal(pkg.ai_label, true);
  assert.equal(pkg.review_issue, "https://github.com/acme/site/issues/7");
  assert.match(readFileSync(join(s.dir, "manual/a.md"), "utf8"), /# Publicação manual: linkedin a \(photo\)[\s\S]*```text\nFechou o mês\?/);
  const manifestNow = JSON.parse(readFileSync(s.path, "utf8"));
  assert.equal(manifestNow.state.a.status, "manual");
  assert.equal(manifestNow.state.a.extra.package, "manual/a.json");
  assert.ok(isDone(manifestNow, "a"));
  assert.match(out.text(), /manual: a package /);
  const again = sink();
  assert.deepEqual(await linkedinMain([s.path, "--execute", "--manual", "--now", NOW.toISOString()], { env: {}, out: again }), []);
  assert.match(again.text(), /nothing due/);
});

test("manual mode still refuses an unapproved batch and only dry-runs without --execute", async () => {
  const s = linkedinBatch();
  const data = JSON.parse(readFileSync(s.path, "utf8"));
  const dry = sink();
  await linkedinMain([s.path, "--manual", "--now", NOW.toISOString()], { env: {}, out: dry });
  assert.match(dry.text(), /dry run: manual package for a/);
  assert.ok(!existsSync(join(s.dir, "manual")));
  writeManifest(s.dir, { ...data, approval: { status: "pending", by: null, at: null, revision: null } });
  await assert.rejects(linkedinMain([s.path, "--execute", "--manual", "--now", NOW.toISOString()], { env: {}, out: sink() }), /not approved/);
});

test("YouTube manual mode hands out an item only once its publish_at has passed, with its title and thumbnail", async () => {
  const dir = tempDir({ "media/v.mp4": "mp4", "media/t.jpg": jpeg(1280, 720) });
  const video = item({ id: "v", type: "short", title: "Lote", caption: null, description: "Emita o lote.", hashtags: [], thumbnail: "media/t.jpg", media: [{ path: "media/v.mp4", kind: "video", width: 1080, height: 1920, duration: 20 }] });
  const path = writeManifest(dir, manifest("youtube", [video]));
  assert.deepEqual(await youtubeMain([path, "--execute", "--manual", "--now", NOW.toISOString()], { env: {}, out: sink() }), []);
  assert.deepEqual(await youtubeMain([path, "--execute", "--manual", "--now", "2026-11-30T12:31:00-03:00"], { env: {}, out: sink() }), ["v"]);
  const pkg = JSON.parse(readFileSync(join(dir, "manual/v.json"), "utf8"));
  assert.equal(pkg.publish_at, "2026-11-30T12:30:00-03:00");
  assert.equal(pkg.title, "Lote");
  assert.equal(pkg.thumbnail.path, "media/t.jpg");
});

test("every publisher's manual mode hands out only due items, at each item's time", async () => {
  const at = (iso) => ["--execute", "--manual", "--max", "5", "--now", iso];
  const cases = [
    ["facebook", facebookMain, { scheduled: true }, ["--execute", "--manual"]],
    ["youtube", youtubeMain, { type: "short", caption: null, description: "Emita o lote.", title: "Lote", media: [{ path: "media/v.mp4", kind: "video", width: 1080, height: 1920, duration: 20 }] }, ["--execute", "--manual"]],
    ["instagram", instagramMain, { scheduled: false, media: [{ path: "media/a.jpg", kind: "image", width: 1080, height: 1350 }] }, null],
    ["linkedin", linkedinMain, { scheduled: false }, null],
    ["x", xMain, { scheduled: false, type: "post", media: [] }, null],
    ["threads", threadsMain, { scheduled: false, type: "post", media: [] }, null],
  ];
  for (const [platform, main, extra, flags] of cases) {
    const dir = tempDir({ "media/a.jpg": jpeg(1080, 1350), "media/card.png": png(1080, 1350), "media/v.mp4": "mp4" });
    const cron = !extra.scheduled && platform !== "youtube";
    const entry = (id, date, time) => item({ id, date, publish_at: cron ? null : `${date}T${time}:00-03:00`, caption: "Fechou o mês?", hashtags: [], ...extra });
    const path = writeManifest(dir, manifest(platform, [entry("a", "2026-11-30", "12:30"), entry("b", "2026-12-01", "12:30")]));
    const run = (iso) => main([path, ...(flags ?? at(iso)), ...(flags ? ["--now", iso] : [])], { env: {}, out: sink() });
    assert.deepEqual(await run("2026-11-29T23:00:00-03:00"), [], `${platform}: nothing before the first item's time`);
    // Cron platforms go by date in the batch time zone (02:30 UTC on 11-30 is still 11-29 in São Paulo).
    assert.deepEqual(await run("2026-11-30T02:30:00Z"), [], `${platform}: the batch time zone decides the day`);
    assert.deepEqual(await run(cron ? "2026-11-30T08:00:00-03:00" : "2026-11-30T12:31:00-03:00"), ["a"], `${platform}: only the due item`);
    assert.deepEqual(await run("2026-12-01T12:31:00-03:00"), ["b"], `${platform}: the next item at its time, the first not again`);
  }
});

test("the manual package carries the X self-reply", () => {
  const entry = item({ id: "a", caption: "Oi", hashtags: [], media: [], type: "post", link: LINK, options: { link_in_reply: true } });
  const pkg = manualPackage(manifest("x", [entry]), entry, { manifestDir: tempDir({}) });
  assert.equal(pkg.text, "Oi");
  assert.equal(pkg.reply, LINK);
  assert.equal(pkg.link_placement, "reply");
});

// ---------- review ----------

test("the review issue names X and Threads and shows the X self-reply", () => {
  assert.equal(PLATFORM_NAMES.x, "X");
  assert.equal(PLATFORM_NAMES.threads, "Threads");
  const entry = item({ id: "2026-11-30-x-1", caption: "Oi", hashtags: [], media: [], type: "post", publish_at: null, scheduled: false, link: LINK, options: { link_in_reply: true }, ai_audio: true });
  const labels = { link: "Link", sent: { reply: "in a self-reply" }, noUtm: "none", reply: "Self-reply" };
  const lines = linkLines(entry, "x", labels);
  assert.equal(lines[0], `Link (in a self-reply): ${LINK}`);
  assert.deepEqual(lines.slice(-5), ["Self-reply:", "", "```text", LINK, "```"]);
  const body = issueBody(manifest("x", [entry]));
  assert.match(body, /## X: lote de 2026-11-30/);
  assert.match(body, /numa resposta ao próprio post/);
  assert.match(body, /made_with_ai no post do X/);
});

// ---------- video ----------

test("landscape specs render with the Video composition and scene chapters", () => {
  assert.deepEqual(FORMATS.landscape, { composition: "Video", width: 1920, height: 1080 });
  const root = tempDir({ "shot.png": png(1000, 720) });
  const spec = { id: "v", format: "landscape", scenes: [{ id: "hook", kind: "hook", chapter: "Introdução" }, { id: "a", kind: "screen", image: "shot.png" }, { id: "b", kind: "screen", image: "shot.png", chapter: "Emita o lote" }] };
  assert.deepEqual(specErrors(spec, root), []);
  assert.deepEqual(specErrors({ ...spec, format: "square" }, root), ['format must be portrait or landscape (got "square")']);
  assert.deepEqual(specErrors({ ...spec, scenes: [{ id: "hook", kind: "hook" }, { id: "b", kind: "statement", chapter: " " }] }, root), ["scene b: chapter must be a non-empty title", "chapters: the first scene needs a chapter (YouTube chapters start at 0:00)"]);
  assert.deepEqual(sceneChapters(spec, [{ durationInFrames: 75 }, { durationInFrames: 300 }, { durationInFrames: 150 }]), [{ at: 0, title: "Introdução" }, { at: 12.5, title: "Emita o lote" }]);
  const studio = ".rulesync/skills/video-shorts/assets/studio/src";
  assert.match(readFileSync(`${studio}/Root.tsx`, "utf8"), /id="Video"[\s\S]*width=\{1920\}[\s\S]*height=\{1080\}/);
  assert.match(readFileSync(`${studio}/schema.ts`, "utf8"), /format: z\.enum\(\["portrait", "landscape"\]\)/);
  assert.match(readFileSync(`${studio}/Short.tsx`, "utf8"), /format === "landscape" \? LANDSCAPE : PORTRAIT/);
});
