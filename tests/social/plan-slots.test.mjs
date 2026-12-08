import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { main, nextMonday, planSlots, screenChoices, skeletonManifest, withVoices } from "../../.rulesync/skills/social-content-plan/scripts/plan-slots.mjs";
import { validateManifest } from "../../shared/scripts/social-manifest.mjs";
import { NOW, sink, tempDir } from "./helpers.mjs";

const config = {
  timezone: "America/Sao_Paulo",
  language: "pt-BR",
  blackout_dates: [{ date: "2026-12-02", reason: "feriado municipal" }, "2026-12-25"],
  calendar_hooks: [{ date: "2026-12-01", hook: "competência de novembro", source: "https://gov.example" }, { date: "2027-01-05", hook: "fora", source: "x" }],
  platforms: {
    facebook: { days: ["mon", "tue", "wed", "thu", "fri"], times: ["12:30"], formats: ["photo", "post"], per_batch: 3 },
    instagram: { days: ["mon", "wed", "fri"], times: ["12:00"], formats: ["photo"] },
    youtube: { days: ["thu"], times: ["18:00"], formats: ["short"], enabled: true },
    linkedin: { enabled: false },
  },
};

test("the batch starts the Monday after now, in the profile time zone", () => {
  assert.equal(nextMonday(NOW, "America/Sao_Paulo"), "2026-11-30");
  assert.equal(nextMonday(new Date("2026-11-30T02:00:00Z"), "America/Sao_Paulo"), "2026-11-30");
});

test("slots follow days and times, skip blackouts, and respect per_batch", () => {
  const plan = planSlots(config, "facebook", { now: NOW });
  assert.deepEqual(plan.slots.map((slot) => slot.publish_at), ["2026-11-30T12:30:00-03:00", "2026-12-01T12:30:00-03:00", "2026-12-03T12:30:00-03:00"]);
  assert.deepEqual(plan.skipped, [{ date: "2026-12-02", reason: "feriado municipal" }]);
  assert.deepEqual(plan.hooks.map((hook) => hook.date), ["2026-12-01"]);
  assert.equal(plan.defaults.scheduled, true);
});

test("Instagram slots have no publish_at and are never scheduled", () => {
  const plan = planSlots(config, "instagram", { now: NOW });
  assert.deepEqual(plan.slots.map((slot) => [slot.date, slot.publish_at]), [["2026-11-30", null], ["2026-12-04", null]]);
  assert.equal(plan.defaults.scheduled, false);
});

test("disabled or missing platforms fail clearly", () => {
  assert.throws(() => planSlots(config, "linkedin"), /disabled/);
  assert.throws(() => planSlots({}, "facebook"), /no platforms.facebook/);
});

test("the skeleton manifest matches the schema and needs content before it validates", () => {
  const data = skeletonManifest(planSlots(config, "youtube", { now: NOW }), { now: NOW });
  assert.equal(data.batch_id, "2026-12-03-youtube");
  const errors = validateManifest(data, { manifestDir: ".", now: NOW });
  assert.ok(errors.every((error) => !error.startsWith("$")), errors.join("\n"));
  assert.ok(errors.some((error) => error.includes("title is required")));
});

test("CLI --init writes the batch directory once", () => {
  const dir = tempDir({ "p.md": `## Parameters\n\n\`\`\`json\n${JSON.stringify(config)}\n\`\`\`\n` });
  const batch = join(dir, "batch");
  assert.equal(main(["--profile", join(dir, "p.md"), "--platform", "facebook", "--now", NOW.toISOString(), "--init", batch], { out: sink() }), 0);
  assert.equal(JSON.parse(readFileSync(join(batch, "manifest.json"), "utf8")).items.length, 3);
  assert.equal(main(["--profile", join(dir, "p.md"), "--platform", "facebook", "--now", NOW.toISOString(), "--init", batch], { out: sink() }), 1);
});

test("LinkedIn slots, like Instagram, have no publish_at and are never scheduled", () => {
  const plan = planSlots({ ...config, platforms: { linkedin: { days: ["tue"], times: ["09:00"], formats: ["photo"], scheduled: true } } }, "linkedin", { now: NOW });
  assert.deepEqual(plan.slots.map((slot) => [slot.date, slot.publish_at]), [["2026-12-01", null]]);
  assert.equal(plan.defaults.scheduled, false);
});

test("video items get alternating voices in publish order, starting after the previous batch's last voice", () => {
  const tts = { engine: "azure", voices: ["pt-BR-Macerio:DragonHDLatestNeural", "pt-BR-FranciscaNeural"], rotation: "alternate" };
  const video = { ...config, video: { tts }, platforms: { facebook: { days: ["mon", "tue", "wed", "thu", "fri"], times: ["12:30"], formats: ["reel", "photo"], per_batch: 3 } } };
  const first = skeletonManifest(planSlots(video, "facebook", { now: NOW }), { now: NOW });
  assert.deepEqual(first.items.map((entry) => [entry.type, entry.voice]), [["reel", tts.voices[0]], ["photo", undefined], ["reel", tts.voices[1]]]);
  const next = skeletonManifest(planSlots(video, "facebook", { now: NOW, previousVoice: tts.voices[1] }), { now: NOW });
  assert.deepEqual(next.items.filter((entry) => entry.voice).map((entry) => entry.voice), [tts.voices[0], tts.voices[1]]);
  assert.ok(validateManifest(next, { manifestDir: ".", now: NOW }).every((error) => !error.startsWith("$")));
  const items = [{ id: "a", type: "short" }, { id: "b", type: "short" }];
  assert.deepEqual(withVoices(items, { voices: ["x", "y"], rotation: null }), items);
  assert.deepEqual(withVoices(items, { voices: ["x"], previous_voice: "x" }).map((entry) => entry.voice), ["x", "x"]);
  assert.deepEqual(withVoices(items, { voices: null }), items);
});

test("CLI --previous reads the voice the previous batch ended with", () => {
  const tts = { engine: "azure", voices: ["pt-BR-A-Neural", "pt-BR-B-Neural"], rotation: "alternate" };
  const profile = { ...config, video: { tts } };
  const previous = { items: [{ id: "x", date: "2026-11-26", publish_at: "2026-11-26T18:00:00-03:00", voice: "pt-BR-A-Neural" }] };
  const dir = tempDir({ "p.md": `## Parameters\n\n\`\`\`json\n${JSON.stringify(profile)}\n\`\`\`\n`, "prev.json": JSON.stringify(previous) });
  const batch = join(dir, "batch");
  assert.equal(main(["--profile", join(dir, "p.md"), "--platform", "youtube", "--now", NOW.toISOString(), "--init", batch, "--previous", join(dir, "prev.json")], { out: sink() }), 0);
  assert.deepEqual(JSON.parse(readFileSync(join(batch, "manifest.json"), "utf8")).items.map((entry) => entry.voice), ["pt-BR-B-Neural"]);
});

test("the plan lists the profile's hero and step screens for the briefs to pick from", () => {
  const config = { screens: [{ id: "form", path: "./docs/form.png", role: "hero", kind: "form", shows: "filled form", strengths: ["recorrencia"] }, { id: "dialog", path: "docs/dialog.png", role: "step", kind: "dialog", shows: "confirmation" }, { id: "bad", path: "x.png", role: "hero", kind: "toast", shows: "toast" }] };
  const warnings = [];
  assert.deepEqual(screenChoices(config, warnings).screens, {
    declared: true,
    hero: [{ id: "form", path: "docs/form.png", kind: "form", shows: "filled form", strengths: ["recorrencia"] }, { id: "bad", path: "x.png", kind: "toast", shows: "toast", strengths: [] }],
    step: [{ id: "dialog", path: "docs/dialog.png", kind: "dialog", shows: "confirmation", strengths: [] }],
  });
  assert.deepEqual(warnings, ["profile screens[2] (bad): a toast cannot be a hero screen; it shows no mechanism alone (use role step)"]);
  const none = [];
  assert.deepEqual(screenChoices({}, none), { screens: { declared: false, hero: [], step: [] } });
  assert.match(none[0], /profile lists no screens with roles: pick each main image by hand/);
  const named = [];
  screenChoices({ screens: [{ id: "x", path: "docs/confirmar-emissao.png", role: "hero", kind: "form", shows: "form" }] }, named);
  assert.deepEqual(named, ["profile screens[0] (x): hero screen docs/confirmar-emissao.png is named like a transient capture (dialog, toast, menu, button); check that it shows the mechanism's data"]);
});
