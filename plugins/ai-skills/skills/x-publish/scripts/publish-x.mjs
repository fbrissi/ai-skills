#!/usr/bin/env node
// Deterministic X publisher (API v2) for an approved social manifest. X has no scheduling API for posts: each run
// publishes the next due item (one by default), uploading its media first, and records the result in the manifest's
// state. Before POST /2/tweets it saves the item as "unknown"; a later run resolves it by reading the account's recent
// posts, so a lost response never posts twice. With options.link_in_reply the link goes in a self-reply right after
// the post (X charges more for posts with a URL); a failed reply is retried by later runs without reposting.
// Manual mode (--manual, or --profile with platforms.x.publishing "manual") writes a ready-to-paste package instead.
// Never prints tokens.
// Usage: publish-x.mjs <manifest.json> [--execute] [--max N] [--item <id> [--repeat]] [--now ISO] [--timeout-seconds N]
//        [--profile <profile.md>] [--manual] [--package-dir <dir>]
// --item <id> publishes that item now, whatever its date; on an item already out it prints "already published: <id>",
// and with --repeat posts it again as a new post appended to the item's state history ("repeat: <id> <url>").
// Env: X_CLIENT_ID, X_CLIENT_SECRET, X_REFRESH_TOKEN (OAuth 2.0 user context from authorize-x.mjs; scopes tweet.read
//      tweet.write users.read media.write offline.access), X_REFRESH_TOKEN_OUT (file that receives the rotated refresh
//      token, which the workflow stores back in X_REFRESH_TOKEN). One refresh per run; the access token serves every item.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { postUrl, refreshAccessToken, XClient, xEnv } from "./x.mjs";
import { alreadyPublished, composeText, duplicateMessage, findItem, isAiGenerated, isDone, isDuplicateRefusal, isMain, isPublished, itemFlags, loadManifest, manualRequested, openRepeat, publishManual, recordState, repeatLine, settleRepeat, startRepeat, replyText, resolveMediaPath, saveManifest, validateManifest, zoneOffset } from "./social-manifest.mjs";

export const MAX_ATTEMPTS = 3;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export class PublishError extends Error {}

function today(timeZone, now) {
  const offset = zoneOffset(timeZone, now);
  const sign = offset.startsWith("-") ? -1 : 1;
  const [hours, minutes] = offset.slice(1).split(":").map(Number);
  return new Date(now.getTime() + sign * (hours * 60 + minutes) * 60000).toISOString().slice(0, 10);
}

/** A failed item that used up its attempts is skipped by cron runs so it cannot block the queue (--item forces it). */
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

/** Published items whose self-reply with the link is still owed (failed or unanswered). */
export const pendingReplies = (manifest) => manifest.items.filter((entry) => manifest.state?.[entry.id]?.status === "published" && ["failed", "unknown", "pending"].includes(manifest.state[entry.id].extra?.reply));

const unescape = (text) => String(text ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** X returns links as t.co: compare texts with every URL masked. */
export const comparable = (text) => unescape(text).replace(/https?:\/\/\S+/g, "<url>").replace(/\s+/g, " ").trim();

const since = (previous, key) => {
  const at = previous?.extra?.[key] ?? previous?.at;
  return at ? Date.parse(at) - 10 * 60 * 1000 : 0;
};

/** A recent post that is this item's post: same text (links masked), created after the attempt's first send. */
export function matchesPost(post, { text, previous }) {
  if (comparable(post.text) !== comparable(text)) return false;
  return !post.created_at || Date.parse(post.created_at) >= since(previous, "sent_at");
}

/** A recent post that is this item's self-reply: replies to the item's post and carries the link. */
export function matchesReply(post, { postId, link, previous }) {
  if (!(post.referenced_tweets ?? []).some((ref) => ref.type === "replied_to" && ref.id === postId)) return false;
  if (post.created_at && Date.parse(post.created_at) < since(previous, "reply_sent_at")) return false;
  return (post.entities?.urls ?? []).some((url) => url.expanded_url === link || url.unwound_url === link) || unescape(post.text).includes(link);
}

async function uploadMedia(client, item, manifestDir, timeoutMs) {
  const ids = [];
  for (const media of item.media) {
    const bytes = readFileSync(resolveMediaPath(manifestDir, media.path));
    if (media.kind === "video") {
      const { id, processing } = await client.uploadVideo(bytes);
      await client.waitProcessed(id, processing, { sleep, timeoutMs });
      ids.push(id);
    } else ids.push(await client.uploadImage(bytes, /\.png$/i.test(media.path) ? "image/png" : "image/jpeg"));
  }
  return ids;
}

/** Sends the self-reply that carries the link and records it in the item's state (reply: published, failed, unknown). */
async function sendReply(entry, { manifest, manifestPath, client, now }) {
  const state = manifest.state[entry.id];
  const postId = state.remote_id;
  if (state.extra?.reply === "unknown") {
    const found = (await client.recentPosts(20)).find((post) => matchesReply(post, { postId, link: entry.link, previous: state }));
    if (found) {
      state.extra = { ...state.extra, reply: "published", reply_id: found.id, reply_error: null };
      saveManifest(manifestPath, manifest);
      return found.id;
    }
  }
  state.extra = { ...state.extra, reply: "unknown", reply_sent_at: state.extra?.reply === "unknown" ? state.extra.reply_sent_at ?? now.toISOString() : now.toISOString() };
  saveManifest(manifestPath, manifest);
  try {
    const id = await client.createPost({ text: replyText(entry, "x"), replyTo: postId });
    state.extra = { ...state.extra, reply: "published", reply_id: id, reply_error: null };
    saveManifest(manifestPath, manifest);
    return id;
  } catch (error) {
    state.extra = { ...state.extra, reply: error.status >= 400 && error.status < 500 ? "failed" : "unknown", reply_error: error.message };
    saveManifest(manifestPath, manifest);
    throw error;
  }
}

async function publishOne(entry, { client, manifestDir, previous, checkpoint, timeoutMs, attempt }) {
  const text = composeText(entry, "x");
  if (previous?.status === "unknown") {
    const found = (await client.recentPosts(20)).find((post) => matchesPost(post, { text, previous }));
    if (found) return { remote_id: found.id, url: postUrl(found.id), extra: { resolved: "found by read-back" } };
  }
  const mediaIds = await uploadMedia(client, entry, manifestDir, timeoutMs);
  checkpoint({ extra: { sent_at: previous?.status === "unknown" ? previous.extra?.sent_at ?? previous.at : attempt.now.toISOString() } });
  attempt.posted = true;
  try {
    const id = await client.createPost({ text, mediaIds, madeWithAi: isAiGenerated(entry) });
    return { remote_id: id, url: postUrl(id), extra: {} };
  } catch (error) {
    if (error.status >= 400 && error.status < 500) error.definite = true;
    throw error;
  }
}

/**
 * --item <id> --repeat on an item already out: a new post (and self-reply) recorded in the item's state history. The
 * repetition is saved as pending before POST /2/tweets; one left pending or unknown is resolved first by reading the
 * account's recent posts back, so a lost answer never posts twice.
 */
async function repeatOne(entry, { manifest, manifestDir, manifestPath, client, execute, now, timeoutMs, out }) {
  const open = openRepeat(manifest, entry.id);
  if (!execute) {
    out.write(`dry run: repeat ${entry.id} ${entry.type}${entry.media.length ? ` with ${entry.media.length} file(s)` : ""}${replyText(entry, "x") ? " + self-reply with the link" : ""}${open ? " (reads the open repeat back first)" : ""}\n`);
    return [];
  }
  const save = () => saveManifest(manifestPath, manifest);
  let record = null;
  let result = null;
  if (open) {
    // The item's own post and earlier repetitions have the same text: they are never this repetition.
    const known = new Set([manifest.state[entry.id].remote_id, ...(manifest.state[entry.id].history ?? []).map((past) => past.post_id)].filter(Boolean));
    const found = (await client.recentPosts(20)).find((post) => !known.has(post.id) && matchesPost(post, { text: composeText(entry, "x"), previous: { at: open.published_at, extra: open.extra } }));
    if (found) {
      record = settleRepeat(open, { status: "published", post_id: found.id, url: postUrl(found.id), error: null, extra: { resolved: "found by read-back" } }, now);
      result = { remote_id: found.id, url: postUrl(found.id) };
    } else settleRepeat(open, { status: "failed", error: `not found by read-back: ${open.error ?? "no response"}` }, now);
    save();
  }
  if (!result) {
    record = startRepeat(manifest, entry.id, now);
    save();
    const attempt = { posted: false, now };
    const checkpoint = (state) => {
      settleRepeat(record, { extra: state.extra }, now);
      save();
    };
    try {
      result = await publishOne(entry, { client, manifestDir, previous: null, checkpoint, timeoutMs, attempt });
    } catch (error) {
      const uncertain = attempt.posted && !error.definite;
      settleRepeat(record, { status: uncertain ? "unknown" : "failed", error: error.message }, now);
      save();
      if (!uncertain && isDuplicateRefusal(error)) throw new PublishError(duplicateMessage(entry.id, error));
      throw new PublishError(`${entry.id}: repeat failed${uncertain ? " without a response (it may be live: the next --repeat reads the account back before posting again)" : ""}: ${error.message}`);
    }
    settleRepeat(record, { status: "published", post_id: result.remote_id, url: result.url, error: null }, now);
    save();
  }
  out.write(repeatLine(entry.id, result.url));
  if (replyText(entry, "x") && !record.extra?.reply_id) {
    try {
      const id = await client.createPost({ text: replyText(entry, "x"), replyTo: result.remote_id });
      settleRepeat(record, { extra: { reply_id: id, reply_error: null } }, now);
      save();
      out.write(`replied: ${entry.id} (${id}) with the link\n`);
    } catch (error) {
      const refused = error.status >= 400 && error.status < 500;
      settleRepeat(record, { extra: { reply: refused ? "failed" : "unknown", reply_error: error.message } }, now);
      save();
      throw new PublishError(refused
        ? `${entry.id}: repeated, but X refused the self-reply with the link (reply to ${result.url} by hand): ${error.message}`
        : `${entry.id}: repeated, but the self-reply with the link got no answer, so it may be live: check the replies to ${result.url} before replying by hand: ${error.message}`);
    }
  }
  return [entry.id];
}

export async function publish(manifest, { manifestDir, manifestPath, client, execute, now = new Date(), max = 1, item = null, repeat = false, timeoutMs = 600000, out = process.stdout }) {
  const target = item ? findItem(manifest, item) : null;
  const errors = validateManifest(manifest, { manifestDir, forPublish: execute, now }).filter((error) => !manifest.items.some((entry) => error.startsWith(`${entry.id}:`) && (target ? entry !== target : isDone(manifest, entry.id))));
  if (manifest.platform !== "x") errors.unshift(`manifest platform is ${manifest.platform}, not x`);
  if (errors.length) throw new PublishError(`invalid batch:\n- ${errors.join("\n- ")}`);
  for (const entry of manifest.items) if (!item && gaveUp(manifest, entry.id)) out.write(`gave up after ${MAX_ATTEMPTS} failed attempts: ${entry.id} (${manifest.state[entry.id].error}); fix it and run with --item ${entry.id}\n`);
  const done = [];
  for (const entry of pendingReplies(manifest).filter((candidate) => !item || candidate.id === item)) {
    if (!execute) {
      out.write(`dry run: self-reply owed for ${entry.id}\n`);
      continue;
    }
    try {
      const id = await sendReply(entry, { manifest, manifestPath, client, now });
      out.write(`replied: ${entry.id} (${id}) with the link\n`);
    } catch (error) {
      throw new PublishError(`${entry.id}: self-reply failed: ${error.message}`);
    }
  }
  if (target && isPublished(manifest, target.id, now)) {
    if (!repeat) {
      out.write(alreadyPublished(target.id));
      return [];
    }
    return repeatOne(target, { manifest, manifestDir, manifestPath, client, execute, now, timeoutMs, out });
  }
  const due = dueItems(manifest, now, { item }).slice(0, max);
  if (!due.length) {
    out.write("nothing due: every approved item is published or waits for its date\n");
    return done;
  }
  for (const entry of due) {
    if (!execute) {
      out.write(`dry run: ${entry.id} ${entry.type}${entry.media.length ? ` with ${entry.media.length} file(s)` : ""}${replyText(entry, "x") ? " + self-reply with the link" : ""}\n`);
      continue;
    }
    const previous = manifest.state[entry.id];
    const checkpoint = (extra) => {
      recordState(manifest, entry.id, { status: "unknown", error: "post sent; waiting for the response", ...extra }, now);
      saveManifest(manifestPath, manifest);
    };
    const attempt = { posted: false, now };
    try {
      const result = await publishOne(entry, { client, manifestDir, previous, checkpoint, timeoutMs, attempt });
      const reply = replyText(entry, "x") ? { reply: "pending" } : {};
      recordState(manifest, entry.id, { status: "published", publish_at: now.toISOString(), error: null, ...result, extra: { ...(manifest.state[entry.id]?.extra ?? {}), ...result.extra, ...reply } }, now);
      saveManifest(manifestPath, manifest);
      out.write(`published: ${entry.id} (${result.remote_id}) ${result.url}\n`);
      done.push(entry.id);
    } catch (error) {
      const status = attempt.posted ? (error.definite ? "failed" : "unknown") : previous?.status === "unknown" ? "unknown" : "failed";
      const extra = { ...(previous?.extra ?? {}), ...(manifest.state[entry.id]?.extra ?? {}) };
      if (status === "failed") extra.failed_attempts = (previous?.extra?.failed_attempts ?? 0) + 1;
      recordState(manifest, entry.id, { status, error: error.message, extra }, now);
      saveManifest(manifestPath, manifest);
      throw new PublishError(`${entry.id}: ${error.message}`);
    }
    if (replyText(entry, "x")) {
      try {
        const id = await sendReply(entry, { manifest, manifestPath, client, now });
        out.write(`replied: ${entry.id} (${id}) with the link\n`);
      } catch (error) {
        throw new PublishError(`${entry.id}: posted, but the self-reply with the link failed (the next run retries it): ${error.message}`);
      }
    }
  }
  return done;
}

function flag(argv, name) {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
}

export async function main(argv, { env = process.env, fetchImpl = fetch, out = process.stdout } = {}) {
  const valued = new Set(["--max", "--item", "--now", "--timeout-seconds", "--profile", "--package-dir"]);
  const manifestPath = argv.find((arg, index) => !arg.startsWith("--") && !valued.has(argv[index - 1]));
  if (!manifestPath) throw new PublishError("usage: publish-x.mjs <manifest.json> [--execute] [--max N] [--item <id> [--repeat]] [--now ISO] [--profile <profile.md>] [--manual] [--package-dir <dir>]");
  const execute = argv.includes("--execute");
  const manifest = loadManifest(manifestPath);
  const manifestDir = dirname(resolve(manifestPath));
  const now = flag(argv, "now") ? new Date(flag(argv, "now")) : new Date();
  const max = Number(flag(argv, "max") ?? 1);
  const { item, repeat } = itemFlags(argv);
  if (manualRequested(argv, "x")) return publishManual(manifest, { manifestDir, manifestPath, items: dueItems(manifest, now).slice(0, max), item, repeat, execute, now, packageDir: flag(argv, "package-dir") ?? null, out });
  let client = null;
  if (execute) {
    const creds = xEnv(env);
    const { token, saved } = await refreshAccessToken(creds, fetchImpl);
    out.write(saved ? "new refresh token written to X_REFRESH_TOKEN_OUT (value not printed); store it in X_REFRESH_TOKEN before the next run\n" : "X returned no new refresh token; X_REFRESH_TOKEN stays as it is\n");
    client = new XClient({ token, fetchImpl });
  }
  return publish(manifest, { manifestDir, manifestPath, client, execute, now, max, item, repeat, timeoutMs: Number(flag(argv, "timeout-seconds") ?? 600) * 1000, out });
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
