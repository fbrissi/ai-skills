#!/usr/bin/env node
// Deterministic Threads publisher for an approved social manifest. Threads has no scheduling API: each run publishes
// the next due item (one by default): images go to a public S3-compatible bucket, then a media container is created,
// polled until FINISHED, and published with threads_publish. The container id is saved (status unknown) before the
// publish call; a later run publishes the same container again, which Threads answers with the existing post when it
// already went out, so a post never goes out twice. Manual mode (--manual, or --profile with
// platforms.threads.publishing "manual") writes a ready-to-paste package instead. Never prints tokens or keys.
// Usage: publish-threads.mjs <manifest.json> [--execute] [--max N] [--item <id> [--repeat]] [--prefix <template>]
//        [--now ISO] [--poll-seconds N] [--timeout-seconds N] [--profile <profile.md>] [--manual] [--package-dir <dir>]
// --item <id> publishes that item now, whatever its date; on an item already out it prints "already published: <id>",
// and with --repeat posts it again as a new post appended to the item's state history ("repeat: <id> <url>").
// Env: THREADS_ACCESS_TOKEN, THREADS_USER_ID, optional THREADS_ACCESS_TOKEN_OUT (file that receives the refreshed
// token), THREADS_TOKEN_REFRESHED_AT (ISO time of the last refresh; under 24 hours skips it), THREADS_GRAPH_URL,
// THREADS_MEDIA_PREFIX, and for images the bucket: R2_ACCOUNT_ID or R2_ENDPOINT, R2_ACCESS_KEY_ID,
// R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_BASE_URL. Every --execute run refreshes the 60-day token when due.
import { readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { putObject, s3Config } from "./s3.mjs";
import { refreshIfDue, ThreadsClient, ThreadsError, threadsEnv } from "./threads.mjs";
import { alreadyPublished, composeText, findItem, isAiGenerated, isDone, isMain, isPublished, itemFlags, loadManifest, manualRequested, openRepeat, publishManual, recordState, repeatLine, settleRepeat, startRepeat, resolveMediaPath, saveManifest, validateManifest, zoneOffset } from "./social-manifest.mjs";

export const DEFAULT_PREFIX = "marketing/threads/{date}/{id}/";
export const MAX_ATTEMPTS = 3;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export class PublishError extends Error {}

function today(timeZone, now) {
  const offset = zoneOffset(timeZone, now);
  const sign = offset.startsWith("-") ? -1 : 1;
  const [hours, minutes] = offset.slice(1).split(":").map(Number);
  return new Date(now.getTime() + sign * (hours * 60 + minutes) * 60000).toISOString().slice(0, 10);
}

export const gaveUp = (manifest, id) => manifest.state?.[id]?.status === "failed" && (manifest.state[id].extra?.failed_attempts ?? 0) >= MAX_ATTEMPTS;

/**
 * Items due now, in manifest order: not done, and dated today or earlier (or publish_at passed when set). With
 * `item` (--item) only that item, whatever its date, unless it is already out.
 */
export function dueItems(manifest, now = new Date(), { item = null } = {}) {
  const day = today(manifest.timezone, now);
  return manifest.items.filter((entry) => {
    if (item) return entry.id === item && !isPublished(manifest, entry.id, now);
    if (isDone(manifest, entry.id)) return false;
    if (gaveUp(manifest, entry.id)) return false;
    if (entry.publish_at) return Date.parse(entry.publish_at) <= now.getTime();
    return entry.date <= day;
  });
}

export function mediaKey(prefix, item, path) {
  const folder = prefix.replaceAll("{date}", item.date).replaceAll("{id}", item.id).replace(/^\/+/, "");
  return `${folder.endsWith("/") ? folder : `${folder}/`}${basename(path)}`;
}

/** Threads' AI label goes on the top container (the carousel parent, never its children). */
const aiFlag = (item) => (isAiGenerated(item) ? { is_made_with_ai: "true" } : {});

/** Container fields: [children..., top] for a carousel, [top] otherwise. */
export function containerFields(item, urls, text) {
  if (item.type === "post") return { children: [], top: { media_type: "TEXT", text, ...aiFlag(item) } };
  if (item.type === "photo") return { children: [], top: { media_type: "IMAGE", image_url: urls[0], text, ...aiFlag(item) } };
  if (item.type === "carousel") return { children: urls.map((url) => ({ media_type: "IMAGE", image_url: url, is_carousel_item: "true" })), top: { media_type: "CAROUSEL", text, ...aiFlag(item) } };
  throw new PublishError(`${item.id}: unsupported type ${item.type}`);
}

async function waitReady(client, id, { pollMs, timeoutMs }) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { status, error_message: message } = await client.get(id, { fields: "status,error_message" });
    if (status === "FINISHED" || status === "PUBLISHED") return status;
    if (status === "ERROR" || status === "EXPIRED") throw new ThreadsError(`container ${id} ${status}${message ? `: ${message}` : ""}`);
    if (Date.now() > deadline) throw new ThreadsError(`container ${id} not ready after ${Math.round(timeoutMs / 1000)} s (${status})`);
    await sleep(pollMs);
  }
}

async function publishContainer(client, userId, creationId) {
  let published;
  try {
    published = await client.post(`${userId}/threads_publish`, { creation_id: creationId });
  } catch (error) {
    if (error.network || error.status >= 500) error.uncertain = true;
    throw error;
  }
  let permalink = null;
  try {
    permalink = (await client.get(published.id, { fields: "permalink" })).permalink ?? null;
  } catch {
    permalink = null;
  }
  return { remote_id: published.id, url: permalink, extra: { creation_id: creationId } };
}

/**
 * An item left unknown (threads_publish sent, no answer): its saved container is published again when it is
 * FINISHED or PUBLISHED (Threads returns the existing post for an already published container). Anything else
 * (ERROR, EXPIRED) redoes the item.
 */
async function resume(state, { client, userId, pollMs, timeoutMs }) {
  const creationId = state?.extra?.creation_id;
  if (!creationId) return null;
  try {
    await waitReady(client, creationId, { pollMs, timeoutMs });
  } catch (error) {
    if (error instanceof ThreadsError && !error.network && !error.status) return null;
    throw error;
  }
  return { ...(await publishContainer(client, userId, creationId)), media_urls: state.media_urls ?? [] };
}

async function publishOne(item, { client, userId, s3, prefix, manifestDir, fetchImpl, pollMs, timeoutMs, checkpoint }) {
  const urls = [];
  for (const media of item.media) urls.push(await putObject(s3, mediaKey(prefix, item, media.path), readFileSync(resolveMediaPath(manifestDir, media.path)), "image/jpeg", fetchImpl));
  const { children, top } = containerFields(item, urls, composeText(item, "threads"));
  const childIds = [];
  for (const child of children) {
    const { id } = await client.post(`${userId}/threads`, child);
    await waitReady(client, id, { pollMs, timeoutMs });
    childIds.push(id);
  }
  const { id: creationId } = await client.post(`${userId}/threads`, childIds.length ? { ...top, children: childIds.join(",") } : top);
  await waitReady(client, creationId, { pollMs, timeoutMs });
  checkpoint({ media_urls: urls, extra: { creation_id: creationId } });
  return { ...(await publishContainer(client, userId, creationId)), media_urls: urls };
}

export async function publish(manifest, { manifestDir, manifestPath, client, userId, s3, execute, now = new Date(), max = 1, item = null, repeat = false, prefix = DEFAULT_PREFIX, fetchImpl = fetch, pollMs = 5000, timeoutMs = 300000, out = process.stdout }) {
  const target = item ? findItem(manifest, item) : null;
  const errors = validateManifest(manifest, { manifestDir, forPublish: execute, now }).filter((error) => !manifest.items.some((entry) => error.startsWith(`${entry.id}:`) && (target ? entry !== target : isDone(manifest, entry.id))));
  if (manifest.platform !== "threads") errors.unshift(`manifest platform is ${manifest.platform}, not threads`);
  if (errors.length) throw new PublishError(`invalid batch:\n- ${errors.join("\n- ")}`);
  if (target && isPublished(manifest, target.id, now)) {
    if (!repeat) {
      out.write(alreadyPublished(target.id));
      return [];
    }
    const open = openRepeat(manifest, target.id);
    if (!execute) {
      out.write(`dry run: repeat ${target.id} ${target.type}${target.media.length ? ` -> ${mediaKey(prefix, target, target.media[0].path)}` : ""}${open ? " (publishes the open repeat's container first)" : ""}\n`);
      return [];
    }
    const save = () => saveManifest(manifestPath, manifest);
    // An open repetition publishes its saved container again (Threads answers with the existing post when it already
    // went out) before a new container is made; the item's own container and result stay as they are.
    let record = open;
    let result = null;
    try {
      if (open) result = await resume({ extra: open.extra, media_urls: open.extra?.media_urls }, { client, userId, pollMs, timeoutMs });
      if (open && !result) settleRepeat(open, { status: "failed", error: `container not publishable: ${open.error ?? "no response"}` }, now);
      if (!result) {
        record = startRepeat(manifest, target.id, now);
        save();
        const checkpoint = (state) => {
          settleRepeat(record, { extra: { ...state.extra, media_urls: state.media_urls } }, now);
          save();
        };
        result = await publishOne(target, { client, userId, s3, prefix, manifestDir, fetchImpl, pollMs, timeoutMs, checkpoint });
      }
    } catch (error) {
      const uncertain = Boolean(record?.extra?.creation_id) || Boolean(error.uncertain);
      if (record) settleRepeat(record, { status: uncertain ? "unknown" : "failed", error: error.message }, now);
      save();
      throw new PublishError(`${target.id}: repeat failed${uncertain ? " without a response (it may be live: the next --repeat publishes its saved container before posting again)" : ""}: ${error.message}`);
    }
    settleRepeat(record, { status: "published", post_id: result.remote_id, url: result.url, error: null, extra: result.extra }, now);
    save();
    out.write(repeatLine(target.id, result.url ?? result.remote_id));
    return [target.id];
  }
  for (const entry of manifest.items) if (!item && gaveUp(manifest, entry.id)) out.write(`gave up after ${MAX_ATTEMPTS} failed attempts: ${entry.id} (${manifest.state[entry.id].error}); fix it and run with --item ${entry.id}\n`);
  const due = dueItems(manifest, now, { item }).slice(0, max);
  if (!due.length) {
    out.write("nothing due: every approved item is published or waits for its date\n");
    return [];
  }
  const done = [];
  for (const entry of due) {
    if (!execute) {
      out.write(`dry run: ${entry.id} ${entry.type}${entry.media.length ? ` -> ${mediaKey(prefix, entry, entry.media[0].path)}` : ""}\n`);
      continue;
    }
    const previous = manifest.state[entry.id];
    const checkpoint = (state) => {
      recordState(manifest, entry.id, { status: "unknown", error: "threads_publish sent; waiting for the response", ...state, extra: { ...(previous?.extra ?? {}), ...state.extra } }, now);
      saveManifest(manifestPath, manifest);
    };
    try {
      const result = (previous?.status === "unknown" ? await resume(previous, { client, userId, pollMs, timeoutMs }) : null) ?? (await publishOne(entry, { client, userId, s3, prefix, manifestDir, fetchImpl, pollMs, timeoutMs, checkpoint }));
      recordState(manifest, entry.id, { status: "published", publish_at: now.toISOString(), error: null, ...result }, now);
      saveManifest(manifestPath, manifest);
      out.write(`published: ${entry.id} (${result.remote_id})${result.url ? ` ${result.url}` : ""}\n`);
      done.push(entry.id);
    } catch (error) {
      // Once the container is saved, only its status decides: a 4xx on threads_publish leaves it to the next run too.
      const saved = manifest.state[entry.id]?.status === "unknown" && manifest.state[entry.id]?.extra?.creation_id;
      const status = saved || error.uncertain ? "unknown" : "failed";
      const extra = { ...(manifest.state[entry.id]?.extra ?? {}) };
      if (status === "failed") extra.failed_attempts = (previous?.extra?.failed_attempts ?? 0) + 1;
      recordState(manifest, entry.id, { status, error: error.message, extra }, now);
      saveManifest(manifestPath, manifest);
      throw new PublishError(`${entry.id}: ${error.message}`);
    }
  }
  return done;
}

function flag(argv, name) {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
}

export async function main(argv, { env = process.env, fetchImpl = fetch, out = process.stdout } = {}) {
  const valued = new Set(["--max", "--item", "--prefix", "--now", "--poll-seconds", "--timeout-seconds", "--profile", "--package-dir"]);
  const manifestPath = argv.find((arg, index) => !arg.startsWith("--") && !valued.has(argv[index - 1]));
  if (!manifestPath) throw new PublishError("usage: publish-threads.mjs <manifest.json> [--execute] [--max N] [--item <id> [--repeat]] [--prefix <template>] [--now ISO] [--profile <profile.md>] [--manual] [--package-dir <dir>]");
  const execute = argv.includes("--execute");
  const manifest = loadManifest(manifestPath);
  const manifestDir = dirname(resolve(manifestPath));
  const now = flag(argv, "now") ? new Date(flag(argv, "now")) : new Date();
  const max = Number(flag(argv, "max") ?? 1);
  const { item, repeat } = itemFlags(argv);
  if (manualRequested(argv, "threads")) return publishManual(manifest, { manifestDir, manifestPath, items: dueItems(manifest, now).slice(0, max), item, repeat, execute, now, packageDir: flag(argv, "package-dir") ?? null, out });
  let client = null;
  let userId = null;
  let s3 = null;
  if (execute) {
    const settings = threadsEnv(env);
    const { token, message } = await refreshIfDue(settings, { now, fetchImpl });
    out.write(`${message}\n`);
    if (manifest.items.some((entry) => entry.media.length && (!isDone(manifest, entry.id) || (repeat && entry.id === item)))) s3 = s3Config(env);
    client = new ThreadsClient({ token, base: settings.base, fetchImpl });
    userId = settings.userId;
  }
  return publish(manifest, {
    manifestDir,
    manifestPath,
    client,
    userId,
    s3,
    execute,
    now,
    max,
    item,
    repeat,
    prefix: flag(argv, "prefix") ?? env.THREADS_MEDIA_PREFIX ?? DEFAULT_PREFIX,
    fetchImpl,
    pollMs: Number(flag(argv, "poll-seconds") ?? 5) * 1000,
    timeoutMs: Number(flag(argv, "timeout-seconds") ?? 300) * 1000,
    out,
  });
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
