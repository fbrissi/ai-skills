import assert from "node:assert/strict";
import { test } from "node:test";
import { brandFrom, buildPage, cardRuleErrors, cardRules } from "../../.rulesync/skills/image-cards/scripts/cards.mjs";
import { jobsFor } from "../../.rulesync/skills/image-cards/scripts/render-cards.mjs";
import { planSlots, skeletonManifest } from "../../.rulesync/skills/social-content-plan/scripts/plan-slots.mjs";
import { buildProps, maxZoom, minScreenScale, screenCamera, specErrors } from "../../.rulesync/skills/video-shorts/scripts/render.mjs";
import { captionChunks } from "../../.rulesync/skills/video-shorts/scripts/story-scenes.mjs";
import { storyProfile } from "../../shared/scripts/social-manifest.mjs";
import { keepCompounds } from "../../shared/scripts/story-visuals.mjs";
import { NOW, png, tempDir } from "./helpers.mjs";

// A dog grooming salon posting on four networks, all generated at the same time.
const PAINS = ["same-form", "no-show", "which-cut", "lost-photo", "wet-floor", "late-pickup"].map((id, index) => ({ id, statement: `Pain ${id}`, strengths: ["agenda"], priority: index + 1, source: "docs/interviews.md" }));
const network = (days) => ({ days, times: ["12:00"], formats: ["photo"] });
const salon = (selection = {}, extra = {}) => ({
  language: "en", timezone: "UTC", pains: PAINS,
  platforms: { facebook: network(["mon", "tue"]), instagram: network(["mon", "wed"]), threads: { ...network(["mon"]), formats: ["post"] }, x: { ...network(["tue"]), formats: ["post"], enabled: false } },
  story: { structures: { direct: { beats: ["hook", "solution"] } }, selection: { max_share_per_pain: 0.5, repeat_after_days: 14, ...selection }, illustration_label: "Illustration" }, ...extra,
});
const painsOf = (config, platform, options = {}) => planSlots(config, platform, { now: NOW, ...options }).slots.map((slot) => slot.pain);

test("without spread_platforms, platforms generated at the same time take the same pains", () => {
  assert.deepEqual(painsOf(salon(), "facebook"), painsOf(salon(), "instagram"));
});

test("with spread_platforms, each parallel plan leaves out what the platforms before it take", () => {
  const config = salon({ spread_platforms: true });
  const all = ["facebook", "instagram", "threads"].flatMap((platform) => painsOf(config, platform));
  assert.deepEqual(all, ["same-form", "no-show", "which-cut", "lost-photo", "wet-floor"]);
  assert.deepEqual(painsOf(config, "threads"), painsOf(config, "threads"));
});

test("a batch that exists for the window counts as it is, and a rejected one is worked out again", () => {
  const config = salon({ spread_platforms: true });
  const made = (status) => ({ platform: "facebook", approval: { status }, items: [{ date: "2026-11-30", pain: "wet-floor" }, { date: "2026-12-01", pain: "late-pickup" }] });
  assert.deepEqual(painsOf(config, "instagram", { previous: [made("pending")] }), ["same-form", "no-show"]);
  assert.deepEqual(painsOf(config, "instagram", { previous: [made("rejected")] }), ["which-cut", "lost-photo"]);
});

test("a batch generated again does not avoid the pains of the one it replaces", () => {
  const config = salon({ spread_platforms: true });
  const first = skeletonManifest(planSlots(config, "facebook", { now: NOW }), { now: NOW });
  assert.deepEqual(painsOf(config, "facebook", { previous: [first] }), first.items.map((item) => item.pain));
  const lastWeek = { platform: "facebook", items: [{ date: "2026-11-25", pain: "same-form" }] };
  assert.equal(painsOf(config, "facebook", { previous: [lastWeek] }).includes("same-form"), false);
});

test("spread_platforms must be true or false, and is not in a plan that does not set it", () => {
  assert.match(storyProfile(salon({ spread_platforms: "yes" })).errors.join("\n"), /spread_platforms must be true or false/);
  assert.equal("spread_platforms" in planSlots(salon(), "facebook", { now: NOW }).story.selection, false);
});

test("captions break only at punctuation that ends a word", () => {
  assert.deepEqual(captionChunks("See it at example.com.br, today."), ["See it at example.com.br,", "today."]);
  assert.deepEqual(captionChunks("It costs 1.850,00 a month."), ["It costs 1.850,00 a month."]);
  assert.deepEqual(captionChunks("Really?! Yes."), ["Really?!", "Yes."]);
});

test("a compound with a short part stays on one line; long ones may break", () => {
  assert.equal(keepCompounds("NFS-e e e-mail"), "NFS-\u2060e e e-\u2060mail");
  assert.equal(keepCompounds("follow-through, 2026-12-01"), "follow-through, 2026-12-01");
});

const dir = () => tempDir({ "screen.png": png(2880, 1920) });
const shot = (extra = {}) => ({ id: "s", kind: "screen", image: "screen.png", headline: "The day", voice: "The day.", ...extra });
const video = (scene, settings = {}, extra = {}) => specErrors({ id: "v", scenes: [scene], ...extra }, dir(), { video: settings });

test("video.min_screen_scale refuses a page shrunk into the window, by format", () => {
  const settings = { min_screen_scale: { portrait: 0.8, landscape: 0.5 } };
  assert.match(video(shot(), settings).join("\n"), /settles at \d+% of its source pixels.*asks for 80%.*at most 1250 image pixels wide/);
  assert.deepEqual(video(shot({ focus: { x: 0, y: 0, w: 1250, h: 900 } }), settings), []);
  assert.deepEqual(video(shot({ focus: { x: 0, y: 0, w: 2500, h: 1800 }, pan_to: { x: 0, y: 0, w: 1000, h: 720 } }), settings), [], "it may start wide");
  assert.deepEqual(video(shot({ focus: { x: 0, y: 0, w: 2000, h: 1440 } }), settings, { format: "landscape" }), []);
  assert.match(video(shot({ focus: { x: 0, y: 0, w: 2000, h: 1440 } }), settings).join("\n"), /too small to read/);
  assert.deepEqual(video(shot({ focus: { x: 0, y: 0, w: 2500, h: 1800 } })), [], "opt-in");
  assert.equal(minScreenScale({ video: { min_screen_scale: 0.7 } }, "landscape"), 0.7);
  for (const bad of ["big", 2, null, { square: 0.5 }, {}]) assert.match(video(shot(), { min_screen_scale: bad }).join("\n"), /min_screen_scale must be/);
  assert.match(video(shot(), { callout_dim: 1 }).join("\n"), /callout_dim must be/);
});

test("the camera gets close enough for a wide capture, and small images keep their limit", () => {
  assert.equal(screenCamera({ x: 0, y: 0, w: 800, h: 576 }, { width: 2880, height: 1920 }).scale, 1.25);
  assert.equal(maxZoom(1), 2.4);
});

test("a callout label the window would cut is refused, and the profile sets how dark the screen gets", () => {
  const focus = { x: 0, y: 0, w: 1250, h: 900 };
  const callout = { x: 100, y: 200, w: 300, h: 60, label: "Booked" };
  assert.deepEqual(video(shot({ focus, callout })), []);
  assert.match(video(shot({ focus, callout: { ...callout, label: "Booked for the next six months in a row" } })).join("\n"), /too long and the screen window would cut it/);
  const root = dir();
  const props = (settings) => buildProps({ id: "v", scenes: [shot({ callout })] }, { config: { video: settings }, root, jobDir: `${root}/job`, jobPublic: "job", voice: {}, music: null }).scenes[0];
  assert.equal(props({ callout_dim: 0.1 }).calloutDim, 0.1);
  assert.equal("calloutDim" in props({}), false);
});

const config = (cards = {}) => ({ cards: { problem: true, ...cards }, pains: PAINS, story: { illustration_label: "Illustration" }, competitor_watch: { competitors: [{ name: "Rival Pets" }] } });
const card = (extra = {}) => ({ id: "c", formats: ["fb-portrait"], headline: "Same form, every bath?", highlight: "every bath?", lead: "The agenda repeats it.", image: "screen.png", image_focus: { x: 0, y: 0, w: 900, h: 700 }, tone: "problem", ...extra });
const jobs = (entry, profile = config()) => jobsFor({ cards: [entry] }, { root: dir(), rules: cardRules(profile), config: profile });

test("tone problem shows the pain over the real screen, only when the profile opts in", () => {
  assert.equal(jobs(card()).length, 1);
  assert.throws(() => jobs(card(), config({ problem: false })), /tone "problem" needs cards\.problem true/);
  assert.throws(() => jobs(card({ image: undefined, image_focus: undefined })), /with a real screenshot/);
  assert.throws(() => jobs(card({ template: "statement" })), /is for a headline, slide, or thumbnail card/);
  assert.throws(() => jobs(card({ tone: "sad" })), /tone must be "problem"/);
  assert.throws(() => jobs(card({ lead: "Better than Rival Pets." })), /names the competitor Rival Pets/);
  const page = buildPage(card(), "fb-portrait", brandFrom(null), dir(), cardRules(config()));
  assert.match(page, /<main class="canvas headline pain-screen">/);
  assert.match(page, /\.pain-screen \.hl/);
  assert.doesNotMatch(buildPage(card({ tone: undefined }), "fb-portrait", brandFrom(null), dir()), /pain-screen/);
});

test("the profile sets the dim and the smallest scale of card screenshots", () => {
  const page = (rules) => buildPage(card({ callout: { x: 600, y: 300, w: 250, h: 60, label: "Repeat" } }), "fb-portrait", brandFrom(null), dir(), rules);
  assert.match(page(cardRules(config({ callout_dim: 0.08 }))), /9999px rgba\(0,0,0,0\.08\)/);
  assert.match(page(null), /9999px rgba\(0,0,0,0\.28\)/);
  assert.match(page(null), /class="callout-label above end"/, "a field on the right keeps its label inside");
  assert.deepEqual(cardRuleErrors(cardRules(config({ min_shot_scale: 0.85 }))), []);
  assert.throws(() => jobs(card(), config({ min_shot_scale: 3, callout_dim: "x" })), /min_shot_scale must be[\s\S]*callout_dim must be/);
});
