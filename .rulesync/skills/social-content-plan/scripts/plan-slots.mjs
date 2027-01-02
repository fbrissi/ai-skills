#!/usr/bin/env node
// Turns a platform's Parameters (days, times, time zone, frequency, blackout dates, calendar hooks) into the dated
// publication slots of the next batch, and optionally writes a skeleton manifest for the agent to fill.
// Usage: plan-slots.mjs --profile <profile.md> --platform <facebook|instagram|youtube|linkedin|x|threads>
//        [--start YYYY-MM-DD] [--days N] [--now ISO] [--init <batch-dir>] [--previous <manifest.json> ...]
//        [--themes-from <manifest.json of another platform's batch>] [--learnings <learnings.json>]
// YouTube long-form: platforms.youtube.long_form {days, times, per_batch} adds "video" slots at their own cadence
// besides the Shorts slots. X: platforms.x.link_in_reply sets options.link_in_reply on every item.
// Default start: the Monday after --now in the profile's time zone; default window: 7 days.
// With video.tts voices, video items of the skeleton get a narration voice in publish order; when rotation is
// "alternate" the first one differs from the voice of the previous batch's last narrated item (--previous).
// --previous takes one or more manifests (a list, or repeated). With several, the voice continues from the latest one
// of this platform, and all of them, of any platform, are the history of the pains and structures already used.
// With story or pains in the Parameters, each slot also gets a pain, the strength that answers it, and a structure.
// --learnings (from social-memory.mjs learnings) ranks them by result when story.selection.order is "performance"; a
// missing or unreadable file is a warning, and the plan goes on without it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assignVoices, isMain, lastVoice, loadManifest, localIso, PLATFORM_TYPES, profileScreens, publishingMode, readProfileConfig, readProfileFacts, storyProfile, ttsConfig, UNSCHEDULED_PLATFORMS, zoneOffset } from "./social-manifest.mjs";
import { activeLearnings, cleanLearnings, isoWeek, learningsErrors, memoryConfig } from "./social-memory.mjs";
import { planStory } from "./story-plan.mjs";

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Item types rendered by video-shorts with narration. */
export const VIDEO_TYPES = ["reel", "short", "video"];

export class PlanError extends Error {}

function addDays(date, days) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

function localDate(now, timeZone) {
  const offset = zoneOffset(timeZone, now);
  const sign = offset.startsWith("-") ? -1 : 1;
  const [h, m] = offset.slice(1).split(":").map(Number);
  return new Date(now.getTime() + sign * (h * 60 + m) * 60000).toISOString().slice(0, 10);
}

export function nextMonday(now, timeZone) {
  const today = localDate(now, timeZone);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  return addDays(today, ((8 - weekday) % 7) || 7);
}

export function platformSettings(config, platform) {
  if (!PLATFORM_TYPES[platform]) throw new PlanError(`unknown platform ${platform} (${Object.keys(PLATFORM_TYPES).join(", ")})`);
  const settings = config.platforms?.[platform];
  if (!settings) throw new PlanError(`the profile has no platforms.${platform} parameters`);
  if (settings.enabled === false) throw new PlanError(`platforms.${platform} is disabled in the profile`);
  const formats = settings.formats ?? (platform === "youtube" ? ["short"] : platform === "x" || platform === "threads" ? ["post"] : ["photo"]);
  const unsupported = formats.filter((format) => !PLATFORM_TYPES[platform].includes(format));
  if (unsupported.length) throw new PlanError(`platforms.${platform}.formats has ${unsupported.join(", ")}, not supported on ${platform} (${PLATFORM_TYPES[platform].join(", ")})`);
  const longForm = platform === "youtube" ? settings.long_form ?? null : null;
  if (longForm) {
    if (!Array.isArray(longForm.days) || !longForm.days.length || !Array.isArray(longForm.times) || !longForm.times.length) throw new PlanError("platforms.youtube.long_form needs days and times");
    if (longForm.min_seconds && longForm.max_seconds && longForm.min_seconds > longForm.max_seconds) throw new PlanError("platforms.youtube.long_form.min_seconds is above max_seconds");
  }
  return {
    timezone: settings.timezone ?? config.timezone ?? "UTC",
    language: settings.language ?? config.language ?? "pt-BR",
    days: (settings.days ?? ["mon", "wed", "fri"]).map((day) => day.toLowerCase().slice(0, 3)),
    times: settings.times ?? ["12:00"],
    perBatch: settings.per_batch ?? null,
    scheduled: UNSCHEDULED_PLATFORMS.includes(platform) ? false : settings.scheduled ?? true,
    visibility: settings.visibility ?? "public",
    formats: longForm ? formats.filter((format) => format !== "video") : formats,
    longForm: longForm ? { days: longForm.days.map((day) => day.toLowerCase().slice(0, 3)), times: longForm.times, perBatch: longForm.per_batch ?? null, minSeconds: longForm.min_seconds ?? null, maxSeconds: longForm.max_seconds ?? null } : null,
    linkInReply: platform === "x" && settings.link_in_reply === true,
    publishing: publishingMode(config, platform),
    images: settings.images ?? platform !== "youtube",
    video: settings.video ?? platform === "youtube",
    audiences: settings.audiences ?? null,
    blackout: new Set([...(config.blackout_dates ?? []), ...(settings.blackout_dates ?? [])].map((entry) => (typeof entry === "string" ? entry : entry.date))),
    blackoutReasons: Object.fromEntries([...(config.blackout_dates ?? []), ...(settings.blackout_dates ?? [])].filter((entry) => typeof entry === "object").map((entry) => [entry.date, entry.reason ?? "blackout"])),
    hooks: config.calendar_hooks ?? [],
  };
}

function windowSlots(platform, settings, { first, days, now, weekdays, times, type, skipped }) {
  if (times.some((time) => !/^\d{2}:\d{2}$/.test(time ?? ""))) throw new PlanError("times must be HH:MM");
  const slots = [];
  for (let index = 0; index < days; index += 1) {
    const date = addDays(first, index);
    const weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
    if (!weekdays.includes(weekday)) continue;
    if (settings.blackout.has(date)) {
      if (!skipped.some((entry) => entry.date === date)) skipped.push({ date, reason: settings.blackoutReasons[date] ?? "blackout or holiday listed in the profile" });
      continue;
    }
    for (const time of times) {
      const publishAt = localIso(date, time, settings.timezone);
      if (Date.parse(publishAt) - now.getTime() < 10 * 60 * 1000) {
        skipped.push({ date, reason: `${time} is less than 10 minutes from now` });
        continue;
      }
      slots.push({ date, weekday, time, publish_at: UNSCHEDULED_PLATFORMS.includes(platform) ? null : publishAt, ...(type ? { type } : {}) });
    }
  }
  return slots;
}

/** Item type of each slot, in order: its own, or the next of the platform's formats in rotation. */
export function slotTypes(slots, formats) {
  let rotation = 0;
  return slots.map((slot) => slot.type ?? formats[rotation++ % formats.length]);
}

const overlaps = (manifest, first, end) => (manifest.items ?? []).some((item) => item.date >= first && item.date <= end);

/**
 * The history a plan reads with story.selection.spread_platforms. Platforms generated at the same time cannot read each
 * other's batch, so each one works out the plan of the enabled platforms listed before it in the profile, in that order,
 * from the same inputs: every job reaches the same answer. A batch that exists for the window replaces its platform's
 * computed plan, and an earlier batch of this same platform and window is the one being replaced, so it does not count.
 */
export function spreadHistory(config, platform, { first, end, previous, options }) {
  const others = previous.filter((manifest) => manifest.platform !== platform || !overlaps(manifest, first, end));
  const order = Object.keys(config.platforms ?? {}).filter((name) => PLATFORM_TYPES[name] && config.platforms[name]?.enabled !== false);
  const history = [...others];
  for (const name of order.slice(0, Math.max(0, order.indexOf(platform)))) {
    if (others.some((manifest) => manifest.platform === name && manifest.approval?.status !== "rejected" && overlaps(manifest, first, end))) continue;
    const plan = planSlots(config, name, { ...options, previous: history, spread: false });
    history.push({ platform: name, items: plan.slots });
  }
  return history;
}

/** Pain, strength, and structure of each slot when the profile has story or pains, or null. Profile errors stop the plan. */
function storyFor(config, settings, slots, { facts, previous, warnings, learnings }) {
  const story = storyProfile(config, { facts });
  if (story.errors.length) throw new PlanError(`invalid story parameters in the profile:\n- ${story.errors.join("\n- ")}`);
  if (learnings && !story.declared) warnings.push("learnings ignored: the profile has no story or pains");
  else if (learnings && story.selection.order !== "performance") warnings.push(`learnings ignored: story.selection.order is ${JSON.stringify(story.selection.order)}, not "performance"`);
  if (!story.declared) return null;
  if (settings.audiences !== null && (!Array.isArray(settings.audiences) || !settings.audiences.length || settings.audiences.some((name) => typeof name !== "string" || !name.trim()))) throw new PlanError("platforms.<platform>.audiences must be a list of segments");
  const types = slotTypes(slots, settings.formats);
  const memory = memoryConfig(config);
  const active = learnings && slots.length ? activeLearnings(learnings, { week: isoWeek(slots[0].date), config: memory, known: { pain: story.pains.map((pain) => pain.id), structure: Object.keys(story.structures) } }) : null;
  const result = planStory(slots.map((slot, index) => ({ ...slot, type: types[index] })), story, { audiences: settings.audiences, previous, facts, learnings: active, exploreShare: memory.explore_share });
  warnings.push(...result.warnings);
  return result;
}

export function planSlots(config, platform, { now = new Date(), start = null, days = 7, previousVoice = null, previous = [], facts = null, learnings = null, spread = true } = {}) {
  const settings = platformSettings(config, platform);
  const first = start ?? nextMonday(now, settings.timezone);
  const skipped = [];
  const slots = windowSlots(platform, settings, { first, days, now, weekdays: settings.days, times: settings.times, type: null, skipped });
  let limited = settings.perBatch ? slots.slice(0, settings.perBatch) : slots;
  if (settings.longForm) {
    const long = windowSlots(platform, settings, { first, days, now, weekdays: settings.longForm.days, times: settings.longForm.times, type: "video", skipped });
    const key = (slot) => `${slot.date}T${slot.time}`;
    limited = [...limited, ...(settings.longForm.perBatch ? long.slice(0, settings.longForm.perBatch) : long)].sort((a, b) => key(a).localeCompare(key(b)) || (a.type === "video") - (b.type === "video"));
  }
  const end = addDays(first, days - 1);
  const hooks = settings.hooks.filter((hook) => hook.date >= first && hook.date <= end);
  const warnings = [];
  if (platform === "facebook" && limited.some((slot) => Date.parse(slot.publish_at) - now.getTime() > 30 * 24 * 3600 * 1000)) warnings.push("some slots are more than 30 days ahead; Facebook cannot schedule them yet");
  const history = spread && config.story?.selection?.spread_platforms === true ? spreadHistory(config, platform, { first, end, previous, options: { now, start: first, days, facts, learnings } }) : previous;
  const story = storyFor(config, settings, limited, { facts, previous: history, warnings, learnings });
  return {
    platform,
    timezone: settings.timezone,
    language: settings.language,
    publication_date: limited[0]?.date ?? first,
    window: { start: first, end },
    defaults: { scheduled: settings.scheduled, visibility: settings.visibility, formats: settings.formats, images: settings.images, video: settings.video, publishing: settings.publishing, ...(settings.longForm ? { long_form: { min_seconds: settings.longForm.minSeconds, max_seconds: settings.longForm.maxSeconds } } : {}), ...(platform === "x" ? { link_in_reply: settings.linkInReply } : {}), tts: { ...ttsConfig(config), previous_voice: previousVoice } },
    slots: story?.slots ?? limited,
    skipped,
    hooks,
    warnings,
    ...screenChoices(config, warnings),
    ...(story ? { story: story.summary } : {}),
  };
}

/**
 * The profile's screens the briefs pick from: hero screens (main image of a card, cover, or hook) and step screens
 * (inside a sequence only), with what each shows and the strengths it proves. Without a list, a warning says the
 * main images are picked by hand and the renders refuse ones named like transient captures.
 */
export function screenChoices(config, warnings = []) {
  const { declared, screens, errors, warnings: notes } = profileScreens(config);
  if (!declared) {
    warnings.push("profile lists no screens with roles: pick each main image by hand from screens that show the mechanism's data (a filled form, a list with values, a result), never a dialog, toast, menu, or lone button; renders refuse main images named like those");
    return { screens: { declared: false, hero: [], step: [] } };
  }
  warnings.push(...errors.map((error) => `profile ${error}`), ...notes.map((note) => `profile ${note}`));
  const pick = (role) => screens.filter((screen) => screen.role === role).map(({ id, path, kind, shows, strengths }) => ({ id, path, kind, shows, strengths: strengths ?? [] }));
  return { screens: { declared: true, hero: pick("hero"), step: pick("step") } };
}

/** Narration voices for the video items, in publish order, or the items unchanged when the profile lists none. */
export function withVoices(items, tts) {
  const voices = tts?.voices;
  if (!voices?.length || (voices.length > 1 && tts.rotation !== "alternate")) return items;
  const videos = items.filter((item) => VIDEO_TYPES.includes(item.type));
  const voiced = new Map(assignVoices(videos, voices, voices.length > 1 ? tts.previous_voice ?? null : null).map((item) => [item.id, item.voice]));
  return items.map((item) => (voiced.has(item.id) ? { ...item, voice: voiced.get(item.id) } : item));
}

/**
 * Themes of another platform's batch for the same window ({date, theme, item, link, sources}), so the X and Threads
 * batches retell the week's themes in their own format. The theme is the item id without its date prefix.
 */
export function batchThemes(manifest) {
  return (manifest?.items ?? []).map((entry) => ({ date: entry.date, theme: entry.id.replace(/^\d{4}-\d{2}-\d{2}-/, ""), item: entry.id, platform: manifest.platform, link: entry.link ?? null, sources: entry.sources ?? [] }));
}

export function skeletonManifest(plan, { profile = null, generator = null, now = new Date() } = {}) {
  const types = slotTypes(plan.slots, plan.defaults.formats);
  const items = plan.slots.map((slot, index) => ({
    id: `${slot.date}-${plan.platform}-${index + 1}`,
    type: types[index],
    date: slot.date,
    publish_at: slot.publish_at,
    scheduled: plan.defaults.scheduled,
    visibility: plan.defaults.visibility,
    title: null,
    caption: plan.platform === "youtube" ? null : "",
    description: plan.platform === "youtube" ? "" : null,
    hashtags: [],
    tags: [],
    link: null,
    media: [],
    thumbnail: null,
    credits: null,
    synthetic_media: false,
    sources: [],
    ...Object.fromEntries(["pain", "strength", "structure", "selection"].filter((key) => slot[key]).map((key) => [key, slot[key]])),
    ...(slot.learnings?.length ? { learnings: slot.learnings } : {}),
    ...(plan.defaults.link_in_reply ? { options: { link_in_reply: true } } : {}),
  }));
  const learnings = (plan.story?.learnings ?? []).map(({ id, status, lift, sample, last_confirmed }) => ({ id, status, lift, sample, last_confirmed }));
  return {
    schema_version: 1,
    platform: plan.platform,
    batch_id: `${plan.publication_date}-${plan.platform}`,
    publication_date: plan.publication_date,
    timezone: plan.timezone,
    language: plan.language,
    profile,
    created_at: now.toISOString(),
    generator,
    items: withVoices(items, plan.defaults.tts),
    ...(learnings.length ? { learnings } : {}),
    approval: { status: "pending", by: null, at: null, revision: null },
    review: { issue_number: null, issue_url: null, revision: 1, drive_root_id: null, drive_run_folder: null, history: [] },
    state: {},
  };
}

/** The learnings file, or null with a warning when it is missing or unreadable: the plan never stops for it. */
export function readLearnings(path, warnings) {
  try {
    const doc = JSON.parse(readFileSync(path, "utf8"));
    const errors = learningsErrors(doc);
    if (!errors.length) return cleanLearnings(doc);
    warnings.push(`planned without learnings: ${path}: ${errors.join("; ")}`);
  } catch (error) {
    warnings.push(`planned without learnings: ${error.message}`);
  }
  return null;
}

/** Every value of a flag: a list after it, and each time it is repeated. */
export function flagValues(argv, name) {
  const values = [];
  argv.forEach((arg, index) => {
    if (arg !== `--${name}`) return;
    for (let at = index + 1; at < argv.length && !argv[at].startsWith("--"); at += 1) values.push(argv[at]);
  });
  return values;
}

/** The narration voice to continue from: the only previous batch's, or the latest of this platform among several. */
export function previousVoiceOf(manifests, platform) {
  if (manifests.length < 2) return lastVoice(manifests[0]);
  const own = manifests.filter((manifest) => manifest.platform === platform && lastVoice(manifest));
  return lastVoice(own.sort((a, b) => String(a.publication_date).localeCompare(String(b.publication_date))).at(-1));
}

export function main(argv, { out = process.stdout } = {}) {
  const value = (name) => {
    const index = argv.indexOf(`--${name}`);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  if (!value("profile") || !value("platform")) {
    process.stderr.write("usage: plan-slots.mjs --profile <profile.md> --platform <name> [--start YYYY-MM-DD] [--days N] [--now ISO] [--init <batch-dir>] [--previous <manifest.json> ...] [--themes-from <manifest.json>] [--learnings <learnings.json>]\n");
    return 2;
  }
  try {
    const config = readProfileConfig(value("profile"));
    const now = value("now") ? new Date(value("now")) : new Date();
    const previous = flagValues(argv, "previous").map(loadManifest);
    const notes = [];
    const learnings = value("learnings") ? readLearnings(value("learnings"), notes) : null;
    const plan = planSlots(config, value("platform"), { now, start: value("start") ?? null, days: Number(value("days") ?? 7), previousVoice: previousVoiceOf(previous, value("platform")), previous, facts: readProfileFacts(value("profile")), learnings });
    plan.warnings.unshift(...notes);
    if (value("themes-from")) plan.themes = batchThemes(loadManifest(value("themes-from")));
    if (value("init")) {
      const dir = value("init");
      const path = join(dir, "manifest.json");
      if (existsSync(path)) throw new PlanError(`${path} already exists; adjust it instead of starting over`);
      mkdirSync(join(dir, "media"), { recursive: true });
      writeFileSync(path, `${JSON.stringify(skeletonManifest(plan, { profile: value("profile"), now }), null, 2)}\n`);
      plan.manifest = path;
    }
    out.write(`${JSON.stringify(plan, null, 2)}\n`);
    return plan.slots.length ? 0 : 1;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 1;
  }
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
