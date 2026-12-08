#!/usr/bin/env node
// Deterministic Facebook Page publisher for an approved social manifest (no LLM decisions).
// Schedules posts, photos, multi-photo posts and Reels through the Graph API, records each result in the
// manifest's state (idempotent: a re-run skips what is already scheduled or published), and never prints tokens.
// Usage: publish-facebook.mjs <manifest.json> [--execute] [--now ISO] [--item <id> [--repeat]] [--retry <id,id>]
// --item <id> (alias --only) publishes that item now instead of at its publish_at; an item already scheduled on the
// Page is published now (POST /{post-id} is_published=true) instead of posted again. --repeat posts an item that is
// already out again, as a new post appended to its state history. A final call without a response leaves the item "unknown" (it may be live): it is skipped until --retry names it.
// Without --execute it validates and prints what it would do. Env: FACEBOOK_PAGE_ID,
// FACEBOOK_PAGE_ACCESS_TOKEN (a user token is exchanged for the Page token), FACEBOOK_GRAPH_VERSION.
import { readFileSync, statSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { GraphClient, GraphError, graphEnv } from "./graph.mjs";
import { LIMITS, splitStale, composeText, isAiGenerated, finalCall, isDone, isDueNow, manualRequested, publishManual, isMain, loadManifest, pendingItems, recordState, reportBlocked, resolveMediaPath, saveManifest, UncertainError, validateManifest, alreadyPublished, duplicateMessage, findItem, isDuplicateRefusal, isPublished, isScheduledAhead, itemFlags, needsCheck, openRepeat, repeatLine, repeatNeedsCheck, settleRepeat, startRepeat } from "./social-manifest.mjs";

const IMAGE_TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" };
const RUPLOAD = "https://rupload.facebook.com/video-upload";

export class PublishError extends Error {}

const unix = (iso) => String(Math.floor(Date.parse(iso) / 1000));

/** Graph calls for one item, as data, so tests and dry runs can inspect them. */
export function plan(item, { pageId, manifestDir }) {
  const message = composeText(item, "facebook");
  const schedule = item.scheduled
    ? { published: "false", scheduled_publish_time: unix(item.publish_at), unpublished_content_type: "SCHEDULED" }
    : { published: "true" };
  const media = item.media.map((entry) => ({ ...entry, full: resolveMediaPath(manifestDir, entry.path) }));
  if (item.type === "reel") {
    return { kind: "reel", path: `${pageId}/video_reels`, video: media[0].full, description: message, title: item.title ?? undefined, scheduled: item.scheduled, publishTime: item.scheduled ? unix(item.publish_at) : undefined, aiGenerated: isAiGenerated(item) };
  }
  const feed = { message, ...schedule };
  if (item.type === "post" && item.link) feed.link = item.link;
  const photos = media.map((entry) => ({
    path: `${pageId}/photos`,
    fields: { published: "false", ...(item.scheduled ? { temporary: "true" } : {}) },
    file: { field: "source", filePath: entry.full, contentType: IMAGE_TYPES[extname(entry.full).toLowerCase()] },
  }));
  return { kind: "feed", path: `${pageId}/feed`, fields: feed, photos };
}

async function publishReel(client, step) {
  const start = await client.post(step.path, { upload_phase: "start" });
  const size = statSync(step.video).size;
  await client.request("POST", `${RUPLOAD}/${client.version}/${start.video_id}`, {
    body: readFileSync(step.video),
    headers: { authorization: `OAuth ${client.token}`, offset: "0", file_size: String(size), "content-type": "application/octet-stream" },
  });
  const finish = await finalCall(() => client.post(step.path, {
    upload_phase: "finish",
    video_id: start.video_id,
    video_state: step.scheduled ? "SCHEDULED" : "PUBLISHED",
    scheduled_publish_time: step.publishTime,
    description: step.description,
    title: step.title,
    is_ai_generated: step.aiGenerated ? "true" : undefined,
  }));
  if (finish.success === false) throw new GraphError(`Reel ${start.video_id} was not accepted`);
  return { remote_id: start.video_id, url: `https://www.facebook.com/reel/${start.video_id}`, extra: await copyrightCheck(client, start.video_id) };
}

/** Reads the Reel's copyright check; matches or a failed read become warnings, never a failed publish. */
export async function copyrightCheck(client, videoId) {
  try {
    const info = (await client.get(videoId, { fields: "copyright_check_information" })).copyright_check_information;
    const status = info?.status?.status ?? info?.status ?? null;
    const matches = info?.status?.matches_found ?? info?.matches_found ?? false;
    return { copyright_check: status, ...(matches ? { warnings: [`copyright check found matches (${status}); review the Reel in Meta Business Suite`] } : {}) };
  } catch (error) {
    return { warnings: [`copyright check not read: ${error.message}`] };
  }
}

async function publishFeed(client, step) {
  const fields = { ...step.fields };
  for (const [index, photo] of step.photos.entries()) {
    const uploaded = await client.postFile(photo.path, photo.fields, photo.file);
    fields[`attached_media[${index}]`] = JSON.stringify({ media_fbid: uploaded.id });
  }
  const response = await finalCall(() => client.post(step.path, fields));
  const id = response.post_id ?? response.id;
  return { remote_id: id, url: id ? `https://www.facebook.com/${id}` : null };
}

/**
 * --item <id>: publishes one item now, whatever its publish_at. Scheduled on the Page and not live yet: publishes that
 * scheduled post (a Reel has no documented early-publish call, so it is refused). Already out: a no-op printing
 * `already published: <id>`, or with --repeat a new post appended to the item's state history.
 */
export async function publishItem(manifest, { manifestDir, manifestPath, client, pageId, execute, now = new Date(), item: id, repeat = false, retry = [], out = process.stdout }) {
  const target = findItem(manifest, id);
  const immediate = { ...target, scheduled: false };
  const view = { ...manifest, items: manifest.items.map((entry) => (entry.id === id ? immediate : entry)) };
  const errors = validateManifest(view, { manifestDir, forPublish: execute, now }).filter((error) => !manifest.items.some((entry) => entry.id !== id && error.startsWith(`${entry.id}:`)));
  if (manifest.platform !== "facebook") errors.unshift(`manifest platform is ${manifest.platform}, not facebook`);
  if (errors.length) throw new PublishError(`invalid batch:\n- ${errors.join("\n- ")}`);
  const state = manifest.state[id];

  if (isPublished(manifest, id, now)) {
    if (!repeat) {
      out.write(alreadyPublished(id));
      return manifest.state;
    }
    // A repetition left open may be live, and the Graph API has no read-back for it: a person checks, then --retry.
    const open = openRepeat(manifest, id);
    if (open && !retry.includes(id)) {
      out.write(repeatNeedsCheck(id, open));
      return manifest.state;
    }
    if (!execute) {
      out.write(`dry run: repeat ${id} ${target.type} now\n`);
      return manifest.state;
    }
    if (open) settleRepeat(open, { status: "failed", error: `not live after a manual check (--retry): ${open.error ?? "no response"}` }, now);
    const step = plan(immediate, { pageId, manifestDir });
    const entry = startRepeat(manifest, id, now);
    saveManifest(manifestPath, manifest);
    let result;
    try {
      result = step.kind === "reel" ? await publishReel(client, step) : await publishFeed(client, step);
    } catch (error) {
      const uncertain = error instanceof UncertainError;
      settleRepeat(entry, { status: uncertain ? "unknown" : "failed", error: error.message }, now);
      saveManifest(manifestPath, manifest);
      if (!uncertain && isDuplicateRefusal(error)) throw new PublishError(duplicateMessage(id, error));
      throw new PublishError(`${id}: repeat failed${uncertain ? ` without a response (it may be live: check the Page; repeating again needs --retry ${id})` : ""}: ${error.message}`);
    }
    settleRepeat(entry, { status: "published", post_id: result.remote_id, url: result.url, error: null, extra: result.extra }, now);
    saveManifest(manifestPath, manifest);
    out.write(repeatLine(id, result.url ?? result.remote_id));
    return manifest.state;
  }

  if (isScheduledAhead(manifest, id, now)) {
    if (target.type === "reel") throw new PublishError(`${id}: is a Reel scheduled for ${state.publish_at}; the Graph API has no call to publish a scheduled Reel early, so publish it now in Meta Business Suite > Planner`);
    if (!execute) {
      out.write(`dry run: ${id} ${target.type} scheduled for ${state.publish_at} goes out now (${state.remote_id})\n`);
      return manifest.state;
    }
    try {
      const response = await client.post(state.remote_id, { is_published: "true" });
      if (response.success === false) throw new GraphError(`post ${state.remote_id} was not published`);
    } catch (error) {
      throw new PublishError(`${id}: publishing the scheduled post now failed (it stays scheduled for ${state.publish_at}): ${error.message}`);
    }
    recordState(manifest, id, { status: "published", publish_at: now.toISOString(), error: null, extra: { ...(state.extra ?? {}), scheduled_for: state.publish_at } }, now);
    saveManifest(manifestPath, manifest);
    out.write(`published: ${id} now (${state.remote_id})\n`);
    return manifest.state;
  }

  if (needsCheck(manifest, id) && !retry.includes(id)) {
    reportBlocked({ ...manifest, items: [target] }, out, retry);
    return manifest.state;
  }
  if (!execute) {
    out.write(`dry run: ${id} ${target.type} now\n`);
    return manifest.state;
  }
  const step = plan(immediate, { pageId, manifestDir });
  try {
    const result = step.kind === "reel" ? await publishReel(client, step) : await publishFeed(client, step);
    recordState(manifest, id, { status: "published", publish_at: now.toISOString(), error: null, ...result }, now);
    saveManifest(manifestPath, manifest);
    out.write(`published: ${id} now (${result.remote_id})${result.extra?.warnings ? ` (warnings: ${result.extra.warnings.join("; ")})` : ""}\n`);
  } catch (error) {
    recordState(manifest, id, { status: error instanceof UncertainError ? "unknown" : "failed", error: error.message }, now);
    saveManifest(manifestPath, manifest);
    throw new PublishError(`${id}: ${error.message}`);
  }
  return manifest.state;
}

export async function publish(manifest, { manifestDir, manifestPath, client, pageId, execute, now = new Date(), only = null, item = only, repeat = false, retry = [], out = process.stdout }) {
  if (item) return publishItem(manifest, { manifestDir, manifestPath, client, pageId, execute, now, item, repeat, retry, out });
  const { ready: pending, stale } = splitStale(pendingItems(manifest, { retry }), { now, minLeadSeconds: LIMITS.facebook.minLeadSeconds, execute });
  const errors = validateManifest(manifest, { manifestDir, forPublish: execute, now }).filter((error) => !manifest.items.some((entry) => error.startsWith(`${entry.id}:`) && !pending.includes(entry)));
  if (manifest.platform !== "facebook") errors.unshift(`manifest platform is ${manifest.platform}, not facebook`);
  if (errors.length) throw new PublishError(`invalid batch:\n- ${errors.join("\n- ")}`);
  for (const item of stale) out.write(`stale: ${item.id} publish_at ${item.publish_at} is past or too close to schedule; move it to a new batch\n`);

  for (const item of manifest.items) if (isDone(manifest, item.id)) out.write(`already ${manifest.state[item.id].status}: ${item.id} (${manifest.state[item.id].remote_id})\n`);
  reportBlocked(manifest, out, retry);
  for (const item of pending) {
    const step = plan(item, { pageId, manifestDir });
    const when = item.scheduled ? `at ${item.publish_at}` : "now";
    if (!execute) {
      out.write(`dry run: ${item.id} ${item.type} ${when}${step.photos?.length ? ` with ${step.photos.length} image(s)` : ""}\n`);
      continue;
    }
    try {
      const result = step.kind === "reel" ? await publishReel(client, step) : await publishFeed(client, step);
      recordState(manifest, item.id, { status: item.scheduled ? "scheduled" : "published", publish_at: item.publish_at, error: null, ...result }, now);
      saveManifest(manifestPath, manifest);
      out.write(`${item.scheduled ? "scheduled" : "published"}: ${item.id} ${when} (${result.remote_id})${result.extra?.warnings ? ` (warnings: ${result.extra.warnings.join("; ")})` : ""}\n`);
    } catch (error) {
      recordState(manifest, item.id, { status: error instanceof UncertainError ? "unknown" : "failed", error: error.message }, now);
      saveManifest(manifestPath, manifest);
      throw new PublishError(`${item.id}: ${error.message}`);
    }
  }
  return manifest.state;
}

export async function main(argv, { env = process.env, fetchImpl = fetch, out = process.stdout } = {}) {
  const execute = argv.includes("--execute");
  const nowIndex = argv.indexOf("--now");
  const retryIndex = argv.indexOf("--retry");
  const manifestPath = argv.find((arg, index) => !arg.startsWith("--") && !["--now", "--only", "--item", "--retry", "--profile", "--package-dir"].includes(argv[index - 1]));
  if (!manifestPath) throw new PublishError("usage: publish-facebook.mjs <manifest.json> [--execute] [--now ISO] [--item <id> [--repeat]] [--retry <id,id>] [--profile <profile.md>] [--manual] [--package-dir <dir>]");
  const { item, repeat } = itemFlags(argv, ["--only"]);
  const now = nowIndex >= 0 ? new Date(argv[nowIndex + 1]) : new Date();
  if (manualRequested(argv, "facebook")) {
    const manifest = loadManifest(manifestPath);
    const packageIndex = argv.indexOf("--package-dir");
    // Manual items go to a person at their time: only due ones (--item hands one out now).
    const items = pendingItems(manifest).filter((entry) => isDueNow(manifest, entry, now));
    return publishManual(manifest, { manifestDir: dirname(resolve(manifestPath)), manifestPath, items, item, repeat, execute, now, packageDir: packageIndex >= 0 ? argv[packageIndex + 1] : null, out });
  }
  const { pageId, token, version } = graphEnv(env);
  if (execute && (!pageId || !token)) throw new PublishError("set FACEBOOK_PAGE_ID and FACEBOOK_PAGE_ACCESS_TOKEN");
  const client = execute ? await new GraphClient({ token, version, fetchImpl }).usePageToken(pageId) : null;
  const manifest = loadManifest(manifestPath);
  return publish(manifest, {
    manifestDir: dirname(resolve(manifestPath)),
    manifestPath,
    client,
    pageId: pageId || "PAGE_ID",
    execute,
    now,
    item,
    repeat,
    retry: retryIndex >= 0 ? String(argv[retryIndex + 1] ?? "").split(",").filter(Boolean) : [],
    out,
  });
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
