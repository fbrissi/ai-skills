#!/usr/bin/env node
// Renders a cards spec to PNG/JPEG with Chromium (playwright-core). Run it through render.sh (Docker, --network none).
// Usage: render-cards.mjs --spec <cards.json> --out <dir> [--profile <profile.md>] [--root <dir>] [--only <id>]
//        [--type png|jpeg] [--quality 92] [--html <dir>] [--allow-warnings] [--assets <campaign brief>]
// A card's photo must be a photo asset of the campaign brief (--assets, else the profile's campaign_brief) matching
// its sha256; its credit chip defaults to "Foto: <author> / <source>". Without a brief, photos are refused.
// The profile's cards.text_only ("never" by default, or "educational") decides whether a card with no screenshot or
// photo may render, and cards.disclaimer is drawn under every card screenshot unless the card sets its own. When the
// profile lists screens, every card image must be one of them, and the main image (all but carousel slides after the
// first) must be a hero screen: a dialog, modal, toast, loading or empty state, or menu never carries a card.
// The problem template needs cards.problem true in the profile, and a label (the card's, or story.illustration_label).
// Writes <out>/<card-id>-<format>.<ext> and prints a JSON report ({cards: [{id, format, path, width, height, warnings}]}).
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { brandFrom, buildPage, cardRuleErrors, cardRules, cardScreenErrors, FORMATS, layoutCheck, MAX_EMPTY_SHARE, textOnlyErrors, validateCard } from "./cards.mjs";
import { isMain, readProfileConfig, storyProfile } from "./social-manifest.mjs";
import { isProblemCard, MIN_ART_TEXT, problemCheck, storySpecErrors } from "./story-cards.mjs";
import { findAsset, photoChip, resolveAssets, sha256File } from "./social-assets.mjs";

async function loadChromium() {
  const base = process.env.PLAYWRIGHT_CORE_PATH;
  const module = base ? await import(pathToFileURL(join(base, "index.mjs")).href) : await import("playwright-core");
  return module.chromium ?? module.default.chromium;
}

/** The card with its photo's credit chip resolved from the campaign brief, and the photo's errors. */
export function resolvePhoto(card, { assets = null, root = process.cwd() } = {}) {
  const photo = card.photo;
  if (!photo || typeof photo.file !== "string") return { card, errors: [] };
  const errors = [];
  if (!existsSync(resolve(root, photo.file))) return { card, errors: [`${card.id}: photo not found: ${photo.file} (download it with drive.mjs download-assets)`] };
  if (!assets) return { card, errors: [`${card.id}: photo needs a campaign brief (--assets, or campaign_brief in the profile) that lists it as a photo asset`] };
  let asset = null;
  try {
    asset = findAsset(assets, photo.file, "photo");
  } catch (error) {
    return { card, errors: [`${card.id}: ${error.message}`] };
  }
  if (!asset) return { card, errors: [`${card.id}: photo ${photo.file} is not a photo asset of the campaign brief`] };
  const actual = sha256File(resolve(root, photo.file));
  if (actual !== asset.sha256) errors.push(`${card.id}: photo ${photo.file} does not match the sha256 of asset ${asset.id} (got ${actual}); download it again with drive.mjs download-assets`);
  return { card: { ...card, photo: { ...photo, credit: photo.credit ?? photoChip(asset, card.lang), asset: asset.id } }, errors };
}

/**
 * Render jobs (card x format). With rules (from cardRules of the profile), text-only cards must be allowed by
 * cards.text_only, and cards.disclaimer goes under every screenshot whose card has no disclaimer of its own.
 */
export function jobsFor(spec, { only = null, assets = null, root = process.cwd(), rules = null, config = null } = {}) {
  const errors = spec.cards.flatMap(validateCard);
  errors.push(...storySpecErrors(spec, config));
  if (rules) errors.push(...cardRuleErrors(rules), ...new Set(spec.cards.flatMap((card) => textOnlyErrors(card, rules))));
  if (rules?.screens) errors.push(...rules.screens.errors.map((error) => `profile ${error}`), ...spec.cards.flatMap((card) => cardScreenErrors(card, rules)));
  const cards = [];
  const story = storyProfile(config);
  if (!errors.length) {
    for (const original of spec.cards) {
      const lang = config?.language ? { lang: config.language } : {};
      const card = isProblemCard(original) ? { ...lang, ...original, label: original.label ?? story.label } : rules?.disclaimer && original.image && original.disclaimer === undefined ? { ...original, disclaimer: rules.disclaimer } : original;
      const resolved = resolvePhoto(card, { assets, root });
      errors.push(...resolved.errors);
      cards.push(resolved.card);
    }
  }
  if (errors.length) throw new Error(`invalid cards spec:\n- ${errors.join("\n- ")}`);
  return cards.filter((card) => !only || card.id === only).flatMap((card) => card.formats.map((format) => ({ card, format })));
}

const argValue = (argv, name) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
};

/** Spec, brand, and render jobs; the campaign brief is --assets, else the profile's campaign_brief (from root). */
export function loadInputs(argv) {
  const value = (name) => argValue(argv, name);
  const root = resolve(value("root") ?? process.cwd());
  const spec = JSON.parse(readFileSync(resolve(root, value("spec")), "utf8"));
  const config = value("profile") ? readProfileConfig(resolve(root, value("profile"))) : null;
  const brand = brandFrom(config ?? spec);
  const assets = resolveAssets({ assetsPath: value("assets") ?? null, config, root });
  const rules = cardRules(config);
  return { root, spec, brand, assets, rules, jobs: jobsFor(spec, { only: value("only") ?? null, assets, root, rules, config }) };
}

export async function main(argv) {
  const value = (name) => argValue(argv, name);
  if (!value("spec") || !value("out")) throw new Error("usage: render-cards.mjs --spec <cards.json> --out <dir> [--profile <md>] [--root <dir>] [--assets <brief>]");
  const { root, brand, jobs, rules } = loadInputs(argv);
  const outDir = resolve(root, value("out"));
  const htmlDir = value("html") ? resolve(root, value("html")) : null;
  mkdirSync(outDir, { recursive: true });
  if (htmlDir) mkdirSync(htmlDir, { recursive: true });
  const chromium = await loadChromium();
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM ?? globSync("/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell")[0];
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  const report = [];
  try {
    for (const { card, format } of jobs) {
      const size = FORMATS[format];
      const type = value("type") ?? card.type ?? size.type;
      const path = join(outDir, `${card.id}-${format}.${type === "jpeg" ? "jpg" : "png"}`);
      const html = buildPage(card, format, brand, root, rules);
      if (htmlDir) writeFileSync(join(htmlDir, `${card.id}-${format}.html`), html);
      const page = await browser.newPage({ viewport: { width: size.w, height: size.h }, deviceScaleFactor: 1 });
      await page.route("**/*", (route) => (route.request().url().startsWith("data:") ? route.continue() : route.abort()));
      await page.setContent(html, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      const warnings = await page.evaluate(layoutCheck, { maxEmptyShare: MAX_EMPTY_SHARE, minShotScale: rules.minShotScale });
      if (isProblemCard(card)) warnings.push(...(await page.evaluate(problemCheck, { minArtText: MIN_ART_TEXT })));
      await page.locator(".canvas").screenshot({ path, type, ...(type === "jpeg" ? { quality: Number(value("quality") ?? 92) } : {}) });
      await page.close();
      report.push({ id: card.id, format, path: relative(root, path), width: size.w, height: size.h, ...(card.photo?.asset ? { asset: card.photo.asset } : {}), warnings });
      process.stderr.write(`${warnings.length ? "WARN" : "ok  "} ${card.id}-${format}${warnings.length ? `: ${warnings.join("; ")}` : ""}\n`);
    }
  } finally {
    await browser.close();
  }
  process.stdout.write(`${JSON.stringify({ cards: report }, null, 2)}\n`);
  return report.some((entry) => entry.warnings.length) && !argv.includes("--allow-warnings") ? 1 : 0;
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
