import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { brandFrom, buildPage, cardRules, CardError, FORMATS, photoOverlay } from "../../.rulesync/skills/image-cards/scripts/cards.mjs";
import { jobsFor, loadInputs as loadCards } from "../../.rulesync/skills/image-cards/scripts/render-cards.mjs";
import { problemCheck } from "../../.rulesync/skills/image-cards/scripts/story-cards.mjs";
import { checkManifest, specFields } from "../../.rulesync/skills/copy-guard/scripts/copy-guard.mjs";
import { mediaTexts } from "../../.rulesync/skills/social-review/scripts/review-batch.mjs";
import { flagValues, main as planMain, planSlots, previousVoiceOf, skeletonManifest } from "../../.rulesync/skills/social-content-plan/scripts/plan-slots.mjs";
import { sceneFrames } from "../../.rulesync/skills/video-shorts/scripts/frames.mjs";
import { buildProps, magnifyErrors, specErrors, specWarnings } from "../../.rulesync/skills/video-shorts/scripts/render.mjs";
import { captionChunks, magnifiedBoxes, sceneLayout, storyProps, usesStory, ZONES } from "../../.rulesync/skills/video-shorts/scripts/story-scenes.mjs";
import { KINDS, sceneTiming } from "../../.rulesync/skills/video-shorts/scripts/timing.mjs";
import { ILLUSTRATIONS, profileFacts, readProfileFacts, SCENE_KINDS, storyErrors, storyProfile, structureFit, validateManifest } from "../../shared/scripts/social-manifest.mjs";
import { contrast, formatCount, illustrationErrors, layoutIllustration, namedCompetitors, rgb, tonePalette, wrapText } from "../../shared/scripts/story-visuals.mjs";
import { NOW, png, tempDir } from "./helpers.mjs";

// A bakery school: not about documents, and its stories open with the result.
const FACTS = `# School

## Strengths to feature
| Rank | Id | Strength | Mechanism | Source | Min share per batch |
|---|---|---|---|---|---|
| 1 | live-oven | Live oven | The teacher watches your oven | docs/live.md | 2 items |
| 2 | recipe-card | Recipe card | The card scales the dough | docs/card.md | 1 item |
| 3 | archive | Archive | Classes stay recorded | docs/archive.md | - |

## Allowed claims
- Classes are live (source: docs/live.md)
- The certificate is digital (source: docs/certificate.md)
`;
const PAINS = [
  { id: "flat-loaf", statement: "My loaf never rises", strengths: ["live-oven"], priority: 1, illustrations: ["repeat"], source: "docs/interviews.md" },
  { id: "which-flour", statement: "I never know which flour to buy", strengths: ["recipe-card", "live-oven"], priority: 2, illustrations: ["choices"], source: "docs/interviews.md", audiences: ["beginners"] },
  { id: "group-chat", statement: "Everyone in the group says something else", strengths: ["live-oven"], priority: 3, source: "docs/interviews.md" },
];
const STORY = {
  structures: { "result-first": { beats: ["reveal", "pain", "solution"], weight: 2 }, "question-answer": { beats: ["hook", "solution", "cta"], formats: ["photo"] } },
  beats: { reveal: { scenes: ["screen", "hook"] } },
  illustration_label: "Illustration",
};
const profile = (extra = {}) => ({ language: "en", timezone: "UTC", platforms: { facebook: { days: ["mon", "tue", "wed", "thu", "fri"], times: ["12:00"], formats: ["photo"], per_batch: 4 }, instagram: { days: ["mon", "wed", "fri"], times: ["12:00"], formats: ["photo"] } }, story: STORY, pains: PAINS, ...extra });
const plan = (config, options = {}) => planSlots(config, options.platform ?? "facebook", { now: NOW, facts: profileFacts(FACTS), ...options });
const pains = (result) => result.slots.map((slot) => slot.pain);
const REPEAT = { type: "repeat", title: "New form", fields: [{ label: "Name", value: "Ana Lima" }, { label: "Loaf", value: "Rye" }], counter: { to: 35, text: "form {n}" } };
const SAMPLES = {
  repeat: REPEAT,
  choices: { type: "choices", options: ["White flour", "Rye flour", "Whole wheat", "Spelt flour", "Corn flour"] },
  pile: { type: "pile", items: ["Monday", "Tuesday", "Friday"] },
  thread: { type: "thread", messages: [{ from: "Ana", text: "How long in the oven?" }, { side: "right", text: "Forty minutes." }] },
  counter: { type: "counter", to: 1240, unit: "flat loaves" },
};

test("a profile without story or pains plans exactly the slots and items it did, with no new key", () => {
  const { story, pains: catalog, ...plain } = profile();
  const result = plan(plain);
  assert.deepEqual(Object.keys(result.slots[0]).sort(), Object.keys(planSlots(plain, "facebook", { now: NOW }).slots[0]).sort());
  assert.equal("story" in result, false);
  assert.ok(result.slots.every((slot) => !("pain" in slot) && !("structure" in slot) && !("strength" in slot)));
  assert.doesNotMatch(JSON.stringify(skeletonManifest(result, { now: NOW })), /"(?:pain|structure|strength)"/);
  assert.deepEqual(planSlots(plain, "facebook", { now: NOW, previous: [{ items: [{ date: "2026-11-27", pain: "flat-loaf" }] }] }), planSlots(plain, "facebook", { now: NOW }));
  assert.ok(story && catalog);
});

test("the profile's story: any structure names, own beats, defaults, and every error at once", () => {
  assert.deepEqual(storyProfile(profile(), { facts: profileFacts(FACTS) }).errors, []);
  assert.deepEqual(storyProfile({ pains: PAINS }).structures["problem-first"].beats, ["hook", "pain", "turn", "solution", "offer"]);
  assert.match(storyProfile({ pains: PAINS }).notices[0], /using the default problem-first/);
  assert.equal(storyProfile(null).declared, false);
  const bad = storyProfile({
    story: { structures: { "No Kebab": { beats: ["hook"] }, empty: { beats: [] }, odd: { beats: ["sing"], weight: 0, formats: ["poem"], x: 1 }, list: [] }, beats: { "Bad One": { scenes: ["hook"] }, mine: { scenes: ["dance"] }, none: {} }, selection: { order: "random", max_share_per_pain: 2, repeat_after_days: -1 }, illustration_label: "", other: 1 },
    pains: [{ id: "a", statement: "x", strengths: ["nope"], source: "s" }, { id: "a", statement: "", strengths: [], audiences: [], priority: "1", illustrations: ["logo"] }, "text", { id: "B" }],
  }, { facts: profileFacts(FACTS) }).errors.join("\n");
  for (const message of [/name must be kebab-case/, /empty\.beats must list at least one beat/, /unknown beat "sing"/, /weight must be a number greater than 0/, /unknown item type "poem"/, /unknown property x/, /must be \{beats, weight, formats\}/, /unknown scene kind "dance"/, /none\.scenes must list/, /order must be priority, least-recent, performance/, /max_share_per_pain must be/, /repeat_after_days must be/, /illustration_label must be/, /unknown property other/, /unknown strength "nope"/, /pains\[1\] \(a\): repeated id/, /statement is required/, /source is required/, /at least one strength/, /audiences must be/, /priority must be a number/, /illustrations must be from/, /pains\[2\]: must be/, /pains\[3\].*id must be kebab-case/]) assert.match(bad, message);
  assert.match(storyProfile({ story: [] }).errors[0], /story must be/);
  assert.match(storyProfile({ story: { structures: {}, beats: [], selection: 3 }, pains: {} }).errors.join("\n"), /at least one structure[\s\S]*selection must be[\s\S]*pains must be a list/);
  assert.match(storyProfile({ pains: PAINS }, { facts: profileFacts("# none") }).errors[0], /no Strengths to feature table/);
});

test("invalid story parameters stop the plan", () => {
  assert.throws(() => plan(profile({ pains: [{ ...PAINS[0], strengths: ["gone"] }] })), /invalid story parameters in the profile[\s\S]*unknown strength "gone"/);
  assert.throws(() => plan(profile({ pains: [{ ...PAINS[0], source: undefined }] })), /source is required/);
  assert.throws(() => plan({ ...profile(), platforms: { facebook: { ...profile().platforms.facebook, audiences: "all" } } }), /audiences/);
});

test("the plan is deterministic, keeps the share and the rest days, and records its choice in each item", () => {
  const result = plan(profile());
  assert.deepEqual(result, plan(profile()));
  assert.deepEqual(pains(result).slice(0, 3), ["flat-loaf", "which-flour", "group-chat"]);
  assert.match(result.warnings.join("\n"), /pain catalog too small for the slot of 2026-12-03/);
  assert.ok(result.slots.every((slot) => profileFacts(FACTS).strengths.some(({ id }) => id === slot.strength) && STORY.structures[slot.structure]));
  assert.deepEqual([...new Set(result.slots.map((slot) => slot.structure))].sort(), ["question-answer", "result-first"]);
  const data = skeletonManifest(result, { now: NOW });
  assert.deepEqual(data.items.map(({ pain, strength, structure }) => ({ pain, strength, structure })), result.slots.map(({ pain, strength, structure }) => ({ pain, strength, structure })));
  assert.ok(validateManifest(data, { manifestDir: ".", now: NOW }).every((error) => !error.startsWith("$")));
  assert.deepEqual(result.story.coverage, { strengths_without_pain: ["archive"], claims_without_pain: ["The certificate is digital (source: docs/certificate.md)"] });
});

test("a large catalog never repeats a pain in the batch or within the rest days of any platform", () => {
  const many = Array.from({ length: 8 }, (_, index) => ({ ...PAINS[0], id: `pain-${index}`, priority: index }));
  const previous = [{ platform: "instagram", items: [{ date: "2026-11-25", pain: "pain-0" }, { date: "2026-11-01", pain: "pain-1" }] }, { platform: "x", approval: { status: "rejected" }, items: [{ date: "2026-11-27", pain: "pain-2" }] }];
  const result = plan(profile({ pains: many }), { previous });
  assert.deepEqual(pains(result), ["pain-1", "pain-2", "pain-3", "pain-4"]);
  assert.doesNotMatch(result.warnings.join("\n"), /too small/);
  const recent = plan(profile({ pains: many, story: { ...STORY, selection: { order: "least-recent" } } }), { previous });
  assert.deepEqual(pains(recent), ["pain-2", "pain-3", "pain-4", "pain-5"]);
});

test("small catalogs, other audiences, no fitting structure, and performance all plan with a notice", () => {
  const one = plan(profile({ pains: [PAINS[0]] }));
  assert.deepEqual(pains(one), Array(4).fill("flat-loaf"));
  assert.match(one.warnings.join("\n"), /already has its share of the batch \(max_share_per_pain 0\.34: 1 of 4\)/);
  const rested = plan(profile({ pains: PAINS.slice(0, 1), platforms: { facebook: { days: ["mon"], times: ["12:00"], formats: ["photo"] } } }), { previous: [{ items: [{ date: "2026-11-27", pain: "flat-loaf" }] }] });
  assert.match(rested.warnings.join("\n"), /ran within repeat_after_days \(14\); reused flat-loaf, 3 day\(s\)/);
  const facebook = (audiences) => ({ platforms: { facebook: { ...profile().platforms.facebook, audiences } } });
  assert.ok(!pains(plan(profile(facebook(["professionals"])))).includes("which-flour"));
  assert.match(plan(profile({ pains: [PAINS[1]], ...facebook(["professionals"]) })).warnings.join("\n"), /no pain of the profile is for the audiences/);
  assert.match(plan(profile({ pains: [] })).warnings.join("\n"), /lists no pains: slots get a structure only/);
  const narrow = plan(profile({ story: { structures: { "short-only": { beats: ["hook"], formats: ["short"] } } } }));
  assert.match(narrow.warnings.join("\n"), /no story structure is for type photo/);
  assert.equal("structure" in narrow.slots[0], false);
  const learned = plan(profile({ story: { ...STORY, selection: { order: "performance" } } }));
  assert.deepEqual(pains(learned), pains(plan(profile())));
  assert.match(learned.warnings.join("\n"), /using "priority"/);
});

test("--previous takes several manifests of any platform; the voice still follows this platform", () => {
  assert.deepEqual(flagValues(["--previous", "a", "b", "--platform", "x", "--previous", "c"], "previous"), ["a", "b", "c"]);
  const root = tempDir({
    "p.md": `${FACTS}\n## Parameters\n\n\`\`\`json\n${JSON.stringify(profile())}\n\`\`\`\n`,
    "a.json": JSON.stringify({ platform: "instagram", items: [{ date: "2026-11-27", pain: "flat-loaf", type: "reel", voice: "v2" }] }),
    "b.json": JSON.stringify({ platform: "facebook", items: [{ date: "2026-11-26", pain: "which-flour", type: "reel", voice: "v1" }] }),
  });
  let printed = "";
  const code = planMain(["--profile", join(root, "p.md"), "--platform", "facebook", "--days", "1", "--now", NOW.toISOString(), "--previous", join(root, "a.json"), join(root, "b.json")], { out: { write: (text) => { printed += text; } } });
  assert.equal(code, 0);
  assert.deepEqual(pains(JSON.parse(printed)), ["group-chat"]);
  assert.equal(readProfileFacts(join(root, "p.md")).strengths.length, 3);
  const manifests = ["a.json", "b.json"].map((name) => JSON.parse(readFileSync(join(root, name), "utf8")));
  assert.equal(previousVoiceOf(manifests, "facebook"), "v1");
});

test("a structure is checked in the profile's own order, whatever it starts with", () => {
  const story = storyProfile(profile());
  const parts = (...kinds) => kinds.map((kind, index) => ({ id: `s${index}`, kind }));
  assert.deepEqual(structureFit(parts("screen", "pain", "pain", "screen"), "result-first", story), []);
  assert.match(structureFit(parts("pain", "screen"), "result-first", story)[0], /s0 \(pain\) does not follow structure result-first/);
  assert.match(structureFit(parts("screen", "pain"), "result-first", story)[0], /incomplete: missing solution/);
  assert.match(structureFit([{ id: "a", kind: "statement", beat: "reveal" }], "result-first", story)[0], /as beat reveal/);
  assert.match(structureFit([], "gone", story)[0], /unknown structure "gone"/);
});

test("validate --profile checks each item's pain, strength, structure, and spec", () => {
  const spec = { structure: "question-answer", pain: "group-chat", scenes: [{ id: "a", kind: "pain" }] };
  const root = tempDir({ "s.json": JSON.stringify(spec) });
  const item = { id: "i", type: "short", pain: "flat-loaf", strength: "archive", structure: "result-first", spec: "s.json" };
  const errors = storyErrors({ items: [item, { id: "j", type: "short", pain: "gone", structure: "question-answer" }, { id: "k", type: "short", structure: "question-answer" }] }, profile(), { manifestDir: root }).join("\n");
  for (const message of [/i: strength archive does not answer pain flat-loaf/, /i: the spec cites structure question-answer, the item result-first/, /i: the spec cites pain group-chat/, /i: scene a \(pain\) does not follow/, /j: unknown pain "gone"/, /k: structure question-answer is for photo, not short/]) assert.match(errors, message);
  assert.match(storyErrors({ items: [item] }, {})[0], /declares no story or pains/);
  assert.match(storyErrors({ items: [] }, { story: { structures: {} } })[0], /^profile story\.structures/);
});

test("tones derive readable colors from any brand", () => {
  const brands = [{ background: "#f5f7fa", ink: "#14213d", primary: "#2d5bab", on_primary: "#ffffff", accent: "#2a7d45", muted: "#4a5d78" }, { background: "#ffffff", ink: "#777777", primary: "#ffe600", on_primary: "#ffffff", accent: "#ffd000", muted: "#cccccc", alert: "#550000" }, { background: "#101010", ink: "#fafafa", primary: "#00c", on_primary: "#fff", accent: "#0f0", muted: "#888" }];
  for (const colors of brands) for (const tone of ["problem", "solution"]) {
    const c = tonePalette(colors, tone);
    const over = (a, b) => contrast(rgb(c[a]), rgb(c[b]));
    for (const background of ["background", "glow"]) assert.ok(over("text", background) >= 7 && over("highlight", background) >= 4.4, `${tone} ${JSON.stringify(c)}`);
    for (const [a, b] of [["muted", "background"], ["on_button", "button"], ["on_header", "header"], ["on_caption", "caption"], ["surface_ink", "surface"], ["surface_muted", "surface"]]) assert.ok(over(a, b) >= 4.5, `${tone} ${a} on ${b}: ${over(a, b)}`);
  }
  assert.ok(contrast(rgb(tonePalette(brands[0], "problem").background), rgb("#ffffff")) > contrast(rgb(tonePalette(brands[0], "solution").background), rgb("#ffffff")));
  assert.throws(() => tonePalette(brands[0], "sad"), /tone must be problem or solution/);
  assert.throws(() => rgb("red"), /not a #rrggbb color/);
  assert.throws(() => photoOverlay({ ink: "red", on_primary: "#fff" }), (error) => error instanceof CardError && /not a #rrggbb color: red/.test(error.message));
});

test("illustrations: shapes are validated, take no image or logo, and stay inside their region", () => {
  assert.deepEqual(Object.keys(SAMPLES), ILLUSTRATIONS);
  for (const [type, sample] of Object.entries(SAMPLES)) {
    assert.deepEqual(illustrationErrors("s", sample), []);
    assert.match(illustrationErrors("s", { ...sample, image: "logo.png" })[0], /unknown property image/);
    const art = layoutIllustration(sample, { width: 920, height: 620, min: 28 });
    assert.equal(art.type, type);
    for (const box of [...(art.cards ?? []), ...(art.bubbles ?? []), ...(art.bars ?? []), ...(art.sheets ?? [])]) assert.ok(box.x >= -1 && box.y >= -1 && box.x + box.w <= 921 && box.y + box.h <= 621, `${type} ${JSON.stringify(box)}`);
    if (art.form) assert.ok(art.form.w <= 920 && art.form.h <= 620);
    for (const size of [art.fontSize, art.form?.label, art.fromSize].filter(Boolean)) assert.ok(size >= 28);
  }
  const errors = (illustration) => illustrationErrors("s", illustration).join("\n");
  assert.match(errors({ type: "logo" }), /illustration\.type must be/);
  assert.match(errors({ type: "repeat", title: "", fields: [{ label: "a" }], counter: { to: 1, text: "x" } }), /title is required[\s\S]*fields\[0\] must be \{label, value\}[\s\S]*to above from[\s\S]*must contain \{n\}/);
  assert.match(errors({ ...REPEAT, counter: 3 }), /counter must be/);
  assert.match(errors({ type: "choices", options: ["a"], mark: "???" }), /3 to 8 options[\s\S]*one or two characters/);
  assert.match(errors({ type: "pile", items: ["a", ""] }), /items\[1\] must be a non-empty text/);
  assert.match(errors({ type: "thread", messages: [{ text: "a", side: "up" }, { text: "b" }] }), /messages\[0\]/);
  assert.match(errors({ type: "counter", to: 5, unit: "" }), /unit must be/);
  assert.equal(layoutIllustration({ type: "choices", options: ["x".repeat(80), "b", "c"] }, { width: 920, height: 620, min: 28 }), null);
  assert.equal(formatCount("{n} loaves", 1240, "en"), "1,240 loaves");
  assert.equal(wrapText("a\u00a0b", 10, 12), null);
});

const scenes = () => [
  { id: "open", kind: "hook", title: "Bread that rises", highlight: "rises", tone: "solution", voice: "Bread that rises." },
  { id: "pain", kind: "pain", lines: ["The same recipe.", "The same flat loaf."], highlight: "flat loaf.", illustration: REPEAT, voice: "The same recipe, the same flat loaf." },
  { id: "turn", kind: "turn", title: "What if someone watched your oven?" },
  { id: "offer", kind: "offer", price: "$ 9", period: "a month", conditions: ["Cancel any time."], button: "Join a class", url: "example.com" },
];
const videoErrors = (list, config = profile(), extra = {}) => specErrors({ id: "v", scenes: list, ...extra }, tempDir({ "shot.png": png(1000, 720) }), config);

test("story scenes render in any order, portrait and landscape, only for profiles that opt in", () => {
  assert.deepEqual(KINDS.toSorted(), SCENE_KINDS.toSorted());
  assert.deepEqual(videoErrors(scenes()), []);
  assert.deepEqual(videoErrors(scenes().reverse(), profile(), { format: "landscape" }), []);
  assert.deepEqual(videoErrors([{ ...scenes()[1], label: "Illustration" }], null), []);
  assert.match(videoErrors(scenes(), { language: "en" }).join("\n"), /scene open: story scenes .* need story or pains/);
  assert.match(videoErrors(scenes(), profile(), { structure: "result-first" }).join("\n"), /scene turn \(turn\) does not follow structure result-first/);
  assert.match(videoErrors(scenes(), profile(), { pain: "which-flour" }).join("\n"), /pain which-flour is illustrated with choices in the profile, not repeat/);
  assert.match(videoErrors(scenes(), profile({ story: { structures: {} } })).join("\n"), /profile story\.structures/);
  assert.deepEqual(specWarnings({ scenes: scenes() }), []);
  assert.equal(specWarnings({ scenes: [{ id: "h", kind: "hook", title: "Plain" }] }).length, 1);
});

test("story scenes refuse what would mislead or not fit", () => {
  const [hook, pain, turn, offer] = scenes();
  const message = (scene, config) => videoErrors([scene], config).join("\n");
  const unlabeled = profile({ story: { structures: STORY.structures, beats: STORY.beats } });
  assert.match(message(pain, unlabeled), /needs a visible label/);
  assert.equal(message({ ...pain, label: "Sample" }, unlabeled), "");
  assert.match(message({ ...pain, image: "shot.png" }), /image/);
  assert.match(message({ ...pain, generated_ui: true }), /AI-generated product UI is not allowed/);
  assert.match(message({ ...pain, illustration: undefined }), /need an illustration/);
  assert.match(message({ ...pain, title: "x" }), /title or lines, not both/);
  assert.match(message({ ...pain, lines: ["one"] }), /2 to 4 short texts/);
  assert.match(message({ ...pain, lines: undefined, title: "Bakewell again" }, profile({ competitor_watch: { competitors: [{ name: "Bakewell" }] } })), /names the competitor Bakewell/);
  assert.match(message({ ...turn, title: undefined }), /turn needs a title/);
  assert.match(message({ ...turn, title: "Incomprehensibilities ".repeat(20) }), /does not fit its area/);
  assert.match(message({ ...turn, tone: "sad" }), /tone must be problem or solution/);
  assert.match(message({ ...turn, illustration: REPEAT, lines: ["a", "b"], price: "1" }), /illustration is for pain scenes[\s\S]*lines is for pain[\s\S]*price is for offer/);
  assert.match(message({ ...turn, voice: "Extraordinarily incomprehensible counterrevolutionaries misunderstanding internationalization responsibilities straightforwardly" }), /caption .* does not fit its band/);
  assert.match(message({ ...offer, price: undefined, period: undefined, conditions: [] }), /price or a period[\s\S]*needs conditions/);
  assert.match(message({ ...offer, price: 3, button: undefined, url: undefined }), /price must be a non-empty string/);
  assert.match(message({ ...offer, button: undefined }), /offer needs a button/);
  assert.match(message({ ...offer, price: "$ 1,000,000,000,000 and more than that" }), /the offer does not fit/);
  assert.match(message({ ...hook, kinetic: "yes" }), /kinetic must be true or false/);
  assert.match(message({ id: "s", kind: "screen", image: "shot.png", kinetic: true, tone: "problem" }), /kinetic is for a hook/);
  assert.match(message({ id: "s", kind: "statement", title: "x", conditions: "y" }), /conditions is for story scenes/);
  assert.match(message({ ...pain, label: "x".repeat(90) }), /label .* does not fit one line/);
  assert.match(message({ ...pain, illustration: { ...REPEAT, title: "x".repeat(90) } }), /illustration's text does not fit/);
  assert.match(message({ id: "s", kind: "screen", image: "shot.png", tone: "solution", headline: "Incomprehensibilities ".repeat(9) }), /does not fit above the screen/);
  assert.match(message(turn, profile({ brand: { colors: { ink: "navy" } } })), /brand\.colors: not a #rrggbb/);
  assert.equal(usesStory({ kind: "hook", title: "x" }), false);
});

test("zones never overlap and portrait text stays inside the safe area", () => {
  const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
  for (const [name, zones] of Object.entries(ZONES)) {
    const { headline, focus, stage, label, caption } = zones.illustrated;
    const parts = [headline, focus, label, caption];
    parts.forEach((a, index) => parts.slice(index + 1).forEach((b) => assert.ok(apart(a, b), `${name} ${JSON.stringify([a, b])}`)));
    assert.ok(apart(headline, stage) && apart(zones.text.headline, zones.text.caption));
    const bounds = name === "portrait" ? [250, 1520, 1080] : [0, 1080, 1920];
    for (const zone of [...parts, zones.text.headline, zones.text.caption]) assert.ok(zone.y >= bounds[0] && zone.y + zone.h <= bounds[1] && zone.x >= 0 && zone.x + zone.w <= bounds[2]);
  }
  for (const format of ["portrait", "landscape"]) for (const illustration of Object.values(SAMPLES)) {
    const { layout, errors } = sceneLayout({ id: "p", kind: "pain", title: "My loaf never rises", illustration }, { format, label: "Illustration" });
    assert.deepEqual(errors, []);
    assert.ok(layout.headline.fontSize >= 60 && layout.caption.fontSize >= 28 && layout.label.fontSize >= 28);
  }
  assert.deepEqual(captionChunks("One two three, four."), ["One two three,", "four."]);
});

test("the studio gets checked layouts and palettes; plain scenes get the props they had", () => {
  const work = tempDir({});
  const root = tempDir({ "shot.png": png(1000, 720) });
  const plain = { id: "v", scenes: [{ id: "h", kind: "hook", title: "x", image: "shot.png" }, { id: "s", kind: "screen", headline: "y", image: "shot.png" }, { id: "c", kind: "cta", title: "z", button: "Go", url: "example.com" }] };
  const { story, pains: catalog, ...without } = profile();
  const props = (config, spec) => buildProps(spec, { config, root, jobDir: join(work, "job"), jobPublic: "job", voice: { lines: {} }, music: null });
  assert.deepEqual(props(profile(), plain), props(without, plain));
  assert.doesNotMatch(JSON.stringify(props(without, plain)), /"(?:tone|palette|layout|kinetic|lines|magnify)"/);
  assert.ok(story && catalog);
  const built = props(profile(), { id: "v", scenes: [...scenes(), { id: "m", kind: "screen", tone: "solution", headline: "The teacher sees it", highlight: "sees it", image: "shot.png", magnify: [{ x: 100, y: 100, w: 300, h: 60 }] }] }).scenes;
  assert.deepEqual(built.map((scene) => scene.tone), ["solution", "problem", "solution", "solution", "solution"]);
  assert.equal(built[1].label, "Illustration");
  assert.equal(built[1].lines.length, 2);
  assert.equal(built[2].fromPalette.tone, "problem");
  assert.ok(built[3].layout.offer.price > built[3].layout.offer.conditions);
  assert.equal(built[4].headline, "The teacher sees\u00a0it");
  assert.ok(built[4].magnify[0].to.w > 300);
  assert.deepEqual(storyProps({ kind: "screen", image: "shot.png" }, { story: storyProfile(null), colors: {} }), {});
});

test("magnified fields stay inside the window and apart, on a still camera", () => {
  const image = () => ({ width: 1000, height: 720 });
  const field = { x: 100, y: 100, w: 300, h: 60 };
  const check = (scene) => magnifyErrors("s", { kind: "screen", image: "shot.png", ...scene }, image()).join("\n");
  assert.equal(check({ magnify: [field] }), "");
  assert.equal(check({}), "");
  assert.match(check({ image: undefined, magnify: [field] }), /needs an image/);
  assert.match(check({ pan_to: field, magnify: [field] }), /still camera/);
  assert.match(check({ magnify: [{ x: 1 }] }), /1 to 4 boxes/);
  assert.match(check({ magnify: [{ ...field, x: 900 }] }), /not inside the view/);
  assert.match(check({ magnify: [field, { ...field, y: 162 }] }), /covering each other/);
  const [a, b] = magnifiedBoxes([field, { ...field, y: 260 }], { x: 0, y: 0, w: 1000, h: 720 }, { width: 1000, height: 720 });
  assert.ok(a.to.x >= 16 && a.to.y + a.to.h <= b.to.y);
});

test("timing and frames of story scenes", () => {
  assert.equal(sceneTiming({ id: "p", kind: "pain", lines: ["a", "b", "c", "d"] }).durationInFrames, 180);
  assert.equal(sceneTiming({ id: "o", kind: "offer" }).durationInFrames, 168);
  const frames = sceneFrames({ scenes: [{ id: "t", kind: "turn", durationInFrames: 60 }, { id: "c", kind: "cta", durationInFrames: 60 }] }, 30);
  assert.deepEqual(frames, [{ id: "t", kind: "turn", story: true, first: 0.067, middle: 1, last: 1.933 }]);
});

const card = (extra = {}) => ({ id: "c", template: "problem", formats: ["ig-portrait"], headline: "Flat loaf again?", highlight: "again?", illustration: REPEAT, offer: "$ 9 a month", cta_button: "Join a class", ...extra });
const cardConfig = (extra = {}) => profile({ cards: { problem: true }, ...extra });
const cardJobs = (cards, config = cardConfig(), spec = {}) => jobsFor({ cards, ...spec }, { rules: cardRules(config), config });

test("the problem card needs the profile's opt-in and a label, and shows no screen", () => {
  assert.equal(cardJobs([card()])[0].card.label, "Illustration");
  assert.throws(() => cardJobs([card()], profile()), /needs cards\.problem true/);
  assert.throws(() => cardJobs([card()], { cards: { problem: true } }), /needs a visible label/);
  assert.throws(() => cardJobs([card({ image: "shot.png" })]), /takes no image/);
  assert.throws(() => cardJobs([card({ offer: "" })]), /offer must be a non-empty string/);
  assert.throws(() => cardJobs([card({ template: "headline", image: "x.png" })]), /illustration, offer are for the problem template/);
  assert.throws(() => cardJobs([card({ illustration: { ...REPEAT, title: "x".repeat(90) } })]), /does not fit ig-portrait/);
  assert.throws(() => cardJobs([card()], cardConfig(), { pain: "which-flour" }), /is illustrated with choices/);
  assert.throws(() => cardJobs([card()], cardConfig(), { pain: "gone" }), /unknown pain "gone"/);
  assert.throws(() => cardJobs([card({ beat: "pain" })], cardConfig(), { structure: "result-first" }), /card c as beat pain does not follow/);
  assert.throws(() => cardJobs([card()], cardConfig({ story: { structures: {} } })), /profile story\.structures/);
  assert.throws(() => cardJobs([card({ headline: "Bakewell again?" })], cardConfig({ competitor_watch: { competitors: ["Bakewell"] } })), /names the competitor Bakewell/);
  assert.deepEqual(namedCompetitors(["a bakewells tart"], { competitor_watch: { competitors: ["Bakewell"] } }), []);
});

test("problem cards draw every illustration in every format; other templates keep their page", () => {
  const brand = brandFrom({});
  for (const format of Object.keys(FORMATS)) for (const [type, illustration] of Object.entries(SAMPLES)) {
    const [job] = cardJobs([card({ illustration, formats: [format], lang: "en" })]);
    const html = buildPage(job.card, format, brand);
    assert.match(html, /<svg class="art"/, `${type} ${format}`);
    assert.match(html, /class="art-label">Illustration</);
    assert.match(html, /class="offer">\$ 9 a month</);
    assert.doesNotMatch(html, /NaN|undefined/);
  }
  const plain = buildPage({ id: "a", headline: "h", formats: ["story"] }, "story", brand);
  assert.doesNotMatch(plain, /problem|art-box|class="offer"/);
  const root = tempDir({ "c.json": JSON.stringify({ cards: [card()] }), "p.md": `## Parameters\n\n\`\`\`json\n${JSON.stringify(cardConfig())}\n\`\`\`\n` });
  assert.equal(loadCards(["--spec", "c.json", "--profile", "p.md", "--root", root]).jobs[0].card.lang, "en");
});

test("problemCheck reports overlaps, small or wide text, and parts outside the safe area", () => {
  const box = (left, top, right, bottom) => ({ left, top, right, bottom });
  const el = (name, rect, extra = {}) => ({ tagName: "P", scrollWidth: 10, clientWidth: 10, getAttribute: () => name, getBoundingClientRect: () => rect, ...extra });
  const text = (size, length) => ({ textContent: "Rye", dataset: { w: "100" }, getAttribute: () => String(size), getScreenCTM: () => ({ a: 1 }), getComputedTextLength: () => length });
  const run = (parts, texts) => {
    const art = parts.length ? { querySelectorAll: () => texts } : null;
    globalThis.document = { querySelector: (query) => (query === ".safe" ? el("safe", box(0, 0, 100, 100)) : art), querySelectorAll: () => parts };
    try {
      return problemCheck();
    } finally {
      delete globalThis.document;
    }
  };
  assert.deepEqual(run([], []), []);
  assert.deepEqual(run([el("art", box(0, 0, 100, 50)), el("offer", box(0, 60, 50, 80))], [text(30, 90)]), []);
  const warnings = run([el("art", box(0, 0, 100, 50)), el("offer", box(0, 40, 50, 120)), el("art-label", box(0, 52, 5, 55), { scrollWidth: 30 })], [text(12, 140)]).join("\n");
  for (const message of [/offer leaves the safe area/, /art overlaps offer/, /art-label overflows/, /drawn at 12px/, /"Rye" is wider/]) assert.match(warnings, message);
});

test("the copy guard and the review issue read story texts; illustration data needs no source", () => {
  const spec = { scenes: scenes() };
  const fields = Object.fromEntries(specFields(spec));
  assert.equal(fields["spec:scenes[1].lines[1]"], "The same flat loaf.");
  assert.equal(fields["spec:scenes[1].illustration.fields[0].value"], "Ana Lima");
  assert.equal(fields["spec:scenes[3].conditions[0]"], "Cancel any time.");
  assert.equal(Object.fromEntries(specFields({ cards: [card()] }))["spec:cards[0].offer"], "$ 9 a month");
  const lines = Object.fromEntries(mediaTexts(spec)[1].lines);
  assert.equal(lines.title, "The same recipe. · The same flat loaf.");
  assert.match(lines.illustration, /New form · Name · Ana Lima/);
  assert.equal(Object.fromEntries(mediaTexts(spec)[3].lines).offer, "$ 9 · a month · Cancel any time. · Join a class");
  const root = tempDir({ "s.json": JSON.stringify({ cards: [card({ illustration: { type: "counter", to: 1240, unit: "340 loaves" }, lead: "340 loaves" })] }) });
  const found = checkManifest({ platform: "facebook", language: "en", items: [{ id: "i", text: "Bread.", hashtags: [], spec: "s.json" }] }, { manifestDir: root, allowedClaims: [] }).filter((finding) => finding.rule === "unsourced-number");
  assert.deepEqual(found.filter((finding) => /illustration/.test(finding.where)), []);
  assert.ok(found.some((finding) => /lead/.test(finding.where)));
});
