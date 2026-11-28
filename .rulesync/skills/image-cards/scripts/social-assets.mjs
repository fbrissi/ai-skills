#!/usr/bin/env node
// Campaign assets: stock music, sound effects, photos, and video clips a project chose for one campaign, listed in
// the campaign brief (the profile's campaign_brief) with their license evidence and SHA-256. The skills never pick a
// provider: they use what the brief lists, after checking each local file against its recorded hash.
// The brief is a Markdown file whose "## Assets" section holds one ```json block, or a plain .json file.
// Usage: social-assets.mjs validate --assets <brief.md|assets.json> [--kind music|sfx|photo|video]
// Prints {path, drive_folder_id, assets: [{id, kind, file, title, use}]} or the list of errors.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import { isMain } from "./social-manifest.mjs";

export const ASSET_KINDS = ["music", "sfx", "photo", "video"];
export const ASSET_REQUIRED = ["id", "kind", "file", "drive_file_id", "title", "author", "source", "license", "license_url", "evidence", "sha256", "content_id"];
/** Default download directory of drive.mjs download-assets. */
export const ASSETS_CACHE = ".cache/social-assets";

export class AssetsError extends Error {}

/** The parsed JSON of a brief: the ```json block of its "## Assets" section, or the whole file when it is .json. */
export function parseAssets(text, path = "assets") {
  if (extname(path).toLowerCase() === ".json") {
    try {
      return JSON.parse(text);
    } catch (error) {
      throw new AssetsError(`${path}: invalid JSON (${error.message})`);
    }
  }
  const heading = text.search(/^##\s+Assets\b/m);
  if (heading < 0) throw new AssetsError(`${path}: missing "## Assets" section`);
  const rest = text.slice(heading).replace(/^##\s+Assets\b.*$/m, "");
  const next = rest.search(/^##\s/m);
  const section = next < 0 ? rest : rest.slice(0, next);
  const match = section.match(/```json\s*\n([\s\S]*?)\n```/);
  if (!match) throw new AssetsError(`${path}: the Assets section needs a \`\`\`json block`);
  try {
    return JSON.parse(match[1]);
  } catch (error) {
    throw new AssetsError(`${path}: invalid JSON in Assets (${error.message})`);
  }
}

const present = (value) => value !== undefined && value !== null && value !== "";

/** Every problem of an assets document, as messages naming the asset. */
export function assetsErrors(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return ["the assets block must be a JSON object"];
  const errors = [];
  if (data.version !== 1) errors.push(`version must be 1 (got ${JSON.stringify(data.version)})`);
  if (data.drive_folder_id !== undefined && typeof data.drive_folder_id !== "string") errors.push("drive_folder_id must be a string");
  if (!Array.isArray(data.assets)) return [...errors, "assets must be an array"];
  const seen = new Set();
  const files = new Map();
  data.assets.forEach((asset, index) => {
    const where = `asset ${asset?.id ?? `#${index + 1}`}`;
    if (!asset || typeof asset !== "object" || Array.isArray(asset)) return errors.push(`${where}: must be an object`);
    const missing = ASSET_REQUIRED.filter((key) => !present(asset[key]));
    if (missing.length) errors.push(`${where}: missing ${missing.join(", ")}`);
    if (present(asset.id)) {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(String(asset.id))) errors.push(`${where}: id must be kebab-case`);
      if (seen.has(asset.id)) errors.push(`${where}: duplicate id`);
      seen.add(asset.id);
    }
    if (present(asset.kind) && !ASSET_KINDS.includes(asset.kind)) errors.push(`${where}: unknown kind ${JSON.stringify(asset.kind)} (${ASSET_KINDS.join(", ")})`);
    if (present(asset.file) && (typeof asset.file !== "string" || basename(asset.file.replaceAll("\\", "/")) !== asset.file || asset.file === "." || asset.file === "..")) errors.push(`${where}: file must be a plain file name, without folders`);
    else if (present(asset.file)) {
      const key = asset.file.toLowerCase();
      if (files.has(key)) errors.push(`${where}: duplicate file ${asset.file} (also asset ${files.get(key)})`);
      else files.set(key, asset.id ?? `#${index + 1}`);
    }
    for (const key of ["drive_file_id", "evidence"]) if (typeof asset[key] === "string" && asset[key] && !/^[A-Za-z0-9_-]+$/.test(asset[key])) errors.push(`${where}: ${key} must be a Drive file id (letters, digits, _ and -)`);
    for (const key of ["drive_file_id", "title", "author", "source", "license", "evidence"]) if (present(asset[key]) && typeof asset[key] !== "string") errors.push(`${where}: ${key} must be a string`);
    for (const key of ["license_url", "source_url"]) if (present(asset[key]) && !/^https?:\/\/\S+$/.test(String(asset[key]))) errors.push(`${where}: ${key} must be an http(s) URL`);
    if (present(asset.sha256) && !/^[0-9a-f]{64}$/.test(String(asset.sha256))) errors.push(`${where}: sha256 must be 64 lowercase hex characters`);
    if (present(asset.content_id) && typeof asset.content_id !== "boolean") errors.push(`${where}: content_id must be true or false`);
    if (asset.content_id === true) errors.push(`${where}: content_id is true (registered with YouTube Content ID); it would claim the video, so it cannot be used`);
    for (const key of ["use", "credit"]) if (present(asset[key]) && typeof asset[key] !== "string") errors.push(`${where}: ${key} must be a string`);
  });
  return errors;
}

/** The brief path of the profile's campaign_brief, resolved from root (the repository root), or null. */
export function profileBrief(config, root = process.cwd()) {
  const path = config?.campaign_brief;
  return typeof path === "string" && path.trim() ? resolve(root, path.trim()) : null;
}

/** The campaign assets to use: --assets when given, else the profile's campaign_brief, else null. */
export function resolveAssets({ assetsPath = null, config = null, root = process.cwd() } = {}) {
  const path = assetsPath ? resolve(root, assetsPath) : profileBrief(config, root);
  return path ? loadAssets(path) : null;
}

/** Loads and validates a brief (.md with an Assets section) or a .json assets file; throws listing every error. */
export function loadAssets(path) {
  if (!existsSync(path)) throw new AssetsError(`assets file not found: ${path}`);
  const data = parseAssets(readFileSync(path, "utf8"), path);
  const errors = assetsErrors(data);
  if (errors.length) throw new AssetsError(`invalid assets in ${path}:\n- ${errors.join("\n- ")}`);
  return { path, version: data.version, drive_folder_id: data.drive_folder_id ?? null, assets: data.assets };
}

/** The asset whose file name is the basename of path (case-insensitive), or null. kind narrows it and errors on a mismatch. */
export function findAsset(assets, path, kind = null) {
  if (!assets || !path) return null;
  const name = basename(String(path).replaceAll("\\", "/")).toLowerCase();
  const asset = (assets.assets ?? assets).find((entry) => entry.file.toLowerCase() === name) ?? null;
  if (asset && kind && asset.kind !== kind) throw new AssetsError(`${basename(path)} is the ${asset.kind} asset ${asset.id}, not a ${kind} asset`);
  return asset;
}

export function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** Throws unless the local file is the one whose license evidence the brief records. */
export function verifyAsset(asset, localPath) {
  if (!existsSync(localPath)) throw new AssetsError(`asset ${asset.id}: file not found: ${localPath} (download it with drive.mjs download-assets)`);
  const actual = sha256File(localPath);
  if (actual !== asset.sha256) throw new AssetsError(`asset ${asset.id}: ${basename(localPath)} does not match the sha256 in the brief (got ${actual}); download the licensed file again`);
  return asset;
}

/** The manifest's music entry (same shape as a profile track) for a music asset. */
export function musicFromAsset(asset) {
  const { file, title, author, source, license, license_url, evidence, sha256 } = asset;
  return { file, title, author, source, license, license_url, evidence, sha256 };
}

const CREDIT_LABELS = { pt: { music: "Música", sfx: "Efeito sonoro", photo: "Foto", video: "Vídeo" }, en: { music: "Music", sfx: "Sound effect", photo: "Photo", video: "Video" } };

export const langOf = (lang) => (String(lang ?? "pt-BR").toLowerCase().startsWith("pt") ? "pt" : "en");

/** Credit line for a video description: the asset's own credit, or `<Kind>: "title", author (source, license).` */
export function assetCredit(asset, lang = "pt-BR") {
  if (asset.credit) return asset.credit;
  const license = [asset.source, asset.license].filter(Boolean).join(", ");
  return `${CREDIT_LABELS[langOf(lang)][asset.kind]}: "${asset.title}", ${asset.author}${license ? ` (${license})` : ""}.`;
}

/** Short on-image credit for a photo: `Foto: <author> / <source>`. */
export function photoChip(asset, lang = "pt-BR") {
  return `${CREDIT_LABELS[langOf(lang)].photo}: ${[asset.author, asset.source].filter(Boolean).join(" / ")}`;
}

/** Source chip of a stock clip shown in a video: `Vídeo: <source>`. */
export function videoLabel(asset, lang = "pt-BR") {
  return `${CREDIT_LABELS[langOf(lang)].video}: ${asset.source}`;
}

export function main(argv, { out = process.stdout, err = process.stderr } = {}) {
  const value = (name) => {
    const index = argv.indexOf(`--${name}`);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  try {
    if (argv[0] !== "validate" || !value("assets")) throw new AssetsError("usage: social-assets.mjs validate --assets <brief.md|assets.json> [--kind music|sfx|photo|video]");
    const loaded = loadAssets(value("assets"));
    const kind = value("kind");
    if (kind && !ASSET_KINDS.includes(kind)) throw new AssetsError(`unknown kind ${kind} (${ASSET_KINDS.join(", ")})`);
    const assets = loaded.assets.filter((asset) => !kind || asset.kind === kind).map(({ id, kind: k, file, title, use = null }) => ({ id, kind: k, file, title, use }));
    out.write(`${JSON.stringify({ path: loaded.path, drive_folder_id: loaded.drive_folder_id, assets }, null, 2)}\n`);
    return 0;
  } catch (error) {
    err.write(`${error.message}\n`);
    return 1;
  }
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
