// Story scenes of a video spec: the kinetic hook, pain, turn, and offer kinds, and the `tone` of any scene. Computes the
// zones, font sizes, and colors Story.tsx draws, so what a render shows is checked before it starts. Pure functions.
import { fitText, illustrationErrors, illustrationTexts, layoutIllustration, namedCompetitors, textWidth, tonePalette, TONES, wrapText } from "./story-visuals.mjs";

export const DEFAULT_COLORS = { background: "#f5f7fa", ink: "#14213d", primary: "#2d5bab", on_primary: "#ffffff", accent: "#2a7d45", muted: "#4a5d78" };
export const STORY_KINDS = ["pain", "turn", "offer"];
/** Smallest text of a story scene, in pixels of the 1080 px short side. */
export const MIN_TEXT = 28;
export const MIN_HEADLINE = 60;
export const MIN_SCREEN_HEADLINE = 48;

/** A text-only hook whose words land one by one: `kinetic`, or a hook with a tone or an illustration. */
export const isKinetic = (scene) => scene.kind === "hook" && !scene.image && !scene.video && (scene.kinetic === true || scene.tone !== undefined || scene.illustration !== undefined);

export const isStoryScene = (scene) => STORY_KINDS.includes(scene.kind) || isKinetic(scene);

/** A scene that uses anything of the story vocabulary: profiles without `story` or `pains` do not get it. */
export const usesStory = (scene) => isStoryScene(scene) || scene.tone !== undefined || scene.magnify !== undefined;

/** The scene's tone: its own, or the default of its kind (null: the scene keeps the brand's plain look). */
export function sceneTone(scene) {
  if (scene.tone !== undefined) return scene.tone;
  if (scene.kind === "pain" || isKinetic(scene)) return "problem";
  return scene.kind === "turn" || scene.kind === "offer" ? "solution" : null;
}

const box = (x, y, w, h, align = "center") => ({ x, y, w, h, align });

/**
 * Where a story scene draws, per format. Zones never overlap: the headline sits above (portrait) or beside (landscape)
 * the stage; the label and the caption have their own bands. Portrait keeps text out of the top 250 px and the bottom
 * 400 px. `stage` is the clipped area an illustration may fill to its edges, `focus` the part no text band covers.
 */
export const ZONES = {
  portrait: {
    illustrated: { headline: box(70, 256, 940, 300), stage: box(0, 576, 1080, 1344), focus: box(80, 604, 920, 626), label: box(80, 1250, 920, 58), caption: box(80, 1330, 920, 190) },
    text: { headline: box(80, 270, 920, 1000), caption: box(80, 1330, 920, 190) },
    screen: box(80, 256, 920, 248),
    headline: { max: 118, textMax: 172, screenMax: 92 },
    captionSize: 50,
  },
  landscape: {
    illustrated: { headline: box(1180, 120, 640, 480, "left"), stage: box(0, 0, 1120, 1080), focus: box(100, 90, 920, 850), label: box(100, 968, 920, 58), caption: box(1180, 640, 640, 330, "left") },
    text: { headline: box(160, 90, 1600, 700), caption: box(160, 840, 1600, 150) },
    screen: box(1180, 170, 640, 440, "left"),
    headline: { max: 96, textMax: 168, screenMax: 76 },
    captionSize: 44,
  },
};

const MAX_CAPTION_WORDS = 7;

/** Same caption chunks as chunkCaption in Short.tsx: a break comes at punctuation that ends a word, never inside "example.com" or "1.850,00". */
export function captionChunks(text) {
  const phrases = String(text).split(/(?<=[,.;:?!])\s+/).map((phrase) => phrase.trim()).filter(Boolean);
  return phrases.flatMap((phrase) => {
    const words = phrase.split(/\s+/);
    const size = Math.ceil(words.length / Math.ceil(words.length / MAX_CAPTION_WORDS));
    return Array.from({ length: Math.ceil(words.length / size) }, (_, index) => words.slice(index * size, (index + 1) * size).join(" "));
  });
}

const isText = (value) => typeof value === "string" && Boolean(value.trim());
export const sceneLines = (scene) => (Array.isArray(scene.lines) ? scene.lines : isText(scene.title) ? [scene.title] : []);
const conditionsOf = (scene) => (Array.isArray(scene.conditions) ? scene.conditions : scene.conditions === undefined ? [] : [scene.conditions]);

/** A title sized for its area. The highlight stays on one line (no-break spaces) when that costs little size. */
function fitTitle(text, highlight, options) {
  const free = fitText(text, options);
  const at = highlight ? text.lastIndexOf(highlight) : -1;
  if (!free || at < 0) return free && { text, fontSize: free.fontSize };
  const joined = `${text.slice(0, at)}${highlight.replace(/\s+/g, "\u00a0")}${text.slice(at + highlight.length)}`;
  const kept = fitText(joined, options);
  return kept && kept.fontSize >= free.fontSize * 0.85 ? { text: joined, fontSize: kept.fontSize } : { text, fontSize: free.fontSize };
}

/** Font sizes of the offer's stacked lines, or null when they do not fit above `MIN_TEXT`. */
function offerLayout(scene, zone, { logo }) {
  const width = zone.w;
  const fit = (text, max, min, maxLines) => fitText(text, { width, max, min, maxLines });
  const wide = width > 1200;
  for (let scale = 1; scale >= 0.6; scale -= 0.05) {
    const price = scene.price ? fit(scene.price, 210 * scale, 84, 1) : null;
    const period = scene.period ? fit(scene.period, (scene.price ? 86 : 150) * scale, 48, 2) : null;
    const conditions = conditionsOf(scene).map((line) => fit(line, 46 * scale, 32, 2));
    const button = fitText(scene.button, { width: Math.min(width, 900) - 210, max: 62 * scale, min: 38, maxLines: 1 });
    const url = fit(scene.url, 48 * scale, 32, 1);
    if ((scene.price && !price) || (scene.period && !period) || conditions.some((line) => !line) || !button || !url) continue;
    const size = Math.min(...conditions.map((line) => line.fontSize));
    const lines = conditionsOf(scene).reduce((sum, line) => sum + wrapText(line, size, width).length, 0);
    const gap = Math.round((wide ? 26 : 44) * scale);
    const layout = { logo: logo ? Math.round((wide ? 72 : 112) * scale) : 0, price: price?.fontSize ?? 0, period: period?.fontSize ?? 0, conditions: size, button: button.fontSize, url: url.fontSize, qr: scene.qr ? Math.round(190 * scale) : 0, gap };
    const blocks = [layout.logo, layout.price * 1.05 + layout.period * 1.15 * (period?.lines.length ?? 0), lines * size * 1.35, layout.button * 1.2 + 64, layout.url * 1.2, layout.qr].filter(Boolean);
    if (blocks.reduce((sum, height) => sum + height, 0) + gap * (blocks.length - 1) <= zone.h) return layout;
  }
  return null;
}

/** The drawing plan of a story scene or a toned scene ({headline, caption, stage, ...}) and what does not fit. */
export function sceneLayout(scene, { format = "portrait", label = null, logo = false, lang = "en" } = {}) {
  const errors = [];
  const zones = ZONES[format] ?? ZONES.portrait;
  if (!isStoryScene(scene)) {
    const text = scene.kind === "hook" ? scene.title : scene.headline;
    if (!sceneTone(scene) || !["hook", "screen", "footage"].includes(scene.kind) || !isText(text)) return { layout: null, errors };
    const fit = fitTitle(text, scene.highlight, { width: zones.screen.w, height: zones.screen.h, max: zones.headline.screenMax, min: MIN_SCREEN_HEADLINE, lineHeight: 1.12 });
    if (!fit) errors.push(`the headline "${text}" does not fit above the screen at ${MIN_SCREEN_HEADLINE} px or larger: shorten it`);
    return { layout: { headline: { ...zones.screen, fontSize: fit?.fontSize ?? MIN_SCREEN_HEADLINE } }, titles: [fit?.text ?? text], errors };
  }
  const illustrated = Boolean(scene.illustration);
  const zone = illustrated ? zones.illustrated : zones.text;
  const layout = { headline: zone.headline, caption: { ...zone.caption, fontSize: zones.captionSize } };
  if (isText(scene.voice)) {
    const room = zone.caption.w - zones.captionSize;
    const tall = captionChunks(scene.voice).find((chunk) => {
      const lines = wrapText(chunk, zones.captionSize, room);
      return !lines || lines.length * zones.captionSize * 1.25 + zones.captionSize * 0.36 > zone.caption.h;
    });
    if (tall) errors.push(`the caption "${tall}" does not fit its band: shorten that part of the voice line or break it with punctuation`);
  }
  if (scene.kind === "offer") {
    if (isText(scene.button) && isText(scene.url) && conditionsOf(scene).every(isText)) {
      layout.offer = offerLayout(scene, zone.headline, { logo });
      if (!layout.offer) errors.push("the offer does not fit its area: shorten the price, period, conditions, or button");
    }
    return { layout, errors };
  }
  const lines = sceneLines(scene).filter(isText);
  const fits = lines.map((line) => fitTitle(line, scene.highlight, { width: zone.headline.w, height: zone.headline.h, max: illustrated ? zones.headline.max : zones.headline.textMax, min: MIN_HEADLINE, lineHeight: 1.12 }));
  const long = lines.filter((_, index) => !fits[index]);
  for (const line of long) errors.push(`the title "${line}" does not fit its area at ${MIN_HEADLINE} px or larger: shorten it`);
  layout.headline = { ...zone.headline, fontSize: Math.min(...fits.filter(Boolean).map((fit) => fit.fontSize)) };
  if (illustrated && !illustrationErrors("", scene.illustration).length) {
    layout.stage = zone.stage;
    layout.focus = zone.focus;
    layout.label = { ...zone.label, fontSize: 30 };
    layout.illustration = layoutIllustration(scene.illustration, { width: zone.focus.w, height: zone.focus.h, min: MIN_TEXT, lang });
    if (!layout.illustration) errors.push(`the ${scene.illustration.type} illustration's text does not fit at ${MIN_TEXT} px or larger: shorten or cut entries`);
    if (label && textWidth(label, 30) > zone.label.w - 60) errors.push(`the label "${label}" does not fit one line: shorten it`);
  }
  return { layout, titles: lines.map((line, index) => fits[index]?.text ?? line), errors };
}

/** The visible label of an illustrated scene: its own, or the profile's story.illustration_label. */
export const illustrationLabel = (scene, story) => (isText(scene.label) ? scene.label.trim() : story?.label ?? null);

/** Errors of the story vocabulary in one scene. pain: the profile's entry for the pain the spec cites, if any. */
export function storySceneErrors(where, scene, { story, config = null, format = "portrait", pain = null, optedIn = true } = {}) {
  if (!usesStory(scene)) {
    const stray = ["lines", "illustration", "kinetic", "price", "period", "conditions"].filter((key) => scene[key] !== undefined);
    return stray.length ? [`${where}: ${stray.join(", ")} ${stray.length > 1 ? "are" : "is"} for story scenes (hook without a screen, ${STORY_KINDS.join(", ")})`] : [];
  }
  if (!optedIn) return [`${where}: story scenes (${STORY_KINDS.join(", ")}, a kinetic hook, tone, magnify) need story or pains in the profile's Parameters`];
  const errors = [];
  if (scene.tone !== undefined && !TONES.includes(scene.tone)) errors.push(`${where}: tone must be ${TONES.join(" or ")} (got ${JSON.stringify(scene.tone)})`);
  if (scene.kinetic !== undefined && typeof scene.kinetic !== "boolean") errors.push(`${where}: kinetic must be true or false`);
  if (scene.kinetic === true && !isKinetic(scene)) errors.push(`${where}: kinetic is for a hook without an image or video`);
  if (scene.illustration !== undefined && scene.kind !== "pain" && !isKinetic(scene)) errors.push(`${where}: illustration is for pain scenes and hooks without a screen; the product itself is shown with real screens`);
  if (scene.lines !== undefined && scene.kind !== "pain") errors.push(`${where}: lines is for pain scenes`);
  const offerKeys = ["price", "period", "conditions"].filter((key) => scene[key] !== undefined);
  if (offerKeys.length && scene.kind !== "offer") errors.push(`${where}: ${offerKeys.join(", ")} ${offerKeys.length > 1 ? "are" : "is"} for offer scenes`);
  if (scene.kind === "offer") {
    for (const key of ["price", "period"]) if (scene[key] !== undefined && !isText(scene[key])) errors.push(`${where}: ${key} must be a non-empty string`);
    if (!isText(scene.price) && !isText(scene.period)) errors.push(`${where}: offer needs a price or a period (what it costs, or until when it is free)`);
    const conditions = conditionsOf(scene);
    if (!conditions.length || conditions.length > 3 || !conditions.every(isText)) errors.push(`${where}: offer needs conditions (one to three short lines: what applies, what comes after)`);
  } else if (scene.kind === "pain" && scene.lines !== undefined) {
    if (scene.title !== undefined) errors.push(`${where}: use title or lines, not both`);
    if (!Array.isArray(scene.lines) || scene.lines.length < 2 || scene.lines.length > 4 || !scene.lines.every(isText)) errors.push(`${where}: lines must list 2 to 4 short texts shown one after the other`);
  } else if (isStoryScene(scene) && !isText(scene.title)) errors.push(`${where}: ${scene.kind} needs a title`);
  if (scene.kind === "pain" && scene.illustration === undefined) errors.push(`${where}: pain scenes need an illustration (use a statement for a pain told only in words)`);
  if (scene.illustration !== undefined) {
    errors.push(...illustrationErrors(where, scene.illustration));
    if (!illustrationLabel(scene, story)) errors.push(`${where}: an illustration needs a visible label that says so (label in the scene, or story.illustration_label in the profile)`);
    if (pain?.illustrations && scene.illustration?.type && !pain.illustrations.includes(scene.illustration.type)) errors.push(`${where}: pain ${pain.id} is illustrated with ${pain.illustrations.join(", ")} in the profile, not ${scene.illustration.type}`);
  }
  const texts = [scene.title, scene.voice, ...(Array.isArray(scene.lines) ? scene.lines : []), ...illustrationTexts(scene.illustration)].filter(isText);
  for (const name of namedCompetitors(texts, config)) errors.push(`${where}: names the competitor ${name}; a pain is told without naming anyone`);
  if (!errors.length) errors.push(...sceneLayout(scene, { format, label: scene.illustration ? illustrationLabel(scene, story) : null, logo: Boolean(config?.brand?.logo), lang: config?.language }).errors.map((error) => `${where}: ${error}`));
  if (sceneTone(scene) && !errors.length) {
    try {
      tonePalette({ ...DEFAULT_COLORS, ...(config?.brand?.colors ?? {}) }, sceneTone(scene));
    } catch (error) {
      errors.push(`${where}: brand.colors: ${error.message}`);
    }
  }
  return errors;
}

/** What the studio needs to draw a scene of the story vocabulary: its palette, zones, sizes, and resolved label. */
export function storyProps(scene, { story, config = null, colors, format = "portrait" }) {
  const tone = sceneTone(scene);
  if (!tone) return {};
  const label = scene.illustration ? illustrationLabel(scene, story) : undefined;
  const { layout, titles } = sceneLayout(scene, { format, label, logo: Boolean(config?.brand?.logo), lang: config?.language });
  return {
    tone,
    palette: tonePalette(colors, tone),
    ...(scene.kind === "turn" ? { fromPalette: tonePalette(colors, tone === "solution" ? "problem" : "solution") } : {}),
    ...(layout ? { layout, lang: config?.language ?? "en" } : {}),
    ...(!isStoryScene(scene) && titles ? { [scene.kind === "hook" ? "title" : "headline"]: titles[0] } : {}),
    ...(isKinetic(scene) ? { kinetic: true } : {}),
    ...(scene.illustration ? { illustration: scene.illustration, label } : {}),
    ...(isStoryScene(scene) && scene.kind !== "offer" ? { lines: titles } : {}),
    ...(scene.kind === "offer" ? { price: scene.price, period: scene.period, conditions: conditionsOf(scene) } : {}),
  };
}

/**
 * Fields of the screenshot drawn larger in place, one after the other: each box (image pixels) with the box it grows to
 * inside the 1000x720 window. view: the image rectangle the still camera shows. Null when they cannot grow without
 * covering each other.
 */
export function magnifiedBoxes(boxes, view, frame) {
  const scale = frame.width / view.w;
  for (let grow = 1.9; grow >= 1.15; grow -= 0.05) {
    const placed = boxes.map((field) => {
      const w = Math.min(field.w * scale * grow, frame.width - 32);
      const k = w / (field.w * scale);
      const h = field.h * scale * k;
      const centerX = (field.x + field.w / 2 - view.x) * scale;
      const centerY = (field.y + field.h / 2 - view.y) * scale;
      const clampTo = (value, size, limit) => Math.min(Math.max(value - size / 2, 16), limit - 16 - size);
      return { k, x: clampTo(centerX, w, frame.width), y: clampTo(centerY, h, frame.height), w, h };
    });
    const apart = placed.every((a, index) => a.k >= 1.15 && a.h <= frame.height - 32 && placed.slice(index + 1).every((b) => a.x + a.w + 6 <= b.x || b.x + b.w + 6 <= a.x || a.y + a.h + 6 <= b.y || b.y + b.h + 6 <= a.y));
    if (apart) return placed.map(({ x, y, w, h }, index) => ({ ...boxes[index], to: { x, y, w, h } }));
  }
  return null;
}
