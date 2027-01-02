#!/usr/bin/env node
// Social content batch manifest: load, validate (JSON Schema + platform rules), compose post text,
// approve, probe media, and read the profile's Parameters block. No dependencies; Node 22+.
// Usage:
//   social-manifest.mjs validate <manifest.json> [--profile <profile.md>] [--no-files] [--for-publish] [--now ISO]
//   social-manifest.mjs probe <manifest.json>
//   social-manifest.mjs approve <manifest.json> --by <login> [--at ISO]
//   social-manifest.mjs text <manifest.json> [--item <id>]
//   social-manifest.mjs config <profile.md> [--platform <name>] [--key <dotted.path>]
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const SCHEMA_PATH = resolve(here, "../references/social-manifest.schema.json");

export const PLATFORM_TYPES = {
  facebook: ["post", "photo", "carousel", "reel"],
  instagram: ["photo", "carousel", "reel", "story"],
  youtube: ["short", "video"],
  linkedin: ["post", "photo", "carousel", "video"],
  x: ["post", "photo", "carousel", "video"],
  threads: ["post", "photo", "carousel"],
};

/** Platforms without a scheduling API: a cron runs the publisher and publish_at is null. */
export const UNSCHEDULED_PLATFORMS = ["instagram", "linkedin", "x", "threads"];

export const LIMITS = {
  facebook: { minLeadSeconds: 10 * 60, maxLeadSeconds: 30 * 24 * 3600, reelMaxLeadSeconds: 29 * 24 * 3600, messageLength: 63206, reelMin: 3, reelMax: 90, reelsPerDay: 30, carouselMax: 10 },
  instagram: { captionLength: 2200, hashtags: 5, mentions: 20, carouselMin: 2, carouselMax: 20, reelMin: 3, reelMax: 900, storyVideoMax: 60, ratioMin: 4 / 5, ratioMax: 1.91 },
  youtube: { titleLength: 100, descriptionBytes: 5000, tagsLength: 500, shortMax: 180, musicShortMax: 60, minLeadSeconds: 15 * 60, chaptersMin: 3, chapterMin: 10 },
  linkedin: { commentaryLength: 3000, carouselMin: 2, carouselMax: 20, videoMin: 3, videoMax: 30 * 60 },
  x: { textLength: 280, carouselMin: 2, carouselMax: 4, videoMax: 20 * 60, videoBytes: 512 * 1024 * 1024 },
  threads: { textLength: 500, carouselMin: 2, carouselMax: 20 },
};

/** Longest text a platform accepts in one post, counted the platform's way (textLength). */
export const TEXT_LIMITS = { x: LIMITS.x.textLength, threads: LIMITS.threads.textLength };

const X_LIGHT_RANGES = [[0, 4351], [8192, 8205], [8208, 8223], [8242, 8247]];

/**
 * Post length as X counts it (twitter-text weighting): every URL counts 23, code points in the Latin and general
 * punctuation ranges count 1, everything else (CJK, emoji, variation selectors) counts 2. It may overcount an emoji
 * sequence, never undercount.
 */
export function xLength(text) {
  let length = 0;
  const rest = String(text ?? "").replace(/https?:\/\/[^\s]+/g, () => {
    length += 23;
    return "";
  });
  for (const char of rest) {
    const code = char.codePointAt(0);
    length += X_LIGHT_RANGES.some(([low, high]) => code >= low && code <= high) ? 1 : 2;
  }
  return length;
}

/** Post length as Threads counts it: one per character, and an emoji counts its UTF-8 bytes. */
export function threadsLength(text) {
  let length = 0;
  for (const char of String(text ?? "")) length += /\p{Extended_Pictographic}/u.test(char) ? Buffer.byteLength(char, "utf8") : 1;
  return length;
}

/** Length of a text the way the platform counts it, or code points when the platform has no rule of its own. */
export function textLength(text, platform) {
  if (platform === "x") return xLength(text);
  if (platform === "threads") return threadsLength(text);
  return [...String(text ?? "")].length;
}

/** LinkedIn has no AI flag in its API: a plain-text disclosure goes in the post when AI audio or footage is used. */
export const AI_DISCLOSURE = {
  pt: { audio: "Narração com voz sintética (Piper TTS).", visual: "Contém imagens geradas por IA." },
  en: { audio: "Narrated with a synthetic voice (Piper TTS).", visual: "Contains AI-generated footage." },
};

/** Narration disclosure per TTS engine (item.ai_audio_engine; items without it were narrated with Piper). */
export const AI_AUDIO_DISCLOSURE = {
  piper: { pt: AI_DISCLOSURE.pt.audio, en: AI_DISCLOSURE.en.audio },
  azure: { pt: "Narração com voz sintética (Azure AI Speech).", en: "Narrated with a synthetic voice (Azure AI Speech)." },
};

export function aiDisclosure(item, language = "pt-BR") {
  if (!item.ai_audio && !item.synthetic_media) return null;
  if (item.options?.ai_disclosure) return item.options.ai_disclosure;
  const lang = String(language).toLowerCase().startsWith("pt") ? "pt" : "en";
  const audio = (AI_AUDIO_DISCLOSURE[item.ai_audio_engine] ?? AI_AUDIO_DISCLOSURE.piper)[lang];
  return [item.ai_audio ? audio : null, item.synthetic_media ? AI_DISCLOSURE[lang].visual : null].filter(Boolean).join(" ");
}

// ---------- narration voices ----------

export const TTS_ENGINES = ["piper", "azure"];
export const TTS_ROTATIONS = ["alternate"];

/** The profile's TTS settings: video.tts when set, else Piper with video.voice (no voice list). */
export function ttsConfig(config) {
  const tts = config?.video?.tts;
  if (!tts) return { engine: "piper", voices: null, rotation: null };
  const engine = tts.engine ?? "piper";
  if (!TTS_ENGINES.includes(engine)) throw new ManifestError(`video.tts.engine must be one of ${TTS_ENGINES.join(", ")} (got ${engine})`);
  if (tts.rotation != null && !TTS_ROTATIONS.includes(tts.rotation)) throw new ManifestError(`video.tts.rotation must be ${TTS_ROTATIONS.join(" or ")} or omitted (got ${tts.rotation})`);
  if (tts.voices !== undefined && (!Array.isArray(tts.voices) || tts.voices.some((voice) => typeof voice !== "string" || !voice))) throw new ManifestError("video.tts.voices must be a list of voice ids");
  if (tts.voices?.length > 1 && tts.rotation !== "alternate") throw new ManifestError("video.tts.voices lists several voices, so video.tts.rotation must be \"alternate\"; list one voice to always use it");
  return { engine, voices: tts.voices?.length ? [...tts.voices] : null, rotation: tts.rotation ?? null };
}

/** The voice after previousVoice in the list; the first voice when there is no previous one or it left the list. */
export function nextVoice(voices, previousVoice = null) {
  if (!voices?.length) return null;
  const index = voices.indexOf(previousVoice);
  return voices[index < 0 ? 0 : (index + 1) % voices.length];
}

/** Assigns voices in order (items already in publish order), continuing the rotation after previousVoice. */
export function assignVoices(items, voices, previousVoice = null) {
  let voice = previousVoice;
  return items.map((item) => {
    voice = nextVoice(voices, voice);
    return { ...item, voice };
  });
}

/** The voice of a batch's last narrated item in publish order (publish_at, then date, then list order). */
export function lastVoice(manifest) {
  const voiced = (manifest?.items ?? []).map((item, index) => ({ item, index })).filter(({ item }) => item.voice);
  const when = ({ item }) => item.publish_at ? Date.parse(item.publish_at) : Date.parse(`${item.date}T00:00:00Z`) || 0;
  voiced.sort((a, b) => when(a) - when(b) || a.index - b.index);
  return voiced.at(-1)?.item.voice ?? null;
}

/** Meta's AI label (is_ai_generated) applies to realistic AI visuals and to AI-generated narration. */
export function isAiGenerated(item) {
  return Boolean(item.synthetic_media || item.ai_audio);
}

const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png"]);
const VIDEO_EXT = new Set([".mp4", ".mov"]);

export class ManifestError extends Error {}

export function loadManifest(path) {
  let data;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new ManifestError(`${path}: invalid JSON (${error.message})`);
  }
  return data;
}

export function saveManifest(path, manifest) {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(manifest, null, 2)}\n`);
  renameSync(tmp, path);
}

// ---------- minimal JSON Schema (2020-12 subset used by the manifest schema) ----------

const FORMATS = {
  date: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)),
  "date-time": (v) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(v) && !Number.isNaN(Date.parse(v)),
  "date-time-offset": (v) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?[+-]\d{2}:\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)),
};

function typeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (Number.isInteger(value)) return "integer";
  return typeof value;
}

function typeMatches(value, type) {
  const actual = typeOf(value);
  return actual === type || (type === "number" && actual === "integer");
}

export function schemaErrors(value, schema, root = schema, path = "$") {
  if (schema.$ref) {
    const target = schema.$ref.replace(/^#\//, "").split("/").reduce((node, key) => node[key], root);
    return schemaErrors(value, target, root, path);
  }
  const errors = [];
  if ("const" in schema && value !== schema.const) return [`${path}: must be ${JSON.stringify(schema.const)}`];
  if (schema.enum && !schema.enum.includes(value)) return [`${path}: must be one of ${schema.enum.join(", ")}`];
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((type) => typeMatches(value, type))) return [`${path}: must be ${types.join(" or ")}`];
  }
  if (typeof value === "string") {
    if (schema.minLength !== undefined && [...value].length < schema.minLength) errors.push(`${path}: shorter than ${schema.minLength}`);
    if (schema.maxLength !== undefined && [...value].length > schema.maxLength) errors.push(`${path}: longer than ${schema.maxLength} characters`);
    if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) errors.push(`${path}: does not match ${schema.pattern}`);
    if (schema.format && FORMATS[schema.format] && !FORMATS[schema.format](value)) errors.push(`${path}: not a valid ${schema.format}`);
  }
  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: below ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: above ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path}: needs at least ${schema.minItems} items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path}: allows at most ${schema.maxItems} items`);
    if (schema.items) value.forEach((entry, index) => errors.push(...schemaErrors(entry, schema.items, root, `${path}[${index}]`)));
  }
  if (typeOf(value) === "object") {
    for (const key of schema.required ?? []) if (!(key in value)) errors.push(`${path}: missing ${key}`);
    for (const [key, entry] of Object.entries(value)) {
      if (schema.properties?.[key]) errors.push(...schemaErrors(entry, schema.properties[key], root, `${path}.${key}`));
      else if (schema.additionalProperties === false) errors.push(`${path}: unknown property ${key}`);
      else if (typeof schema.additionalProperties === "object") errors.push(...schemaErrors(entry, schema.additionalProperties, root, `${path}.${key}`));
    }
  }
  return errors;
}

let cachedSchema;
export function manifestSchema() {
  cachedSchema ??= JSON.parse(readFileSync(SCHEMA_PATH, "utf8"));
  return cachedSchema;
}

// ---------- text composition ----------

/**
 * The exact text a publisher sends: body, link (when not already in it), the LinkedIn AI disclosure, credits, then
 * hashtags.
 */
export function composeText(item, platform, language = "pt-BR") {
  const body = (platform === "youtube" ? item.description : item.caption) ?? "";
  const parts = [body.trim()];
  if (linkPlacement(item, platform) === "text") parts.push(item.link);
  const disclosure = platform === "linkedin" ? aiDisclosure(item, language) : null;
  if (disclosure && !body.includes(disclosure)) parts.push(disclosure);
  if (item.credits && !body.includes(item.credits.trim())) parts.push(item.credits.trim());
  const tags = (item.hashtags ?? []).filter((tag) => !new RegExp(`(^|\\s)${escapeRegExp(tag)}(?![\\p{L}\\p{N}_])`, "u").test(body));
  if (tags.length) parts.push(tags.join(" "));
  return parts.filter(Boolean).join("\n\n");
}

/**
 * Where the publisher puts the item's link: "in_text" (already in the body), "preview" (a Facebook or LinkedIn post
 * sends it as the link card), "reply" (X with options.link_in_reply: a self-reply after the post), "none"
 * (Instagram, no clickable links), or "text" (appended to the text). null when the item has no link.
 */
export function linkPlacement(item, platform) {
  if (!item.link) return null;
  if (platform === "instagram") return "none";
  const body = (platform === "youtube" ? item.description : item.caption) ?? "";
  if (body.includes(item.link)) return "in_text";
  if ((platform === "facebook" || platform === "linkedin") && item.type === "post") return "preview";
  if (platform === "x" && item.options?.link_in_reply) return "reply";
  return "text";
}

/** Text of the X self-reply that carries the link (options.reply_text, then the link), or null. */
export function replyText(item, platform) {
  if (linkPlacement(item, platform) !== "reply") return null;
  return [item.options?.reply_text?.trim(), item.link].filter(Boolean).join("\n\n");
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ---------- media ----------

/** Width and height of a PNG or JPEG from its header, or null. */
export function imageSize(path) {
  const fd = openSync(path, "r");
  try {
    const head = Buffer.alloc(64 * 1024);
    const length = readSync(fd, head, 0, head.length, 0);
    const buf = head.subarray(0, length);
    if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), format: "png" };
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xff) { offset += 1; continue; }
        const marker = buf[offset + 1];
        const size = buf.readUInt16BE(offset + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { width: buf.readUInt16BE(offset + 7), height: buf.readUInt16BE(offset + 5), format: "jpeg" };
        }
        offset += 2 + size;
      }
      return { width: null, height: null, format: "jpeg" };
    }
    return null;
  } finally {
    closeSync(fd);
  }
}

/** Width, height and duration of a video with ffprobe, or null when ffprobe is missing. */
export function videoInfo(path) {
  try {
    const out = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", path], { encoding: "utf8" });
    const data = JSON.parse(out);
    const stream = data.streams?.[0] ?? {};
    return { width: stream.width, height: stream.height, duration: Number(data.format?.duration) };
  } catch {
    return null;
  }
}

export function resolveMediaPath(manifestDir, path) {
  const full = resolve(manifestDir, path);
  const rel = relative(manifestDir, full);
  if (isAbsolute(path) || rel.startsWith("..") || isAbsolute(rel)) return null;
  return full;
}

export function probeManifest(manifest, manifestDir) {
  for (const item of manifest.items) {
    for (const media of item.media ?? []) {
      const full = resolveMediaPath(manifestDir, media.path);
      if (!full || !existsSync(full)) continue;
      const info = media.kind === "image" ? imageSize(full) : videoInfo(full);
      if (!info) continue;
      if (info.width) media.width = info.width;
      if (info.height) media.height = info.height;
      if (info.duration) media.duration = Math.round(info.duration * 100) / 100;
    }
  }
  return manifest;
}

// ---------- platform rules ----------

const ratio = (media) => (media.width && media.height ? media.width / media.height : null);
const isVertical916 = (media) => ratio(media) !== null && Math.abs(ratio(media) - 9 / 16) < 0.01;

function itemRuleErrors(item, platform, { manifestDir, checkFiles, now, forPublish, language }) {
  const errors = [];
  const add = (message) => errors.push(`${item.id}: ${message}`);
  if (!PLATFORM_TYPES[platform].includes(item.type)) add(`type ${item.type} is not supported on ${platform} (${PLATFORM_TYPES[platform].join(", ")})`);
  const images = item.media.filter((m) => m.kind === "image");
  const videos = item.media.filter((m) => m.kind === "video");

  for (const media of [...item.media, ...(item.thumbnail ? [{ path: item.thumbnail, kind: "image" }] : []), ...(item.options?.captions ? [{ path: item.options.captions, kind: "file" }] : []), ...(item.spec ? [{ path: item.spec, kind: "file" }] : [])]) {
    const full = resolveMediaPath(manifestDir, media.path);
    const ext = extname(media.path).toLowerCase();
    if (!full) { add(`media path must stay inside the batch directory: ${media.path}`); continue; }
    if (media.kind === "image" && !IMAGE_EXT.has(ext)) add(`image must be JPEG or PNG: ${media.path}`);
    if (media.kind === "video" && !VIDEO_EXT.has(ext)) add(`video must be MP4 or MOV: ${media.path}`);
    if (checkFiles && (!existsSync(full) || !statSync(full).isFile())) add(`file not found: ${media.path}`);
  }

  if (item.publish_at !== null && item.publish_at !== undefined && !FORMATS["date-time-offset"](item.publish_at)) add("publish_at needs date, time and offset, for example 2026-12-01T12:30:00-03:00");
  if (item.scheduled && !item.publish_at) add("scheduled items need publish_at");
  if (item.publish_at && !item.publish_at.startsWith(item.date) && FORMATS["date-time-offset"](item.publish_at)) add(`publish_at ${item.publish_at} is not on date ${item.date}`);
  const lead = item.publish_at ? (Date.parse(item.publish_at) - now.getTime()) / 1000 : null;

  if (platform === "facebook") {
    const text = composeText(item, platform);
    if (!text.trim()) add("caption is empty");
    if (text.length > LIMITS.facebook.messageLength) add(`caption longer than ${LIMITS.facebook.messageLength} characters`);
    if (item.visibility !== "public") add("Facebook Page posts are public; set visibility public");
    const maxLead = item.type === "reel" ? LIMITS.facebook.reelMaxLeadSeconds : LIMITS.facebook.maxLeadSeconds;
    if (item.scheduled && forPublish && lead !== null && (lead < LIMITS.facebook.minLeadSeconds || lead > maxLead)) {
      add(`publish_at must be between 10 minutes and ${maxLead / 86400} days from now`);
    }
    if (item.type === "post" && item.media.length) add("type post has no media (use photo or carousel)");
    if (item.type === "photo" && (images.length !== 1 || videos.length)) add("type photo needs exactly one image");
    if (item.type === "carousel" && (images.length < 2 || images.length > LIMITS.facebook.carouselMax || videos.length)) add(`type carousel needs 2 to ${LIMITS.facebook.carouselMax} images`);
    if (item.type === "reel") errors.push(...reelErrors(item, add, LIMITS.facebook.reelMin, LIMITS.facebook.reelMax));
  }

  if (platform === "instagram") {
    const text = composeText(item, platform);
    if (item.scheduled) add("Instagram has no scheduling API; set scheduled false (the publisher's cron posts it)");
    if (item.visibility !== "public") add("Instagram posts are public; set visibility public");
    if ([...text].length > LIMITS.instagram.captionLength) add(`caption longer than ${LIMITS.instagram.captionLength} characters`);
    const hashtagCount = (text.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? []).length;
    if (hashtagCount > LIMITS.instagram.hashtags) add(`more than ${LIMITS.instagram.hashtags} hashtags`);
    if ((text.match(/(^|\s)@[\w.]+/g) ?? []).length > LIMITS.instagram.mentions) add(`more than ${LIMITS.instagram.mentions} mentions`);
    for (const media of images) {
      if (!/\.jpe?g$/i.test(media.path)) add(`Instagram accepts only JPEG images: ${media.path}`);
      const r = ratio(media);
      if (item.type !== "story" && r !== null && (r < LIMITS.instagram.ratioMin - 0.005 || r > LIMITS.instagram.ratioMax + 0.005)) add(`image aspect ratio ${r.toFixed(2)} is outside 4:5 to 1.91:1: ${media.path}`);
    }
    if (item.type === "photo" && (images.length !== 1 || videos.length)) add("type photo needs exactly one image");
    if (item.type === "carousel" && (item.media.length < LIMITS.instagram.carouselMin || item.media.length > LIMITS.instagram.carouselMax)) add("type carousel needs 2 to 20 images or videos");
    if (item.type === "reel") errors.push(...reelErrors(item, add, LIMITS.instagram.reelMin, LIMITS.instagram.reelMax));
    if (item.type === "story") {
      if (item.media.length !== 1) add("type story needs exactly one image or video");
      if (videos[0]?.duration > LIMITS.instagram.storyVideoMax) add(`story video longer than ${LIMITS.instagram.storyVideoMax} s`);
    }
    if (item.type !== "story" && !text.trim()) add("caption is empty");
  }

  if (platform === "youtube") {
    if (!item.title?.trim()) add("title is required");
    if (/[<>]/.test(item.title ?? "")) add("title cannot contain < or >");
    const description = composeText(item, platform);
    if (/[<>]/.test(description)) add("description cannot contain < or >");
    if (Buffer.byteLength(description, "utf8") > LIMITS.youtube.descriptionBytes) add(`description longer than ${LIMITS.youtube.descriptionBytes} bytes`);
    const tagsLength = (item.tags ?? []).reduce((sum, tag) => sum + tag.length + (tag.includes(" ") ? 2 : 0), 0) + Math.max(0, (item.tags ?? []).length - 1);
    if (tagsLength > LIMITS.youtube.tagsLength) add(`tags longer than ${LIMITS.youtube.tagsLength} characters in total`);
    if (videos.length !== 1 || images.length) add(`type ${item.type} needs exactly one video`);
    if (item.scheduled && item.visibility !== "public") add("scheduled YouTube videos go public at publish_at; set visibility public");
    if (item.scheduled && forPublish && lead !== null && lead < LIMITS.youtube.minLeadSeconds) add("publish_at must be at least 15 minutes from now");
    if (item.type === "short") {
      const video = videos[0];
      if (video?.duration !== undefined && video.duration > LIMITS.youtube.shortMax) add(`Shorts are at most ${LIMITS.youtube.shortMax} s`);
      if (item.music && video?.duration !== undefined && video.duration > LIMITS.youtube.musicShortMax) add(`Shorts with music must be at most ${LIMITS.youtube.musicShortMax} s (a longer Short with a Content ID claim is blocked worldwide); cut it or drop the music`);
      if (video && ratio(video) !== null && ratio(video) > 1) add("Shorts must be vertical or square");
    }
    if (item.thumbnail && !/\.(jpe?g|png)$/i.test(item.thumbnail)) add("thumbnail must be JPEG or PNG");
    if (item.type === "video") {
      const video = videos[0];
      if (video && ratio(video) !== null && Math.abs(ratio(video) - 16 / 9) > 0.01) add(`long-form videos must be 16:9 (got ${video.width}x${video.height})`);
      if (!item.thumbnail) add("long-form videos need a custom thumbnail (yt-thumbnail card)");
      errors.push(...chapterErrors(description, video?.duration).map((message) => `${item.id}: ${message}`));
    }
  }

  if (platform === "linkedin") {
    const text = composeText(item, platform, language);
    if (item.scheduled) add("LinkedIn has no scheduling API; set scheduled false (the publisher's cron posts it)");
    if (item.visibility !== "public") add("LinkedIn Page posts are public; set visibility public");
    if (!text.trim()) add("caption is empty");
    if ([...text].length > LIMITS.linkedin.commentaryLength) add(`caption longer than ${LIMITS.linkedin.commentaryLength} characters`);
    if (item.type === "post" && item.media.length) add("type post has no media (use photo, carousel or video)");
    if (item.type === "photo" && (images.length !== 1 || videos.length)) add("type photo needs exactly one image");
    if (item.type === "carousel" && (images.length < LIMITS.linkedin.carouselMin || images.length > LIMITS.linkedin.carouselMax || videos.length)) add(`type carousel needs ${LIMITS.linkedin.carouselMin} to ${LIMITS.linkedin.carouselMax} images`);
    if (item.type === "video") {
      if (videos.length !== 1 || images.length) add("type video needs exactly one video");
      else if (!/\.mp4$/i.test(videos[0].path)) add("LinkedIn videos must be MP4");
      else if (videos[0].duration !== undefined && (videos[0].duration < LIMITS.linkedin.videoMin || videos[0].duration > LIMITS.linkedin.videoMax)) add(`video duration ${videos[0].duration} s is outside ${LIMITS.linkedin.videoMin} s to 30 min`);
    }
  }

  if (platform === "x") {
    const text = composeText(item, platform, language);
    if (item.scheduled) add("X has no scheduling API; set scheduled false (the publisher's cron posts it)");
    if (item.visibility !== "public") add("X posts are public; set visibility public");
    if (!text.trim()) add("caption is empty");
    if (xLength(text) > LIMITS.x.textLength) add(`text has ${xLength(text)} of ${LIMITS.x.textLength} characters as X counts them (links count 23)`);
    const reply = replyText(item, platform);
    if (reply && xLength(reply) > LIMITS.x.textLength) add(`self-reply has ${xLength(reply)} of ${LIMITS.x.textLength} characters`);
    if (item.options?.link_in_reply && !item.link) add("options.link_in_reply needs a link");
    if (item.type === "post" && item.media.length) add("type post has no media (use photo, carousel or video)");
    if (item.type === "photo" && (images.length !== 1 || videos.length)) add("type photo needs exactly one image");
    if (item.type === "carousel" && (images.length < LIMITS.x.carouselMin || images.length > LIMITS.x.carouselMax || videos.length)) add(`type carousel needs ${LIMITS.x.carouselMin} to ${LIMITS.x.carouselMax} images`);
    if (item.type === "video") {
      if (videos.length !== 1 || images.length) add("type video needs exactly one video");
      else if (!/\.mp4$/i.test(videos[0].path)) add("X videos must be MP4");
      else if (videos[0].duration !== undefined && videos[0].duration > LIMITS.x.videoMax) add(`video longer than ${LIMITS.x.videoMax / 60} min`);
    }
  }

  if (platform === "threads") {
    const text = composeText(item, platform, language);
    if (item.scheduled) add("Threads has no scheduling API; set scheduled false (the publisher's cron posts it)");
    if (item.visibility !== "public") add("Threads posts are public; set visibility public");
    if (!text.trim()) add("caption is empty");
    if (threadsLength(text) > LIMITS.threads.textLength) add(`text has ${threadsLength(text)} of ${LIMITS.threads.textLength} characters (an emoji counts its UTF-8 bytes)`);
    for (const media of images) if (!/\.jpe?g$/i.test(media.path)) add(`Threads images must be JPEG: ${media.path}`);
    if (videos.length) add("Threads items carry text and images only");
    if (item.type === "post" && item.media.length) add("type post has no media (use photo or carousel)");
    if (item.type === "photo" && images.length !== 1) add("type photo needs exactly one image");
    if (item.type === "carousel" && (images.length < LIMITS.threads.carouselMin || images.length > LIMITS.threads.carouselMax)) add(`type carousel needs ${LIMITS.threads.carouselMin} to ${LIMITS.threads.carouselMax} images`);
  }
  return errors;
}

const CHAPTER_LINE = /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2})\s+(?:[-–:]\s*)?(\S.*)$/;

/** Chapters written in a description: [{at (seconds), title}] from lines that start with a timestamp. */
export function parseChapters(description) {
  return String(description ?? "")
    .split("\n")
    .map((line) => line.match(CHAPTER_LINE))
    .filter(Boolean)
    .map(([, stamp, title]) => ({ at: stamp.split(":").map(Number).reduce((sum, part) => sum * 60 + part, 0), title: title.trim() }));
}

/** "M:SS" (or "H:MM:SS") for a chapter start. */
export function chapterStamp(seconds) {
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

/** Chapter lines for a description, one "M:SS Title" per chapter. */
export function chapterLines(chapters) {
  return chapters.map((chapter) => `${chapterStamp(chapter.at)} ${chapter.title}`).join("\n");
}

/**
 * YouTube turns description timestamps into chapters only when the first is 0:00, there are at least three, they go
 * up, and each lasts at least 10 seconds. Long-form videos need them.
 */
export function chapterErrors(description, duration) {
  const chapters = parseChapters(description);
  if (!chapters.length) return [`long-form videos need chapters in the description ("0:00 <title>" lines; video-shorts prints them)`];
  const errors = [];
  if (chapters.length < LIMITS.youtube.chaptersMin) errors.push(`chapters: at least ${LIMITS.youtube.chaptersMin} timestamps (got ${chapters.length})`);
  if (chapters[0].at !== 0) errors.push("chapters: the first timestamp must be 0:00");
  chapters.forEach((chapter, index) => {
    const next = chapters[index + 1]?.at ?? duration;
    if (next !== undefined && next - chapter.at < LIMITS.youtube.chapterMin) errors.push(`chapters: "${chapterStamp(chapter.at)} ${chapter.title}" lasts less than ${LIMITS.youtube.chapterMin} s or is out of order`);
  });
  return errors;
}

function reelErrors(item, add, min, max) {
  const videos = item.media.filter((m) => m.kind === "video");
  if (videos.length !== 1 || item.media.length !== 1) { add("type reel needs exactly one video"); return []; }
  const video = videos[0];
  if (!/\.mp4$/i.test(video.path)) add("reels must be MP4");
  if (video.duration === undefined) add("reel duration unknown; run social-manifest.mjs probe");
  else if (video.duration < min || video.duration > max) add(`reel duration ${video.duration} s is outside ${min} to ${max} s`);
  if (video.width && video.height && !isVertical916(video)) add(`reel must be 9:16 (got ${video.width}x${video.height})`);
  return [];
}

function localDay(iso) {
  return iso.slice(0, 10);
}

export function validateManifest(manifest, { manifestDir = ".", checkFiles = true, forPublish = false, now = new Date() } = {}) {
  const errors = schemaErrors(manifest, manifestSchema());
  if (errors.length) return errors;
  const platform = manifest.platform;
  const ids = new Map();
  for (const item of manifest.items) ids.set(item.id, (ids.get(item.id) ?? 0) + 1);
  for (const [id, count] of ids) if (count > 1) errors.push(`duplicate item id: ${id}`);
  errors.push(...failedItemErrors(manifest));
  for (const item of manifest.items) errors.push(...itemRuleErrors(item, platform, { manifestDir, checkFiles, now, forPublish, language: manifest.language }));
  for (const item of manifest.items) {
    for (const story of item.with_stories ?? []) {
      const target = manifest.items.find((candidate) => candidate.id === story);
      if (platform !== "instagram") errors.push(`${item.id}: with_stories is Instagram only`);
      else if (!target || target.type !== "story") errors.push(`${item.id}: with_stories names ${story}, which is not a story item`);
    }
  }
  if (platform === "facebook") {
    const perDay = new Map();
    for (const item of manifest.items.filter((i) => i.type === "reel" && i.publish_at)) perDay.set(localDay(item.publish_at), (perDay.get(localDay(item.publish_at)) ?? 0) + 1);
    for (const [day, count] of perDay) if (count > LIMITS.facebook.reelsPerDay) errors.push(`${day}: more than ${LIMITS.facebook.reelsPerDay} reels in one day`);
  }
  if (forPublish) errors.push(...approvalErrors(manifest));
  return errors;
}

/** Result of the copy guard's gate, written next to the manifest. */
export const GUARD_REPORT = "copy-guard.json";
export const GUARD_REPORT_SCHEMA = "social-copy-guard-report/v1";

/** The gate's report. One that cannot be read stops everything: its counts are lost, so a person decides to start over. */
export function readGuardReport(path) {
  let report = null;
  try {
    report = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    // Same message as a report that is not an object.
  }
  if (!report || typeof report !== "object" || Array.isArray(report)) throw new ManifestError(`${path}: unreadable copy guard report; a person must delete this file and run copy-guard.mjs --gate again`);
  return report;
}

/**
 * Items the copy guard rejected for good live in failed_items, never in items, so nothing that walks the items can
 * approve or publish them. An id in both lists is refused. The messages do not start with the id: publishers drop
 * `<id>: ...` errors of items they are not publishing.
 */
export function failedItemErrors(manifest) {
  const ids = new Set((manifest.items ?? []).map((item) => item.id));
  return (manifest.failed_items ?? []).filter((entry) => ids.has(entry.id)).map((entry) => `failed_items: ${entry.id} failed the copy guard and is also in items`);
}

/**
 * SHA-256 of what the copy guard checks: every item's texts, the flags its rules depend on, and its spec file. Leaves
 * out what later steps write (drive, media sizes, review, usage, state), so only a change of the copy changes it.
 * With `specs: false` the spec files' contents do not count, for a batch whose files are not downloaded yet.
 */
export function guardedCopyHash(manifest, manifestDir, { specs = true } = {}) {
  const specHash = (item) => {
    const path = specs && item.spec ? resolveMediaPath(manifestDir, item.spec) : null;
    return path && existsSync(path) ? createHash("sha256").update(readFileSync(path)).digest("hex") : null;
  };
  const items = manifest.items.map((item) => [item.id, item.type, item.scheduled === true, item.title ?? null, composeText(item, manifest.platform, manifest.language), replyText(item, manifest.platform), item.options?.first_comment ?? null, item.credits ?? null, (item.media ?? []).map((media) => media.alt ?? null), item.spec ?? null, specHash(item)]);
  return createHash("sha256").update(JSON.stringify([manifest.platform, manifest.language, items])).digest("hex");
}

/** Errors when the batch is not approved at its current revision. */
export function approvalErrors(manifest) {
  if (manifest.approval?.status !== "approved") return ["batch is not approved (approval.status must be approved)"];
  if ((manifest.approval.revision ?? 1) !== (manifest.review?.revision ?? 1)) return [`approval is for revision ${manifest.approval.revision}, but the batch is at revision ${manifest.review?.revision ?? 1}`];
  return [];
}

/**
 * Profile rules on the batch's formats: YouTube long-form videos (type video) stay within
 * platforms.youtube.long_form.min_seconds and max_seconds when the profile sets them.
 */
export function formatErrors(manifest, config) {
  const errors = [];
  const longForm = config?.platforms?.[manifest.platform]?.long_form;
  if (manifest.platform !== "youtube" || !longForm) return errors;
  for (const [key, value] of [["min_seconds", longForm.min_seconds], ["max_seconds", longForm.max_seconds]]) {
    if (value !== undefined && (typeof value !== "number" || !(value > 0))) errors.push(`platforms.youtube.long_form.${key} must be a number of seconds greater than 0`);
  }
  if (errors.length) return errors;
  for (const item of manifest.items.filter((entry) => entry.type === "video")) {
    const duration = item.media.find((media) => media.kind === "video")?.duration;
    if (duration === undefined) continue;
    if (longForm.min_seconds && duration < longForm.min_seconds) errors.push(`${item.id}: long-form video of ${duration} s is shorter than platforms.youtube.long_form.min_seconds (${longForm.min_seconds} s)`);
    if (longForm.max_seconds && duration > longForm.max_seconds) errors.push(`${item.id}: long-form video of ${duration} s is longer than platforms.youtube.long_form.max_seconds (${longForm.max_seconds} s)`);
  }
  return errors;
}

/** Links to the profile's site_domains must carry the profile's UTM parameters, before any #anchor. */
export function utmErrors(manifest, config) {
  const domains = config?.site_domains ?? [];
  if (!domains.length) return [];
  const utm = { source: "{platform}", medium: "social", campaign: null, ...(config.utm ?? {}) };
  const expect = (template) => new RegExp(`^${escapeRegExp(template).replaceAll("\\{platform\\}", manifest.platform).replaceAll("\\{theme\\}", "[a-z0-9-]+")}$`);
  const errors = [];
  for (const item of manifest.items) {
    const text = [composeText(item, manifest.platform, manifest.language), item.link ?? ""].join("\n");
    for (const raw of text.match(/https?:\/\/[^\s)<>"]+/g) ?? []) {
      let url;
      try {
        url = new URL(raw);
      } catch {
        errors.push(`${item.id}: invalid link ${raw}`);
        continue;
      }
      if (!domains.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`))) continue;
      const params = url.searchParams;
      const ok = [["utm_source", utm.source], ["utm_medium", utm.medium], ["utm_campaign", utm.campaign]].every(([key, template]) => (template ? expect(template).test(params.get(key) ?? "") : params.has(key)));
      if (!ok) errors.push(`${item.id}: link without the profile UTM (utm_source=${utm.source.replace("{platform}", manifest.platform)}&utm_medium=${utm.medium}&utm_campaign=${utm.campaign ?? "<campaign>"}): ${raw}`);
    }
  }
  return errors;
}

export function approveManifest(manifest, { by, at = new Date() }) {
  if (!by) throw new ManifestError("approve needs --by <login>");
  if (!manifest.items?.length) throw new ManifestError("the batch has no items to approve");
  const errors = failedItemErrors(manifest);
  if (errors.length) throw new ManifestError(errors.join("; "));
  manifest.approval = { status: "approved", by, at: at.toISOString(), revision: manifest.review?.revision ?? 1 };
  return manifest;
}

// ---------- state ----------

export function recordState(manifest, id, entry, now = new Date()) {
  const previous = manifest.state[id] ?? {};
  manifest.state[id] = { ...previous, ...entry, at: now.toISOString(), attempts: (previous.attempts ?? 0) + 1 };
  return manifest.state[id];
}

/** Done for the publisher: on the platform, skipped, or handed to a person as a manual package. */
export function isDone(manifest, id) {
  return ["scheduled", "published", "skipped", "manual"].includes(manifest.state?.[id]?.status);
}

/** The final publish call got no response: the item may be live, so it is never retried without a check. */
export class UncertainError extends Error {}

export function needsCheck(manifest, id) {
  return manifest.state?.[id]?.status === "unknown";
}

/** Items to publish: not done, and not waiting for a manual check unless listed in retry. */
export function pendingItems(manifest, { only = null, retry = [] } = {}) {
  return manifest.items.filter((item) => !isDone(manifest, item.id) && (!needsCheck(manifest, item.id) || retry.includes(item.id)) && (!only || item.id === only));
}

export function reportBlocked(manifest, out, retry = []) {
  for (const item of manifest.items) {
    if (needsCheck(manifest, item.id) && !retry.includes(item.id)) out.write(`needs a manual check: ${item.id} may already be live (${manifest.state[item.id].error ?? "no response"}); confirm on the platform, then rerun with --retry ${item.id} if it is not\n`);
  }
}

// ---------- --item and --repeat ----------

/**
 * The --item and --repeat flags of a publisher. --item <id> publishes that approved item now, whatever its date;
 * aliases (Facebook and YouTube keep --only) name the same flag. --repeat is valid only with --item.
 */
export function itemFlags(argv, aliases = []) {
  const names = ["--item", ...aliases];
  let item = null;
  for (const name of names) {
    const index = argv.indexOf(name);
    if (index < 0) continue;
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) throw new ManifestError(`${name} needs an item id`);
    if (item && item !== value) throw new ManifestError(`${names.join(" and ")} name different items (${item}, ${value})`);
    item = value;
  }
  const repeat = argv.includes("--repeat");
  if (repeat && !item) throw new ManifestError("--repeat needs --item <id>");
  return { item, repeat };
}

/** The item named by --item, or an error when the batch has no such item. */
export function findItem(manifest, id) {
  const item = manifest.items.find((entry) => entry.id === id);
  if (!item && manifest.failed_items?.some((entry) => entry.id === id)) throw new ManifestError(`${id} failed the copy guard and is not part of batch ${manifest.batch_id}`);
  if (!item) throw new ManifestError(`unknown item: ${id} is not in batch ${manifest.batch_id}`);
  return item;
}

/**
 * Already out for --item: published, handed out as a manual package, or natively scheduled with a publish_at that has
 * passed. A natively scheduled item whose time has not come is not out yet: --item publishes it now instead.
 */
export function isPublished(manifest, id, now = new Date()) {
  const state = manifest.state?.[id];
  if (["published", "manual"].includes(state?.status)) return true;
  return state?.status === "scheduled" && Boolean(state.publish_at) && Date.parse(state.publish_at) <= now.getTime();
}

/** Natively scheduled (Facebook, YouTube) and not live yet: --item publishes the scheduled post instead of a new one. */
export function isScheduledAhead(manifest, id, now = new Date()) {
  const state = manifest.state?.[id];
  return state?.status === "scheduled" && !isPublished(manifest, id, now);
}

/** The line --item prints for an item that is already out and was not asked to --repeat. */
export function alreadyPublished(id) {
  return `already published: ${id}\n`;
}

/** The line a repetition prints: the new post's URL (its id when the platform returned no URL). */
export function repeatLine(id, url) {
  return `repeat: ${id} ${url ?? "-"}\n`;
}

/**
 * A repetition's lifecycle in state.<id>.history: "pending" (saved right before the final publish call, with what a
 * later run needs to resolve it, such as a container id), "unknown" (that call got no answer, so it may be live),
 * "published", "failed" (the platform refused it; nothing went out), or "manual" (handed out again as a package).
 * The item's own result (status, remote_id, url, at) never changes.
 */
export const REPEAT_STATUSES = ["pending", "unknown", "published", "failed", "manual"];

/** Appends a finished repetition (published, or handed out in manual mode) to the item's state history. */
export function recordRepeat(manifest, id, { status = "published", post_id = null, url = null, package: pkg, extra } = {}, now = new Date()) {
  const entry = startRepeat(manifest, id, now, extra);
  return settleRepeat(entry, { status, post_id, url, ...(pkg !== undefined ? { package: pkg } : {}) }, now);
}

/** Opens a repetition as "pending" before the final publish call; save the manifest right after. */
export function startRepeat(manifest, id, now = new Date(), extra) {
  const state = manifest.state[id];
  if (!state) throw new ManifestError(`${id}: no state to repeat`);
  const entry = { trigger: "repeat", status: "pending", post_id: null, url: null, published_at: now.toISOString(), ...(extra && Object.keys(extra).length ? { extra: { ...extra } } : {}) };
  state.history = [...(state.history ?? []), entry];
  return entry;
}

/** Updates a repetition in place: its status, ids, error, and extra (merged). published_at moves to `now` on success. */
export function settleRepeat(entry, { status, post_id, url, error, extra, package: pkg } = {}, now = new Date()) {
  if (status) entry.status = status;
  if (post_id !== undefined) entry.post_id = post_id;
  if (url !== undefined) entry.url = url;
  if (pkg !== undefined) entry.package = pkg;
  if (["published", "manual"].includes(status)) entry.published_at = now.toISOString();
  if (error !== undefined) {
    if (error === null) delete entry.error;
    else entry.error = error;
  }
  if (extra && Object.keys(extra).length) entry.extra = { ...(entry.extra ?? {}), ...extra };
  return entry;
}

/** The item's last repetition when it is still open (pending or unknown): it may be live, so resolve it first. */
export function openRepeat(manifest, id) {
  const last = manifest.state?.[id]?.history?.at(-1);
  return last && ["pending", "unknown"].includes(last.status) ? last : null;
}

/** The line a publisher without read-back (Facebook, YouTube) prints for an open repetition, until --retry names it. */
export function repeatNeedsCheck(id, entry) {
  return `needs a manual check: ${id} repeat of ${entry.published_at} may already be live (${entry.error ?? "no response"}); confirm on the platform, then rerun with --item ${id} --repeat --retry ${id} if it is not\n`;
}

/**
 * A refusal because the text repeats a recent post: X answers 403 "duplicate content", LinkedIn 422 "Content is a
 * duplicate", Facebook error #506 "Duplicate status message". Repeating identical copy cannot succeed.
 */
export function isDuplicateRefusal(error) {
  if (error?.code === 506) return true;
  return (error?.status === undefined || (error.status >= 400 && error.status < 500)) && /duplicate/i.test(String(error?.message ?? ""));
}

/** The message for a repetition refused as a duplicate: new copy goes out from a new batch, never by changing this one. */
export function duplicateMessage(id, error) {
  return `${id}: repeat refused: the platform rejects copy identical to an earlier post (${error.message}). A batch already approved and published cannot be adjusted: put the new copy in a new batch and publish it from there`;
}

/** Repetitions recorded in the last 24 hours, for publishers that count their own uploads or calls against a limit. */
export function repeatsInLast24h(manifest, now = new Date()) {
  return Object.values(manifest.state ?? {}).flatMap((entry) => entry.history ?? []).filter((entry) => now.getTime() - Date.parse(entry.published_at) < 24 * 3600 * 1000);
}

/**
 * Splits pending items into those still schedulable and stale ones whose publish_at is now too close or past, so a
 * late approval skips only the stale items (reported) instead of rejecting the whole batch.
 */
export function splitStale(items, { now = new Date(), minLeadSeconds, execute = true } = {}) {
  const stale = execute ? items.filter((item) => item.scheduled && item.publish_at && (Date.parse(item.publish_at) - now.getTime()) / 1000 < minLeadSeconds) : [];
  return { ready: items.filter((item) => !stale.includes(item)), stale };
}

/** Runs the final, non-idempotent call: a network failure (no HTTP response) becomes an UncertainError. */
export async function finalCall(run) {
  try {
    return await run();
  } catch (error) {
    if (error.network) throw new UncertainError(error.message);
    throw error;
  }
}

// ---------- manual publishing ----------

export const PUBLISHING_MODES = ["api", "manual"];

/**
 * The profile's platforms.<platform>.publishing: "api" (default) calls the platform; "manual" plans and reviews the
 * batch normally, but the publisher hands each due item to a person as a ready-to-paste package instead.
 */
export function publishingMode(config, platform) {
  const mode = config?.platforms?.[platform]?.publishing ?? "api";
  if (!PUBLISHING_MODES.includes(mode)) throw new ManifestError(`platforms.${platform}.publishing must be ${PUBLISHING_MODES.map((value) => `"${value}"`).join(" or ")} (got ${JSON.stringify(mode)})`);
  return mode;
}

/**
 * Whether an item is due at `now`, the rule the cron publishers use: its publish_at has passed, or, without one, its
 * date is today or earlier in the batch time zone. Manual mode hands out only due items, so a person gets each one at
 * its time instead of the whole batch at once.
 */
export function isDueNow(manifest, item, now = new Date()) {
  if (item.publish_at) return Date.parse(item.publish_at) <= now.getTime();
  const offset = zoneOffset(manifest.timezone, now);
  const sign = offset.startsWith("-") ? -1 : 1;
  const [hours, minutes] = offset.slice(1).split(":").map(Number);
  return item.date <= new Date(now.getTime() + sign * (hours * 60 + minutes) * 60000).toISOString().slice(0, 10);
}

/** Manual mode for a publisher run: --manual, or --profile <path> whose platforms.<platform>.publishing is "manual". */
export function manualRequested(argv, platform) {
  if (argv.includes("--manual")) return true;
  const index = argv.indexOf("--profile");
  return index >= 0 && argv[index + 1] ? publishingMode(readProfileConfig(argv[index + 1]), platform) === "manual" : false;
}

const utmOf = (link) => {
  try {
    return Object.fromEntries([...new URL(link).searchParams].filter(([key]) => key.startsWith("utm_")));
  } catch {
    return {};
  }
};

/**
 * Everything a person needs to post an item by hand: the exact text the API would send, the link with its UTM and
 * where it goes, the self-reply (X), the media files (batch-relative and absolute paths, Drive links), the
 * thumbnail, and the AI label to switch on in the app.
 */
export function manualPackage(manifest, item, { manifestDir }) {
  const file = (path) => (path ? { path, file: resolveMediaPath(manifestDir, path), drive_url: item.drive?.files?.[path]?.url ?? null } : null);
  return {
    schema: "social-manual-package/v1",
    platform: manifest.platform,
    batch_id: manifest.batch_id,
    item_id: item.id,
    type: item.type,
    date: item.date,
    publish_at: item.publish_at ?? null,
    timezone: manifest.timezone,
    title: item.title ?? null,
    text: composeText(item, manifest.platform, manifest.language),
    reply: replyText(item, manifest.platform),
    link: item.link ?? null,
    link_placement: linkPlacement(item, manifest.platform),
    utm: item.link ? utmOf(item.link) : {},
    media: item.media.map((media) => ({ ...file(media.path), kind: media.kind, alt: media.alt ?? null })),
    thumbnail: file(item.thumbnail),
    ai_label: isAiGenerated(item),
    visibility: item.visibility,
    review_issue: manifest.review?.issue_url ?? null,
  };
}

const PACKAGE_LABELS = {
  pt: { title: "Publicação manual", when: "Quando", text: "Texto (copie como está)", reply: "Responda ao próprio post com", link: "Link", placement: { text: "já no fim do texto", in_text: "já no texto", preview: "cole no post para gerar a prévia do link", reply: "na resposta ao próprio post", none: "não vai no post (sem link clicável)" }, media: "Mídia (nesta ordem)", thumbnail: "Miniatura", ai: "Ative o rótulo de conteúdo gerado por IA da plataforma.", issue: "Revisão", next: "na próxima execução" },
  en: { title: "Manual post", when: "When", text: "Text (copy as is)", reply: "Reply to your own post with", link: "Link", placement: { text: "already at the end of the text", in_text: "already in the text", preview: "paste it in the post to get the link preview", reply: "in the reply to your own post", none: "not in the post (no clickable link)" }, media: "Media (in this order)", thumbnail: "Thumbnail", ai: "Turn on the platform's AI-generated content label.", issue: "Review", next: "at the next run" },
};

/** The package as Markdown for a chat message or a file. */
export function renderManualPackage(pkg, language = "pt-BR") {
  const l = String(language).toLowerCase().startsWith("pt") ? PACKAGE_LABELS.pt : PACKAGE_LABELS.en;
  const fence = "`".repeat(Math.max(3, ...[pkg.text, pkg.reply ?? ""].map((text) => (text.match(/`+/g) ?? []).reduce((max, run) => Math.max(max, run.length + 1), 0))));
  const lines = [`# ${l.title}: ${pkg.platform} ${pkg.item_id} (${pkg.type})`, "", `${l.when}: ${pkg.publish_at ?? `${pkg.date} (${l.next})`}`];
  if (pkg.title) lines.push("", pkg.title);
  lines.push("", `${l.text}:`, "", `${fence}text`, pkg.text, fence);
  if (pkg.reply) lines.push("", `${l.reply}:`, "", `${fence}text`, pkg.reply, fence);
  if (pkg.link) lines.push("", `${l.link} (${l.placement[pkg.link_placement] ?? pkg.link_placement}): ${pkg.link}`);
  if (pkg.media.length) lines.push("", `${l.media}:`, ...pkg.media.map((media, index) => `${index + 1}. ${media.path}${media.drive_url ? ` (${media.drive_url})` : ""}${media.alt ? ` alt: ${media.alt}` : ""}`));
  if (pkg.thumbnail) lines.push("", `${l.thumbnail}: ${pkg.thumbnail.path}${pkg.thumbnail.drive_url ? ` (${pkg.thumbnail.drive_url})` : ""}`);
  if (pkg.ai_label) lines.push("", l.ai);
  if (pkg.review_issue) lines.push("", `${l.issue}: ${pkg.review_issue}`);
  return `${lines.join("\n")}\n`;
}

/**
 * Manual mode of a publisher: checks approval, then for each item writes <dir>/<item-id>.json and .md (default dir
 * <batch-dir>/manual) and records state "manual" so the next run does not hand it out again. Never calls the API.
 * With `item` (--item) only that item is handed out, now, whatever its date; an item already out is a no-op that
 * prints `already published: <id>`, unless `repeat` (--repeat) hands it out again as <id>.repeat-<n>.json and .md,
 * appended to the item's state history.
 */
export function publishManual(manifest, { manifestDir, manifestPath, items, item = null, repeat = false, execute, now = new Date(), packageDir = null, out = process.stdout }) {
  const target = item ? findItem(manifest, item) : null;
  const selected = target ? [target] : items;
  const errors = [...validateManifest(manifest, { manifestDir, forPublish: false, now }).filter((error) => !manifest.items.some((entry) => error.startsWith(`${entry.id}:`) && !selected.includes(entry))), ...approvalErrors(manifest)];
  if (errors.length) throw new ManifestError(`invalid batch:\n- ${errors.join("\n- ")}`);
  const again = Boolean(target && isPublished(manifest, target.id, now));
  if (again && !repeat) {
    out.write(alreadyPublished(target.id));
    return [];
  }
  if (!selected.length) {
    out.write("nothing due: every approved item is published, handed out, or waits for its date\n");
    return [];
  }
  const dir = resolve(packageDir ?? join(manifestDir, "manual"));
  const done = [];
  for (const entry of selected) {
    const name = again ? `${entry.id}.repeat-${(manifest.state[entry.id].history?.length ?? 0) + 1}` : entry.id;
    const path = join(dir, `${name}.json`);
    if (!execute) {
      out.write(`dry run: ${again ? "repeat " : ""}manual package for ${entry.id} -> ${path}\n`);
      continue;
    }
    const pkg = manualPackage(manifest, entry, { manifestDir });
    mkdirSync(dir, { recursive: true });
    writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
    writeFileSync(join(dir, `${name}.md`), renderManualPackage(pkg, manifest.language));
    if (again) {
      recordRepeat(manifest, entry.id, { status: "manual", package: relative(manifestDir, path) }, now);
      saveManifest(manifestPath, manifest);
      out.write(repeatLine(entry.id, path));
    } else {
      recordState(manifest, entry.id, { status: "manual", error: null, publish_at: entry.publish_at ?? null, extra: { package: relative(manifestDir, path) } }, now);
      saveManifest(manifestPath, manifest);
      out.write(`manual: ${entry.id} package ${path}\n`);
    }
    done.push(entry.id);
  }
  return done;
}

// ---------- profile ----------

/** The JSON object in the first ```json block under the profile's "## Parameters" heading. */
export function readProfileConfig(profilePath) {
  const text = readFileSync(profilePath, "utf8");
  const heading = text.search(/^##\s+Parameters\b/m);
  if (heading < 0) throw new ManifestError(`${profilePath}: missing "## Parameters" section`);
  const match = text.slice(heading).match(/```json\s*\n([\s\S]*?)\n```/);
  if (!match) throw new ManifestError(`${profilePath}: the Parameters section needs a \`\`\`json block`);
  try {
    return JSON.parse(match[1]);
  } catch (error) {
    throw new ManifestError(`${profilePath}: invalid JSON in Parameters (${error.message})`);
  }
}

export function getPath(object, dotted) {
  return dotted.split(".").reduce((node, key) => (node === undefined || node === null ? undefined : node[key]), object);
}

// ---------- generation usage and costs ----------

const DOUBLE_WIDTH = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/**
 * Billable characters of the text sent to a text-to-speech API, following Azure AI Speech's rule: every Unicode code
 * point counts (spaces, punctuation, and SSML markup and escapes such as &amp;), except the <speak> and <voice> tags,
 * and Chinese, Japanese, and Korean characters count twice. Pass the XML-escaped text sent inside <voice>.
 */
export function billableCharacters(text) {
  return [...String(text ?? "")].reduce((sum, char) => sum + (DOUBLE_WIDTH.test(char) ? 2 : 1), 0);
}

const USAGE_KEYS = ["id", "at", "service", "unit", "quantity", "revision", "detail", "voice", "spec", "scene", "item", "sources"];

/** Errors of one usage ledger entry (a paid generation call). */
export function usageErrors(entry, where = "usage") {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [`${where}: must be an object`];
  const errors = [];
  for (const key of ["id", "service", "unit"]) if (typeof entry[key] !== "string" || !entry[key]) errors.push(`${where}: ${key} must be a non-empty string`);
  if (typeof entry.quantity !== "number" || !Number.isFinite(entry.quantity) || entry.quantity < 0) errors.push(`${where}: quantity must be a number >= 0`);
  if (entry.revision !== undefined && entry.revision !== null && (!Number.isInteger(entry.revision) || entry.revision < 1)) errors.push(`${where}: revision must be an integer >= 1`);
  for (const key of Object.keys(entry)) if (!USAGE_KEYS.includes(key)) errors.push(`${where}: unknown property ${key}`);
  return errors;
}

/**
 * Appends one paid generation call to a JSON Lines ledger: {id, at, service, unit, quantity, revision?, voice?,
 * spec?, scene?, item?, detail?}. Any paid generator (TTS, image, or video API) logs the same way; free local tools
 * (Piper) log nothing.
 */
export function appendUsage(path, entry, { now = new Date(), id = randomUUID() } = {}) {
  const record = { id, at: now.toISOString(), ...entry };
  const errors = usageErrors(record);
  if (errors.length) throw new ManifestError(errors.join("; "));
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(record)}\n`);
  return record;
}

/** The entries of a JSON Lines ledger ([] when the file does not exist). */
export function readUsage(path) {
  if (!path || !existsSync(path)) return [];
  const entries = [];
  readFileSync(path, "utf8").split("\n").forEach((line, index) => {
    if (!line.trim()) return;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      throw new ManifestError(`${path}:${index + 1}: invalid JSON`);
    }
    const errors = usageErrors(entry, `${path}:${index + 1}`);
    if (errors.length) throw new ManifestError(errors.join("; "));
    entries.push(entry);
  });
  return entries;
}

/**
 * Errors of the profile's costs.prices: {<service>: {unit, per_million_usd?, voices?: {<voice>: <per_million_usd>}}}.
 * A voice price overrides the service price for that voice.
 */
export function priceErrors(config) {
  const prices = config?.costs?.prices;
  if (prices === undefined || prices === null) return [];
  if (typeof prices !== "object" || Array.isArray(prices)) return ["costs.prices must be an object keyed by service"];
  const errors = [];
  const amount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;
  for (const [service, price] of Object.entries(prices)) {
    const where = `costs.prices.${service}`;
    if (!price || typeof price !== "object" || Array.isArray(price)) { errors.push(`${where} must be an object {unit, per_million_usd, voices}`); continue; }
    if (typeof price.unit !== "string" || !price.unit) errors.push(`${where}.unit must name the billed unit (for example "characters")`);
    if (price.per_million_usd !== undefined && !amount(price.per_million_usd)) errors.push(`${where}.per_million_usd must be a number >= 0`);
    if (price.voices !== undefined && (!price.voices || typeof price.voices !== "object" || Array.isArray(price.voices))) errors.push(`${where}.voices must be an object {<voice>: <per_million_usd>}`);
    else for (const [voice, value] of Object.entries(price.voices ?? {})) if (!amount(value)) errors.push(`${where}.voices.${voice} must be a number >= 0 (USD per million ${price.unit ?? "units"})`);
    if (price.per_million_usd === undefined && !Object.keys(price.voices ?? {}).length) errors.push(`${where} needs per_million_usd or voices`);
    for (const key of Object.keys(price)) if (!["unit", "per_million_usd", "voices", "note"].includes(key)) errors.push(`${where}: unknown property ${key}`);
  }
  return errors;
}

/** USD per million units for a usage entry, or null when the profile has no price for it (never guessed). */
export function unitPrice(config, entry) {
  const price = config?.costs?.prices?.[entry.service];
  if (!price || price.unit !== entry.unit) return null;
  return price.voices?.[entry.voice] ?? price.per_million_usd ?? null;
}

/**
 * Usage grouped by service and detail (the voice, or detail): [{service, detail, unit, quantity, cost}] where cost is
 * null when a price is missing, plus the total of the priced rows and whether any row lacks a price.
 */
export function costSummary(entries, config) {
  const rows = new Map();
  for (const entry of entries) {
    const detail = entry.voice ?? entry.detail ?? null;
    const key = JSON.stringify([entry.service, detail, entry.unit]);
    const row = rows.get(key) ?? { service: entry.service, detail, unit: entry.unit, quantity: 0, cost: 0 };
    const price = unitPrice(config, entry);
    row.quantity += entry.quantity;
    row.cost = row.cost === null || price === null ? null : row.cost + (entry.quantity * price) / 1e6;
    rows.set(key, row);
  }
  const list = [...rows.values()].sort((a, b) => a.service.localeCompare(b.service) || String(a.detail).localeCompare(String(b.detail)));
  return { rows: list, total: list.reduce((sum, row) => sum + (row.cost ?? 0), 0), unpriced: list.some((row) => row.cost === null) };
}

// ---------- time zones ----------

/** "+HH:MM" offset of an IANA zone at a given instant. */
export function zoneOffset(timeZone, instant) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  const minutes = Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60000);
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

/** ISO 8601 with offset for a local date and HH:MM in a zone. */
export function localIso(date, time, timeZone) {
  const guess = new Date(`${date}T${time}:00Z`);
  let offset = zoneOffset(timeZone, guess);
  const adjusted = new Date(`${date}T${time}:00${offset}`);
  offset = zoneOffset(timeZone, adjusted);
  return `${date}T${time}:00${offset}`;
}

// ---------- CLI ----------

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) { positional.push(arg); continue; }
    const [key, inline] = arg.slice(2).split("=", 2);
    if (inline !== undefined) flags[key] = inline;
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) flags[key] = argv[++i];
    else flags[key] = true;
  }
  return { positional, flags };
}

export function main(argv, { out = process.stdout, err = process.stderr } = {}) {
  const { positional, flags } = parseArgs(argv);
  const [command, target] = positional;
  const usage = "usage: social-manifest.mjs <validate|probe|approve|text|config> <file> [flags]";
  if (!command || !target) { err.write(`${usage}\n`); return 2; }
  try {
    if (command === "config") {
      const config = readProfileConfig(target);
      let value = flags.platform ? { ...config, ...(config.platforms?.[flags.platform] ?? {}), platform: flags.platform } : config;
      if (flags.key) value = getPath(value, flags.key);
      out.write(`${typeof value === "string" ? value : JSON.stringify(value ?? null, null, 2)}\n`);
      return 0;
    }
    const manifest = loadManifest(target);
    const manifestDir = dirname(resolve(target));
    if (command === "validate") {
      const now = flags.now ? new Date(flags.now) : new Date();
      const errors = validateManifest(manifest, { manifestDir, checkFiles: !flags["no-files"], forPublish: Boolean(flags["for-publish"]), now });
      if (flags.profile) {
        const config = readProfileConfig(flags.profile);
        errors.push(...utmErrors(manifest, config), ...priceErrors(config), ...formatErrors(manifest, config), ...storyErrors(manifest, config, { manifestDir, facts: readProfileFacts(flags.profile) }));
        try {
          publishingMode(config, manifest.platform);
        } catch (error) {
          errors.push(error.message);
        }
      }
      if (errors.length) { err.write(`invalid manifest ${target}:\n- ${errors.join("\n- ")}\n`); return 1; }
      out.write(`ok: ${target} (${manifest.platform}, ${manifest.items.length} items)\n`);
      return 0;
    }
    if (command === "probe") {
      saveManifest(target, probeManifest(manifest, manifestDir));
      out.write(`probed: ${target}\n`);
      return 0;
    }
    if (command === "approve") {
      saveManifest(target, approveManifest(manifest, { by: flags.by, at: flags.at ? new Date(flags.at) : new Date() }));
      out.write(`approved: ${target} by ${flags.by}\n`);
      return 0;
    }
    if (command === "text") {
      for (const item of manifest.items) {
        if (flags.item && item.id !== flags.item) continue;
        const reply = replyText(item, manifest.platform);
        out.write(`## ${item.id}\n${item.title ? `${item.title}\n\n` : ""}${composeText(item, manifest.platform, manifest.language)}\n\n${reply ? `### reply\n${reply}\n\n` : ""}`);
      }
      return 0;
    }
    err.write(`${usage}\n`);
    return 2;
  } catch (error) {
    if (error instanceof ManifestError) { err.write(`${error.message}\n`); return 1; }
    throw error;
  }
}

/** Roles of a profile screen: hero (may be the main image of a card, cover, or hook) or step (only inside a sequence). */
export const SCREEN_ROLES = ["hero", "step"];
/** What a profile screen shows. The data kinds show a mechanism; the transient kinds never carry a card or hook alone. */
export const SCREEN_DATA_KINDS = ["form", "list", "catalog", "result", "dashboard", "detail"];
export const SCREEN_TRANSIENT_KINDS = ["dialog", "modal", "toast", "loading", "empty", "menu"];

/** File-name words of transient UI captures (dialogs, toasts, menus, lone buttons, loading and empty states). */
export const TRANSIENT_NAME_WORDS = ["dialog", "dialogo", "modal", "toast", "snackbar", "alert", "alerta", "popup", "confirm", "confirmacao", "confirmar", "confirmation", "menu", "dropdown", "loading", "carregando", "spinner", "empty", "vazio", "vazia", "success", "sucesso", "button", "botao", "btn"];

/** True when a screenshot's file name says it is a transient capture (by its words, accents folded). */
export function looksTransient(path) {
  const name = String(path ?? "").split(/[\\/]/).pop().replace(/\.[a-z0-9]+$/i, "");
  const words = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return words.some((word) => TRANSIENT_NAME_WORDS.includes(word));
}

const screenPath = (path) => String(path ?? "").trim().replace(/^\.\//, "").replace(/\\/g, "/");

/**
 * The profile's screen allow-list (Parameters `screens`): [{id, path, role, kind, shows, strengths}] and its errors.
 * declared is false when the profile has no `screens` key (nothing is enforced then).
 */
export function profileScreens(config) {
  const list = config?.screens;
  if (list === undefined || list === null) return { declared: false, screens: [], errors: [], warnings: [] };
  if (!Array.isArray(list)) return { declared: true, screens: [], errors: ["screens must be a list of {id, path, role, kind, shows}"], warnings: [] };
  const errors = [];
  const warnings = [];
  const ids = new Set();
  const screens = list.map((entry, index) => {
    const where = `screens[${index}]${entry?.id ? ` (${entry.id})` : ""}`;
    if (!entry || typeof entry !== "object") {
      errors.push(`${where}: must be {id, path, role, kind, shows}`);
      return null;
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(entry.id ?? "")) errors.push(`${where}: id must be kebab-case`);
    else if (ids.has(entry.id)) errors.push(`${where}: duplicate id`);
    ids.add(entry.id);
    if (typeof entry.path !== "string" || !entry.path.trim()) errors.push(`${where}: path is required`);
    if (!SCREEN_ROLES.includes(entry.role)) errors.push(`${where}: role must be ${SCREEN_ROLES.join(" or ")}`);
    const kinds = [...SCREEN_DATA_KINDS, ...SCREEN_TRANSIENT_KINDS];
    if (!kinds.includes(entry.kind)) errors.push(`${where}: kind must be one of ${kinds.join(", ")}`);
    if (typeof entry.shows !== "string" || !entry.shows.trim()) errors.push(`${where}: shows is required (the data the screen shows, for example "recurrence form with the contract value filled")`);
    if (entry.role === "hero" && SCREEN_TRANSIENT_KINDS.includes(entry.kind)) errors.push(`${where}: a ${entry.kind} cannot be a hero screen; it shows no mechanism alone (use role step)`);
    if (entry.role === "hero" && SCREEN_DATA_KINDS.includes(entry.kind) && looksTransient(entry.path)) warnings.push(`${where}: hero screen ${entry.path} is named like a transient capture (dialog, toast, menu, button); check that it shows the mechanism's data`);
    if (entry.strengths !== undefined && (!Array.isArray(entry.strengths) || entry.strengths.some((id) => typeof id !== "string"))) errors.push(`${where}: strengths must be a list of strength ids`);
    return { ...entry, path: screenPath(entry.path) };
  }).filter(Boolean);
  return { declared: true, screens, errors, warnings };
}

/**
 * Errors for a screenshot or recording used in media: with a declared allow-list it must be listed, and the main image
 * of a card, cover, or hook (main: true) must be a hero screen. Without a declared list, a main image whose file name
 * marks a transient capture (looksTransient) is refused; other images pass.
 */
export function screenUseErrors(where, path, allowList, { main = false } = {}) {
  if (!path) return [];
  if (!allowList?.declared) return main && looksTransient(path) ? [`${where}: ${path} is named like a transient capture (dialog, toast, menu, lone button) and the profile lists no screens with roles; use a screen that shows the mechanism's data, or list this one in screens as role step`] : [];
  const entry = allowList.screens.find((screen) => screen.path === screenPath(path));
  if (!entry) return [`${where}: ${path} is not in the profile's screens list; use a listed screen that shows the mechanism's data`];
  if (main && entry.role !== "hero") return [`${where}: ${path} is screen ${entry.id} (role ${entry.role}, ${entry.kind}); the main image of a card, cover, or hook must be a hero screen that shows the mechanism's data`];
  return [];
}

// ---------- story structures and pains ----------

/** Generic illustrations of a pain. All their text and data come from the spec. */
export const ILLUSTRATIONS = ["repeat", "choices", "pile", "thread", "counter"];
/** Scene kinds of a video spec. */
export const SCENE_KINDS = ["hook", "screen", "footage", "statement", "cta", "pain", "turn", "offer"];
/** Beats a structure may name, with the scene kinds that play each. story.beats adds beats or changes these. */
export const STORY_BEATS = {
  hook: ["hook"],
  pain: ["pain", "statement"],
  turn: ["turn", "statement"],
  solution: ["screen", "footage", "statement"],
  proof: ["screen", "footage", "statement"],
  offer: ["offer", "cta"],
  cta: ["cta", "offer"],
};
/** The structure used when the profile opts in without naming any. An example, not a rule. */
export const DEFAULT_STRUCTURES = { "problem-first": { beats: ["hook", "pain", "turn", "solution", "offer"], weight: 1 } };
export const SELECTION_ORDERS = ["priority", "least-recent", "performance"];
export const DEFAULT_SELECTION = { order: "priority", max_share_per_pain: 0.34, repeat_after_days: 14 };

const KEBAB = /^[a-z0-9][a-z0-9-]*$/;
const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isText = (value) => typeof value === "string" && Boolean(value.trim());
const unknownKeys = (where, object, allowed) => Object.keys(object).filter((key) => !allowed.includes(key)).map((key) => `${where}: unknown property ${key} (${allowed.join(", ")})`);

function profileSection(text, heading) {
  return new RegExp(`^##\\s+${heading}\\b[^\\n]*\\n([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, "im").exec(String(text ?? ""))?.[1] ?? null;
}

const sourcesOf = (text) => [...String(text).matchAll(/\((?:source|sources|fonte|fontes):\s*([^\n]*)\)/gi)].flatMap((match) => match[1].split(/[,;]\s+/)).map((source) => source.replace(/[`<>]/g, "").trim()).filter(Boolean);

/**
 * What the profile's prose lists as data: the Id and Source columns of the Strengths to feature table (null without the
 * table) and the bullets of Allowed claims with their sources. Minimum shares are prose and are not read.
 */
export function profileFacts(text) {
  const rows = (profileSection(text, "Strengths to feature") ?? "").split("\n").filter((line) => /^\s*\|/.test(line)).map((line) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((cell) => cell.trim()));
  const header = rows.findIndex((cells) => cells.some((cell) => /^id$/i.test(cell)));
  const column = (name) => (header < 0 ? -1 : rows[header].findIndex((cell) => cell.toLowerCase() === name));
  const plain = (cell) => String(cell ?? "").replace(/[`<>]/g, "").trim();
  const strengths = header < 0 ? null : rows.slice(header + 1).filter((cells) => !cells.every((cell) => /^:?-+:?$/.test(cell))).map((cells) => ({ id: plain(cells[column("id")]), source: plain(cells[column("source")]) || null })).filter((strength) => strength.id);
  const claims = (profileSection(text, "Allowed claims") ?? "").split(/^(?=[-*]\s)/m).filter((block) => /^[-*]\s/.test(block)).map((block) => block.replace(/^[-*]\s+/, "").replace(/\s+/g, " ").trim()).map((claim) => ({ text: claim, sources: sourcesOf(claim) }));
  return { strengths, claims };
}

export const readProfileFacts = (profilePath) => profileFacts(readFileSync(profilePath, "utf8"));

function structureErrors(name, structure, beats) {
  const where = `story.structures.${name}`;
  if (!KEBAB.test(name)) return [`${where}: the name must be kebab-case`];
  if (!isObject(structure)) return [`${where}: must be {beats, weight, formats}`];
  const errors = unknownKeys(where, structure, ["beats", "weight", "formats"]);
  if (!Array.isArray(structure.beats) || !structure.beats.length) errors.push(`${where}.beats must list at least one beat`);
  else for (const beat of structure.beats) if (!Object.hasOwn(beats, beat)) errors.push(`${where}.beats: unknown beat ${JSON.stringify(beat)} (${Object.keys(beats).join(", ")}; add your own under story.beats)`);
  if (structure.weight !== undefined && !(typeof structure.weight === "number" && Number.isFinite(structure.weight) && structure.weight > 0)) errors.push(`${where}.weight must be a number greater than 0`);
  if (structure.formats !== undefined) {
    const known = [...new Set(Object.values(PLATFORM_TYPES).flat())];
    if (!Array.isArray(structure.formats) || !structure.formats.length) errors.push(`${where}.formats must list at least one item type`);
    else for (const format of structure.formats) if (!known.includes(format)) errors.push(`${where}.formats: unknown item type ${JSON.stringify(format)} (${known.join(", ")})`);
  }
  return errors;
}

function painErrors(pain, index, ids, strengths) {
  if (!isObject(pain)) return [`pains[${index}]: must be {id, statement, strengths, source, audiences, priority, illustrations}`];
  const where = `pains[${index}]${isText(pain.id) ? ` (${pain.id})` : ""}`;
  const errors = unknownKeys(where, pain, ["id", "statement", "audiences", "strengths", "priority", "illustrations", "source"]);
  if (typeof pain.id !== "string" || !KEBAB.test(pain.id)) errors.push(`${where}: id must be kebab-case`);
  else if (ids.has(pain.id)) errors.push(`${where}: repeated id`);
  ids.add(pain.id);
  if (!isText(pain.statement)) errors.push(`${where}: statement is required (the pain in the reader's words)`);
  if (!isText(pain.source)) errors.push(`${where}: source is required (a path or URL that shows the pain is real)`);
  if (!Array.isArray(pain.strengths) || !pain.strengths.length) errors.push(`${where}: strengths must name at least one strength of the profile that answers it; a pain without an answer is not used`);
  else if (strengths) for (const id of pain.strengths) if (!strengths.some((strength) => strength.id === id)) errors.push(`${where}: unknown strength ${JSON.stringify(id)} (${strengths.map((strength) => strength.id).join(", ") || "the Strengths to feature table is empty"})`);
  if (pain.audiences !== undefined && (!Array.isArray(pain.audiences) || !pain.audiences.length || !pain.audiences.every(isText))) errors.push(`${where}: audiences must be a list of segments`);
  if (pain.priority !== undefined && !(typeof pain.priority === "number" && Number.isFinite(pain.priority))) errors.push(`${where}: priority must be a number (1 comes first)`);
  if (pain.illustrations !== undefined && (!Array.isArray(pain.illustrations) || !pain.illustrations.length || pain.illustrations.some((type) => !ILLUSTRATIONS.includes(type)))) errors.push(`${where}: illustrations must be from ${ILLUSTRATIONS.join(", ")}`);
  return errors;
}

/**
 * The profile's story parameters (Parameters `story` and `pains`) with their defaults and errors. declared is false
 * when the profile has neither, and then nothing about stories applies. Pass the facts (readProfileFacts) to check that
 * every strength a pain names is in the profile's table.
 */
export function storyProfile(config, { facts = null } = {}) {
  const declared = config?.story != null || config?.pains != null;
  if (!declared) return { declared, structures: {}, beats: STORY_BEATS, selection: DEFAULT_SELECTION, pains: [], label: null, errors: [], notices: [] };
  const errors = [];
  const notices = [];
  const story = config.story ?? {};
  if (!isObject(story)) return { declared, structures: {}, beats: STORY_BEATS, selection: DEFAULT_SELECTION, pains: [], label: null, errors: ["story must be {structures, beats, selection, illustration_label}"], notices };
  errors.push(...unknownKeys("story", story, ["structures", "beats", "selection", "illustration_label"]));
  const beats = { ...STORY_BEATS };
  if (story.beats !== undefined && !isObject(story.beats)) errors.push("story.beats must be {<beat>: {scenes: [<scene kind>]}}");
  else for (const [name, beat] of Object.entries(story.beats ?? {})) {
    const where = `story.beats.${name}`;
    if (!KEBAB.test(name)) errors.push(`${where}: the name must be kebab-case`);
    if (!isObject(beat) || !Array.isArray(beat.scenes) || !beat.scenes.length) errors.push(`${where}.scenes must list at least one scene kind (${SCENE_KINDS.join(", ")})`);
    else {
      errors.push(...unknownKeys(where, beat, ["scenes"]), ...beat.scenes.filter((kind) => !SCENE_KINDS.includes(kind)).map((kind) => `${where}.scenes: unknown scene kind ${JSON.stringify(kind)} (${SCENE_KINDS.join(", ")})`));
      beats[name] = beat.scenes;
    }
  }
  let structures = DEFAULT_STRUCTURES;
  if (story.structures === undefined) notices.push(`the profile names no story.structures: using the default ${Object.keys(DEFAULT_STRUCTURES).join(", ")}`);
  else if (!isObject(story.structures) || !Object.keys(story.structures).length) errors.push("story.structures must name at least one structure");
  else {
    structures = story.structures;
    for (const [name, structure] of Object.entries(structures)) errors.push(...structureErrors(name, structure, beats));
  }
  const selection = { ...DEFAULT_SELECTION, ...(isObject(story.selection) ? story.selection : {}) };
  if (story.selection !== undefined && !isObject(story.selection)) errors.push("story.selection must be {order, max_share_per_pain, repeat_after_days, spread_platforms}");
  errors.push(...unknownKeys("story.selection", selection, [...Object.keys(DEFAULT_SELECTION), "spread_platforms"]));
  if (!SELECTION_ORDERS.includes(selection.order)) errors.push(`story.selection.order must be ${SELECTION_ORDERS.join(", ")} (got ${JSON.stringify(selection.order)})`);
  if (!(typeof selection.max_share_per_pain === "number" && selection.max_share_per_pain > 0 && selection.max_share_per_pain <= 1)) errors.push(`story.selection.max_share_per_pain must be greater than 0 and at most 1 (got ${JSON.stringify(selection.max_share_per_pain)})`);
  if (!(Number.isInteger(selection.repeat_after_days) && selection.repeat_after_days >= 0)) errors.push(`story.selection.repeat_after_days must be a whole number of days, 0 or more (got ${JSON.stringify(selection.repeat_after_days)})`);
  if (selection.spread_platforms !== undefined && typeof selection.spread_platforms !== "boolean") errors.push(`story.selection.spread_platforms must be true or false (got ${JSON.stringify(selection.spread_platforms)})`);
  if (story.illustration_label !== undefined && !isText(story.illustration_label)) errors.push("story.illustration_label must be a non-empty string");
  const pains = config.pains ?? [];
  if (!Array.isArray(pains)) errors.push("pains must be a list of {id, statement, strengths, source}");
  else {
    const ids = new Set();
    if (pains.length && facts && !facts.strengths) errors.push("pains name strengths, and the profile has no Strengths to feature table with an Id column");
    pains.forEach((pain, index) => errors.push(...painErrors(pain, index, ids, facts?.strengths ?? null)));
  }
  return { declared, structures, beats, selection, pains: Array.isArray(pains) ? pains : [], label: isText(story.illustration_label) ? story.illustration_label.trim() : null, errors, notices };
}

/**
 * Errors of an ordered list of parts ({id, kind, beat}) against a structure: they play its beats in the profile's order,
 * each beat with one or more parts in a row. A part's `beat` pins it; without it, its scene kind decides. Parts without
 * a kind (carousel slides) need a beat.
 */
export function structureFit(parts, name, story) {
  const structure = Object.hasOwn(story.structures, name) ? story.structures[name] : null;
  if (!structure) return [`unknown structure ${JSON.stringify(name)} (${Object.keys(story.structures).join(", ") || "the profile declares no story"})`];
  const beats = structure.beats;
  const plays = (part, beat) => (part.beat === undefined ? (story.beats[beat] ?? []).includes(part.kind) : part.beat === beat && (part.kind === undefined || (story.beats[beat] ?? []).includes(part.kind)));
  const order = `${name} (${beats.join(", ")})`;
  let open = new Set();
  for (const [index, part] of parts.entries()) {
    const expected = index ? [...new Set([...open].flatMap((at) => [at, at + 1]))].filter((at) => at < beats.length) : [0];
    const next = new Set(expected.filter((at) => plays(part, beats[at])));
    if (!next.size) return [`${part.id}${part.kind ? ` (${part.kind})` : ""}${part.beat === undefined ? "" : ` as beat ${part.beat}`} does not follow structure ${order}: expected ${[...new Set(expected.map((at) => beats[at]))].join(" or ")} there`];
    open = next;
  }
  const last = Math.max(-1, ...open);
  return last === beats.length - 1 ? [] : [`structure ${order} is incomplete: missing ${beats.slice(last + 1).join(", ")}`];
}

/** Errors of a spec's or item's `structure` and `pain` against the profile's story. */
export function citationErrors({ structure, pain }, story) {
  const errors = [];
  if ((structure || pain) && !story.declared) return ["cites a story structure or pain, and the profile declares no story or pains"];
  if (structure && !Object.hasOwn(story.structures, structure)) errors.push(`unknown structure ${JSON.stringify(structure)} (${Object.keys(story.structures).join(", ")})`);
  if (pain && !story.pains.some((entry) => entry.id === pain)) errors.push(`unknown pain ${JSON.stringify(pain)}: only pains of the profile are used (${story.pains.map((entry) => entry.id).join(", ") || "none listed"})`);
  return errors;
}

/** Story errors of a batch: the profile's story, the pain and structure each item cites, and the beats of its spec. */
export function storyErrors(manifest, config, { manifestDir = ".", facts = null } = {}) {
  const story = storyProfile(config, { facts });
  const errors = story.errors.map((error) => `profile ${error}`);
  if (errors.length) return errors;
  for (const item of manifest.items) {
    const cited = citationErrors(item, story);
    errors.push(...cited.map((error) => `${item.id}: ${error}`));
    const pain = story.pains.find((entry) => entry.id === item.pain);
    if (pain && item.strength && !pain.strengths.includes(item.strength)) errors.push(`${item.id}: strength ${item.strength} does not answer pain ${pain.id} (${pain.strengths.join(", ")})`);
    if (!item.structure || cited.length) continue;
    const formats = story.structures[item.structure].formats;
    if (formats && !formats.includes(item.type)) errors.push(`${item.id}: structure ${item.structure} is for ${formats.join(", ")}, not ${item.type}`);
    const path = item.spec ? resolveMediaPath(manifestDir, item.spec) : null;
    if (!path || !existsSync(path)) continue;
    const spec = loadManifest(path);
    if (spec.structure && spec.structure !== item.structure) errors.push(`${item.id}: the spec cites structure ${spec.structure}, the item ${item.structure}`);
    if (spec.pain && item.pain && spec.pain !== item.pain) errors.push(`${item.id}: the spec cites pain ${spec.pain}, the item ${item.pain}`);
    errors.push(...specStructureErrors({ ...spec, structure: item.structure }, story).map((error) => `${item.id}: ${error}`));
  }
  return errors;
}

/** Beats of a generation spec that cites a structure: every scene of a video, and the cards that name their beat. */
export function specStructureErrors(spec, story) {
  if (!spec?.structure) return [];
  if (Array.isArray(spec.scenes)) return structureFit(spec.scenes.map((scene) => ({ id: `scene ${scene.id ?? "?"}`, kind: scene.kind, beat: scene.beat })), spec.structure, story);
  const slides = (spec.cards ?? []).filter((card) => card.beat !== undefined).map((card) => ({ id: `card ${card.id ?? "?"}`, beat: card.beat }));
  return slides.length ? structureFit(slides, spec.structure, story) : [];
}

export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return false;
  }
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));

