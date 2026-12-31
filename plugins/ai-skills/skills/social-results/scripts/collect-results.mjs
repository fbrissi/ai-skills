#!/usr/bin/env node
// Reads the results of our own published posts, 7 and 28 days after publication, and stores them in the social memory
// (kind own-results), so the next plan learns from them. Read-only on the platforms. References: platform-metrics.md
// and social-memory.md.
// Usage:
//   collect-results.mjs --profile <md> [--repo owner/name] [--manifest <manifest.json> ...] [--conversions <json>]
//                       [--out <weekly.json>] [--now ISO] [--dry-run]
// The published items come from the manifest markers of the review issues, or only from --manifest when given.
// Prints one JSON object: status ok, partial (a platform was skipped, a reading failed or was missed, or there is a warning;
// what nobody has to act on is in notes and does not count),
// disabled, unavailable, or incomplete (the readings are stored, but the learnings could not be rebuilt).
// Exit codes: 0 done, also when partial or disabled; 1 invalid profile, conversions, or manifest file, or --now; 2 usage;
// 3 the review issues or the memory could not be read, or the memory could not be written.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { missingCredentials, PLATFORMS, ReadError, scopesOf, secretsOf, usedCredentials } from "./platform-metrics.mjs";
import { itemLearnings } from "./social-learned.mjs";
import { isMain, isPublished, loadManifest, readProfileConfig } from "./social-manifest.mjs";
import { decodeMarker, hasMarker } from "./social-marker.mjs";
import { MEMORY_SCHEMA, memoryConfig, MemoryStore, rankItems, rebuild, record, weekIndex, weeklyErrors, weekOf } from "./social-memory.mjs";

/** Ages, in days, at which a post is read. */
export const READING_DAYS = [7, 28];
/**
 * How late a reading may be taken, so a weekly run that failed gets a second chance. The two windows never share an
 * ISO week, so the readings of a post always land in different weekly files.
 */
export const GRACE_DAYS = 14;
/** How long a reading whose window closed is reported as missed: two weekly runs. */
const MISSED_DAYS = 14;
const DAY = 86400000;
/** How far ahead of the clock --now may be, as in the memory commands. */
const CLOCK_MARGIN = 3600000;
/** Issues created earlier hold nothing due: the last window, plus the 30 days a platform may schedule ahead, plus review time. */
const ISSUE_LOOKBACK_DAYS = 120;
const KIND = "own-results";
const ITEM_ID = /^[a-z0-9][a-z0-9-]{0,80}$/;
const KEBAB = /^[a-z0-9][a-z0-9-]{0,63}$/;
const RESULTS_DEFAULTS = { paid_reads: [], conversions: null };

export class ResultsError extends Error {}

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** The profile's social_results settings with defaults. */
export function resultsConfig(params) {
  const raw = params?.social_results ?? {};
  if (!isObject(raw)) throw new ResultsError("social_results must be {paid_reads, conversions}");
  const config = { ...RESULTS_DEFAULTS, ...raw };
  const paid = Object.keys(PLATFORMS).filter((name) => PLATFORMS[name].paid);
  const errors = Object.keys(raw).filter((key) => !Object.hasOwn(RESULTS_DEFAULTS, key)).map((key) => `social_results: unknown property ${key} (${Object.keys(RESULTS_DEFAULTS).join(", ")})`);
  if (!Array.isArray(config.paid_reads) || config.paid_reads.some((name) => !paid.includes(name))) errors.push(`social_results.paid_reads must be a list of platforms that charge for reads (${paid.join(", ")})`);
  if (config.conversions !== null && (typeof config.conversions !== "string" || !config.conversions.trim())) errors.push("social_results.conversions must be the path of a JSON file");
  if (errors.length) throw new ResultsError(errors.join("\n"));
  return config;
}

// ---------- conversions ----------

const CAMPAIGN = /^[a-z0-9][a-z0-9_-]{0,80}$/;
/** An id, a phone or document number, or a token inside a campaign name: digits that go on past a date, or a long hex run. */
const looksPersonal = (text) => /\d(?:[_-]?\d){9,}/.test(text) || /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}/.test(text);

/**
 * Errors of a conversions file: {schema_version: 1, conversions: [{week, campaign, source?, count}]}. Only counts per
 * campaign and week are accepted. The messages name the entry and the field, never the value, which may be personal.
 */
export function conversionsErrors(doc) {
  if (!isObject(doc) || doc.schema_version !== 1 || !Array.isArray(doc.conversions)) return ["must be {schema_version: 1, conversions: [{week, campaign, source, count}]}"];
  const errors = Object.keys(doc).filter((key) => !["schema_version", "conversions"].includes(key)).map(() => "has a property that is not schema_version or conversions");
  const seen = new Set();
  doc.conversions.forEach((entry, index) => {
    const where = `conversions[${index}]`;
    if (!isObject(entry)) return void errors.push(`${where}: must be an object`);
    if (Object.keys(entry).some((key) => !["week", "campaign", "source", "count"].includes(key))) errors.push(`${where}: only week, campaign, source, and count are allowed; send aggregated counts, never a person's data`);
    if (weekIndex(entry.week) === null) errors.push(`${where}: week must be an ISO week (YYYY-Www)`);
    for (const key of ["campaign", ...(entry.source == null ? [] : ["source"])]) {
      if (typeof entry[key] !== "string" || !CAMPAIGN.test(entry[key])) errors.push(`${where}: ${key} must be a UTM value in lower case, with letters, digits, - and _ only`);
      else if (looksPersonal(entry[key])) errors.push(`${where}: ${key} looks like personal data (a long number or an id)`);
    }
    if (!Number.isInteger(entry.count) || entry.count < 0) errors.push(`${where}: count must be a whole number, 0 or more`);
    const key = JSON.stringify([entry.week, entry.campaign, entry.source ?? null]);
    if (seen.has(key)) errors.push(`${where}: repeats a week, campaign, and source; send one count for them`);
    seen.add(key);
  });
  return errors;
}

/** Conversions of a post's campaign from its publication week to the reading's, or null when the file has none. */
export function campaignConversions(post, conversions, week) {
  if (!post.campaign) return null;
  const rows = (conversions ?? []).filter((entry) => entry.campaign === post.campaign && (entry.source == null || entry.source === post.source) && weekIndex(entry.week) >= weekIndex(post.week) && weekIndex(entry.week) <= weekIndex(week));
  return rows.length ? { campaign: post.campaign, count: rows.reduce((sum, entry) => sum + entry.count, 0) } : null;
}

// ---------- published items ----------

function utm(link, key) {
  try {
    return new URL(link).searchParams.get(key);
  } catch {
    return null;
  }
}

function slotOf(at, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(at).map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday: parts.weekday.toLowerCase(), time: `${parts.hour}:${parts.minute}` };
}

/** The items of a manifest that are out: what the memory keeps about each, plus its platform post id. */
export function publishedItems(manifest, { now, timeZone = "UTC" }) {
  if (!Object.hasOwn(PLATFORMS, manifest?.platform) || !Array.isArray(manifest.items)) throw new ResultsError("is not a batch manifest");
  return manifest.items.filter((item) => ITEM_ID.test(item?.id ?? "") && isPublished(manifest, item.id, now)).flatMap((item) => {
    const state = manifest.state[item.id];
    const at = new Date(state.publish_at ?? state.at);
    if (Number.isNaN(at.getTime())) return [];
    return [{
      id: `${manifest.platform}:${item.id}`,
      platform: manifest.platform,
      status: state.status,
      post_id: state.remote_id ?? null,
      batch_id: manifest.batch_id ?? null,
      format: item.type,
      url: state.url ?? null,
      published_at: at.toISOString(),
      week: weekOf(at, timeZone),
      theme: item.id.replace(/^\d{4}-\d{2}-\d{2}-/, ""),
      slot: slotOf(at, manifest.timezone ?? timeZone),
      pain: KEBAB.test(item.pain ?? "") ? item.pain : null,
      strength: item.strength ?? null,
      structure: KEBAB.test(item.structure ?? "") ? item.structure : null,
      selection: item.selection ?? null,
      learnings: itemLearnings(item),
      campaign: utm(item.link, "utm_campaign"),
      source: utm(item.link, "utm_source"),
    }];
  });
}

/** The reading due for a post at `now` (7 or 28), or null. */
export function dueReading(post, now) {
  const age = (now.getTime() - Date.parse(post.published_at)) / DAY;
  return READING_DAYS.find((days) => age >= days && age < days + GRACE_DAYS) ?? null;
}

/** The readings of a post whose window closed in the last MISSED_DAYS days. */
function closedReadings(post, now) {
  const late = (now.getTime() - Date.parse(post.published_at)) / DAY - GRACE_DAYS;
  return READING_DAYS.filter((days) => late >= days && late < days + MISSED_DAYS);
}

/** Why a due post cannot be read at all, or null. */
function unreadable(post) {
  if (post.platform === "instagram" && post.format === "story") return "Instagram gives story metrics for 24 hours only";
  if (post.status === "manual") return "published by hand, so there is no post id";
  if (!post.post_id) return "the publisher recorded no post id";
  return PLATFORMS[post.platform].post.test(post.post_id) ? null : "the recorded post id is not one of this platform";
}

/** Whether a user can write to the repository, asked once each. A custom role counts by its base permission. */
function writerCheck({ repo, headers, fetchImpl, api }) {
  const known = new Map();
  const ask = async (login) => {
    const response = await fetchImpl(`${api}/repos/${repo}/collaborators/${encodeURIComponent(login)}/permission`, { headers });
    if (response.status === 404) return false;
    if (!response.ok) throw new ResultsError(`GitHub API ${response.status} checking who can write to ${repo}`);
    const { role_name, permission } = await response.json();
    return ["admin", "write"].includes(permission) || ["admin", "maintain", "write"].includes(role_name);
  };
  return async (login) => {
    if (!login) return false;
    if (!known.has(login)) known.set(login, await ask(login));
    return known.get(login);
  };
}

/** Manifests in the markers of the review issues, newest first. Only issues opened by a bot or a writer count. */
export async function issueManifests({ repo, token, label, now, fetchImpl, api = "https://api.github.com" }) {
  const manifests = [];
  const notes = [];
  const ignored = [];
  const unreadable = [];
  const headers = { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" };
  const isWriter = writerCheck({ repo, headers, fetchImpl, api });
  const oldest = now.getTime() - ISSUE_LOOKBACK_DAYS * DAY;
  for (let page = 1; ; page += 1) {
    const response = await fetchImpl(`${api}/repos/${repo}/issues?labels=${encodeURIComponent(label)}&state=all&sort=created&direction=desc&per_page=100&page=${page}`, { headers });
    if (!response.ok) throw new ResultsError(`GitHub API ${response.status} listing the issues of ${repo}`);
    const issues = await response.json();
    for (const issue of issues) {
      if (issue.pull_request || Date.parse(issue.created_at) < oldest) continue;
      if (!hasMarker(issue.body)) continue;
      if (issue.user?.type !== "Bot" && !(await isWriter(issue.user?.login))) {
        notes.push(`issue ${issue.number}: ignored, because its author has no write access`);
        ignored.push(`issue ${issue.number}`);
        continue;
      }
      try {
        manifests.push({ where: `issue ${issue.number}`, manifest: decodeMarker(issue.body) });
      } catch {
        notes.push(`issue ${issue.number}: its manifest marker could not be read`);
        unreadable.push(`issue ${issue.number}`);
      }
    }
    if (issues.length < 100 || Date.parse(issues.at(-1).created_at) < oldest) return { manifests, notes, ignored, unreadable };
  }
}

// ---------- reading ----------

/**
 * Results by post id, and why posts were skipped with the platform: no credential, a refused token, or no permission
 * for anything. A permission error on some posts only is a failure of those posts.
 */
async function readPlatform(platform, posts, { env, fetchImpl, now, paidReads }) {
  const { read, paid } = PLATFORMS[platform];
  const scopes = scopesOf(platform, posts);
  const skip = (reason, needs, count = posts.length) => ({ platform, posts: count, reason, needs });
  const none = (extra) => ({ results: new Map(), warnings: [], notes: [], ...extra });
  if (paid && !paidReads.includes(platform)) return none({ notes: [`${platform}: ${posts.length} post(s) not read, because this platform charges for each post read; allow it with social_results.paid_reads: ["${platform}"]`] });
  const missing = missingCredentials(platform, env);
  if (missing.length) return none({ skipped: skip(`not set: ${missing.join(", ")}`, [...missing, ...scopes]) });
  const ctx = { env, fetchImpl, now, secrets: secretsOf(env), warnings: [], notes: [], paid: {}, stop: null };
  let results;
  try {
    results = await read(posts, ctx);
  } catch (error) {
    if (!(error instanceof ReadError)) throw error;
    results = new Map(posts.map((post) => [post.id, { error: error.message, kind: error.kind }]));
  }
  const anyRead = [...results.values()].some((result) => result.metrics);
  const refused = [...results].filter(([, { kind }]) => kind === "token" || (kind === "scope" && !anyRead));
  for (const [id] of refused) results.delete(id);
  const needs = refused.some(([, { kind }]) => kind === "token") ? [...usedCredentials(platform, env), ...scopes] : scopes;
  return { results, scopes, warnings: ctx.warnings, notes: ctx.notes, paid: ctx.paid, skipped: refused.length ? skip(`credential or scope refused: ${refused[0][1].error}`, needs, refused.length) : null };
}

/** Lift over the median of the same platform and format, in the same reading (7 or 28 days). */
export function compare(fresh, recorded, { expireWeeks, timeZone }) {
  const own = (item) => ({ ...item, account: KIND, week: weekOf(new Date(item.published_at), timeZone) });
  const known = recorded.filter((item) => !fresh.some((entry) => entry.id === item.id && entry.reading_days === item.reading_days));
  return fresh.map((item) => {
    const { id, ...comparison } = rankItems([item, ...known, ...fresh.filter((entry) => entry !== item)].filter((entry) => entry.reading_days === item.reading_days && entry.published_at).map(own), { weeks: expireWeeks })[0];
    return { ...item, comparison };
  });
}

/** Every reading the memory has of our own posts. An invalid weekly file is reported and left out. */
export async function recordedReadings(store) {
  const items = [];
  const warnings = [];
  for (const file of (await store.folder(KIND))?.files ?? []) {
    if (weekIndex(file.name.replace(/\.json$/, "")) === null) continue;
    const text = await store.text(file);
    let doc = null;
    try {
      doc = JSON.parse(text);
    } catch {
      doc = null;
    }
    if (doc && !weeklyErrors(doc).length) items.push(...doc.items);
    else warnings.push(`${KIND}/${file.name} is not a valid weekly file; its readings were not compared`);
  }
  return { items, warnings };
}

/** Reads what is due and returns the week's items with what was skipped and what failed. */
export async function collect(posts, { recorded, conversions, env, fetchImpl, now, paidReads, expireWeeks, timeZone, dryRun = false }) {
  const done = new Set(recorded.map((item) => `${item.id}@${item.reading_days}`));
  const due = posts.map((post) => ({ ...post, reading_days: dueReading(post, now) })).filter((post) => post.reading_days && !done.has(`${post.id}@${post.reading_days}`));
  const skippedPosts = due.map((post) => ({ id: post.id, reading_days: post.reading_days, reason: unreadable(post) })).filter(({ reason }) => reason);
  const readable = due.filter((post) => !unreadable(post));
  const missed = posts.filter((post) => !unreadable(post) && (!PLATFORMS[post.platform].paid || paidReads.includes(post.platform)))
    .flatMap((post) => closedReadings(post, now).map((days) => ({ id: post.id, reading_days: days }))).filter((entry) => !done.has(`${entry.id}@${entry.reading_days}`));
  const report = { due: due.map(({ id, reading_days }) => ({ id, reading_days })), skipped_platforms: [], skipped_posts: skippedPosts, missed, failed: [], paid: {}, warnings: [], notes: [] };
  if (dryRun) return { ...report, items: [] };
  const week = weekOf(now, timeZone);
  const fresh = [];
  for (const platform of Object.keys(PLATFORMS)) {
    const group = readable.filter((post) => post.platform === platform);
    if (!group.length) continue;
    const { results, scopes, skipped, warnings, notes, paid } = await readPlatform(platform, group, { env, fetchImpl, now, paidReads });
    if (skipped) report.skipped_platforms.push(skipped);
    if (paid && Object.keys(paid).length) report.paid[platform] = paid;
    report.warnings.push(...warnings);
    report.notes.push(...notes);
    for (const post of group) {
      const result = results.get(post.id);
      if (!result) continue;
      if (result.error) {
        report.failed.push({ id: post.id, reading_days: post.reading_days, reason: result.error, ...(result.kind === "scope" ? { needs: scopes } : {}) });
        continue;
      }
      const { platform: network, status, post_id, week: publishedWeek, campaign, source, ...kept } = post;
      fresh.push({ ...kept, network, post_id, measured_at: now.toISOString(), metrics: result.metrics, conversions: campaignConversions(post, conversions, week) });
    }
  }
  return { ...report, items: compare(fresh, recorded, { expireWeeks, timeZone }) };
}

// ---------- command ----------

const FLAGS = ["profile", "repo", "manifest", "conversions", "out", "now", "dry-run"];
const USAGE = "usage: collect-results.mjs --profile <md> [--repo owner/name] [--manifest <manifest.json> ...] [--conversions <json>] [--out <weekly.json>] [--now ISO] [--dry-run]\n";

function parseArgs(argv) {
  const flags = {};
  for (let at = 0; at < argv.length; at += 1) {
    const name = argv[at].replace(/^--/, "");
    if (!argv[at].startsWith("--") || !FLAGS.includes(name)) return null;
    const values = [];
    while (argv[at + 1] !== undefined && !argv[at + 1].startsWith("--")) values.push(argv[(at += 1)]);
    if (name === "dry-run" ? values.length : name === "manifest" ? !values.length : values.length !== 1) return null;
    flags[name] = name === "dry-run" ? true : name === "manifest" ? [...(flags.manifest ?? []), ...values] : values[0];
  }
  return flags.profile ? flags : null;
}

/** The conversions of a file, {status, entries}. A file that does not exist is reported; an invalid one is an error. */
function readConversions(path) {
  if (!path) return { status: "off", entries: null };
  if (!existsSync(path)) return { status: "missing", entries: null };
  let doc;
  try {
    doc = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new ResultsError(`${path}: invalid JSON`);
  }
  const errors = conversionsErrors(doc);
  if (errors.length) throw new ResultsError(`${path}: rejected:\n- ${errors.join("\n- ")}`);
  return { status: "ok", entries: doc.conversions };
}

export async function main(argv, { out = process.stdout, err = process.stderr, env = process.env, fetchImpl = fetch, clock = Date.now } = {}) {
  const flags = parseArgs(argv);
  if (!flags) {
    err.write(USAGE);
    return 2;
  }
  const print = (result, code = 0) => {
    out.write(`${JSON.stringify(result, null, 2)}\n`);
    return code;
  };
  const unavailable = (reason, extra = {}) => {
    err.write(`warning: ${reason}\n`);
    return print({ status: "unavailable", reason, ...extra }, 3);
  };
  let params;
  let memory;
  let settings;
  let now;
  let conversions;
  let sources = null;
  try {
    params = readProfileConfig(flags.profile);
    memory = memoryConfig(params);
    settings = resultsConfig(params);
    now = flags.now ? new Date(flags.now) : new Date();
    if (Number.isNaN(now.getTime())) throw new ResultsError("--now must be an ISO date");
    if (!flags["dry-run"] && now.getTime() > clock() + CLOCK_MARGIN) throw new ResultsError("--now is in the future; only --dry-run may look ahead");
    conversions = readConversions(flags.conversions ?? settings.conversions);
    if (flags.manifest) sources = { manifests: flags.manifest.map((path) => ({ where: path, manifest: loadManifest(path) })), notes: [], ignored: [], unreadable: [] };
  } catch (error) {
    err.write(`${error.message}\n`);
    return 1;
  }
  if (!memory.enabled) return print({ status: "disabled", reason: "the profile sets no social_memory" });
  const timeZone = params.timezone ?? "UTC";
  const week = weekOf(now, timeZone);
  if (!sources) {
    const token = env.GH_TOKEN || env.GITHUB_TOKEN;
    const repo = flags.repo || env.GH_REPO || env.GITHUB_REPOSITORY;
    if (!token || !/^[\w.-]+\/[\w.-]+$/.test(repo ?? "")) return unavailable("set GH_TOKEN (or GITHUB_TOKEN) and GH_REPO (or GITHUB_REPOSITORY, or --repo owner/name) to read the review issues");
    try {
      sources = await issueManifests({ repo, token, label: params.review?.label ?? "marketing-content", now, fetchImpl });
    } catch (error) {
      return unavailable(`the review issues were not read: ${error.message}`);
    }
  }
  const warnings = conversions.status === "missing" ? ["the conversions file does not exist; results have no conversions"] : [];
  const notes = [...sources.notes];
  const unreadable = [...sources.unreadable];
  const posts = new Map();
  for (const { where, manifest } of sources.manifests) {
    try {
      for (const post of publishedItems(manifest, { now, timeZone })) {
        if (posts.has(post.id)) notes.push(`${where}: ${post.id} is in more than one batch; the newest one counts`);
        else posts.set(post.id, post);
      }
    } catch (error) {
      (flags.manifest ? warnings : notes).push(`${where}: ${error.message}`);
      if (!flags.manifest) unreadable.push(where);
    }
  }
  const unused = [...sources.ignored, ...unreadable].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (unused.length && unused.length === sources.manifests.length + sources.ignored.length + sources.unreadable.length) warnings.push(`no review issue could be used: ${unused.join(", ")}`);
  else if (unreadable.length) warnings.push(`the marker of a trusted author could not be read: ${unreadable.join(", ")}`);
  let store;
  let recorded;
  try {
    store = await MemoryStore.open(memory, { env, fetchImpl });
    recorded = await recordedReadings(store);
  } catch (error) {
    return unavailable(`the memory was not read: ${error.message}`);
  }
  warnings.push(...recorded.warnings);
  const { items, ...report } = await collect([...posts.values()], { recorded: recorded.items, conversions: conversions.entries, env, fetchImpl, now, paidReads: settings.paid_reads, expireWeeks: memory.expire_weeks, timeZone, dryRun: flags["dry-run"] });
  report.warnings.unshift(...warnings);
  report.notes.unshift(...notes);
  const weekly = { schema_version: MEMORY_SCHEMA, kind: KIND, week, items };
  const result = { week, published: posts.size, ...report, conversions: conversions.status, results: items.map(({ id, reading_days, metrics, comparison, conversions: counts }) => ({ id, reading_days, metrics, comparison, conversions: counts })) };
  if (flags["dry-run"]) return print({ status: "ok", dry_run: true, ...result });
  try {
    const errors = items.length ? weeklyErrors(weekly) : [];
    if (errors.length) throw new ResultsError(errors.join("; "));
    if (flags.out) {
      mkdirSync(dirname(flags.out), { recursive: true });
      writeFileSync(flags.out, `${JSON.stringify(weekly, null, 2)}\n`);
    }
    result.recorded = items.length ? await record(store, weekly) : { status: "unchanged", added: 0 };
    result.learnings = await rebuild(store, { week, config: memory, timeZone });
  } catch (error) {
    return unavailable(`the memory was not updated: ${error.message}`, result);
  }
  if (result.learnings.status === "incomplete") {
    err.write(`warning: ${result.learnings.reason}\n`);
    return print({ status: "incomplete", reason: result.learnings.reason, ...result }, 3);
  }
  result.warnings.push(...(result.learnings.warnings ?? []).filter((text) => !result.warnings.includes(text)));
  const partial = result.skipped_platforms.length || result.failed.length || result.missed.length || result.warnings.length;
  if (partial) err.write(`warning: partial results: ${result.skipped_platforms.length} platform(s) skipped, ${result.failed.length} reading(s) failed, ${result.missed.length} reading(s) missed, ${result.warnings.length} warning(s)\n`);
  return print({ status: partial ? "partial" : "ok", ...result });
}

if (isMain(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
