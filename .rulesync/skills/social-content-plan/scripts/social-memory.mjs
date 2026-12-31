#!/usr/bin/env node
// Social memory: what the social agents learned, kept in a Drive folder the app created (scope drive.file) between
// runs. Weekly files are append-only; the learnings are rebuilt from them by this code, never by a model.
// Off unless the profile's Parameters set social_memory. Formats: references/social-memory.md.
// Usage:
//   social-memory.mjs config --profile <md>
//   social-memory.mjs record --profile <md> --file <weekly.json>
//   social-memory.mjs rebuild --profile <md> [--week YYYY-Www] [--now ISO]
//   social-memory.mjs learnings --profile <md> [--out <file>]
//   social-memory.mjs experiments --profile <md> --manifest <manifest.json>
// Prints one JSON object with a status. Exit codes: 0 done, or the memory is off, missing, or unreadable (the status
// says which, so a scheduled run goes on); 1 invalid profile or input file; 2 usage.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
export const MEMORY_DEFAULTS = { drive_folder: null, confirm_items: 5, expire_weeks: 8, explore_share: 0.3 };
export const ANATOMY_KEYS = ["hook_type", "pain", "turn", "demonstration", "offer", "call_to_action", "length"];
/** Below this many comparable items a baseline is a small sample: shown as such, and never evidence of a learning. */
export const SMALL_SAMPLE = 5;
/** Days in which a post gets half of its engagement; younger than MIN_AGE_DAYS counts as that age. */
export const HALF_LIFE_DAYS = 2;
export const MIN_AGE_DAYS = 1;
const EVIDENCE_MAX = 20;
const DAY = 86400000;
const KEBAB = /^[a-z0-9][a-z0-9-]*$/;

export class MemoryError extends Error {}

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isText = (value) => typeof value === "string" && Boolean(value.trim());
const hasMetrics = (item) => Object.values(item.metrics ?? {}).some(Number.isFinite);
const round = (value) => Math.round(value * 100) / 100;

/** The profile's social_memory settings with defaults. enabled is false, and nothing else applies, without the key. */
export function memoryConfig(params) {
  const raw = params?.social_memory;
  if (raw === undefined || raw === null) return { enabled: false, ...MEMORY_DEFAULTS };
  if (!isObject(raw)) throw new MemoryError("social_memory must be {drive_folder, confirm_items, expire_weeks, explore_share}");
  const config = { ...MEMORY_DEFAULTS, ...raw };
  const errors = Object.keys(raw).filter((key) => !Object.hasOwn(MEMORY_DEFAULTS, key)).map((key) => `social_memory: unknown property ${key} (${Object.keys(MEMORY_DEFAULTS).join(", ")})`);
  if (!isText(config.drive_folder) || !config.drive_folder.split("/").some(isText)) errors.push("social_memory.drive_folder is required (a Drive folder path, for example <Project>/memory)");
  for (const key of ["confirm_items", "expire_weeks"]) if (!Number.isInteger(config[key]) || config[key] < 1) errors.push(`social_memory.${key} must be a whole number, 1 or more`);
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
 * publication date, or an account are never ranked. Items with a `week` (of publication) are compared with those less than `weeks` away.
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
    const share = ageShare((Date.parse(item.measured_at) - Date.parse(item.published_at)) / DAY);
    entry.values = Object.fromEntries(Object.entries(item.metrics).filter(([, value]) => Number.isFinite(value)).map(([name, value]) => [name, value / share]));
    entry.week = weekIndex(item.week);
    entry.key = JSON.stringify([item.account, item.network, item.format]);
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

function itemErrors(item, index, kind) {
  if (!isObject(item)) return [`items[${index}]: must be an object`];
  const where = `items[${index}]${isText(item.id) ? ` (${item.id})` : ""}`;
  const errors = ["id", "network", "format", ...(kind === "competitors" ? ["account"] : [])].filter((key) => !isText(item[key])).map((key) => `${where}: ${key} is required`);
  if (!Number.isFinite(Date.parse(item.measured_at ?? ""))) errors.push(`${where}: measured_at must be a date`);
  if (item.published_at != null && !Number.isFinite(Date.parse(item.published_at))) errors.push(`${where}: published_at must be a date or null`);
  if (!isObject(item.metrics) || Object.values(item.metrics).some((value) => value !== null && !(Number.isFinite(value) && value >= 0))) errors.push(`${where}: metrics must be {<name>: <number 0 or more, or null>}`);
  for (const key of LEARNING_TYPES) if (item[key] != null && !(typeof item[key] === "string" && KEBAB.test(item[key]))) errors.push(`${where}: ${key} must be an id of the profile or null`);
  if (item.anatomy != null && !isObject(item.anatomy)) errors.push(`${where}: anatomy must be an object or null`);
  return errors;
}

/** Errors of a weekly file: {schema_version, kind, week, items}. */
export function weeklyErrors(doc) {
  if (!isObject(doc)) return ["must be {schema_version, kind, week, items}"];
  if (doc.schema_version !== MEMORY_SCHEMA) return [`schema_version must be ${MEMORY_SCHEMA} (got ${JSON.stringify(doc.schema_version)})`];
  const errors = [];
  if (!MEMORY_KINDS.includes(doc.kind)) errors.push(`kind must be ${MEMORY_KINDS.join(" or ")}`);
  if (weekIndex(doc.week) === null) errors.push("week must be an ISO week (YYYY-Www)");
  if (!Array.isArray(doc.items)) return [...errors, "items must be a list"];
  errors.push(...doc.items.flatMap((item, index) => itemErrors(item, index, doc.kind)));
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
  return sample >= config.confirm_items && lift > 1 ? "confirmed" : "candidate";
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
 * week confirmed is not a learning. An item belongs to the week it was published, or first recorded without a date, so
 * measuring an old post again never renews a learning. An item measured in several weeks counts once, with its latest measurement that has a metric.
 */
export function buildLearnings(files, { week, config, timeZone = "UTC", warnings = [] }) {
  const learnings = [];
  const sources = {};
  for (const kind of MEMORY_KINDS) {
    const weekly = files.filter((file) => file.kind === kind && weekIndex(file.week) <= weekIndex(week)).sort((a, b) => a.week.localeCompare(b.week));
    const latest = new Map();
    for (const file of weekly) for (const item of file.items) {
      const before = latest.get(item.id);
      const measured = before && hasMetrics(before) && !hasMetrics(item) ? before : item;
      const merged = { ...measured, account: item.account ?? kind, recorded: before?.recorded ?? file.week };
      for (const key of ["published_at", ...LEARNING_TYPES]) merged[key] = item[key] ?? before?.[key] ?? null;
      latest.set(item.id, { ...merged, week: publishedWeek(merged, merged.recorded, timeZone) });
    }
    const items = [...latest.values()].sort((a, b) => b.week.localeCompare(a.week) || a.id.localeCompare(b.id));
    const lifts = rankItems(items, { weeks: config.expire_weeks });
    const ranked = items.map((item, index) => ({ ...item, ...lifts[index] })).filter((item) => item.lift !== null && !item.small_sample);
    sources[kind] = { weeks: new Set(weekly.map((file) => file.week)).size, items: items.length, ranked: ranked.length };
    for (const type of LEARNING_TYPES) for (const key of [...new Set(ranked.map((item) => item[type]).filter(Boolean))].sort()) {
      const own = ranked.filter((item) => item[type] === key);
      const confirming = [...new Set(own.map((item) => item.week))].filter((at) => median(own.filter((item) => item.week === at).map((item) => item.lift)) > 1).sort();
      if (!confirming.length) continue;
      const learning = { sample: own.length, lift: round(median(own.map((item) => item.lift))), first_confirmed: confirming[0], last_confirmed: confirming.at(-1) };
      learnings.push({ id: `${kind}:${type}:${key}`, source: kind, type, key, status: statusOf(learning, week, config), ...learning, evidence: own.slice(0, EVIDENCE_MAX).map((item) => item.id) });
    }
  }
  learnings.sort((a, b) => LEARNING_STATUSES.indexOf(a.status) - LEARNING_STATUSES.indexOf(b.status) || b.lift - a.lift || a.id.localeCompare(b.id));
  return { schema_version: MEMORY_SCHEMA, week, thresholds: { confirm_items: config.confirm_items, expire_weeks: config.expire_weeks }, sources, learnings, warnings };
}

/** Errors of a learnings file. */
export function learningsErrors(doc) {
  if (!isObject(doc) || !Array.isArray(doc.learnings)) return ["must be {schema_version, week, learnings}"];
  if (doc.schema_version !== MEMORY_SCHEMA) return [`schema_version must be ${MEMORY_SCHEMA} (got ${JSON.stringify(doc.schema_version)})`];
  return doc.learnings.flatMap((entry, index) => {
    const valid = isObject(entry) && isText(entry.id) && MEMORY_KINDS.includes(entry.source) && LEARNING_TYPES.includes(entry.type) && typeof entry.key === "string" && KEBAB.test(entry.key) && LEARNING_STATUSES.includes(entry.status) && Number.isFinite(entry.lift) && Number.isFinite(entry.sample) && weekIndex(entry.last_confirmed) !== null;
    return valid ? [] : [`learnings[${index}]: must have id, source (${MEMORY_KINDS.join(", ")}), type (${LEARNING_TYPES.join(", ")}), key, status, lift, sample, and last_confirmed`];
  });
}

/**
 * The learnings a plan of `week` may follow, one per pain and structure: {pain: Map, structure: Map}, or null when none
 * is active. Expiry is checked again at the planned week. Confirmed wins over candidate, then own results over
 * competitors.
 */
export function activeLearnings(doc, { week, config }) {
  const active = { pain: new Map(), structure: new Map() };
  const strength = (entry) => (entry.status === "confirmed" ? 2 : 0) + (entry.source === "own-results" ? 1 : 0);
  for (const entry of doc?.learnings ?? []) {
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
  return doc.schema_version === MEMORY_SCHEMA ? [] : [`schema_version must be ${MEMORY_SCHEMA} (got ${JSON.stringify(doc.schema_version)})`];
}

// ---------- Drive ----------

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

  /** Files of the memory folder or one of its subfolders, or null when the folder does not exist. */
  async files(folder = "") {
    let parent = "root";
    for (const name of `${this.root}/${folder}`.split("/").map((segment) => segment.trim()).filter(Boolean)) {
      const found = await this.drive.findFolder(name, parent);
      if (!found) return null;
      parent = found.id;
    }
    return (await this.drive.children(parent)).filter((file) => file.mimeType !== FOLDER_MIME);
  }

  async text(file) {
    const dir = mkdtempSync(join(tmpdir(), "social-memory-"));
    try {
      return readFileSync(await this.drive.download(file.id, join(dir, "file.json")), "utf8");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  /** A JSON file by name, or null. Two files with the name are refused: a write would update only one of them. */
  async read(folder, name, errorsOf) {
    const found = ((await this.files(folder)) ?? []).filter((file) => file.name === name);
    const where = [folder, name].filter(Boolean).join("/");
    if (found.length > 1) throw new MemoryError(`${where}: the folder has ${found.length} files with this name; keep one`);
    return found.length ? parse(await this.text(found[0]), errorsOf, where) : null;
  }

  async write(folder, name, doc) {
    const parent = await this.drive.ensurePath(`${this.root}/${folder}`);
    const dir = mkdtempSync(join(tmpdir(), "social-memory-"));
    try {
      const path = join(dir, name);
      writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`);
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

/** Rebuilds learnings.json from every weekly file. A file with invalid content is left out and reported. */
export async function rebuild(store, { week, config, timeZone }) {
  const files = [];
  const warnings = [];
  let found = false;
  for (const kind of MEMORY_KINDS) {
    const weekly = ((await store.files(kind)) ?? []).filter((file) => weekIndex(file.name.replace(/\.json$/, "")) !== null).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    for (const file of weekly) {
      found = true;
      const where = `${kind}/${file.name}`;
      const text = await store.text(file);
      try {
        const doc = parse(text, weeklyErrors, where);
        if (doc.kind !== kind || `${doc.week}.json` !== file.name) throw new MemoryError(`${where}: holds ${doc.kind} of ${doc.week}`);
        files.push(doc);
      } catch (error) {
        if (!(error instanceof MemoryError)) throw error;
        warnings.push(`left out ${error.message}`);
      }
    }
  }
  if (!found) return { status: "missing", reason: "the memory has no weekly file yet", warnings };
  const doc = buildLearnings(files, { week, config, timeZone, warnings });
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

const USAGE = "usage: social-memory.mjs config --profile <md> | record --profile <md> --file <weekly.json> | rebuild --profile <md> [--week YYYY-Www] [--now ISO] | learnings --profile <md> [--out <file>] | experiments --profile <md> --manifest <manifest.json>\n";

export async function main(argv, { out = process.stdout, err = process.stderr, env = process.env, fetchImpl = fetch } = {}) {
  const [command] = argv;
  const value = (name) => {
    const index = argv.indexOf(`--${name}`);
    return index >= 0 && !argv[index + 1]?.startsWith("--") ? argv[index + 1] : undefined;
  };
  const input = { record: "file", experiments: "manifest" }[command];
  if (!["config", "record", "rebuild", "learnings", "experiments"].includes(command) || !value("profile") || (input && !value(input))) {
    err.write(USAGE);
    return 2;
  }
  const print = (result) => {
    out.write(`${JSON.stringify({ command, ...result }, null, 2)}\n`);
    return 0;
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
    if (input) doc = parse(readFileSync(value(input), "utf8"), command === "record" ? weeklyErrors : (manifest) => (Array.isArray(manifest?.items) ? [] : ["is not a batch manifest"]), value(input));
  } catch (error) {
    err.write(`${error.message}\n`);
    return 1;
  }
  if (command === "config") return print({ status: config.enabled ? "ok" : "disabled", config });
  if (command === "learnings" && value("out")) rmSync(value("out"), { force: true });
  if (!config.enabled) return print({ status: "disabled", reason: "the profile sets no social_memory" });
  try {
    const store = await MemoryStore.open(config, { env, fetchImpl });
    if (command === "record") return print(await record(store, doc));
    if (command === "rebuild") return print(await rebuild(store, { week, config, timeZone: params.timezone }));
    if (command === "experiments") return print(await recordExperiments(store, doc));
    const learnings = await store.read("", "learnings.json", learningsErrors);
    if (!learnings) return print({ status: "missing", reason: "the memory has no learnings.json yet: plan without it" });
    if (!value("out")) return print({ status: "ok", learnings });
    mkdirSync(dirname(value("out")), { recursive: true });
    writeFileSync(value("out"), `${JSON.stringify(learnings, null, 2)}\n`);
    return print({ status: "ok", path: value("out"), count: learnings.learnings.length });
  } catch (error) {
    return print({ status: "unavailable", reason: `the memory was not ${command === "learnings" ? "read" : "updated"}: ${error.message}` });
  }
}

if (isMain(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
