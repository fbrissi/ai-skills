#!/usr/bin/env node
// Social memory: what the social agents learned, kept in a Drive folder the app created (scope drive.file) between
// runs. Weekly files are append-only; the learnings are rebuilt from them by this code, never by a model.
// Off unless the profile's Parameters set social_memory. Formats: references/social-memory.md.
// Usage:
//   social-memory.mjs config --profile <md>
//   social-memory.mjs record --profile <md> [--file <weekly.json>]   (default: <output_dir>/latest-memory.json)
//   social-memory.mjs rebuild --profile <md> [--week YYYY-Www] [--now ISO]
//   social-memory.mjs learnings --profile <md> [--out <file>] [--now ISO]
//   social-memory.mjs experiments --profile <md> --manifest <manifest.json>
//   social-memory.mjs push --profile <md>   the latest brief and the competitor registry, from output_dir to Drive
//   social-memory.mjs pull --profile <md> [--only brief,registry,learnings]   from Drive to the paths the skills read
// Prints one JSON object with a status, and on stderr every reason and warning. Exit codes: 0 done, or nothing to do
// (off or missing), and always for learnings and pull, so a run goes on; 1 invalid profile or input file; 2 usage;
// 3 record, rebuild, experiments, or push could not write the memory.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Drive, FOLDER_MIME } from "./drive.mjs";
import { isMain, readProfileConfig } from "./social-manifest.mjs";

export const MEMORY_SCHEMA = 1;
/** Where a weekly file and its learnings come from; also the folder names. */
export const MEMORY_KINDS = ["competitors", "own-results"];
/** What a learning may steer: ids of the profile, never text, so a learning cannot carry a claim, an offer, or a rule. */
export const LEARNING_TYPES = ["pain", "structure"];
export const LEARNING_STATUSES = ["confirmed", "candidate", "expired"];
export const MEMORY_DEFAULTS = { drive_folder: null, confirm_items: 5, confirm_lift: 1.1, expire_weeks: 8, explore_share: 0.3 };
export const ANATOMY_KEYS = ["hook_type", "pain", "turn", "demonstration", "offer", "call_to_action", "length"];
/** Below this many comparable items a baseline is a small sample: shown as such, and never evidence of a learning. */
export const SMALL_SAMPLE = 5;
/** Days in which a post gets half of its engagement; younger than MIN_AGE_DAYS counts as that age. */
export const HALF_LIFE_DAYS = 2;
export const MIN_AGE_DAYS = 1;
const EVIDENCE_MAX = 20;
/** Where the plan reads the learnings (its --learnings file), from the repository root. */
export const LEARNINGS_PATH = ".cache/social-memory/learnings.json";
export const PULL_PARTS = ["brief", "registry", "learnings"];
/** Largest file read from or written to the memory. */
export const MAX_BYTES = 5 * 1024 * 1024;
const DAY = 86400000;
const KEBAB = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** <source>:<native id>, without spaces: an id is never prose. */
const ITEM_ID = /^[a-z][a-z0-9_]{0,19}:[A-Za-z0-9._-]{1,120}$/;

export class MemoryError extends Error {}

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isText = (value) => typeof value === "string" && Boolean(value.trim());
const hasMetrics = (item) => Object.values(item.metrics ?? {}).some(Number.isFinite);
const coversMetrics = (item, other) => Object.entries(other.metrics ?? {}).every(([name, value]) => !Number.isFinite(value) || Number.isFinite(item.metrics?.[name]));
const round = (value) => Math.round(value * 100) / 100;

/** The profile's social_memory settings with defaults. enabled is false, and nothing else applies, without the key. */
export function memoryConfig(params) {
  const raw = params?.social_memory;
  if (raw === undefined || raw === null) return { enabled: false, ...MEMORY_DEFAULTS };
  if (!isObject(raw)) throw new MemoryError("social_memory must be {drive_folder, confirm_items, confirm_lift, expire_weeks, explore_share}");
  const config = { ...MEMORY_DEFAULTS, ...raw };
  const errors = Object.keys(raw).filter((key) => !Object.hasOwn(MEMORY_DEFAULTS, key)).map((key) => `social_memory: unknown property ${key} (${Object.keys(MEMORY_DEFAULTS).join(", ")})`);
  if (!isText(config.drive_folder) || !config.drive_folder.split("/").some(isText)) errors.push("social_memory.drive_folder is required (a Drive folder path, for example <Project>/memory)");
  for (const key of ["confirm_items", "expire_weeks"]) if (!Number.isInteger(config[key]) || config[key] < 1) errors.push(`social_memory.${key} must be a whole number, 1 or more`);
  if (!Number.isFinite(config.confirm_lift) || config.confirm_lift <= 1) errors.push("social_memory.confirm_lift must be a number above 1");
  if (typeof config.explore_share !== "number" || !(config.explore_share >= 0 && config.explore_share <= 1)) errors.push("social_memory.explore_share must be a number from 0 to 1");
  if (errors.length) throw new MemoryError(errors.join("\n"));
  return { enabled: true, ...config };
}

// ---------- weeks ----------

/** ISO week (YYYY-Www) of a calendar date (YYYY-MM-DD). */
export function isoWeek(date) {
  const at = Date.parse(`${date}T00:00:00Z`);
  const thursday = new Date(at + (3 - ((new Date(at).getUTCDay() + 6) % 7)) * DAY);
  const year = thursday.getUTCFullYear();
  return `${year}-W${String(1 + Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * DAY))).padStart(2, "0")}`;
}

/** Consecutive number of an ISO week, or null when it is not one. */
export function weekIndex(week) {
  const match = /^(\d{4})-W(\d{2})$/.exec(week ?? "");
  if (!match) return null;
  const fourth = Date.UTC(Number(match[1]), 0, 4);
  const monday = fourth - ((new Date(fourth).getUTCDay() + 6) % 7) * DAY + (Number(match[2]) - 1) * 7 * DAY;
  return isoWeek(new Date(monday).toISOString().slice(0, 10)) === week ? Math.round((monday / DAY - 4) / 7) : null;
}

/** ISO week of an instant in a time zone. */
export const weekOf = (now, timeZone = "UTC") => isoWeek(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now));

// ---------- ranking ----------

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Share of its engagement a post already has at an age in days. */
export const ageShare = (days) => 1 - 2 ** (-Math.max(days, MIN_AGE_DAYS) / HALF_LIFE_DAYS);

/**
 * Lift of each item over the median of the same account, network, and format, in item order: {id, lift, sample,
 * small_sample, metrics} or {id, lift: null, reason}. Each metric is divided by the share expected at the item's age
 * and compared only among the items that have it; the lift is the median of those ratios. Items without metrics, a
 * publication date, or an account are never ranked. Items with `reading_days` were all read at that age, so they are
 * compared only with each other and without the age correction. Items with a `week` (of publication) are compared with those less than `weeks` away.
 */
export function rankItems(items, { weeks = Infinity } = {}) {
  const reasonOf = (item) => {
    if (!item.account) return "no account to compare with";
    if (!hasMetrics(item)) return "no metrics";
    return Number.isFinite(Date.parse(item.published_at ?? "")) && Number.isFinite(Date.parse(item.measured_at ?? "")) ? null : "no publication date";
  };
  const groups = new Map();
  const entries = items.map((item) => {
    const entry = { item, reason: reasonOf(item) };
    if (entry.reason) return entry;
    const share = item.reading_days ? 1 : ageShare((Date.parse(item.measured_at) - Date.parse(item.published_at)) / DAY);
    entry.values = Object.fromEntries(Object.entries(item.metrics).filter(([, value]) => Number.isFinite(value)).map(([name, value]) => [name, value / share]));
    entry.week = weekIndex(item.week);
    entry.key = JSON.stringify([item.account, item.network, item.format, item.reading_days ?? null]);
    groups.set(entry.key, [...(groups.get(entry.key) ?? []), entry]);
    return entry;
  });
  return entries.map(({ item, reason, values, week, key }) => {
    if (reason) return { id: item.id, lift: null, reason };
    const peers = groups.get(key).filter((peer) => week === null || peer.week === null || Math.abs(peer.week - week) < weeks);
    const ratios = Object.entries(values).map(([name, value]) => {
      const baseline = peers.map((peer) => peer.values[name]).filter(Number.isFinite);
      return { name, sample: baseline.length, ratio: value / median(baseline) };
    }).filter(({ ratio }) => Number.isFinite(ratio));
    if (!ratios.length) return { id: item.id, lift: null, reason: "the median of its group is zero" };
    const solid = ratios.filter(({ sample }) => sample >= SMALL_SAMPLE);
    const used = solid.length ? solid : ratios;
    return { id: item.id, lift: round(median(used.map(({ ratio }) => ratio))), sample: Math.min(...used.map(({ sample }) => sample)), small_sample: !solid.length, metrics: used.map(({ name }) => name) };
  });
}

// ---------- weekly files ----------

/** Problems of one weekly item. The messages name properties only: they never repeat the file's text. */
export function itemProblems(item, kind) {
  if (!isObject(item)) return ["must be an object"];
  const errors = ["id", "network", "format", ...(kind === "competitors" ? ["account"] : [])].filter((key) => !isText(item[key])).map((key) => `${key} is required`);
  if (!Number.isFinite(Date.parse(item.measured_at ?? ""))) errors.push("measured_at must be a date");
  if (item.published_at != null && !Number.isFinite(Date.parse(item.published_at))) errors.push("published_at must be a date or null");
  if (!isObject(item.metrics) || Object.values(item.metrics).some((value) => value !== null && !(Number.isFinite(value) && value >= 0))) errors.push("metrics must be {<name>: <number 0 or more, or null>}");
  for (const key of LEARNING_TYPES) if (item[key] != null && !(typeof item[key] === "string" && KEBAB.test(item[key]))) errors.push(`${key} must be an id of the profile (at most 64 characters) or null`);
  if (item.reading_days != null && !(Number.isInteger(item.reading_days) && item.reading_days > 0)) errors.push("reading_days must be a whole number of days, 1 or more");
  if (item.anatomy != null && !isObject(item.anatomy)) errors.push("anatomy must be an object or null");
  return errors;
}

const versionError = `schema_version must be ${MEMORY_SCHEMA}`;

/** Errors of a weekly file: {schema_version, kind, week, items}. */
export function weeklyErrors(doc) {
  if (!isObject(doc)) return ["must be {schema_version, kind, week, items}"];
  if (doc.schema_version !== MEMORY_SCHEMA) return [versionError];
  const errors = [];
  if (!MEMORY_KINDS.includes(doc.kind)) errors.push(`kind must be ${MEMORY_KINDS.join(" or ")}`);
  if (weekIndex(doc.week) === null) errors.push("week must be an ISO week (YYYY-Www)");
  if (!Array.isArray(doc.items)) return [...errors, "items must be a list"];
  errors.push(...doc.items.flatMap((item, index) => itemProblems(item, doc.kind).map((problem) => `items[${index}]${ITEM_ID.test(item?.id) ? ` (${item.id})` : ""}: ${problem}`)));
  if (new Set(doc.items.map((item) => item?.id)).size !== doc.items.length) errors.push("items has repeated ids");
  return errors;
}

/**
 * Appends to a week the items it lacks. A recorded item is never changed, except that a pain, structure, or anatomy
 * still empty is filled in, so an analysis finished after a first run is not lost. Same input, same file.
 */
export function mergeWeekly(existing, incoming) {
  if (!existing) return { doc: incoming, added: incoming.items.length, completed: 0 };
  const byId = new Map(incoming.items.map((item) => [item.id, item]));
  let completed = 0;
  const items = existing.items.map((item) => {
    const next = byId.get(item.id);
    byId.delete(item.id);
    const filled = Object.fromEntries([...LEARNING_TYPES, "anatomy"].filter((key) => item[key] == null && next?.[key] != null).map((key) => [key, next[key]]));
    if (!Object.keys(filled).length) return item;
    completed += 1;
    return { ...item, ...filled };
  });
  return { doc: { ...existing, items: [...items, ...byId.values()] }, added: byId.size, completed };
}

// ---------- learnings ----------

const statusOf = ({ sample, lift, last_confirmed: last }, week, config) => {
  if (weekIndex(week) - weekIndex(last) >= config.expire_weeks) return "expired";
  return sample >= config.confirm_items && lift >= config.confirm_lift ? "confirmed" : "candidate";
};

/** Week an item was published; the week that recorded it when it has no date, or one after it. */
function publishedWeek(item, recorded, timeZone) {
  const at = Date.parse(item.published_at ?? "");
  const published = Number.isFinite(at) ? weekOf(new Date(at), timeZone) : recorded;
  return weekIndex(published) < weekIndex(recorded) ? published : recorded;
}

/**
 * The learnings of every weekly file up to `week`. For each pain and structure, per kind: the lift is the median lift
 * of its ranked items (small samples left out), and a week confirms it when that week's median is above 1. A pattern no
 * week confirmed is not a learning. The items count since the last gap of `expire_weeks` without a
 * confirming week, so a learning that keeps being confirmed accumulates and one that expired starts again. The lift is
 * the lower of the medians of those items and of the recent ones (inside `expire_weeks`), so none lives on its history. An item belongs to the week it was published, or first recorded without a date, so
 * measuring an old post again never renews a learning. An item measured in several weeks counts once, with its
 * latest measurement, unless that one lacks a metric the one before had. Our own posts are read at fixed ages
 * (`reading_days`): this holds for each age, and the post counts with its reading at the youngest age.
 */
export function buildLearnings(files, { week, config, timeZone = "UTC" }) {
  const learnings = [];
  const sources = {};
  for (const kind of MEMORY_KINDS) {
    const weekly = files.filter((file) => file.kind === kind && weekIndex(file.week) <= weekIndex(week)).sort((a, b) => a.week.localeCompare(b.week));
    const known = new Map();
    const latest = new Map();
    for (const file of weekly) for (const item of file.items) {
      const reading = kind === "own-results" ? item.reading_days ?? null : null;
      const before = known.get(item.id);
      const post = { account: item.account ?? kind, recorded: before?.recorded ?? file.week };
      for (const key of ["published_at", ...LEARNING_TYPES]) post[key] = item[key] ?? before?.[key] ?? null;
      known.set(item.id, post);
      const key = JSON.stringify([item.id, reading]);
      const measured = latest.get(key);
      if (!measured || coversMetrics(item, measured)) latest.set(key, { ...item, reading_days: reading });
    }
    const items = [...latest.values()].map((item) => {
      const post = known.get(item.id);
      return { ...item, ...post, week: publishedWeek(post, post.recorded, timeZone) };
    }).sort((a, b) => b.week.localeCompare(a.week) || a.id.localeCompare(b.id) || a.reading_days - b.reading_days);
    const lifts = rankItems(items, { weeks: config.expire_weeks });
    const youngest = new Map();
    for (const item of items) if (hasMetrics(item) && !youngest.has(item.id)) youngest.set(item.id, item);
    const ranked = items.map((item, index) => ({ ...item, ...lifts[index] })).filter((item, index) => youngest.get(item.id) === items[index] && item.lift !== null && !item.small_sample);
    sources[kind] = { weeks: new Set(weekly.map((file) => file.week)).size, items: known.size, ranked: ranked.length };
    for (const type of LEARNING_TYPES) for (const key of [...new Set(ranked.map((item) => item[type]).filter(Boolean))].sort()) {
      const all = ranked.filter((item) => item[type] === key);
      const confirming = [...new Set(all.map((item) => item.week))].filter((at) => median(all.filter((item) => item.week === at).map((item) => item.lift)) > 1).sort();
      if (!confirming.length) continue;
      const gap = confirming.findLastIndex((at, index) => index > 0 && weekIndex(at) - weekIndex(confirming[index - 1]) >= config.expire_weeks);
      const own = all.filter((item) => gap < 0 || item.week >= confirming[gap]);
      const recent = own.filter((item) => weekIndex(week) - weekIndex(item.week) < config.expire_weeks);
      const medians = [own, recent].filter((list) => list.length).map((list) => median(list.map((item) => item.lift)));
      const learning = { sample: own.length, lift: round(Math.min(...medians)), first_confirmed: confirming[0], last_confirmed: confirming.at(-1) };
      learnings.push({ id: `${kind}:${type}:${key}`, source: kind, type, key, status: statusOf(learning, week, config), ...learning, evidence: own.map((item) => item.id).filter((id) => ITEM_ID.test(id)).slice(0, EVIDENCE_MAX) });
    }
  }
  learnings.sort((a, b) => LEARNING_STATUSES.indexOf(a.status) - LEARNING_STATUSES.indexOf(b.status) || b.lift - a.lift || a.id.localeCompare(b.id));
  return { schema_version: MEMORY_SCHEMA, week, thresholds: { confirm_items: config.confirm_items, confirm_lift: config.confirm_lift, expire_weeks: config.expire_weeks }, sources, learnings };
}

const LEARNING_FIELDS = ["id", "source", "type", "key", "status", "sample", "lift", "first_confirmed", "last_confirmed", "evidence"];

/** Errors of a learnings file. Every field of a learning is an id, a number, or a week: none can hold prose. */
export function learningsErrors(doc) {
  if (!isObject(doc) || !Array.isArray(doc.learnings)) return ["must be {schema_version, week, learnings}"];
  if (doc.schema_version !== MEMORY_SCHEMA) return [versionError];
  if (weekIndex(doc.week) === null) return ["week must be an ISO week (YYYY-Www)"];
  return doc.learnings.flatMap((entry, index) => {
    const valid = isObject(entry) && MEMORY_KINDS.includes(entry.source) && LEARNING_TYPES.includes(entry.type) && typeof entry.key === "string" && KEBAB.test(entry.key) && entry.id === `${entry.source}:${entry.type}:${entry.key}` && LEARNING_STATUSES.includes(entry.status)
      && Number.isInteger(entry.sample) && entry.sample > 0 && Number.isFinite(entry.lift) && entry.lift >= 0 && weekIndex(entry.first_confirmed) !== null && weekIndex(entry.last_confirmed) !== null
      && Array.isArray(entry.evidence) && entry.evidence.length <= EVIDENCE_MAX && entry.evidence.every((id) => typeof id === "string" && ITEM_ID.test(id));
    return valid ? [] : [`learnings[${index}]: must have source (${MEMORY_KINDS.join(", ")}), type (${LEARNING_TYPES.join(", ")}), key, id (<source>:<type>:<key>), status, sample, lift, first_confirmed, last_confirmed, and evidence (at most ${EVIDENCE_MAX} item ids)`];
  });
}

/** What a reader gets of a valid learnings file: the known fields only, so nothing else in it reaches a prompt. */
export const cleanLearnings = (doc) => ({ schema_version: doc.schema_version, week: doc.week, learnings: doc.learnings.map((entry) => Object.fromEntries(LEARNING_FIELDS.map((key) => [key, entry[key]]))) });

/**
 * The learnings a plan of `week` may follow, one per pain and structure: {pain: Map, structure: Map}, or null when none
 * is active. `known` is {pain, structure}, the ids the profile has: others are left out. Expiry is checked again at the planned week. Confirmed wins over candidate, then own results over
 * competitors.
 */
export function activeLearnings(doc, { week, config, known = null }) {
  const active = { pain: new Map(), structure: new Map() };
  const strength = (entry) => (entry.status === "confirmed" ? 2 : 0) + (entry.source === "own-results" ? 1 : 0);
  for (const entry of doc?.learnings ?? []) {
    if (known && !known[entry.type].includes(entry.key)) continue;
    if (entry.status === "expired" || weekIndex(week) - weekIndex(entry.last_confirmed) >= config.expire_weeks) continue;
    const current = active[entry.type].get(entry.key);
    if (!current || strength(entry) > strength(current)) active[entry.type].set(entry.key, entry);
  }
  return active.pain.size + active.structure.size ? active : null;
}

// ---------- experiments ----------

/** Items of a batch the plan marked as new ideas, as experiment records. */
export function experimentsOf(manifest) {
  return (manifest.items ?? []).filter((item) => item.selection === "explore").map((item) => ({ id: `${manifest.platform}:${item.id}`, batch_id: manifest.batch_id ?? null, platform: manifest.platform, date: item.date, pain: item.pain ?? null, strength: item.strength ?? null, structure: item.structure ?? null }));
}

export function experimentsErrors(doc) {
  if (!isObject(doc) || !Array.isArray(doc.experiments) || doc.experiments.some((entry) => !isText(entry?.id))) return ["must be {schema_version, experiments: [{id, ...}]}"];
  return doc.schema_version === MEMORY_SCHEMA ? [] : [versionError];
}

// ---------- brief and registry ----------

const isDate = (value) => typeof value === "string" && Number.isFinite(Date.parse(value));
const REGISTRY_STATUSES = ["active", "pinned", "denied", "dropped", "candidate"];

/** Errors of a competitive brief (competitor-watch build). */
export function briefErrors(doc) {
  if (!isObject(doc)) return ["must be a competitive brief"];
  if (doc.schema_version !== 1) return ["schema_version must be 1"];
  const errors = ["generated_at", "valid_until"].filter((key) => !isDate(doc[key])).map((key) => `${key} must be a date`);
  if (!isDate(doc.window?.since) || !isDate(doc.window?.until)) errors.push("window must be {since, until}");
  if (!isObject(doc.sources)) errors.push("sources must be an object");
  for (const key of ["competitors", "unattributed", "themes", "gaps", "counter_angles", "rejected_angles", "warnings"]) if (!Array.isArray(doc[key])) errors.push(`${key} must be a list`);
  if (Array.isArray(doc.competitors) && !doc.competitors.every((entry) => isText(entry?.name) && Array.isArray(entry.observations) && entry.observations.every((item) => isText(item?.id)))) errors.push("competitors must be {name, observations: [{id}]}");
  return errors;
}

/** Errors of the competitor registry (competitor-watch discovery). */
export function registryErrors(doc) {
  if (!isObject(doc)) return ["must be a competitor registry"];
  if (doc.schema_version !== 1) return ["schema_version must be 1"];
  const errors = isDate(doc.updated_at) ? [] : ["updated_at must be a date"];
  const valid = (entry) => isText(entry?.name) && REGISTRY_STATUSES.includes(entry.status) && Array.isArray(entry.keys) && entry.keys.length > 0 && entry.keys.every(isText) && isObject(entry.handles) && Array.isArray(entry.evidence) && entry.evidence.every((item) => isDate(item?.at));
  if (!Array.isArray(doc.competitors) || !doc.competitors.every(valid)) errors.push("competitors must be {name, status, keys, handles, evidence: [{at}]}");
  if (!Array.isArray(doc.history) || !doc.history.every((entry) => isDate(entry?.at))) errors.push("history must be a list of {at}");
  return errors;
}

const markerDate = (text) => /<!-- competitive-brief:v1 generated_at=(\S+) valid_until=\S+ -->/.exec(text)?.[1] ?? null;

/** The Markdown of a brief carries the date of its JSON: anything else is not its rendering. */
function checkMarkdown(text, brief, where) {
  if (markerDate(text) !== brief.generated_at) throw new MemoryError(`${where}: is not the Markdown of the JSON brief`);
}

/** The local files the skills read and write. They come from the profile only, never from a file of the memory. */
export function localPaths(params, root) {
  const dir = params.competitor_watch?.output_dir ?? "docs/ai/competitive";
  const cited = params.competitive_brief ?? join(dir, "latest.md");
  if (!isText(cited) || !cited.endsWith(".md")) throw new MemoryError("competitive_brief must be the path of a .md file");
  const markdown = [...new Set([join(root, dir, "latest.md"), join(root, cited)])];
  return { registry: join(root, dir, "competitors.json"), briefs: markdown.map((path) => ({ markdown: path, json: path.replace(/\.md$/, ".json") })), learnings: join(root, LEARNINGS_PATH) };
}

// ---------- Drive ----------

function checkSize(bytes, where) {
  if (bytes > MAX_BYTES) throw new MemoryError(`${where}: larger than ${MAX_BYTES / 1024 / 1024} MB`);
}

function parse(text, errorsOf, where) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new MemoryError(`${where}: invalid JSON`);
  }
  const errors = errorsOf(doc);
  if (errors.length) throw new MemoryError(`${where}: ${errors.join("; ")}`);
  return doc;
}

/** JSON files of the memory folder. Reading never creates a folder. */
export class MemoryStore {
  constructor(drive, root) {
    this.drive = drive;
    this.root = root;
  }

  static async open(config, { env, fetchImpl }) {
    if (!env.GOOGLE_DRIVE_REFRESH_TOKEN) throw new MemoryError("set GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, and GOOGLE_DRIVE_REFRESH_TOKEN to use the memory");
    return new MemoryStore(await Drive.fromEnv(env, fetchImpl), config.drive_folder);
  }

  /** The memory folder or one of its subfolders, {id, files}, or null when it does not exist. */
  async folder(name = "") {
    let id = "root";
    let children = await this.drive.children(id);
    for (const segment of `${this.root}/${name}`.split("/").map((part) => part.trim()).filter(Boolean)) {
      const found = children.filter((file) => file.mimeType === FOLDER_MIME && file.name === segment);
      if (!found.length) return null;
      if (found.length > 1) throw new MemoryError(`Drive has ${found.length} folders named ${segment}; keep one`);
      id = found[0].id;
      children = await this.drive.children(id);
    }
    return { id, files: children.filter((file) => file.mimeType !== FOLDER_MIME) };
  }

  /** The file of a folder with a name, or null. Two are refused: a write would update only one of them. */
  pick(files, folder, name) {
    const found = files.filter((file) => file.name === name);
    if (found.length > 1) throw new MemoryError(`${[folder, name].filter(Boolean).join("/")}: the folder has ${found.length} files with this name; keep one`);
    return found[0] ?? null;
  }

  async text(file) {
    checkSize(Number(file.size ?? 0), file.name);
    const dir = mkdtempSync(join(tmpdir(), "social-memory-"));
    try {
      const bytes = readFileSync(await this.drive.download(file.id, join(dir, "file")));
      checkSize(bytes.length, file.name);
      return bytes.toString("utf8");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  /** The text of a file by name, or null. */
  async readText(folder, name) {
    const file = this.pick((await this.folder(folder))?.files ?? [], folder, name);
    return file ? this.text(file) : null;
  }

  /** A JSON file by name, or null. */
  async read(folder, name, errorsOf) {
    const text = await this.readText(folder, name);
    return text === null ? null : parse(text, errorsOf, [folder, name].filter(Boolean).join("/"));
  }

  /** Writes a JSON document, or a text as it is. */
  async write(folder, name, doc) {
    const text = typeof doc === "string" ? doc : `${JSON.stringify(doc, null, 2)}\n`;
    checkSize(Buffer.byteLength(text), name);
    const existing = await this.folder(folder);
    if (existing) this.pick(existing.files, folder, name);
    const parent = existing ?? (await this.drive.ensurePath(`${this.root}/${folder}`));
    const dir = mkdtempSync(join(tmpdir(), "social-memory-"));
    try {
      const path = join(dir, name);
      writeFileSync(path, text);
      return !(await this.drive.upload(path, parent.id)).unchanged;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

// ---------- commands ----------

const written = (changed) => (changed ? "ok" : "unchanged");

/** Appends a weekly file to the memory. An existing file that cannot be read is left alone. */
export async function record(store, incoming) {
  const name = `${incoming.week}.json`;
  const { doc, added, completed } = mergeWeekly(await store.read(incoming.kind, name, weeklyErrors), incoming);
  const changed = added + completed > 0 && (await store.write(incoming.kind, name, doc));
  return { status: written(changed), file: `${incoming.kind}/${name}`, items: doc.items.length, added, completed };
}

/**
 * Rebuilds learnings.json from every weekly file. With one it cannot read, it keeps the learnings there are, unless that
 * file is older than two expiry windows and so cannot change an active learning: it is skipped with a warning.
 */
export async function rebuild(store, { week, config, timeZone }) {
  const files = [];
  const warnings = [];
  const damaged = [];
  let found = false;
  for (const kind of MEMORY_KINDS) {
    const weekly = ((await store.folder(kind))?.files ?? []).filter((file) => weekIndex(file.name.replace(/\.json$/, "")) !== null).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    for (const file of weekly) {
      found = true;
      store.pick(weekly, kind, file.name);
      const where = `${kind}/${file.name}`;
      const text = await store.text(file);
      try {
        const doc = parse(text, weeklyErrors, where);
        if (doc.kind !== kind || `${doc.week}.json` !== file.name) throw new MemoryError(`${where}: holds ${doc.kind} of ${doc.week}`);
        files.push(doc);
      } catch (error) {
        if (!(error instanceof MemoryError)) throw error;
        const old = weekIndex(week) - weekIndex(file.name.replace(/\.json$/, "")) > 2 * config.expire_weeks;
        if (old) warnings.push(`skipped ${error.message}`);
        else damaged.push(`left out ${error.message}`);
      }
    }
  }
  if (!found) return { status: "missing", reason: "the memory has no weekly file yet" };
  if (damaged.length) return { status: "incomplete", reason: `learnings.json was not updated: ${damaged.length} weekly file(s) could not be used; fix or remove them`, warnings: [...damaged, ...warnings] };
  const doc = buildLearnings(files, { week, config, timeZone });
  const changed = await store.write("", "learnings.json", doc);
  const count = (status) => doc.learnings.filter((entry) => entry.status === status).length;
  return { status: written(changed), week, sources: doc.sources, confirmed: count("confirmed"), candidate: count("candidate"), expired: count("expired"), warnings };
}

export async function recordExperiments(store, manifest) {
  const started = experimentsOf(manifest);
  if (!started.length) return { status: "unchanged", added: 0 };
  const existing = (await store.read("", "experiments.json", experimentsErrors)) ?? { schema_version: MEMORY_SCHEMA, experiments: [] };
  const known = new Set(existing.experiments.map((entry) => entry.id));
  const fresh = started.filter((entry) => !known.has(entry.id));
  const changed = fresh.length > 0 && (await store.write("", "experiments.json", { ...existing, experiments: [...existing.experiments, ...fresh] }));
  return { status: written(changed), added: fresh.length };
}

/** The text of a local file, or null when it does not exist. */
function localText(path) {
  if (!existsSync(path)) return null;
  const bytes = readFileSync(path);
  checkSize(bytes.length, path);
  return bytes.toString("utf8");
}

/** A valid local JSON file, or null when it is missing or damaged. */
function localJson(path, errorsOf) {
  try {
    const text = localText(path);
    return text === null ? null : parse(text, errorsOf, path);
  } catch {
    return null;
  }
}

/** Replaces a local file in one step, so a failure never leaves half of it. */
function saveLocal(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, text);
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

/** Runs each part on its own, so one that fails does not stop the others. The status is that of the worst part. */
async function eachPart(parts, failure) {
  const results = {};
  for (const [name, part] of Object.entries(parts)) {
    try {
      results[name] = await part();
    } catch (error) {
      results[name] = { status: "unavailable", reason: `${failure}: ${error.message}` };
    }
  }
  const statuses = Object.values(results).map((result) => result.status);
  const status = ["unavailable", "conflict", "missing", "ok", "kept", "unchanged"].find((name) => statuses.includes(name));
  return { status, parts: results, warnings: Object.entries(results).filter(([, result]) => result.reason).map(([name, result]) => `${name}: ${result.reason}`) };
}

/** The Markdown goes before its JSON and the current brief last: a failure halfway is seen, and the next push fixes it. */
async function pushBrief(store, paths, timeZone) {
  const [{ markdown, json }] = paths.briefs;
  const [text, source] = [localText(markdown), localText(json)];
  if (text === null || source === null) return { status: "missing", reason: `no brief to save: ${text === null ? markdown : json} does not exist` };
  const brief = parse(source, briefErrors, json);
  checkMarkdown(text, brief, markdown);
  const week = weekOf(new Date(brief.window.until), timeZone);
  const saved = await store.read("", "brief.json", briefErrors);
  await store.read("competitors", `${week}.brief.json`, briefErrors);
  if (saved && Date.parse(saved.generated_at) > Date.parse(brief.generated_at)) return { status: "conflict", reason: `the memory has a newer brief (${saved.generated_at}), which was kept` };
  const files = [["competitors", `${week}.brief.md`, text], ["competitors", `${week}.brief.json`, brief], ["", "brief.md", text], ["", "brief.json", brief]];
  let changed = false;
  for (const [folder, name, doc] of files) changed = (await store.write(folder, name, doc)) || changed;
  return { status: written(changed), files: files.map(([folder, name]) => [folder, name].filter(Boolean).join("/")) };
}

/** Saved only over the registry it continues: a run that started without the saved one must not erase what it knew. */
async function pushRegistry(store, paths) {
  const source = localText(paths.registry);
  if (source === null) return { status: "missing", reason: `no registry to save: ${paths.registry} does not exist` };
  const registry = parse(source, registryErrors, paths.registry);
  const saved = await store.read("", "registry.json", registryErrors);
  if (saved && ![registry.updated_at, ...registry.history.map((entry) => entry.at)].includes(saved.updated_at)) return { status: "conflict", reason: `the local registry does not continue the one in the memory (${saved.updated_at}), which was kept: pull it before the discovery` };
  return { status: written(await store.write("", "registry.json", registry)), files: ["registry.json"], competitors: registry.competitors.length };
}

/** Saves the latest brief and, unless discovery is off, the competitor registry. */
export function push(store, { params, root }) {
  const paths = localPaths(params, root);
  const discovery = params.competitor_watch?.discovery?.enabled !== false;
  return eachPart({ brief: () => pushBrief(store, paths, params.timezone), ...(discovery ? { registry: () => pushRegistry(store, paths) } : {}) }, "the memory was not updated");
}

const absent = (name) => ({ status: "missing", reason: `the memory has no ${name} yet` });

/** Writes a JSON file unless the valid local one is newer by `age`. */
function place(path, doc, errorsOf, age) {
  const local = localJson(path, errorsOf);
  if (local && age(local) > age(doc)) return { status: "kept", paths: [], reason: `kept ${path}: it is newer than the memory` };
  saveLocal(path, `${JSON.stringify(doc, null, 2)}\n`);
  return { status: "ok", paths: [path] };
}

/** Why a local Markdown brief must stay, or null: it is newer, or a person wrote it. */
function keepBrief(path, brief) {
  const text = localText(path);
  if (!text?.trim()) return null;
  const date = markerDate(text);
  if (!date) return `kept ${path}: it is not a generated brief`;
  return Date.parse(date) > Date.parse(brief.generated_at) ? `kept ${path}: it is newer than the memory` : null;
}

async function pullBrief(store, paths) {
  const brief = await store.read("", "brief.json", briefErrors);
  if (!brief) return absent("brief");
  const text = await store.readText("", "brief.md");
  checkMarkdown(text ?? "", brief, "brief.md");
  const written = [];
  const kept = [];
  for (const { markdown, json } of paths.briefs) {
    const reason = keepBrief(markdown, brief);
    if (reason) {
      kept.push(reason);
      continue;
    }
    saveLocal(json, `${JSON.stringify(brief, null, 2)}\n`);
    saveLocal(markdown, text);
    written.push(json, markdown);
  }
  return { status: written.length ? "ok" : "kept", paths: written, generated_at: brief.generated_at, valid_until: brief.valid_until, ...(kept.length ? { reason: kept.join("; ") } : {}) };
}

/** Downloads what the watch and the plan read. A local file is replaced only by a valid one that is not older. */
export function pull(store, { params, root, week, only = PULL_PARTS }) {
  const paths = localPaths(params, root);
  const parts = {
    brief: () => pullBrief(store, paths),
    registry: async () => {
      const registry = await store.read("", "registry.json", registryErrors);
      return registry ? { ...place(paths.registry, registry, registryErrors, (doc) => Date.parse(doc.updated_at)), competitors: registry.competitors.length } : absent("registry");
    },
    learnings: async () => {
      const learnings = await store.read("", "learnings.json", learningsErrors);
      if (!learnings) return absent("learnings");
      const placed = place(paths.learnings, cleanLearnings(learnings), learningsErrors, (doc) => weekIndex(doc.week));
      const reason = [placed.reason, ...staleness(learnings, week)].filter(Boolean).join("; ");
      return { ...placed, count: learnings.learnings.length, ...(reason ? { reason } : {}) };
    },
  };
  return eachPart(Object.fromEntries(PULL_PARTS.filter((name) => only.includes(name)).map((name) => [name, parts[name]])), "the memory was not read");
}

function staleness(learnings, week) {
  const age = weekIndex(week) - weekIndex(learnings.week);
  return age > 1 ? [`the learnings are from ${learnings.week}, ${age} weeks ago: the rebuild may be failing`] : [];
}

const COMMANDS = ["config", "record", "rebuild", "learnings", "experiments", "push", "pull"];
const USAGE = "usage: social-memory.mjs config --profile <md> | record --profile <md> [--file <weekly.json>] | rebuild --profile <md> [--week YYYY-Www] [--now ISO] | learnings --profile <md> [--out <file>] [--now ISO] | experiments --profile <md> --manifest <manifest.json> | push --profile <md> | pull --profile <md> [--only brief,registry,learnings]\n";

export async function main(argv, { out = process.stdout, err = process.stderr, env = process.env, fetchImpl = fetch, root = process.cwd() } = {}) {
  const [command] = argv;
  const value = (name) => {
    const index = argv.indexOf(`--${name}`);
    return index >= 0 && !argv[index + 1]?.startsWith("--") ? argv[index + 1] : undefined;
  };
  const only = argv.includes("--only") ? (value("only") ?? "").split(",").map((name) => name.trim()) : PULL_PARTS;
  const incomplete = (command === "experiments" && !value("manifest")) || (argv.includes("--file") && !value("file")) || !only.every((name) => PULL_PARTS.includes(name));
  if (!COMMANDS.includes(command) || !value("profile") || incomplete) {
    err.write(USAGE);
    return 2;
  }
  const print = (result) => {
    out.write(`${JSON.stringify({ command, ...result }, null, 2)}\n`);
    const failed = ["unavailable", "incomplete", "conflict"].includes(result.status) || (command === "push" && result.status === "missing");
    for (const line of [...((failed || result.status === "missing") && result.reason ? [result.reason] : []), ...(result.warnings ?? [])]) err.write(`social-memory: ${line}\n`);
    return failed && !["learnings", "pull"].includes(command) ? 3 : 0;
  };
  let params;
  let config;
  let week;
  let doc = null;
  try {
    params = readProfileConfig(value("profile"));
    config = memoryConfig(params);
    const now = value("now") ? new Date(value("now")) : new Date();
    if (Number.isNaN(now.getTime())) throw new MemoryError("--now must be an ISO date");
    week = value("week") ?? weekOf(now, params.timezone);
    if (weekIndex(week) === null) throw new MemoryError("--week must be an ISO week (YYYY-Www)");
    if (config.enabled && ["push", "pull"].includes(command)) localPaths(params, root);
    const input = { record: value("file") ?? (config.enabled ? join(root, params.competitor_watch?.output_dir ?? "docs/ai/competitive", "latest-memory.json") : null), experiments: value("manifest") }[command];
    if (input) doc = parse(readFileSync(input, "utf8"), command === "record" ? weeklyErrors : (manifest) => (Array.isArray(manifest?.items) ? [] : ["is not a batch manifest"]), input);
  } catch (error) {
    err.write(`${error.message}\n`);
    return 1;
  }
  if (command === "config") return print({ status: config.enabled ? "ok" : "disabled", config });
  if (!config.enabled && command !== "learnings") return print({ status: "disabled", reason: "the profile sets no social_memory" });
  try {
    // A workflow may have pulled the file for an agent that has no Drive credentials.
    const pulled = command === "learnings" && value("out") && config.enabled && !env.GOOGLE_DRIVE_REFRESH_TOKEN ? localJson(value("out"), learningsErrors) : null;
    if (pulled) return print({ status: "ok", path: value("out"), count: pulled.learnings.length, pulled: true, warnings: staleness(pulled, week) });
    if (command === "learnings" && value("out")) rmSync(value("out"), { force: true });
    if (!config.enabled) return print({ status: "disabled", reason: "the profile sets no social_memory" });
    const store = await MemoryStore.open(config, { env, fetchImpl });
    if (command === "record") return print(await record(store, doc));
    if (command === "rebuild") return print(await rebuild(store, { week, config, timeZone: params.timezone }));
    if (command === "experiments") return print(await recordExperiments(store, doc));
    if (command === "push") return print(await push(store, { params, root }));
    if (command === "pull") return print(await pull(store, { params, root, week, only }));
    const found = await store.read("", "learnings.json", learningsErrors);
    if (!found) return print({ status: "missing", reason: "the memory has no learnings.json yet: plan without it" });
    const learnings = cleanLearnings(found);
    const warnings = staleness(learnings, week);
    if (!value("out")) return print({ status: "ok", learnings, warnings });
    mkdirSync(dirname(value("out")), { recursive: true });
    writeFileSync(value("out"), `${JSON.stringify(learnings, null, 2)}\n`);
    return print({ status: "ok", path: value("out"), count: learnings.learnings.length, warnings });
  } catch (error) {
    return print({ status: "unavailable", reason: `the memory was not ${["learnings", "pull"].includes(command) ? "read" : "updated"}: ${error.message}` });
  }
}

if (isMain(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
