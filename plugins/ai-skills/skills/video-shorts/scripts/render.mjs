#!/usr/bin/env node
// Renders a 9:16 Short/Reel (spec format "portrait", the default) or a 16:9 long-form video (format "landscape") from a
// video spec with the bundled Remotion studio, then normalizes the mix to -16 LUFS integrated (two-pass ffmpeg
// loudnorm, video stream copied). Run voice.mjs first. Scenes with a "chapter" title give the YouTube chapters.
// When the profile sets video.screen_disclaimer, every product screen gets it under it and the render stops when one
// lacks it. Without it (opt-in) product screens render bare and the render warns.
// Usage: render.mjs --spec <video.json> --out <file.mp4> [--profile <profile.md>] [--work .cache/video-shorts]
//        [--studio <dir with node_modules>] [--no-music] [--allow-cut-edges] [--assets <campaign brief>]
// With --assets, or else the profile's campaign_brief (resolved from the repository root), the spec may use the brief's music, sound effects (sfx) and stock
// clips (footage scenes whose video is a video asset); each file must match its recorded sha256. Without it, sfx are
// refused. Stock clips are not product screens: no screen disclaimer, and their label defaults to "Vídeo: <source>".
// Screen focus/pan_to frames whose edges slice UI text or controls are refused (luminance scan of the screenshot);
// --allow-cut-edges skips that scan for a frame you checked by eye.
// The hook may show a real screenshot (image) or recording (video) with its title over it; a text-only hook warns.
// Screen and hook scenes may highlight a field with callout {x, y, w, h, label} or point at it with an animated
// cursor {x, y, click}, both in image pixels and inside the view the camera settles on. A cta needs button and url
// (on the profile's site_domains), and may show a qr image the project provides. When the profile lists screens,
// every screenshot must be one of them and the hook's screen must be a hero screen.
// Story scenes (pain, turn, offer, a kinetic hook, and tone or magnify on any scene) need story or pains in the profile;
// a spec that cites a structure of the profile must play its beats in that structure's order. See story-scenes.mjs.
// Prints {path, format, width, height, duration, chapters, chapter_lines, synthetic_media, ai_audio, ai_audio_engine, voice, music, assets} (music: the manifest entry with
// license evidence, checked against its sha256; assets: the ids of the campaign assets used). Paths in the spec are relative to the current
// directory (the repository root).
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chapterLines, citationErrors, imageSize, isMain, profileScreens, readProfileConfig, screenUseErrors, specStructureErrors, storyProfile, videoInfo } from "./social-manifest.mjs";
import { FPS, sceneTiming, totalSeconds } from "./timing.mjs";
import { musicEntry, specAssets } from "./credits.mjs";
import { DEFAULT_COLORS, isKinetic, magnifiedBoxes, storyProps, storySceneErrors } from "./story-scenes.mjs";
import { findAsset, resolveAssets, sha256File, videoLabel } from "./social-assets.mjs";
import { textWidth } from "./story-visuals.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = resolve(here, "../assets/studio");
const LOUDNESS = { I: -16, TP: -1.5, LRA: 11 };

export class RenderError extends Error {}

/** Music bed level between narration lines and under the voice (ducked), as gain in (0, 1]. */
export const DEFAULT_MUSIC_VOLUME = { bed: 0.18, ducked: 0.07 };
/** Sound effect gain when the spec gives none; effects play over everything and are never ducked. */
export const DEFAULT_SFX_VOLUME = 0.6;

/**
 * Music levels and their errors: the spec's music_volume {bed, ducked} over the profile's video.music.bed_volume
 * and ducked_volume, over the defaults. Each must be a number in (0, 1], and ducked at most bed.
 */
export function musicVolume(spec, config) {
  const music = config?.video?.music ?? {};
  const override = spec?.music_volume;
  const errors = [];
  if (override !== undefined && (override === null || typeof override !== "object" || Array.isArray(override))) errors.push("music_volume must be an object {bed, ducked}");
  const pick = (key, profileKey) => {
    if (override && typeof override === "object" && override[key] !== undefined) return [override[key], `music_volume.${key}`];
    if (music[profileKey] !== undefined) return [music[profileKey], `video.music.${profileKey}`];
    return [DEFAULT_MUSIC_VOLUME[key], null];
  };
  const [bed, bedFrom] = pick("bed", "bed_volume");
  const [ducked, duckedFrom] = pick("ducked", "ducked_volume");
  for (const [value, from] of [[bed, bedFrom], [ducked, duckedFrom]]) {
    if (from && (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 1)) errors.push(`${from} must be a number greater than 0 and at most 1 (got ${JSON.stringify(value)})`);
  }
  if (!errors.length && ducked > bed) errors.push(`${duckedFrom ?? "the default ducked volume"} (${ducked}) must not be louder than ${bedFrom ?? "the default bed volume"} (${bed}): the music ducks under the voice`);
  return { volume: { bed, ducked }, errors };
}

/** Spec formats: the Remotion composition and canvas of each. */
export const FORMATS = { portrait: { composition: "Short", width: 1080, height: 1920 }, landscape: { composition: "Video", width: 1920, height: 1080 } };

export const specFormat = (spec) => spec?.format ?? "portrait";

/**
 * Chapters of a rendered video: each scene with a `chapter` title starts one at the scene's start, for the YouTube
 * description ("0:00 <title>" lines). scenes: the render props scenes, in the spec's order.
 */
export function sceneChapters(spec, scenes) {
  const chapters = [];
  let frames = 0;
  scenes.forEach((scene, index) => {
    const title = spec.scenes[index]?.chapter;
    if (typeof title === "string" && title.trim()) chapters.push({ at: Math.round((frames / FPS) * 100) / 100, title: title.trim() });
    frames += scene.durationInFrames;
  });
  return chapters;
}

/** The window that shows screens and footage in Short.tsx (L.screen): 1000x720 on both canvases. */
export const SCREEN_FRAME = { width: 1000, height: 720 };
/** Longest screen disclaimer that fits one line under the screen frame. */
export const DISCLAIMER_MAX = 80;

/** Largest camera scale: 2.4x the scale that covers the window, or 1.25 screen pixels per image pixel if that is closer. */
export const maxZoom = (cover) => Math.max(cover * 2.4, 1.25);

/** The smallest camera scale of the profile (video.min_screen_scale: a number, or {portrait, landscape}) for a format, or null. */
export function minScreenScale(config, format) {
  const value = config?.video?.min_screen_scale;
  return value !== null && typeof value === "object" ? value[format] ?? null : value ?? null;
}

/** Errors of the profile's video.min_screen_scale and video.callout_dim. */
export function screenRuleErrors(config) {
  const video = config?.video ?? {};
  const between = (value, low, high) => typeof value === "number" && value >= low && value <= high;
  const errors = [];
  const scale = video.min_screen_scale;
  if (scale !== undefined) {
    const isMap = scale !== null && typeof scale === "object" && !Array.isArray(scale);
    const entries = isMap ? Object.entries(scale) : [["portrait", scale]];
    if (!entries.length || entries.some(([name, value]) => !FORMATS[name] || !between(value, 0.1, 1))) errors.push(`profile video.min_screen_scale must be a number from 0.1 to 1, or {portrait, landscape} of them (got ${JSON.stringify(scale)})`);
  }
  if (video.callout_dim !== undefined && !between(video.callout_dim, 0, 0.6)) errors.push(`profile video.callout_dim must be a number from 0 to 0.6 (got ${JSON.stringify(video.callout_dim)})`);
  return errors;
}

/** Error of a screen whose UI text stays too small once the camera settles; a magnified field is readable on its own. */
export function screenScaleError(where, scene, image, min) {
  if (!min || !image || !scene.image || scene.magnify) return null;
  const { scale } = screenCamera(settledBox(scene, image), image);
  if (scale >= min - 0.005) return null;
  return `${where}: the screen settles at ${Math.round(scale * 100)}% of its source pixels, and the profile asks for ${Math.round(min * 100)}% (video.min_screen_scale): its UI text is too small to read on a phone; end on a focus or pan_to box at most ${Math.floor(SCREEN_FRAME.width / min)} image pixels wide around the field the scene talks about, or use magnify`;
}

/** The profile's required line under every product screen (video.screen_disclaimer), or null. */
export function screenDisclaimer(config) {
  const text = config?.video?.screen_disclaimer;
  return typeof text === "string" && text.trim() ? text.trim() : null;
}

/** Scene kinds that may show a real screenshot (image) or a recording (video): the hook shows one in its first 2 s. */
export const IMAGE_KINDS = ["screen", "hook"];
export const VIDEO_KINDS = ["footage", "hook"];

/** Scenes that show the product: screenshots, and recordings that are neither AI-generated footage nor stock clips. */
export function showsProductScreen(scene) {
  if (scene.kind === "screen") return true;
  if (scene.kind === "hook" && scene.image) return true;
  return (scene.kind === "footage" || (scene.kind === "hook" && Boolean(scene.video))) && scene.synthetic !== true && scene.stock !== true;
}

/** The campaign's video asset a footage scene shows (a stock clip), or null for a recording of the product. */
export function stockClip(scene, assets) {
  return VIDEO_KINDS.includes(scene.kind) && scene.video ? findAsset(assets, scene.video, "video") : null;
}

/** The camera box a screen settles on: pan_to, else focus, else the whole image. */
function settledBox(scene, image) {
  return scene.pan_to ?? scene.focus ?? { x: 0, y: 0, w: image.width, h: image.height };
}

const inside = (inner, outer) => inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + (inner.w ?? 0) <= outer.x + outer.w + 0.5 && inner.y + (inner.h ?? 0) <= outer.y + outer.h + 0.5;

/** Errors of a scene's callout ({x, y, w, h, label}) and cursor ({x, y, click}): on a screenshot, visible once the camera settles. */
export function overlayErrors(where, scene, image) {
  const errors = [];
  if (scene.callout === undefined && scene.cursor === undefined) return errors;
  if (!scene.image) return [`${where}: callout and cursor point at a screenshot and need an image`];
  const view = image ? visibleRect(settledBox(scene, image), image) : null;
  if (scene.callout !== undefined) {
    const box = scene.callout;
    if (!box || !["x", "y", "w", "h"].every((key) => Number.isFinite(box[key])) || box.w <= 0 || box.h <= 0) errors.push(`${where}: callout must be {x, y, w, h, label} in image pixels`);
    else if (box.label !== undefined && (typeof box.label !== "string" || !box.label.trim())) errors.push(`${where}: callout.label must be a non-empty string`);
    else if (box.label && textWidth(box.label, 26) + 36 > SCREEN_FRAME.width / 2) errors.push(`${where}: callout label "${box.label}" is too long and the screen window would cut it; shorten it`);
    else if (view && !inside(box, view)) errors.push(`${where}: callout ${box.w}x${box.h} at ${box.x},${box.y} is not inside the view the camera settles on (${Math.round(view.x)},${Math.round(view.y)} ${Math.round(view.w)}x${Math.round(view.h)}); move pan_to or focus so the highlighted field shows whole`);
  }
  if (scene.cursor !== undefined) {
    const point = scene.cursor;
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || (point.click !== undefined && typeof point.click !== "boolean")) errors.push(`${where}: cursor must be {x, y, click} in image pixels`);
    else if (view && !inside(point, view)) errors.push(`${where}: cursor point ${point.x},${point.y} is not inside the view the camera settles on`);
  }
  return errors;
}

/** The host of a CTA url ("example.com/teste" -> "example.com"). */
export function urlHost(url) {
  return String(url ?? "").trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[/?#]/)[0].toLowerCase();
}

/** The CTA shows a button label and the visible domain of a site_domains page; an optional QR is a file the project provides. */
export function ctaErrors(where, scene, root, config) {
  const errors = [];
  if (typeof scene.button !== "string" || !scene.button.trim()) errors.push(`${where}: ${scene.kind} needs a button (the call to action label drawn as the primary button)`);
  if (typeof scene.url !== "string" || !scene.url.trim()) errors.push(`${where}: ${scene.kind} needs a url (the domain shown under the button)`);
  else {
    const domains = (config?.site_domains ?? []).map((domain) => urlHost(domain));
    const host = urlHost(scene.url);
    if (domains.length && !domains.some((domain) => host === domain || host.endsWith(`.${domain}`))) errors.push(`${where}: ${scene.kind} url ${scene.url} is not on the profile's site_domains (${domains.join(", ")}); show the domain the item's link goes to`);
  }
  if (scene.qr !== undefined && (typeof scene.qr !== "string" || !existsSync(resolve(root, scene.qr)))) errors.push(`${where}: qr file not found: ${scene.qr} (a QR image of the item's link the project generates)`);
  return errors;
}

/**
 * Errors of a scene's magnify: [{x, y, w, h}] in image pixels, the real fields of the screenshot drawn larger in place.
 * The camera must be still, every box inside its view, and the enlarged boxes apart.
 */
export function magnifyErrors(where, scene, image) {
  if (scene.magnify === undefined) return [];
  if (!scene.image) return [`${where}: magnify enlarges fields of a screenshot and needs an image`];
  if (scene.pan_to) return [`${where}: magnify needs a still camera; drop pan_to`];
  const boxes = scene.magnify;
  if (!Array.isArray(boxes) || !boxes.length || boxes.length > 4 || boxes.some((field) => !field || !["x", "y", "w", "h"].every((key) => Number.isFinite(field[key])) || field.w <= 0 || field.h <= 0)) return [`${where}: magnify must list 1 to 4 boxes {x, y, w, h} in image pixels`];
  if (!image) return [];
  const view = visibleRect(settledBox(scene, image), image);
  const outside = boxes.filter((field) => !inside(field, view));
  if (outside.length) return outside.map((field) => `${where}: magnify box ${field.w}x${field.h} at ${field.x},${field.y} is not inside the view (${Math.round(view.x)},${Math.round(view.y)} ${Math.round(view.w)}x${Math.round(view.h)})`);
  return magnifiedBoxes(boxes, view, SCREEN_FRAME) ? [] : [`${where}: the magnify boxes are too wide or too close to grow without covering each other: use fewer or smaller boxes, or a closer focus`];
}

/** Warnings that do not stop the render: a hook with no real screen or result in its first 2 s, unless it is kinetic. */
export function specWarnings(spec) {
  const hook = (spec.scenes ?? []).find((scene) => scene.kind === "hook");
  if (hook && !hook.image && !hook.video && !isKinetic(hook)) return [`scene ${hook.id}: the hook shows only text; show a real screen or result in the first 2 s (hook image or video, with the title over it)`];
  return [];
}

/** Errors of the campaign assets a spec uses: sound effects (which need a brief), stock clips, and brief music, each hash-checked. */
export function assetErrors(spec, root, assets) {
  const errors = [];
  const check = (asset, path) => {
    if (!existsSync(resolve(root, path))) return;
    const actual = sha256File(resolve(root, path));
    if (actual !== asset.sha256) errors.push(`asset ${asset.id}: ${path} does not match the sha256 in the campaign brief (got ${actual}); download it again with drive.mjs download-assets`);
  };
  const guard = (fn) => {
    try {
      fn();
    } catch (error) {
      errors.push(error.message);
    }
  };
  if (spec.sfx !== undefined) {
    if (!Array.isArray(spec.sfx)) errors.push("sfx must be an array of {file, scene, at, volume}");
    else if (spec.sfx.length && !assets) errors.push("sfx need --assets: every sound effect must be a sfx asset of the campaign brief, with its license evidence");
    else {
      const sceneIds = new Set((spec.scenes ?? []).map((scene) => scene.id));
      spec.sfx.forEach((effect, index) => {
        const where = `sfx #${index + 1}`;
        if (!effect || typeof effect.file !== "string" || !effect.file) return errors.push(`${where}: file is required`);
        if (!sceneIds.has(effect.scene)) errors.push(`${where}: scene ${JSON.stringify(effect.scene)} is not a scene id of the spec`);
        if (effect.at !== undefined && (typeof effect.at !== "number" || !Number.isFinite(effect.at) || effect.at < 0)) errors.push(`${where}: at must be seconds from the scene start, 0 or more`);
        if (effect.volume !== undefined && (typeof effect.volume !== "number" || !(effect.volume > 0) || effect.volume > 1)) errors.push(`${where}: volume must be a number greater than 0 and at most 1`);
        if (!existsSync(resolve(root, effect.file))) return errors.push(`${where}: file not found: ${effect.file} (download it with drive.mjs download-assets)`);
        guard(() => {
          const asset = findAsset(assets, effect.file, "sfx");
          if (!asset) errors.push(`${where}: ${effect.file} is not a sfx asset of the campaign brief`);
          else check(asset, effect.file);
        });
      });
    }
  }
  if (!assets) return errors;
  for (const scene of spec.scenes ?? []) guard(() => {
    const asset = stockClip(scene, assets);
    if (asset) check(asset, scene.video);
  });
  return errors;
}

/** Same camera as ScreenImage in Short.tsx: the box fills the frame, never zooming out past cover nor in past maxZoom. */
export function screenCamera(box, image, frame = SCREEN_FRAME) {
  const cover = Math.max(frame.width / image.width, frame.height / image.height);
  const scale = Math.max(cover, Math.min(frame.width / box.w, frame.height / box.h, maxZoom(cover)));
  return { scale, visibleWidth: frame.width / scale, visibleHeight: frame.height / scale };
}

/** A camera box that the frame cannot show whole: its edges, and any label or sidebar item on them, get cut. */
export function boxFitError(where, name, box, image) {
  if (box.x < 0 || box.y < 0 || box.x + box.w > image.width + 0.5 || box.y + box.h > image.height + 0.5) return `${where}: ${name} box goes past the image (${image.width}x${image.height})`;
  const camera = screenCamera(box, image);
  if (box.w <= camera.visibleWidth + 1 && box.h <= camera.visibleHeight + 1) return null;
  return `${where}: ${name} box ${box.w}x${box.h} does not fit the ${SCREEN_FRAME.width}x${SCREEN_FRAME.height} screen frame: the camera shows at most ${Math.round(camera.visibleWidth)}x${Math.round(camera.visibleHeight)} image pixels at that zoom, so the box edges (labels, sidebar items, buttons) would be cut; use a box with the frame's ${SCREEN_FRAME.width}:${SCREEN_FRAME.height} aspect inside the image`;
}

/** The image rectangle (in image pixels) the frame shows for a camera box, clamped to the image like Short.tsx. */
export function visibleRect(box, image, frame = SCREEN_FRAME) {
  const { scale } = screenCamera(box, image, frame);
  const offsetX = Math.min(0, Math.max(frame.width - image.width * scale, frame.width / 2 - (box.x + box.w / 2) * scale));
  const offsetY = Math.min(0, Math.max(frame.height - image.height * scale, frame.height / 2 - (box.y + box.h / 2) * scale));
  return { x: -offsetX / scale + 0, y: -offsetY / scale + 0, w: frame.width / scale, h: frame.height / scale };
}

/** Edge check tuning, in image pixels and 0-255 luminance. */
export const EDGE_CHECK = { margin: 6, span: 10, ink: 40, flat: 24, minHits: 3 };

/**
 * Frame edges that slice UI content. Each edge inside the image (an image edge is the screenshot's own end) and the
 * `margin` pixels inward are scanned: a pixel off the line's background whose neighbourhood across the edge is not
 * flat is a glyph or control being cut. Flat crossings (dividers, borders, filled panels) are allowed.
 * gray: {width, height, data} with one luminance byte per pixel.
 */
export function edgeCuts(gray, rect, tuning = EDGE_CHECK) {
  const { width, height, data } = gray;
  const at = (x, y) => data[y * width + x];
  const x0 = Math.round(rect.x);
  const y0 = Math.round(rect.y);
  const x1 = Math.min(width, Math.round(rect.x + rect.w)) - 1;
  const y1 = Math.min(height, Math.round(rect.y + rect.h)) - 1;
  const edges = [];
  if (x0 > 0) edges.push({ edge: "left", vertical: true, pos: x0, step: 1 });
  if (x1 < width - 1) edges.push({ edge: "right", vertical: true, pos: x1, step: -1 });
  if (y0 > 0) edges.push({ edge: "top", vertical: false, pos: y0, step: 1 });
  if (y1 < height - 1) edges.push({ edge: "bottom", vertical: false, pos: y1, step: -1 });
  const cuts = [];
  for (const { edge, vertical, pos, step } of edges) {
    const [from, to] = vertical ? [Math.max(0, y0), y1] : [Math.max(0, x0), x1];
    const hits = new Set();
    for (let d = 0; d <= tuning.margin; d += 1) {
      const line = pos + d * step;
      const sample = (t) => (vertical ? at(line, t) : at(t, line));
      const values = [];
      for (let t = from; t <= to; t += 1) values.push(sample(t));
      const background = [...values].sort((a, b) => a - b)[values.length >> 1];
      for (let t = from; t <= to; t += 1) {
        if (Math.abs(sample(t) - background) <= tuning.ink) continue;
        let low = 255;
        let high = 0;
        const limit = vertical ? width : height;
        for (let k = Math.max(0, line - tuning.span); k <= Math.min(limit - 1, line + tuning.span); k += 1) {
          const value = vertical ? at(k, t) : at(t, k);
          low = Math.min(low, value);
          high = Math.max(high, value);
        }
        if (high - low >= tuning.flat) hits.add(t);
      }
    }
    if (hits.size >= tuning.minHits) {
      const sorted = [...hits].sort((a, b) => a - b);
      cuts.push({ edge, at: pos, from: sorted[0], to: sorted.at(-1) });
    }
  }
  return cuts;
}

/** Spec errors for camera boxes whose frame edges slice UI text or controls, given the screenshot's luminance. */
export function cutEdgeErrors(where, name, box, gray) {
  const rect = visibleRect(box, { width: gray.width, height: gray.height });
  return edgeCuts(gray, rect).map((cut) => `${where}: ${name} frame ${cut.edge} edge (${cut.edge === "left" || cut.edge === "right" ? "x" : "y"}=${cut.at}) cuts UI content between ${cut.edge === "left" || cut.edge === "right" ? "y" : "x"}=${cut.from} and ${cut.to}; move or resize the box so the edge falls on empty background with a margin, make it span the full screenshot ${cut.edge === "left" || cut.edge === "right" ? "width" : "height"}, or crop the screenshot to the useful area when capturing it`);
}

/** Screenshot luminance through ffmpeg (already required for rendering), or null when it cannot be decoded. */
export function readGray(path) {
  const size = imageSize(path);
  if (!size?.width || !size?.height) return null;
  try {
    const data = execFileSync("ffmpeg", ["-v", "error", "-i", path, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"], { maxBuffer: size.width * size.height + 1024 * 1024 });
    return data.length >= size.width * size.height ? { width: size.width, height: size.height, data } : null;
  } catch {
    return null;
  }
}

/** Footage fills the frame with object-fit cover: a clip of another aspect loses its sides or its top and bottom. */
export function footageFitError(where, width, height) {
  const target = SCREEN_FRAME.width / SCREEN_FRAME.height;
  const aspect = width / height;
  if (Math.abs(aspect - target) / target <= 0.02) return null;
  const wide = aspect > target;
  const lost = Math.round((1 - (wide ? target / aspect : aspect / target)) * 100);
  const suggestion = wide ? `${Math.round(height * target)}:${height}:x:y` : `${width}:${Math.round(width / target)}:x:y`;
  return `${where}: footage ${width}x${height} is cut to the ${SCREEN_FRAME.width}:${SCREEN_FRAME.height} screen frame (${lost}% of its ${wide ? "width" : "height"} is lost); crop it to that aspect (for example ${suggestion})`;
}

/** Spec checks that keep fake product UIs, missing files, cut screens, and an oversized disclaimer out before rendering. */
export function specErrors(spec, root = process.cwd(), config = null, { pixels = null, assets = null } = {}) {
  const errors = [];
  const disclaimer = screenDisclaimer(config);
  if (disclaimer && disclaimer.length > DISCLAIMER_MAX) errors.push(`video.screen_disclaimer has ${disclaimer.length} characters; keep it within ${DISCLAIMER_MAX} so it fits one line under the screen`);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(spec.id ?? "")) errors.push("id must be kebab-case");
  if (!FORMATS[specFormat(spec)]) errors.push(`format must be ${Object.keys(FORMATS).join(" or ")} (got ${JSON.stringify(spec.format)})`);
  if (!Array.isArray(spec.scenes) || !spec.scenes.length) errors.push("scenes is required");
  errors.push(...screenRuleErrors(config));
  const allowList = profileScreens(config);
  errors.push(...allowList.errors.map((error) => `profile ${error}`));
  const story = storyProfile(config);
  errors.push(...story.errors.map((error) => `profile ${error}`));
  if (!story.errors.length) {
    const cited = citationErrors(spec, story);
    errors.push(...cited, ...(cited.length ? [] : specStructureErrors(spec, story)));
  }
  const pain = story.pains.find((entry) => entry?.id === spec.pain) ?? null;
  const chaptered = (spec.scenes ?? []).filter((scene) => scene.chapter !== undefined);
  for (const scene of chaptered) if (typeof scene.chapter !== "string" || !scene.chapter.trim()) errors.push(`scene ${scene.id ?? "?"}: chapter must be a non-empty title`);
  if (chaptered.length && spec.scenes[0]?.chapter === undefined) errors.push("chapters: the first scene needs a chapter (YouTube chapters start at 0:00)");
  for (const scene of spec.scenes ?? []) {
    const where = `scene ${scene.id ?? "?"}`;
    if (!scene.id) errors.push(`${where}: id is required`);
    if (scene.kind === "screen" && !scene.image) errors.push(`${where}: screen scenes need an image (a real screenshot the project provides)`);
    if (scene.kind === "footage" && !scene.video) errors.push(`${where}: footage scenes need a video (a real recording or a supplied clip)`);
    for (const path of [scene.image, scene.video].filter(Boolean)) if (!existsSync(resolve(root, path))) errors.push(`${where}: file not found: ${path}`);
    if (scene.generated_ui) errors.push(`${where}: AI-generated product UI is not allowed; use a real screenshot or recording`);
    if (scene.image && !IMAGE_KINDS.includes(scene.kind)) errors.push(`${where}: image is for screen and hook scenes`);
    if (scene.video && !VIDEO_KINDS.includes(scene.kind)) errors.push(`${where}: video is for footage and hook scenes`);
    if (scene.kind === "hook" && scene.image && scene.video) errors.push(`${where}: a hook shows an image or a video, not both`);
    if (scene.kind === "cta" || scene.kind === "offer") errors.push(...ctaErrors(where, scene, root, config));
    errors.push(...storySceneErrors(where, scene, { story, config, format: specFormat(spec), pain, optedIn: !config || story.declared }));
    if (IMAGE_KINDS.includes(scene.kind) && scene.image) errors.push(...screenUseErrors(where, scene.image, allowList, { main: scene.kind === "hook" }));
    if (scene.kind === "hook" && scene.video && !scene.synthetic && !stockClip(scene, assets)) errors.push(...screenUseErrors(where, scene.video, allowList, { main: true }));
    let imageSizeOf = null;
    if (IMAGE_KINDS.includes(scene.kind) && scene.image && existsSync(resolve(root, scene.image))) {
      const size = imageSize(resolve(root, scene.image));
      if (size?.width && size?.height) {
        const image = { width: size.width, height: size.height };
        imageSizeOf = image;
        const gray = pixels ? pixels(resolve(root, scene.image)) : null;
        for (const [name, box] of [["focus", scene.focus ?? { x: 0, y: 0, w: image.width, h: image.height }], ["pan_to", scene.pan_to]]) {
          const error = box ? boxFitError(where, name, box, image) : null;
          if (error) errors.push(error);
          else if (box && gray?.width === image.width && gray?.height === image.height) errors.push(...cutEdgeErrors(where, name, box, gray));
        }
      }
    }
    const small = screenScaleError(where, scene, imageSizeOf, minScreenScale(config, specFormat(spec)));
    if (small) errors.push(small);
    errors.push(...overlayErrors(where, scene, imageSizeOf), ...magnifyErrors(where, scene, imageSizeOf));
    if (VIDEO_KINDS.includes(scene.kind) && scene.video && scene.crop) {
      const [width, height] = String(scene.crop).split(":").map(Number);
      const error = width > 0 && height > 0 ? footageFitError(where, width, height) : `${where}: crop must be w:h:x:y in pixels`;
      if (error) errors.push(error);
    }
  }
  if (spec.music && !existsSync(resolve(root, spec.music))) errors.push(`music not found: ${spec.music} (download it with drive.mjs download-folder)`);
  errors.push(...musicVolume(spec, config).errors);
  errors.push(...assetErrors(spec, root, assets));
  return errors;
}

function sh(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, { stdio: "inherit", ...options });
  if (result.status !== 0) throw new RenderError(`${cmd} ${args[0]} failed (exit ${result.status})`);
}

function prepareStudio(work, studioOverride) {
  if (studioOverride) return resolve(studioOverride);
  const studio = join(work, "studio");
  const lock = (dir) => (existsSync(join(dir, "package-lock.json")) ? readFileSync(join(dir, "package-lock.json"), "utf8") : null);
  if (lock(studio) !== lock(TEMPLATE)) rmSync(join(studio, "node_modules"), { recursive: true, force: true });
  cpSync(TEMPLATE, studio, { recursive: true });
  // Pinned by the bundled lockfile; install scripts stay off (Remotion's platform binaries are optional dependencies).
  if (!existsSync(join(studio, "node_modules", ".bin", "remotion"))) sh("npm", ["ci", "--no-audit", "--no-fund", "--ignore-scripts"], { cwd: studio });
  return studio;
}

function cutClip(scene, source, output) {
  const args = ["-v", "error", "-y"];
  if (scene.from !== undefined) args.push("-ss", String(scene.from));
  if (scene.to !== undefined) args.push("-to", String(scene.to));
  args.push("-i", source, "-vf", [scene.crop ? `crop=${scene.crop}` : null, "fps=30", "setsar=1"].filter(Boolean).join(","), "-an", "-c:v", "libx264", "-crf", "16", "-preset", "medium", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output);
  execFileSync("ffmpeg", args);
  return videoInfo(output)?.duration ?? null;
}

export function normalizeLoudness(input, output) {
  const filter = `loudnorm=I=${LOUDNESS.I}:TP=${LOUDNESS.TP}:LRA=${LOUDNESS.LRA}`;
  const probe = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", input, "-af", `${filter}:print_format=json`, "-f", "null", "-"], { encoding: "utf8" });
  const measured = JSON.parse(probe.stderr.slice(probe.stderr.lastIndexOf("{"), probe.stderr.lastIndexOf("}") + 1));
  const second = `${filter}:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true`;
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", input, "-c:v", "copy", "-af", second, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", output]);
}

/** Product screens rendered without any disclaimer because the profile sets none (opt-in), by scene id. */
export function undisclaimedScreens(props, config) {
  if (screenDisclaimer(config)) return [];
  return props.scenes.filter((scene) => showsProductScreen(scene)).map((scene) => scene.id);
}

/** When the profile sets a disclaimer, every product screen in the render props must carry it, exactly. */
export function disclaimerErrors(props, config) {
  const required = screenDisclaimer(config);
  if (!required) return [];
  return props.scenes.filter((scene) => showsProductScreen(scene) && scene.disclaimer !== required).map((scene) => `scene ${scene.id}: shows a product screen without the profile's video.screen_disclaimer`);
}

/** ai_audio, the TTS engine and the voice of the rendered narration (voice.json entries from voice.mjs). */
export function narrationInfo(scenes, voice) {
  const voiced = scenes.filter((scene) => scene.voiceFile).map((scene) => voice[scene.id]).filter(Boolean);
  if (!voiced.length) return { ai_audio: false, ai_audio_engine: null, voice: null };
  return { ai_audio: true, ai_audio_engine: voiced[0].engine ?? "piper", voice: voiced[0].voice ?? null };
}

export function buildProps(spec, { config, root, jobDir, jobPublic, voice, music, assets = null, cut = cutClip }) {
  const brand = config?.brand ?? {};
  const disclaimer = screenDisclaimer(config);
  const colors = { ...DEFAULT_COLORS, ...(brand.colors ?? {}) };
  const story = storyProfile(config);
  mkdirSync(jobDir, { recursive: true });
  const copy = (path, name) => {
    copyFileSync(resolve(root, path), join(jobDir, name));
    return `${jobPublic}/${name}`;
  };
  const fontFile = brand.font?.files?.[0] ? copy(typeof brand.font.files[0] === "string" ? brand.font.files[0] : brand.font.files[0].path, `font${extname(typeof brand.font.files[0] === "string" ? brand.font.files[0] : brand.font.files[0].path)}`) : null;
  const scenes = spec.scenes.map((scene, index) => {
    const stock = stockClip(scene, assets);
    const entry = { id: scene.id, kind: scene.kind, caption: scene.voice ?? "", title: scene.title, highlight: scene.highlight, headline: scene.headline, body: scene.body, button: scene.button, url: scene.url, label: scene.label ?? (stock ? videoLabel(stock, config?.language) : undefined), focus: scene.focus, panTo: scene.pan_to, callout: scene.callout, calloutDim: scene.callout ? config?.video?.callout_dim : undefined, cursor: scene.cursor, synthetic: scene.synthetic === true ? true : undefined, stock: stock ? true : undefined, disclaimer: disclaimer && showsProductScreen({ ...scene, stock: Boolean(stock) }) ? disclaimer : undefined };
    let clipSeconds = null;
    if (scene.qr) entry.qr = copy(scene.qr, `${index}-qr${extname(scene.qr)}`);
    if (scene.image) {
      entry.image = copy(scene.image, `${index}-${basename(scene.image)}`);
      const size = imageSize(resolve(root, scene.image));
      if (size) Object.assign(entry, { imageWidth: size.width, imageHeight: size.height });
    }
    if (scene.video) {
      const name = `${index}-${basename(scene.video, extname(scene.video))}.mp4`;
      clipSeconds = cut(scene, resolve(root, scene.video), join(jobDir, name));
      entry.video = `${jobPublic}/${name}`;
    }
    const voiced = voice[scene.id];
    if (scene.voice && voiced) {
      copyFileSync(join(voice.__dir, `${scene.id}.wav`), join(jobDir, `${scene.id}.wav`));
      entry.voiceFile = `${jobPublic}/${scene.id}.wav`;
    } else entry.voiceFile = null;
    Object.assign(entry, sceneTiming(scene, { voiceSeconds: voiced?.duration ?? null, clipSeconds }));
    Object.assign(entry, storyProps(scene, { story, config, colors, format: specFormat(spec) }));
    if (scene.magnify && entry.imageWidth) entry.magnify = magnifiedBoxes(scene.magnify, visibleRect(settledBox(scene, { width: entry.imageWidth, height: entry.imageHeight }), { width: entry.imageWidth, height: entry.imageHeight }), SCREEN_FRAME);
    for (const key of Object.keys(entry)) if (entry[key] === undefined) delete entry[key];
    return entry;
  });
  const logo = brand.logo ? copy(brand.logo, `logo${extname(brand.logo)}`) : null;
  const { volume, errors } = musicVolume(spec, config);
  if (errors.length) throw new RenderError(`invalid music volume:\n- ${errors.join("\n- ")}`);
  if ((spec.sfx ?? []).length && !assets) throw new RenderError("sfx need --assets: every sound effect must be a sfx asset of the campaign brief");
  const starts = {};
  scenes.reduce((offset, scene) => {
    starts[scene.id] = { from: offset, frames: scene.durationInFrames };
    return offset + scene.durationInFrames;
  }, 0);
  const sfx = (spec.sfx ?? []).map((effect, index) => {
    const scene = starts[effect.scene];
    if (!scene) throw new RenderError(`sfx #${index + 1}: scene ${JSON.stringify(effect.scene)} is not a scene id of the spec`);
    const at = Math.round((effect.at ?? 0) * FPS);
    if (at >= scene.frames) throw new RenderError(`sfx #${index + 1}: at ${effect.at} s is past the end of scene ${effect.scene} (${(scene.frames / FPS).toFixed(2)} s)`);
    return { src: copy(effect.file, `sfx-${index}-${basename(effect.file)}`), from: scene.from + at, volume: effect.volume ?? DEFAULT_SFX_VOLUME };
  });
  return {
    brand: { colors, fontFamily: brand.font?.family ?? "system-ui", fontFile, logo },
    music: music ? copy(music, `music${extname(music)}`) : null,
    musicVolume: volume,
    sfx,
    footnote: spec.footnote ?? config?.video?.footnote ?? null,
    format: specFormat(spec),
    scenes,
  };
}

const argValue = (argv, name) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
};

/**
 * Spec, profile, campaign assets (--assets, else the profile's campaign_brief from the repository root), and every
 * spec error, before anything is rendered.
 */
export function loadInputs(argv, root = process.cwd()) {
  const value = (name) => argValue(argv, name);
  const spec = JSON.parse(readFileSync(resolve(root, value("spec")), "utf8"));
  const config = value("profile") ? readProfileConfig(resolve(root, value("profile"))) : null;
  const assets = resolveAssets({ assetsPath: value("assets") ?? null, config, root });
  const allowCuts = argv.includes("--allow-cut-edges");
  const pixels = (path) => {
    const gray = readGray(path);
    if (!gray) process.stderr.write(`warning: could not decode ${path} with ffmpeg; its frame edges were not scanned for cut UI text\n`);
    return gray;
  };
  const errors = specErrors(spec, root, config, { pixels: allowCuts ? null : pixels, assets });
  for (const warning of specWarnings(spec)) process.stderr.write(`warning: ${warning}\n`);
  for (const scene of spec.scenes ?? []) {
    if (!VIDEO_KINDS.includes(scene.kind) || scene.crop || !scene.video || !existsSync(resolve(root, scene.video))) continue;
    const info = videoInfo(resolve(root, scene.video));
    const error = info?.width && info?.height ? footageFitError(`scene ${scene.id}`, info.width, info.height) : null;
    if (error) errors.push(error);
  }
  return { spec, config, assets, errors };
}

export function main(argv) {
  const value = (name) => argValue(argv, name);
  if (!value("spec") || !value("out")) throw new RenderError("usage: render.mjs --spec <video.json> --out <file.mp4> [--profile <md>] [--work <dir>] [--studio <dir>] [--no-music] [--allow-cut-edges] [--assets <brief>]");
  const root = process.cwd();
  const { spec, config, assets, errors } = loadInputs(argv, root);
  if (errors.length) throw new RenderError(`invalid video spec:\n- ${errors.join("\n- ")}`);
  const work = resolve(value("work") ?? ".cache/video-shorts");
  const voiceDir = join(work, "voice", spec.id);
  const voice = existsSync(join(voiceDir, "voice.json")) ? JSON.parse(readFileSync(join(voiceDir, "voice.json"), "utf8")) : {};
  voice.__dir = voiceDir;
  const missingVoice = spec.scenes.filter((scene) => scene.voice && !voice[scene.id]).map((scene) => scene.id);
  if (missingVoice.length) process.stderr.write(`warning: no narration for ${missingVoice.join(", ")}; run voice.mjs first (timing is estimated)\n`);
  const studio = prepareStudio(work, value("studio"));
  const jobPublic = `job/${spec.id}`;
  const jobDir = join(studio, "public", jobPublic);
  rmSync(jobDir, { recursive: true, force: true });
  const music = argv.includes("--no-music") ? null : spec.music ?? null;
  // Music needs license evidence (a profile track or a music asset of the brief) and must match its recorded hash before anything renders.
  if (music && !config && !findAsset(assets, music)) throw new RenderError("music needs --profile (or --assets with it as a music asset) so its license evidence can be checked");
  const musicInfo = music ? musicEntry(config, resolve(root, music), assets) : null;
  const props = buildProps(spec, { config, root, jobDir, jobPublic, voice, music, assets });
  const missingDisclaimer = disclaimerErrors(props, config);
  if (missingDisclaimer.length) throw new RenderError(`invalid render props:\n- ${missingDisclaimer.join("\n- ")}`);
  const bareScreens = undisclaimedScreens(props, config);
  if (bareScreens.length) process.stderr.write(`warning: ${bareScreens.join(", ")} show product screens and the profile sets no video.screen_disclaimer\n`);
  const propsPath = join(work, `${spec.id}.props.json`);
  writeFileSync(propsPath, `${JSON.stringify(props, null, 2)}\n`);
  const out = resolve(value("out"));
  mkdirSync(dirname(out), { recursive: true });
  const raw = out.replace(/\.mp4$/i, ".raw.mp4");
  const format = FORMATS[specFormat(spec)];
  sh(join(studio, "node_modules", ".bin", "remotion"), ["render", "src/index.ts", format.composition, raw, `--props=${propsPath}`, "--audio-codec=aac", "--audio-bitrate=320k"], { cwd: studio });
  normalizeLoudness(raw, out);
  rmSync(raw, { force: true });
  const info = videoInfo(out) ?? {};
  const chapters = sceneChapters(spec, props.scenes);
  const result = {
    path: value("out"),
    format: specFormat(spec),
    width: info.width ?? format.width,
    height: info.height ?? format.height,
    duration: Math.round((info.duration ?? totalSeconds(props.scenes)) * 100) / 100,
    chapters,
    chapter_lines: chapters.length ? chapterLines(chapters) : null,
    synthetic_media: spec.scenes.some((scene) => scene.synthetic === true),
    ...narrationInfo(props.scenes, voice),
    music: musicInfo,
    assets: specAssets(music ? spec : { ...spec, music: undefined }, assets, config).map((asset) => asset.id),
  };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return 0;
}

if (isMain(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
