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
import { allowedClaims, ANATOMY_KEYS, briefErrors, briefLimits, briefMarkdown, CLOCK_MARGIN, continues, dropsMost, isDate, ITEM_ID, publishedBrief, registryErrors } from "./competitive-brief.mjs";
import { isMain, readProfileConfig, storyProfile } from "./social-manifest.mjs";

export { ANATOMY_KEYS };

export const MEMORY_SCHEMA = 1;
/** Where a weekly file and its learnings come from; also the folder names. */
export const MEMORY_KINDS = ["competitors", "own-results"];
/** What a learning may steer: ids of the profile, never text, so a learning cannot carry a claim, an offer, or a rule. */
export const LEARNING_TYPES = ["pain", "structure"];
export const LEARNING_STATUSES = ["confirmed", "candidate", "expired"];
export const MEMORY_DEFAULTS = { drive_folder: null, confirm_items: 5, confirm_lift: 1.1, expire_weeks: 8, explore_share: 0.3 };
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

/** Time of a publication date, or NaN when it is no date or its year has no ISO week of four digits (a platform can send year 99). */
export function postTime(date) {
  const at = Date.parse(date ?? "");
  return at >= 0 && at < Date.UTC(9999, 0, 1) ? at : NaN;
}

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
 * publication date, or an account are never ranked. Items with `reading_days` are
 * compared only with each other, and corrected only from their real age to that one, since a weekly job reads them some days late. Items with a `week` (of publication) are compared with those less than `weeks` away.
 */
export function rankItems(items, { weeks = Infinity } = {}) {
  const reasonOf = (item) => {
    if (!item.account) return "no account to compare with";
    if (!hasMetrics(item)) return "no metrics";
    return Number.isFinite(postTime(item.published_at)) && Number.isFinite(Date.parse(item.measured_at ?? "")) ? null : "no publication date";
  };
  const groups = new Map();
  const entries = items.map((item) => {
    const entry = { item, reason: reasonOf(item) };
    if (entry.reason) return entry;
    const share = ageShare((Date.parse(item.measured_at) - Date.parse(item.published_at)) / DAY) / (item.reading_days ? ageShare(item.reading_days) : 1);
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
    }).filter(({ ratio }) => Number.isFinite(round(ratio)));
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
  if (item.published_at != null && !Number.isFinite(postTime(item.published_at))) errors.push("published_at must be a date from 1970 on, or null");
  if (!isObject(item.metrics) || Object.values(item.metrics).some((value) => value !== null && !(value >= 0 && value <= Number.MAX_SAFE_INTEGER && typeof value === "number"))) errors.push("metrics must be {<name>: <number from 0 to 2^53 - 1, or null>}");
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
  const at = postTime(item.published_at);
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

/** Errors of a learnings file read in a week: none of its weeks may be later, or it would never expire. */
export const learningsErrorsAt = (week) => (doc) => {
  const errors = learningsErrors(doc);
  if (!errors.length && [doc.week, ...doc.learnings.map((entry) => entry.last_confirmed)].some((at) => weekIndex(at) > weekIndex(week))) errors.push("has weeks in the future");
  return errors;
};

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

// ---------- local files ----------

/** The local files the skills read and write. They come from the profile only, never from a file of the memory. */
export function localPaths(params, root) {
  const dir = params.competitor_watch?.output_dir ?? "docs/ai/competitive";
  const cited = params.competitive_brief ?? join(dir, "latest.md");
  if (!isText(cited) || !cited.endsWith(".md")) throw new MemoryError("competitive_brief must be the path of a .md file");
  const markdown = [...new Set([join(root, dir, "latest.md"), join(root, cited)])];
  return { weekly: join(root, dir, "latest-memory.json"), registry: join(root, dir, "competitors.json"), briefs: markdown.map((path) => ({ markdown: path, json: path.replace(/\.md$/, ".json") })), learnings: join(root, LEARNINGS_PATH) };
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

  /** A JSON file by name, or null. */
  async read(folder, name, errorsOf) {
    const file = this.pick((await this.folder(folder))?.files ?? [], folder, name);
    return file ? parse(await this.text(file), errorsOf, [folder, name].filter(Boolean).join("/")) : null;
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

const isPast = (date, now) => Date.parse(date) <= now.getTime() + CLOCK_MARGIN;
const written = (changed) => (changed ? "ok" : "unchanged");

/** Errors of a file to record: it must be valid, not from the future, and from the watch when it is the default one. */
function recordErrors(doc, { now, week, own }) {
  const errors = weeklyErrors(doc);
  if (errors.length) return errors;
  if (weekIndex(doc.week) > weekIndex(week) || doc.items.some((item) => !isPast(item.measured_at, now))) errors.push("is dated in the future");
  if (!own && doc.kind !== "competitors") errors.push("kind must be competitors: record own results with --file");
  return errors;
}

/** Appends a weekly file to the memory. An existing file that cannot be read is left alone. */
export async function record(store, incoming) {
  const name = `${incoming.week}.json`;
  const { doc, added, completed } = mergeWeekly(await store.read(incoming.kind, name, weeklyErrors), incoming);
  const changed = added + completed > 0 && (await store.write(incoming.kind, name, doc));
  return { status: written(changed), file: `${incoming.kind}/${name}`, items: doc.items.length, added, completed };
}

/**
 * Rebuilds learnings.json from every weekly file. With one it cannot read, it keeps the learnings there are, unless that
 * file is older than two expiry windows: it is skipped with a warning. Its posts could still count in a learning
 * confirmed without a gap since then, so that one may have a smaller sample, but they confirm nothing recent.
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
  const invalid = learningsErrors(doc);
  if (invalid.length) return { status: "incomplete", reason: "learnings.json was not updated: the learnings built from the weekly files are not valid", warnings: [...invalid, ...warnings] };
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
  return { status, parts: results, warnings: Object.entries(results).flatMap(([name, { reason, warnings = [] }]) => [...(reason ? [reason] : []), ...warnings].map((line) => `${name}: ${line}`)) };
}

/** What a summary may show of a brief: taken from the checked brief only. */
const summaryOf = (brief, week) => ({
  week,
  competitors: brief.competitors.map((entry) => entry.name),
  items: brief.competitors.reduce((sum, entry) => sum + entry.observations.length, brief.unattributed.length),
  added: (brief.discovery?.added ?? []).map((entry) => entry.name),
  patterns: brief.patterns.map(({ pattern, evidence }) => ({ pattern, evidence })),
});

/** Saves the brief that `publishedBrief` lets through, never the agent's Markdown: it is rendered here. */
async function pushBrief(store, paths, limits, timeZone) {
  const [{ json }] = paths.briefs;
  const source = localText(json);
  if (source === null) return { status: "missing", reason: `no brief to save: ${json} does not exist` };
  const { brief, warnings } = publishedBrief(parse(source, (doc) => briefErrors(doc, limits), json), limits, rankItems);
  const week = weekOf(new Date(brief.window.until), timeZone);
  const published = summaryOf(brief, week);
  const saved = await store.read("", "brief.json", briefErrors);
  await store.read("competitors", `${week}.brief.json`, briefErrors);
  const later = saved && Date.parse(saved.generated_at) > Date.parse(brief.generated_at);
  if (later && isPast(saved.generated_at, limits.now)) return { status: "conflict", reason: `the memory has a newer brief (${saved.generated_at}), which was kept`, published, warnings };
  if (later) warnings.push("replaced a saved brief dated in the future");
  const text = briefMarkdown(brief, { bounded: true });
  // The current JSON goes last: it is the file that pull reads.
  const files = [["competitors", `${week}.brief.md`, text], ["competitors", `${week}.brief.json`, brief], ["", "brief.md", text], ["", "brief.json", brief]];
  let changed = false;
  for (const [folder, name, doc] of files) changed = (await store.write(folder, name, doc)) || changed;
  return { status: written(changed), files: files.map(([folder, name]) => [folder, name].filter(Boolean).join("/")), published, warnings };
}

/** Saved only over the registry it continues, and never when most of what was known is gone. */
async function pushRegistry(store, paths, { now, staleDays }) {
  const source = localText(paths.registry);
  if (source === null) return { status: "missing", reason: `no registry to save: ${paths.registry} does not exist` };
  const registry = parse(source, (doc) => registryErrors(doc, now), paths.registry);
  const saved = await store.read("", "registry.json", registryErrors);
  const files = [["registry.json", registry]];
  const warnings = [];
  if (saved && registryErrors(saved, now).length) {
    files.unshift(["registry.set-aside.json", saved]);
    warnings.push("the saved registry had dates in the future: it was replaced and kept as registry.set-aside.json");
  } else if (saved) {
    if (!continues(registry, saved)) return { status: "conflict", reason: `the local registry does not continue the one in the memory (${saved.updated_at}), which was kept: pull it before the discovery` };
    const loss = dropsMost(registry, saved, staleDays);
    if (loss) return { status: "conflict", reason: `the saved registry was kept: ${loss}. If that is right, a person removes registry.json from the memory and pushes again` };
  }
  let changed = false;
  for (const [name, doc] of files) changed = (await store.write("", name, doc)) || changed;
  return { status: written(changed), files: files.map(([name]) => name), competitors: registry.competitors.length, warnings };
}

/** Saves the latest brief and, unless discovery is off, the competitor registry. */
export function push(store, { params, claims, root, now }) {
  const paths = localPaths(params, root);
  const limits = briefLimits(params, { claims, story: storyProfile(params), now });
  const discovery = params.competitor_watch?.discovery?.enabled !== false;
  return eachPart({ brief: () => pushBrief(store, paths, limits, params.timezone), ...(discovery ? { registry: () => pushRegistry(store, paths, { now, staleDays: params.competitor_watch?.discovery?.stale_days ?? 60 }) } : {}) }, "the memory was not updated");
}

const markerDate = (text) => {
  const date = /<!-- competitive-brief:v1 generated_at=(\S+) valid_until=\S+ -->/.exec(text)?.[1];
  return isDate(date) ? date : null;
};
const absent = (name) => ({ status: "missing", reason: `the memory has no ${name} yet` });

/** Why the local copy of a brief must stay, or null: it is newer, or a person wrote one of its two files. */
function keepBrief({ markdown, json }, brief, now, own) {
  const text = localText(markdown);
  const date = text && markerDate(text);
  if (text?.trim() && !date) return `kept ${markdown}: it is not a generated brief`;
  if (date && isPast(date, now) && Date.parse(date) > Date.parse(brief.generated_at)) return `kept ${markdown}: it is newer than the memory`;
  return !own && localText(json)?.trim() && !localJson(json, briefErrors) ? `kept ${json}: it is not a generated brief, so ${markdown} was not written either` : null;
}

async function pullBrief(store, paths, limits) {
  const saved = await store.read("", "brief.json", (doc) => briefErrors(doc, limits));
  if (!saved) return absent("brief");
  const { brief, warnings } = publishedBrief(saved, limits, rankItems);
  const files = [];
  const kept = [];
  for (const [index, path] of paths.briefs.entries()) {
    const reason = keepBrief(path, brief, limits.now, index === 0);
    if (reason) {
      kept.push(reason);
      continue;
    }
    saveLocal(path.json, `${JSON.stringify(brief, null, 2)}\n`);
    saveLocal(path.markdown, briefMarkdown(brief, { bounded: true }));
    files.push(path.json, path.markdown);
  }
  return { status: files.length ? "ok" : "kept", paths: files, generated_at: brief.generated_at, valid_until: brief.valid_until, warnings, ...(kept.length ? { reason: kept.join("; ") } : {}) };
}

/** The saved registry wins unless the local one continues it. A local one that went another way is set aside. */
async function pullRegistry(store, paths, now) {
  const errorsOf = (doc) => registryErrors(doc, now);
  const saved = await store.read("", "registry.json", errorsOf);
  if (!saved) return absent("registry");
  const path = paths.registry;
  const text = `${JSON.stringify(saved, null, 2)}\n`;
  const known = { competitors: saved.competitors.length };
  if (existsSync(path)) {
    const local = localJson(path, errorsOf);
    if (local && local.updated_at !== saved.updated_at && continues(local, saved)) return { status: "kept", paths: [], ...known, reason: `kept ${path}: it continues the registry of the memory` };
    const earlier = local && local.updated_at !== saved.updated_at && continues(saved, local);
    if (!earlier && JSON.stringify(local) !== JSON.stringify(saved)) {
      const aside = path.replace(/\.json$/, `.set-aside-${now.toISOString().replace(/[-:]|\.\d+/g, "")}.json`);
      renameSync(path, aside);
      saveLocal(path, text);
      return { status: "ok", paths: [path], ...known, set_aside: aside, reason: `used the registry of the memory; the local one ${local ? "does not continue it" : "is not valid"} and is now ${aside}` };
    }
  }
  saveLocal(path, text);
  return { status: "ok", paths: [path], ...known };
}

async function pullLearnings(store, paths, week) {
  const errorsOf = learningsErrorsAt(week);
  const learnings = await store.read("", "learnings.json", errorsOf);
  if (!learnings) return absent("learnings");
  const path = paths.learnings;
  const local = localJson(path, errorsOf);
  const result = { count: learnings.learnings.length, warnings: staleness(learnings, week) };
  if (local && weekIndex(local.week) > weekIndex(learnings.week)) return { status: "kept", paths: [], ...result, reason: `kept ${path}: it is newer than the memory` };
  saveLocal(path, `${JSON.stringify(cleanLearnings(learnings), null, 2)}\n`);
  return { status: "ok", paths: [path], ...result };
}

/** Downloads what the watch and the plan read, checked like on push. A local file is replaced only by a valid one. */
export function pull(store, { params, claims, root, now, week, only = PULL_PARTS }) {
  const paths = localPaths(params, root);
  const limits = briefLimits(params, { claims, story: storyProfile(params), now });
  const parts = { brief: () => pullBrief(store, paths, limits), registry: () => pullRegistry(store, paths, now), learnings: () => pullLearnings(store, paths, week) };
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
    const failed = ["unavailable", "incomplete", "conflict"].includes(result.status) || (["push", "record"].includes(command) && result.status === "missing");
    for (const line of [...((failed || result.status === "missing") && result.reason ? [result.reason] : []), ...(result.warnings ?? [])]) err.write(`social-memory: ${line}\n`);
    return failed && !["learnings", "pull"].includes(command) ? 3 : 0;
  };
  let params;
  let config;
  let week;
  let now;
  let doc = null;
  let paths = null;
  try {
    params = readProfileConfig(value("profile"));
    config = memoryConfig(params);
    now = value("now") ? new Date(value("now")) : new Date();
    if (Number.isNaN(now.getTime())) throw new MemoryError("--now must be an ISO date");
    week = value("week") ?? weekOf(now, params.timezone);
    if (weekIndex(week) === null) throw new MemoryError("--week must be an ISO week (YYYY-Www)");
    if (config.enabled && ["push", "pull", "record"].includes(command)) paths = localPaths(params, root);
    const input = { record: value("file") ?? (existsSync(paths?.weekly ?? "") ? paths.weekly : null), experiments: value("manifest") }[command];
    if (input) doc = parse(readFileSync(input, "utf8"), command === "record" ? (weekly) => recordErrors(weekly, { now, week, own: Boolean(value("file")) }) : (manifest) => (Array.isArray(manifest?.items) ? [] : ["is not a batch manifest"]), input);
  } catch (error) {
    err.write(`${error.message}\n`);
    return 1;
  }
  if (command === "config") return print({ status: config.enabled ? "ok" : "disabled", config });
  if (!config.enabled && command !== "learnings") return print({ status: "disabled", reason: "the profile sets no social_memory" });
  try {
    if (command === "record" && !doc) return print({ status: "missing", reason: `nothing to record: ${paths.weekly} does not exist, so the watch built no brief` });
    // A workflow may have pulled the file for an agent that has no Drive credentials.
    const local = command === "learnings" && value("out") && config.enabled && !env.GOOGLE_DRIVE_REFRESH_TOKEN ? localJson(value("out"), learningsErrorsAt(week)) : null;
    if (local) {
      saveLocal(value("out"), `${JSON.stringify(cleanLearnings(local), null, 2)}\n`);
      return print({ status: "ok", path: value("out"), count: local.learnings.length, source: "local", week: local.week, warnings: [`no Drive credentials: used the local learnings of ${local.week}`, ...staleness(local, week)] });
    }
    if (command === "learnings" && value("out")) rmSync(value("out"), { force: true });
    if (!config.enabled) return print({ status: "disabled", reason: "the profile sets no social_memory" });
    const store = await MemoryStore.open(config, { env, fetchImpl });
    if (command === "record") return print(await record(store, doc));
    if (command === "rebuild") return print(await rebuild(store, { week, config, timeZone: params.timezone }));
    if (command === "experiments") return print(await recordExperiments(store, doc));
    const claims = ["push", "pull"].includes(command) ? allowedClaims(readFileSync(value("profile"), "utf8")) : [];
    if (command === "push") return print(await push(store, { params, claims, root, now }));
    if (command === "pull") return print(await pull(store, { params, claims, root, now, week, only }));
    const found = await store.read("", "learnings.json", learningsErrorsAt(week));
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
