// HTML/CSS card templates. Pure functions: a card spec plus brand values in, one self-contained HTML page out
// (fonts and images inlined as data URLs, so rendering works offline).
import { existsSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { imageSize, profileScreens, screenUseErrors } from "./social-manifest.mjs";
import { isPainScreen, isProblemCard, painScreenCss, problemCss, problemParts, storyCardErrors } from "./story-cards.mjs";
import { contrast, keepCompounds, rgb as parseColor } from "./story-visuals.mjs";

export const FORMATS = {
  "ig-portrait": { w: 1080, h: 1350, safe: [96, 96, 96, 96], type: "jpeg", scale: 1 },
  "ig-square": { w: 1080, h: 1080, safe: [80, 88, 80, 88], type: "jpeg", scale: 0.9 },
  story: { w: 1080, h: 1920, safe: [250, 90, 400, 90], type: "jpeg", scale: 1.1 },
  "fb-portrait": { w: 1080, h: 1350, safe: [96, 96, 96, 96], type: "png", scale: 1 },
  "fb-landscape": { w: 1200, h: 630, safe: [56, 64, 56, 64], type: "png", scale: 0.62, row: true },
  "yt-thumbnail": { w: 1280, h: 720, safe: [56, 64, 56, 64], type: "jpeg", scale: 0.8, row: true },
  "li-landscape": { w: 1200, h: 627, safe: [56, 64, 56, 64], type: "png", scale: 0.62, row: true },
  "li-square": { w: 1200, h: 1200, safe: [88, 96, 88, 96], type: "png", scale: 0.95 },
  "x-landscape": { w: 1600, h: 900, safe: [72, 80, 72, 80], type: "png", scale: 0.8, row: true },
  "threads-portrait": { w: 1080, h: 1350, safe: [96, 96, 96, 96], type: "jpeg", scale: 1 },
};

export const TEMPLATES = ["headline", "statement", "slide", "thumbnail", "problem"];

export const DEFAULT_BRAND = {
  colors: { background: "#f5f7fa", ink: "#14213d", primary: "#2d5bab", on_primary: "#ffffff", accent: "#2a7d45", muted: "#4a5d78" },
  font: { family: "system-ui", files: [] },
  logo: null,
  footer: null,
};

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf" };

/** Below this share of the safe area's height left blank in one stretch, a card reads as composed. */
export const MAX_EMPTY_SHARE = 0.35;
/** A screenshot drawn below this fraction of its source pixels has UI text too small to read on a phone. */
export const MIN_SHOT_SCALE = 0.6;
/** How dark the screenshot gets around a callout, unless the profile sets cards.callout_dim. */
export const CALLOUT_DIM = 0.28;
/** A cropped screenshot may be drawn a little above its source pixels, so a narrow crop still fills the card. */
export const MAX_SHOT_SCALE = 1.3;
/** How a stock photo sits on a card: full-bleed under a brand overlay, or in the image slot instead of a screenshot. */
export const PHOTO_MODES = ["background", "illustration"];
/** WCAG AA contrast for the card text over a background photo, whatever the photo's brightness under the overlay. */
export const MIN_PHOTO_CONTRAST = 4.5;

/** When a card with no screenshot or photo may render: never (default), or only cards marked educational. */
export const TEXT_ONLY_MODES = ["never", "educational"];

export class CardError extends Error {}

/** The profile's card rules: cards.text_only, cards.disclaimer (the line under every card screenshot), cards.min_shot_scale, cards.callout_dim, and the screens allow-list. */
export function cardRules(config) {
  const cards = config?.cards ?? {};
  return { textOnly: cards.text_only ?? "never", disclaimer: typeof cards.disclaimer === "string" && cards.disclaimer.trim() ? cards.disclaimer.trim() : null, screens: profileScreens(config), minShotScale: cards.min_shot_scale ?? MIN_SHOT_SCALE, calloutDim: cards.callout_dim ?? CALLOUT_DIM };
}

/** Errors of the profile's cards.min_shot_scale and cards.callout_dim. */
export function cardRuleErrors({ minShotScale = MIN_SHOT_SCALE, calloutDim = CALLOUT_DIM } = {}) {
  const between = (value, low, high) => typeof value === "number" && value >= low && value <= high;
  return [
    ...(between(minShotScale, 0.1, 1) ? [] : [`cards.min_shot_scale must be a number from 0.1 to 1 (got ${JSON.stringify(minShotScale)})`]),
    ...(between(calloutDim, 0, 0.6) ? [] : [`cards.callout_dim must be a number from 0 to 0.6 (got ${JSON.stringify(calloutDim)})`]),
  ];
}

/** A card whose screenshot is the main image: every card except carousel slides after the first. */
export function isMainCard(card) {
  return (card.template ?? "headline") !== "slide" || !(Number(card.index) > 1);
}

/** Errors of the card's screenshot against the profile's screens list (listed; a hero screen as the main image). */
export function cardScreenErrors(card, rules) {
  return screenUseErrors(card.id, card.image, rules?.screens, { main: isMainCard(card) });
}

/** A card that carries only text: no screenshot and no photo. */
export function isTextOnly(card) {
  return !card.image && !card.photo;
}

/** Errors for a text-only card the profile does not allow, and for an invalid cards.text_only. */
export function textOnlyErrors(card, rules) {
  if (!TEXT_ONLY_MODES.includes(rules.textOnly)) return [`cards.text_only must be ${TEXT_ONLY_MODES.join(" or ")} (got ${JSON.stringify(rules.textOnly)})`];
  if (!isTextOnly(card) || isProblemCard(card)) return [];
  if (rules.textOnly === "educational" && card.educational === true) return [];
  const why = rules.textOnly === "educational" ? 'mark it "educational": true only for an educational topic' : 'the profile allows text-only cards only with cards.text_only "educational" (and "educational": true on the card)';
  return [`${card.id}: text-only card (no screenshot or photo): show the mechanism on a real screenshot with image (and callout), or ${why}`];
}

export function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

export function dataUrl(path, root) {
  const full = resolve(root, path);
  if (!existsSync(full)) throw new CardError(`file not found: ${path}`);
  const mime = MIME[extname(full).toLowerCase()];
  if (!mime) throw new CardError(`unsupported file type: ${path}`);
  return `data:${mime};base64,${readFileSync(full).toString("base64")}`;
}

function rgb(hex) {
  try {
    return parseColor(hex);
  } catch (error) {
    throw new CardError(error.message);
  }
}

export { contrast };

/**
 * Opacity of the brand ink overlay over a background photo: the lowest that keeps on_primary text at
 * MIN_PHOTO_CONTRAST over both a white and a black photo, so any photo stays legible. Throws when no opacity can.
 */
export function photoOverlay(colors) {
  const ink = rgb(colors.ink);
  const text = rgb(colors.on_primary);
  const blend = (base, alpha) => base.map((value, index) => Math.round(ink[index] * alpha + value * (1 - alpha)));
  for (let step = 55; step <= 95; step += 1) {
    const alpha = step / 100;
    if ([[255, 255, 255], [0, 0, 0]].every((base) => contrast(text, blend(base, alpha)) >= MIN_PHOTO_CONTRAST)) return alpha;
  }
  throw new CardError(`brand colors ink ${colors.ink} and on_primary ${colors.on_primary} cannot keep text legible over a photo (contrast below ${MIN_PHOTO_CONTRAST}:1); use mode "illustration" or darker ink`);
}

export function brandFrom(config) {
  const brand = config?.brand ?? {};
  return {
    colors: { ...DEFAULT_BRAND.colors, ...(brand.colors ?? {}) },
    font: { ...DEFAULT_BRAND.font, ...(brand.font ?? {}) },
    logo: brand.logo ?? null,
    footer: brand.footer ?? null,
  };
}

function highlight(text, phrase) {
  const safe = escapeHtml(keepCompounds(text));
  if (!phrase) return safe;
  const target = escapeHtml(keepCompounds(phrase));
  const at = safe.lastIndexOf(target);
  return at < 0 ? safe : `${safe.slice(0, at)}<span class="hl">${target}</span>${safe.slice(at + target.length)}`;
}

function fontFaces(font, root) {
  return (font.files ?? [])
    .map((file) => {
      const entry = typeof file === "string" ? { path: file } : file;
      return `@font-face{font-family:"${escapeHtml(font.family)}";src:url(${dataUrl(entry.path, root)});font-weight:${entry.weight ?? "100 900"};font-style:${entry.style ?? "normal"};font-display:block}`;
    })
    .join("\n");
}

function css(brand, format, root, { problem = false, painScreen = false, calloutDim = CALLOUT_DIM } = {}) {
  const c = brand.colors;
  const s = format.scale;
  const px = (value) => `${Math.round(value * s)}px`;
  return `${fontFaces(brand.font, root)}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:${c.background}}
body{font-family:"${brand.font.family}",system-ui,sans-serif;color:${c.ink};-webkit-font-smoothing:antialiased}
.canvas{position:relative;overflow:hidden;width:${format.w}px;height:${format.h}px;background:${c.background}}
.canvas.on-primary{background:${c.primary};color:${c.on_primary}}
.safe{position:absolute;top:${format.safe[0]}px;right:${format.safe[1]}px;bottom:${format.safe[2]}px;left:${format.safe[3]}px;display:flex;flex-direction:column;gap:${px(32)}}
.row .safe{flex-direction:row;align-items:center;gap:${px(56)}}
.col{display:flex;flex-direction:column;gap:${px(28)};min-width:0;flex:1 1 0}
.logo{height:${px(56)};width:auto;align-self:flex-start}
.kicker{font-size:${px(30)};font-weight:700;color:${c.primary};text-transform:none}
.on-primary .kicker{color:${c.on_primary};opacity:.85}
h1{font-size:${px(78)};line-height:1.06;font-weight:800;letter-spacing:-.02em;text-wrap:balance}
.statement h1{font-size:${px(96)}}
.solo h1{font-size:${px(format.h / format.w > 1.6 ? 108 : 92)};line-height:1.04}
.solo .lead{font-size:${px(format.h / format.w > 1.6 ? 42 : 38)}}
.thumbnail h1{font-size:${px(104)};line-height:1.02}
.hl{color:${c.primary}}
.on-primary .hl{color:${c.accent}}
.lead{font-size:${px(34)};line-height:1.36;color:${c.muted};text-wrap:pretty}
.on-primary .lead{color:${c.on_primary};opacity:.9}
.stage{position:relative;flex:1 1 auto;min-height:0;display:flex;align-items:center;justify-content:center}
.row .stage{flex:1.2 1 0;align-self:stretch}
.shot{max-width:100%;max-height:100%;object-fit:contain;border-radius:${px(18)};box-shadow:0 ${px(18)} ${px(48)} rgba(0,0,0,.16);background:#fff}
.shot-label{position:absolute;bottom:${px(-6)};left:50%;transform:translate(-50%,100%);font-size:${px(20)};color:${c.muted};white-space:nowrap}
.grow{flex:1 1 auto}
.foot{display:flex;justify-content:space-between;align-items:center;gap:${px(24)};font-size:${px(28)};font-weight:700}
.badge{flex:none;white-space:nowrap;background:${c.accent};color:#fff;border-radius:999px;padding:${px(10)} ${px(24)};font-size:${px(24)}}
.foot-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.counter{font-size:${px(26)};font-weight:700;color:${c.muted}}
.on-primary .counter{color:${c.on_primary}}
.photo-bg,.photo-overlay{position:absolute;inset:0;width:100%;height:100%}
.photo-bg{object-fit:cover}
.canvas.on-photo{color:${c.on_primary}}
.on-photo .kicker,.on-photo .lead,.on-photo .counter,.on-photo .shot-label{color:${c.on_primary};opacity:1}
.on-photo .hl{color:${c.on_primary};text-decoration:underline;text-decoration-color:${c.accent};text-decoration-thickness:.08em;text-underline-offset:.12em}
.pic{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:${px(18)};box-shadow:0 ${px(18)} ${px(48)} rgba(0,0,0,.16)}
.pic-credit{position:absolute;right:${px(12)};bottom:${px(12)};background:rgba(0,0,0,.6);color:#fff;border-radius:999px;padding:${px(4)} ${px(14)};font-size:${px(18)};font-weight:600;white-space:nowrap}
.chip{align-self:flex-start;border:${px(3)} solid ${c.primary};color:${c.primary};border-radius:999px;padding:${px(6)} ${px(20)};font-size:${px(24)};font-weight:700;line-height:1.2}
.on-primary .chip,.on-photo .chip{border-color:${c.on_primary};color:${c.on_primary}}
.shot-box{position:relative;overflow:hidden;border-radius:${px(18)};box-shadow:0 ${px(18)} ${px(48)} rgba(0,0,0,.16);background:#fff}
.shot-box .shot{display:block;width:100%;height:100%;max-width:none;max-height:none;border-radius:0;box-shadow:none}
.stage.framed{container-type:size}
.callout{position:absolute;border:${px(5)} solid ${c.accent};border-radius:${px(12)};box-shadow:0 0 0 9999px rgba(0,0,0,${calloutDim})}
.callout-label{position:absolute;left:${px(-5)};background:${c.accent};color:#fff;border-radius:999px;padding:${px(6)} ${px(18)};font-size:${px(24)};font-weight:700;white-space:nowrap}
.callout-label.end{left:auto;right:${px(-5)}}
.callout-label.above{bottom:calc(100% + ${px(10)})}
.callout-label.below{top:calc(100% + ${px(10)})}
.result-badge{position:absolute;top:${px(16)};right:${px(16)};display:flex;align-items:center;gap:${px(10)};background:${c.accent};color:#fff;border-radius:999px;padding:${px(10)} ${px(24)};font-size:${px(28)};font-weight:800;box-shadow:0 ${px(8)} ${px(24)} rgba(0,0,0,.2)}
.result-badge svg,.cta svg{width:1em;height:1em;flex:none}
.cta{flex:none;display:inline-flex;align-items:center;gap:${px(12)};background:${c.primary};color:${c.on_primary};border-radius:999px;padding:${px(14)} ${px(30)};font-size:${px(28)};font-weight:800;white-space:nowrap}
.on-primary .cta{background:${c.on_primary};color:${c.primary}}
.foot-left{display:flex;align-items:center;gap:${px(24)};min-width:0;flex:1 1 auto}
.shot-notes{font-size:${px(20)};font-weight:400;line-height:1.3;color:${c.muted};text-align:center;text-wrap:balance}
.shot-notes b{font-weight:600}
.on-photo .shot-notes{color:${c.on_primary}}
.media{display:flex;flex-direction:column;gap:${px(14)};min-height:0;flex:1 1 auto}
.row .media{flex:1.2 1 0;align-self:stretch}
.media .stage{flex:1 1 auto}
.photo-credit{align-self:flex-end;font-size:${px(18)};font-weight:600;background:rgba(0,0,0,.45);color:#fff;border-radius:999px;padding:${px(4)} ${px(14)};white-space:nowrap}${problem ? problemCss(brand, format, px) : ""}${painScreen ? painScreenCss(brand) : ""}`;
}

export function validateCard(card) {
  const errors = [];
  if (!/^[a-z0-9][a-z0-9-]*$/.test(card.id ?? "")) errors.push(`card id must be kebab-case: ${card.id}`);
  if (!TEMPLATES.includes(card.template ?? "headline")) errors.push(`${card.id}: unknown template ${card.template}`);
  if (!card.headline) errors.push(`${card.id}: headline is required`);
  for (const format of card.formats ?? []) if (!FORMATS[format]) errors.push(`${card.id}: unknown format ${format} (${Object.keys(FORMATS).join(", ")})`);
  if (!(card.formats ?? []).length) errors.push(`${card.id}: formats is required`);
  if (card.image_focus !== undefined) {
    const box = card.image_focus;
    if (!card.image) errors.push(`${card.id}: image_focus needs an image`);
    if (!box || !["x", "y", "w", "h"].every((key) => Number.isFinite(box[key])) || box.x < 0 || box.y < 0 || box.w <= 0 || box.h <= 0) errors.push(`${card.id}: image_focus must be {x, y, w, h} in image pixels`);
  }
  for (const key of ["chip", "result_badge", "cta_button", "disclaimer"]) {
    if (card[key] !== undefined && (typeof card[key] !== "string" || !card[key].trim())) errors.push(`${card.id}: ${key} must be a non-empty string`);
  }
  if (card.result_badge !== undefined && !card.image) errors.push(`${card.id}: result_badge sits over the screenshot and needs an image`);
  if (card.callout !== undefined) {
    const box = card.callout;
    if (!card.image) errors.push(`${card.id}: callout highlights a field of the screenshot and needs an image`);
    if (!box || !["x", "y", "w", "h"].every((key) => Number.isFinite(box[key])) || box.x < 0 || box.y < 0 || box.w <= 0 || box.h <= 0) errors.push(`${card.id}: callout must be {x, y, w, h, label} in image pixels`);
    else if (box.label !== undefined && (typeof box.label !== "string" || !box.label.trim())) errors.push(`${card.id}: callout.label must be a non-empty string`);
    else if (card.image_focus && ["x", "y", "w", "h"].every((key) => Number.isFinite(card.image_focus[key])) && (box.x < card.image_focus.x || box.y < card.image_focus.y || box.x + box.w > card.image_focus.x + card.image_focus.w || box.y + box.h > card.image_focus.y + card.image_focus.h)) errors.push(`${card.id}: callout must lie inside image_focus, or the highlighted field is cut`);
  }
  if (card.educational !== undefined && typeof card.educational !== "boolean") errors.push(`${card.id}: educational must be true or false`);
  if (card.photo !== undefined) {
    const photo = card.photo;
    if (!photo || typeof photo !== "object" || Array.isArray(photo) || typeof photo.file !== "string" || !photo.file) errors.push(`${card.id}: photo must be {file, mode, position, credit}`);
    else {
      if (!PHOTO_MODES.includes(photo.mode)) errors.push(`${card.id}: photo.mode must be ${PHOTO_MODES.join(" or ")}`);
      if (photo.position !== undefined && (typeof photo.position !== "string" || !/^[a-z0-9.%\s-]+$/i.test(photo.position))) errors.push(`${card.id}: photo.position must be a CSS object-position such as "center" or "50% 30%"`);
      if (photo.credit !== undefined && (typeof photo.credit !== "string" || !photo.credit.trim())) errors.push(`${card.id}: photo.credit must be a non-empty string`);
      if (photo.mode === "illustration" && card.image) errors.push(`${card.id}: a photo with mode "illustration" takes the screenshot's place; a card cannot have both photo and image`);
    }
  }
  errors.push(...storyCardErrors(card, FORMATS));
  return errors;
}

/**
 * The screenshot as an image source: the file itself, or with image_focus an SVG that shows only that region (its
 * intrinsic size is the region, so the card scales the region, not the whole screen, and UI text stays legible).
 */
export function shotSource(card, root) {
  const source = dataUrl(card.image, root);
  const box = card.image_focus;
  if (!box) return source;
  const size = imageSize(resolve(root, card.image));
  if (!size?.width || !size?.height) throw new CardError(`${card.id}: cannot read the size of ${card.image}`);
  if (box.x + box.w > size.width || box.y + box.h > size.height) throw new CardError(`${card.id}: image_focus goes past the image (${size.width}x${size.height})`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${box.w}" height="${box.h}" viewBox="${box.x} ${box.y} ${box.w} ${box.h}"><image xlink:href="${source}" href="${source}" x="0" y="0" width="${size.width}" height="${size.height}"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** The region of the screenshot the card shows (image_focus, or the whole image) in image pixels. */
export function shotRegion(card, root) {
  if (card.image_focus) return { ...card.image_focus };
  const size = imageSize(resolve(root, card.image));
  if (!size?.width || !size?.height) throw new CardError(`${card.id}: cannot read the size of ${card.image}`);
  return { x: 0, y: 0, w: size.width, h: size.height };
}

const ICON_CHECK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_ARROW = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 5.5l6.5 6.5-6.5 6.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const pct = (value) => `${Math.round(value * 10000) / 100}%`;

/**
 * The screenshot with what sits over it: a callout box with its label on the highlighted field, and a result badge.
 * Drawn in a box sized like the shown region (never above its pixel size), so the overlays follow the image.
 */
function framedShot(card, root) {
  const region = shotRegion(card, root);
  const box = `width:min(100cqw, calc(100cqh * ${region.w} / ${region.h}), ${Math.round(region.w * MAX_SHOT_SCALE)}px);aspect-ratio:${region.w} / ${region.h}`;
  let callout = "";
  if (card.callout) {
    const c = card.callout;
    const top = (c.y - region.y) / region.h;
    const label = c.label ? `<span class="callout-label ${top > 0.16 ? "above" : "below"}${c.x + c.w / 2 > region.x + region.w / 2 ? " end" : ""}">${escapeHtml(c.label)}</span>` : "";
    callout = `<span class="callout" style="left:${pct((c.x - region.x) / region.w)};top:${pct(top)};width:${pct(c.w / region.w)};height:${pct(c.h / region.h)}">${label}</span>`;
  }
  const badge = card.result_badge ? `<span class="result-badge">${ICON_CHECK}${escapeHtml(card.result_badge)}</span>` : "";
  return `<div class="shot-box" style="${box}"><img class="shot" src="${shotSource(card, root)}" alt="${escapeHtml(card.alt ?? "")}">${callout}${badge}</div>`;
}

export function buildPage(card, formatName, brand, root = process.cwd(), rules = null) {
  const format = FORMATS[formatName];
  if (!format) throw new CardError(`unknown format ${formatName}`);
  const template = card.template ?? "headline";
  const logo = brand.logo && card.logo !== false ? `<img class="logo" src="${dataUrl(brand.logo, root)}" alt="">` : "";
  const chip = card.chip ? `<p class="chip">${escapeHtml(card.chip)}</p>` : "";
  const kicker = card.kicker ? `<p class="kicker">${escapeHtml(card.kicker)}</p>` : "";
  const headline = `<h1>${highlight(card.headline, card.highlight)}</h1>`;
  const lead = card.lead ? `<p class="lead">${escapeHtml(keepCompounds(card.lead))}</p>` : "";
  const photo = card.photo ?? null;
  const position = escapeHtml(photo?.position ?? "center");
  const credit = photo?.credit ? escapeHtml(photo.credit) : "";
  const framed = Boolean(card.image && (card.callout || card.result_badge));
  const notes = card.image && card.disclaimer ? `<p class="shot-notes">${card.image_label ? `<b>${escapeHtml(card.image_label)}</b> · ` : ""}${escapeHtml(card.disclaimer)}</p>` : "";
  const stage = card.image
    ? `<div class="stage${framed ? " framed" : ""}">${framed ? framedShot(card, root) : `<img class="shot" src="${shotSource(card, root)}" alt="${escapeHtml(card.alt ?? "")}">`}${card.image_label && !notes ? `<span class="shot-label">${escapeHtml(card.image_label)}</span>` : ""}</div>`
    : "";
  const problem = isProblemCard(card) ? problemParts(card, format, brand, { copy: `${chip}${kicker}${headline}${lead}` }) : null;
  const image = problem ? problem.image : stage
    ? notes ? `<div class="media">${stage}${notes}</div>` : stage
    : photo?.mode === "illustration"
      ? `<div class="stage"><img class="pic" src="${dataUrl(photo.file, root)}" alt="${escapeHtml(card.alt ?? "")}" style="object-position:${position}">${credit ? `<span class="pic-credit">${credit}</span>` : ""}</div>`
      : "";
  const background = photo?.mode === "background"
    ? `<img class="photo-bg" src="${dataUrl(photo.file, root)}" alt="" style="object-position:${position}"><div class="photo-overlay" style="background:rgba(${rgb(brand.colors.ink).join(",")},${photoOverlay(brand.colors)})"></div>`
    : "";
  const backgroundCredit = background && credit ? `<p class="photo-credit">${credit}</p>` : "";
  const footerText = card.footer ?? brand.footer;
  const counter = template === "slide" && card.index ? `<span class="counter">${escapeHtml(card.index)}${card.total ? `/${escapeHtml(card.total)}` : ""}</span>` : "";
  const cta = card.cta_button ? `<span class="cta">${escapeHtml(card.cta_button)}${ICON_ARROW}</span>` : "";
  const left = cta ? `<span class="foot-left">${cta}<span class="foot-text">${escapeHtml(footerText ?? "")}</span></span>` : `<span class="foot-text">${escapeHtml(footerText ?? "")}</span>`;
  const foot = footerText || card.badge || counter || cta ? `<div class="foot">${left}${card.badge ? `<span class="badge">${escapeHtml(card.badge)}</span>` : counter}</div>` : "";
  const onPrimary = template === "statement" || card.background === "primary";
  const copy = problem ? problem.copy : `${chip}${kicker}${headline}${lead}`;
  const body = format.row
    ? `<div class="safe"><div class="col">${logo}${copy}<div class="grow"></div>${foot}${backgroundCredit}</div>${image}</div>`
    : image
      ? `<div class="safe">${logo}${copy}${image}${foot}${backgroundCredit}</div>`
      : `<div class="safe">${logo}<div class="grow"></div>${copy}<div class="grow"></div>${foot}${backgroundCredit}</div>`;
  const solo = !image && !format.row && template !== "thumbnail";
  return `<!doctype html><html lang="${escapeHtml(card.lang ?? "pt-BR")}"><head><meta charset="utf-8"><title>${escapeHtml(card.alt ?? card.headline)}</title><style>${css(brand, format, root, { problem: template === "problem", painScreen: isPainScreen(card), calloutDim: rules?.calloutDim })}</style></head><body><main class="canvas ${template}${onPrimary ? " on-primary" : ""}${background ? " on-photo" : ""}${isPainScreen(card) ? " pain-screen" : ""}${format.row ? " row" : ""}${solo ? " solo" : ""}">${background}${body}</main></body></html>`;
}

/**
 * Runs inside the page (serialized, so it uses no module scope; the thresholds are its arguments): lists text that
 * overflows its box or leaves the safe area, a large blank stretch of the safe area, and a screenshot drawn too
 * small for its UI text to be read on a phone.
 */
export function layoutCheck({ maxEmptyShare = 0.35, minShotScale = 0.6 } = {}) {
  const warnings = [];
  const safe = document.querySelector(".safe").getBoundingClientRect();
  for (const el of document.querySelectorAll(".safe h1, .safe .lead, .safe .kicker, .safe .chip, .safe .cta, .safe .badge, .safe .foot-text, .safe .foot, .safe .logo, .safe .shot, .safe .shot-notes, .safe .pic, .safe .pic-credit, .safe .photo-credit")) {
    const r = el.getBoundingClientRect();
    if (/\b(?:cta|badge)\b/.test(el.className) && r.height > parseFloat(getComputedStyle(el).fontSize) * 2.6) warnings.push(`${el.className} wraps onto more than one line: shorten its text`);
    if (r.top < safe.top - 1 || r.bottom > safe.bottom + 1 || r.left < safe.left - 1 || r.right > safe.right + 1) warnings.push(`${el.className || el.tagName} leaves the safe area`);
    if (el.scrollWidth > el.clientWidth + 1 && el.tagName !== "IMG") warnings.push(/\bfoot-text\b/.test(el.className) ? "footer text is cut to fit the CTA and badge: shorten the footer or drop the badge" : `${el.className || el.tagName} overflows horizontally`);
  }
  const spans = [...document.querySelectorAll(".safe h1, .safe .lead, .safe .kicker, .safe .chip, .safe .foot, .safe .logo, .safe .shot, .safe .shot-notes, .safe .pic, .safe .pic-credit, .safe .photo-credit, .safe .art, .safe .offer")]
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.height > 0)
    .map((r) => [Math.max(r.top, safe.top), Math.min(r.bottom, safe.bottom)])
    .sort((a, b) => a[0] - b[0]);
  let cursor = safe.top;
  let gap = { size: 0, from: 0, to: 0 };
  for (const [top, bottom] of [...spans, [safe.bottom, safe.bottom]]) {
    if (top - cursor > gap.size) gap = { size: top - cursor, from: cursor, to: top };
    cursor = Math.max(cursor, bottom);
  }
  if (safe.height > 0 && gap.size / safe.height > maxEmptyShare) warnings.push(`${Math.round((gap.size / safe.height) * 100)}% of the safe area is blank (y ${Math.round(gap.from)}-${Math.round(gap.to)}): balance the composition, use larger type, or add a cropped real screenshot`);
  const shot = document.querySelector(".safe .shot");
  if (shot && shot.naturalWidth) {
    const scale = shot.getBoundingClientRect().width / shot.naturalWidth;
    if (scale < minShotScale) warnings.push(`screenshot drawn at ${Math.round(scale * 100)}% of its ${shot.naturalWidth}px width: its UI text is too small to read on a phone; crop it to the relevant region with image_focus (at most about ${Math.round(shot.getBoundingClientRect().width / minShotScale)}px wide)`);
  }
  const frame = document.querySelector(".shot-box")?.getBoundingClientRect();
  const tag = document.querySelector(".callout-label")?.getBoundingClientRect();
  if (frame && tag && (tag.left < frame.left - 1 || tag.right > frame.right + 1 || tag.top < frame.top - 1 || tag.bottom > frame.bottom + 1)) warnings.push("callout label is cut by the edge of the screenshot: shorten it or leave more room around the field in image_focus");
  const stage = document.querySelector(".stage");
  if (stage && stage.clientHeight < 160) warnings.push(`image area too small (${stage.clientHeight}px): shorten the copy`);
  const family = getComputedStyle(document.body).fontFamily.split(",")[0].replace(/"/g, "").trim();
  if (family !== "system-ui" && ![...document.fonts].some((font) => font.family.replace(/"/g, "") === family && font.status === "loaded")) warnings.push(`font ${family} did not load`);
  return warnings;
}
