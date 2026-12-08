#!/usr/bin/env node
// Deterministic YouTube publisher (Data API v3) for an approved social manifest. Uploads each video with
// videos.insert (resumable), scheduled as private + publishAt or published with the item's visibility, then sets
// the thumbnail, playlist and captions when the item has them. State goes to the manifest right after the insert,
// so a re-run never uploads twice. Never prints tokens.
// Usage: publish-youtube.mjs <manifest.json> [--execute] [--now ISO] [--item <id> [--repeat]] [--retry <id,id>] [--daily-limit N]
// --item <id> (alias --only) publishes that item now with its visibility instead of private until publish_at; a video
// already scheduled is made public now (videos.update: privacyStatus public, publishAt cleared) instead of uploaded
// again. --repeat uploads an item that is already out again, as a new video appended to its state history.
// An upload without a response leaves the item "unknown" (the video may exist): it is skipped until --retry names it.
// Env: YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN, YOUTUBE_DAILY_UPLOAD_LIMIT (default 100).
import { readFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { accessToken, googleCredentials, googleJson, GoogleError } from "./google-auth.mjs";
import { LIMITS, splitStale, composeText, isDone, isDueNow, isMain, loadManifest, manualRequested, publishManual, pendingItems, recordState, reportBlocked, resolveMediaPath, saveManifest, UncertainError, validateManifest, alreadyPublished, findItem, isPublished, isScheduledAhead, itemFlags, needsCheck, openRepeat, repeatLine, repeatNeedsCheck, repeatsInLast24h, settleRepeat, startRepeat } from "./social-manifest.mjs";

export const API = "https://www.googleapis.com/youtube/v3";
export const UPLOAD = "https://www.googleapis.com/upload/youtube/v3";
export const DEFAULT_DAILY_LIMIT = 100;

export class PublishError extends Error {}

export function videoResource(item, { language } = {}) {
  const snippet = {
    title: item.title,
    description: composeText(item, "youtube"),
    tags: item.tags?.length ? item.tags : undefined,
    categoryId: item.options?.category_id ?? "22",
    defaultLanguage: item.options?.default_language ?? language ?? undefined,
    defaultAudioLanguage: item.options?.default_language ?? language ?? undefined,
  };
  const status = {
    privacyStatus: item.scheduled ? "private" : item.visibility,
    selfDeclaredMadeForKids: item.options?.made_for_kids ?? false,
    containsSyntheticMedia: Boolean(item.synthetic_media),
  };
  if (item.scheduled) status.publishAt = new Date(item.publish_at).toISOString();
  // Since the 2026-11-16 Data API revision an omitted declaration means "not declared", so always send it.
  const paidProductPlacementDetails = { hasPaidProductPlacement: item.options?.paid_product_placement ?? false };
  return { snippet, status, paidProductPlacementDetails };
}

/** Uploads in the last 24 hours: items (at their upload, not when a scheduled video went public early) and repetitions. */
export function uploadsInLast24h(manifest, now) {
  const items = Object.values(manifest.state ?? {}).filter((entry) => ["scheduled", "published"].includes(entry.status) && now.getTime() - Date.parse(entry.extra?.uploaded_at ?? entry.at) < 24 * 3600 * 1000).length;
  return items + repeatsInLast24h(manifest, now).filter((entry) => entry.status !== "manual" && (entry.status !== "failed" || entry.post_id)).length;
}

async function resumableUpload(fetchImpl, token, url, metadata, bytes, contentType) {
  const start = await fetchImpl(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8", "x-upload-content-type": contentType, "x-upload-content-length": String(bytes.length) },
    body: JSON.stringify(metadata),
  });
  const location = start.headers.get("location");
  if (!start.ok || !location) {
    const data = await start.json().catch(() => ({}));
    throw new GoogleError(`YouTube upload start ${start.status}: ${data?.error?.message ?? "error"}`, start.status);
  }
  let done;
  try {
    done = await fetchImpl(location, { method: "PUT", headers: { "content-type": contentType, "content-length": String(bytes.length) }, body: bytes });
  } catch (error) {
    throw new UncertainError(`YouTube upload got no response: ${error.message}`);
  }
  const data = await done.json().catch(() => ({}));
  if (!done.ok || !data.id) throw new GoogleError(`YouTube upload ${done.status}: ${data?.error?.message ?? "error"}`, done.status);
  return data;
}

export async function insertVideo({ fetchImpl, token }, item, videoPath, language) {
  return resumableUpload(fetchImpl, token, `${UPLOAD}/videos?uploadType=resumable&part=snippet,status,paidProductPlacementDetails`, videoResource(item, { language }), readFileSync(videoPath), "video/*");
}

export async function setThumbnail({ fetchImpl, token }, videoId, path) {
  const type = /\.png$/i.test(path) ? "image/png" : "image/jpeg";
  const response = await fetchImpl(`${UPLOAD}/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": type }, body: readFileSync(path) });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new GoogleError(`thumbnails.set ${response.status}: ${data?.error?.message ?? "error"}`, response.status);
  }
}

/**
 * Makes a scheduled (private + publishAt) video public now. videos.update replaces the whole status part: an omitted
 * publishAt clears the schedule, while embeddable, license, and publicStatsViewable would reset, so they are read
 * first and sent back unchanged.
 */
export async function publishScheduledNow({ fetchImpl, token }, videoId) {
  const found = await googleJson(fetchImpl, token, `${API}/videos?part=status&id=${encodeURIComponent(videoId)}`);
  const current = found.items?.[0]?.status;
  if (!current) throw new GoogleError(`video ${videoId} not found`, 404);
  const { publishAt, uploadStatus, failureReason, rejectionReason, madeForKids, ...kept } = current;
  const updated = await googleJson(fetchImpl, token, `${API}/videos?part=status`, { method: "PUT", body: { id: videoId, status: { ...kept, privacyStatus: "public" } } });
  if (updated.status?.privacyStatus !== "public" || updated.status?.publishAt) throw new GoogleError(`video ${videoId} is still ${updated.status?.privacyStatus ?? "unknown"}${updated.status?.publishAt ? ` with publishAt ${updated.status.publishAt}` : ""}`);
  return updated;
}

export async function addToPlaylist({ fetchImpl, token }, videoId, playlistId) {
  return googleJson(fetchImpl, token, `${API}/playlistItems?part=snippet`, { method: "POST", body: { snippet: { playlistId, resourceId: { kind: "youtube#video", videoId } } } });
}

export async function insertCaptions({ fetchImpl, token }, videoId, path, language) {
  const boundary = `caption${Date.now()}`;
  const metadata = JSON.stringify({ snippet: { videoId, language, name: extname(path) === ".vtt" ? "Subtitles" : "", isDraft: false } });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\ncontent-type: application/octet-stream\r\n\r\n`),
    readFileSync(path),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const response = await fetchImpl(`${UPLOAD}/captions?part=snippet&uploadType=multipart`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": `multipart/related; boundary=${boundary}` }, body });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new GoogleError(`captions.insert ${response.status}: ${data?.error?.message ?? "error"}`, response.status);
  }
}

/**
 * thumbnails.set works only after YouTube finishes processing the upload (Data API revision of 2026-11-03), so a
 * thumbnail that failed right after the upload is retried on later runs until it is set.
 */
export const MAX_THUMBNAIL_ATTEMPTS = 5;

export async function retryThumbnails(manifest, { manifestDir, manifestPath, api, out }) {
  for (const item of manifest.items) {
    const state = manifest.state?.[item.id];
    if (!state?.extra?.pending_thumbnail || !item.thumbnail || !state.remote_id) continue;
    try {
      await setThumbnail(api, state.remote_id, resolveMediaPath(manifestDir, item.thumbnail));
      state.extra = { ...state.extra, pending_thumbnail: false, warnings: (state.extra.warnings ?? []).filter((warning) => !warning.startsWith("thumbnail:")) };
      out.write(`thumbnail set: ${item.id}\n`);
    } catch (error) {
      const attempts = (state.extra.thumbnail_attempts ?? 1) + 1;
      if (attempts >= MAX_THUMBNAIL_ATTEMPTS) {
        state.extra = { ...state.extra, pending_thumbnail: false, thumbnail_attempts: attempts, warnings: [...(state.extra.warnings ?? []).filter((warning) => !warning.startsWith("thumbnail:")), `thumbnail: gave up after ${attempts} attempts (${error.message}); set it in YouTube Studio`] };
        out.write(`thumbnail gave up: ${item.id} after ${attempts} attempts (${error.message})\n`);
      } else {
        state.extra = { ...state.extra, thumbnail_attempts: attempts };
        out.write(`thumbnail still pending: ${item.id} (${error.message})\n`);
      }
    }
    saveManifest(manifestPath, manifest);
  }
}

/** Thumbnail, playlist, and captions after an upload; each failure is a warning, never a failed publish. */
async function applyExtras(api, item, videoId, { manifestDir, language }) {
  const warnings = [];
  let pendingThumbnail = false;
  const extras = [
    [item.thumbnail, () => setThumbnail(api, videoId, resolveMediaPath(manifestDir, item.thumbnail)).catch((error) => {
      pendingThumbnail = true;
      throw new GoogleError(`${error.message} (retried on the next run, after YouTube finishes processing)`, error.status);
    }), "thumbnail"],
    [item.options?.playlist_id, () => addToPlaylist(api, videoId, item.options.playlist_id), "playlist"],
    [item.options?.captions, () => insertCaptions(api, videoId, resolveMediaPath(manifestDir, item.options.captions), item.options?.captions_language ?? language), "captions"],
  ];
  for (const [wanted, run, name] of extras) {
    if (!wanted) continue;
    try {
      await run();
    } catch (error) {
      warnings.push(`${name}: ${error.message}`);
    }
  }
  return { warnings, pendingThumbnail };
}

const videoUrl = (item, id) => `https://www.youtube.com/${item.type === "short" ? "shorts/" : "watch?v="}${id}`;

/**
 * --item <id>: publishes one item now with its visibility, whatever its publish_at. Scheduled and not live yet: makes
 * that video public now instead of uploading it again. Already out: a no-op printing `already published: <id>`, or
 * with --repeat a new upload appended to the item's state history.
 */
export async function publishItem(manifest, { manifestDir, manifestPath, api, execute, now = new Date(), item: id, repeat = false, retry = [], dailyLimit = DEFAULT_DAILY_LIMIT, out = process.stdout }) {
  const target = findItem(manifest, id);
  const immediate = { ...target, scheduled: false };
  const view = { ...manifest, items: manifest.items.map((entry) => (entry.id === id ? immediate : entry)) };
  const errors = validateManifest(view, { manifestDir, forPublish: execute, now }).filter((error) => !manifest.items.some((entry) => entry.id !== id && error.startsWith(`${entry.id}:`)));
  if (manifest.platform !== "youtube") errors.unshift(`manifest platform is ${manifest.platform}, not youtube`);
  if (errors.length) throw new PublishError(`invalid batch:\n- ${errors.join("\n- ")}`);
  const state = manifest.state[id];
  const again = isPublished(manifest, id, now);
  if (again && !repeat) {
    out.write(alreadyPublished(id));
    return manifest.state;
  }

  if (!again && isScheduledAhead(manifest, id, now)) {
    if (!execute) {
      out.write(`dry run: ${id} ${target.type} scheduled for ${state.publish_at} goes public now (${state.remote_id})\n`);
      return manifest.state;
    }
    try {
      await publishScheduledNow(api, state.remote_id);
    } catch (error) {
      throw new PublishError(`${id}: making the scheduled video public now failed (it stays scheduled for ${state.publish_at}): ${error.message}`);
    }
    recordState(manifest, id, { status: "published", publish_at: now.toISOString(), error: null, extra: { ...(state.extra ?? {}), scheduled_for: state.publish_at, uploaded_at: state.extra?.uploaded_at ?? state.at } }, now);
    saveManifest(manifestPath, manifest);
    out.write(`published: ${id} public ${state.url ?? videoUrl(target, state.remote_id)}\n`);
    return manifest.state;
  }

  if (!again && needsCheck(manifest, id) && !retry.includes(id)) {
    reportBlocked({ ...manifest, items: [target] }, out, retry);
    return manifest.state;
  }
  // A repetition left open may have created a video, and there is no read-back: a person checks, then --retry.
  const open = again ? openRepeat(manifest, id) : null;
  if (open && !retry.includes(id)) {
    out.write(repeatNeedsCheck(id, open));
    return manifest.state;
  }
  if (!execute) {
    out.write(`dry run: ${again ? "repeat " : ""}${id} ${target.type} ${target.visibility} now${target.thumbnail ? " + thumbnail" : ""}${target.options?.playlist_id ? " + playlist" : ""}${target.options?.captions ? " + captions" : ""}\n`);
    return manifest.state;
  }
  await retryThumbnails(manifest, { manifestDir, manifestPath, api, out });
  const used = uploadsInLast24h(manifest, now);
  if (used >= dailyLimit) {
    out.write(`daily upload limit reached (${used}/${dailyLimit}): ${id} waits for the next run\n`);
    return manifest.state;
  }
  const video = target.media.find((media) => media.kind === "video");
  let entry = null;
  if (again) {
    if (open) settleRepeat(open, { status: "failed", error: `not live after a manual check (--retry): ${open.error ?? "no response"}` }, now);
    entry = startRepeat(manifest, id, now);
    saveManifest(manifestPath, manifest);
  }
  let inserted;
  try {
    inserted = await insertVideo(api, immediate, resolveMediaPath(manifestDir, video.path), manifest.language);
  } catch (error) {
    if (again) {
      const uncertain = error instanceof UncertainError;
      settleRepeat(entry, { status: uncertain ? "unknown" : "failed", error: error.message }, now);
      saveManifest(manifestPath, manifest);
      throw new PublishError(`${id}: repeat failed${uncertain ? ` without a response (the video may exist: check YouTube Studio; repeating again needs --retry ${id})` : ""}: ${error.message}`);
    }
    recordState(manifest, id, { status: error instanceof UncertainError ? "unknown" : "failed", error: error.message }, now);
    saveManifest(manifestPath, manifest);
    throw new PublishError(`${id}: ${error.message}`);
  }
  const url = videoUrl(target, inserted.id);
  // Saved right after the insert, so a crash during the extras never uploads the video twice.
  if (again) settleRepeat(entry, { status: "published", post_id: inserted.id, url, error: null }, now);
  else recordState(manifest, id, { status: "published", remote_id: inserted.id, url, publish_at: now.toISOString(), error: null }, now);
  saveManifest(manifestPath, manifest);
  const { warnings, pendingThumbnail } = await applyExtras(api, target, inserted.id, { manifestDir, language: manifest.language });
  if (again) {
    if (warnings.length) {
      settleRepeat(entry, { extra: { warnings } }, now);
      saveManifest(manifestPath, manifest);
    }
    out.write(repeatLine(id, url));
    if (warnings.length) out.write(`warnings: ${id} repeat ${inserted.id}: ${warnings.join("; ")}\n`);
    return manifest.state;
  }
  if (warnings.length) {
    manifest.state[id].extra = { warnings, ...(pendingThumbnail ? { pending_thumbnail: true } : {}) };
    saveManifest(manifestPath, manifest);
  }
  out.write(`published: ${id} ${target.visibility} ${url}${warnings.length ? ` (warnings: ${warnings.join("; ")})` : ""}\n`);
  return manifest.state;
}

export async function publish(manifest, { manifestDir, manifestPath, api, execute, now = new Date(), only = null, item = only, repeat = false, retry = [], dailyLimit = DEFAULT_DAILY_LIMIT, out = process.stdout }) {
  if (item) return publishItem(manifest, { manifestDir, manifestPath, api, execute, now, item, repeat, retry, dailyLimit, out });
  const { ready: pending, stale } = splitStale(pendingItems(manifest, { retry }), { now, minLeadSeconds: LIMITS.youtube.minLeadSeconds, execute });
  const errors = validateManifest(manifest, { manifestDir, forPublish: execute, now }).filter((error) => !manifest.items.some((entry) => error.startsWith(`${entry.id}:`) && !pending.includes(entry)));
  if (manifest.platform !== "youtube") errors.unshift(`manifest platform is ${manifest.platform}, not youtube`);
  if (errors.length) throw new PublishError(`invalid batch:\n- ${errors.join("\n- ")}`);
  for (const item of stale) out.write(`stale: ${item.id} publish_at ${item.publish_at} is past or too close to schedule; move it to a new batch\n`);

  for (const item of manifest.items) if (isDone(manifest, item.id)) out.write(`already ${manifest.state[item.id].status}: ${item.id} (${manifest.state[item.id].remote_id})\n`);
  reportBlocked(manifest, out, retry);
  if (execute) await retryThumbnails(manifest, { manifestDir, manifestPath, api, out });
  let used = uploadsInLast24h(manifest, now);
  for (const item of pending) {
    const when = item.scheduled ? `private until ${item.publish_at}` : item.visibility;
    if (!execute) {
      out.write(`dry run: ${item.id} ${item.type} ${when}${item.thumbnail ? " + thumbnail" : ""}${item.options?.playlist_id ? " + playlist" : ""}${item.options?.captions ? " + captions" : ""}\n`);
      continue;
    }
    if (used >= dailyLimit) {
      out.write(`daily upload limit reached (${used}/${dailyLimit}): ${item.id} waits for the next run\n`);
      break;
    }
    const video = item.media.find((media) => media.kind === "video");
    let inserted;
    try {
      inserted = await insertVideo(api, item, resolveMediaPath(manifestDir, video.path), manifest.language);
    } catch (error) {
      recordState(manifest, item.id, { status: error instanceof UncertainError ? "unknown" : "failed", error: error.message }, now);
      saveManifest(manifestPath, manifest);
      if (!(error instanceof UncertainError) && /quota/i.test(error.message)) {
        out.write(`quota exceeded: ${item.id} waits for the next run\n`);
        break;
      }
      throw new PublishError(`${item.id}: ${error.message}`);
    }
    used += 1;
    const url = videoUrl(item, inserted.id);
    recordState(manifest, item.id, { status: item.scheduled ? "scheduled" : "published", remote_id: inserted.id, url, publish_at: item.publish_at, error: null }, now);
    saveManifest(manifestPath, manifest);
    const { warnings, pendingThumbnail } = await applyExtras(api, item, inserted.id, { manifestDir, language: manifest.language });
    if (warnings.length) {
      manifest.state[item.id].extra = { warnings, ...(pendingThumbnail ? { pending_thumbnail: true } : {}) };
      saveManifest(manifestPath, manifest);
    }
    out.write(`${item.scheduled ? "scheduled" : "published"}: ${item.id} ${when} ${url}${warnings.length ? ` (warnings: ${warnings.join("; ")})` : ""}\n`);
  }
  return manifest.state;
}

function flag(argv, name) {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
}

export async function main(argv, { env = process.env, fetchImpl = fetch, out = process.stdout } = {}) {
  const valued = new Set(["--now", "--only", "--item", "--retry", "--daily-limit", "--profile", "--package-dir"]);
  const manifestPath = argv.find((arg, index) => !arg.startsWith("--") && !valued.has(argv[index - 1]));
  if (!manifestPath) throw new PublishError("usage: publish-youtube.mjs <manifest.json> [--execute] [--now ISO] [--item <id> [--repeat]] [--retry <id,id>] [--daily-limit N] [--profile <profile.md>] [--manual] [--package-dir <dir>]");
  const execute = argv.includes("--execute");
  const { item, repeat } = itemFlags(argv, ["--only"]);
  const now = flag(argv, "now") ? new Date(flag(argv, "now")) : new Date();
  if (manualRequested(argv, "youtube")) {
    const manifest = loadManifest(manifestPath);
    // Manual items go to a person at their time: only due ones (--item hands one out now).
    const items = pendingItems(manifest).filter((entry) => isDueNow(manifest, entry, now));
    return publishManual(manifest, { manifestDir: dirname(resolve(manifestPath)), manifestPath, items, item, repeat, execute, now, packageDir: flag(argv, "package-dir") ?? null, out });
  }
  const api = execute ? { fetchImpl, token: await accessToken(googleCredentials("YOUTUBE_", env), fetchImpl) } : null;
  return publish(loadManifest(manifestPath), {
    manifestDir: dirname(resolve(manifestPath)),
    manifestPath,
    api,
    execute,
    now,
    item,
    repeat,
    retry: String(flag(argv, "retry") ?? "").split(",").filter(Boolean),
    dailyLimit: Number(flag(argv, "daily-limit") ?? env.YOUTUBE_DAILY_UPLOAD_LIMIT ?? DEFAULT_DAILY_LIMIT),
    out,
  });
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
