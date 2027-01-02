// The `problem` card template: a question or pain as the headline, one generic illustration of it, an offer chip, and a
// button. Opt-in with cards.problem in the profile. Pure functions, like cards.mjs.
import { citationErrors, specStructureErrors, storyProfile } from "./social-manifest.mjs";
import { formatCount, illustrationErrors, illustrationTexts, layoutIllustration, namedCompetitors, textWidth, tonePalette } from "./story-visuals.mjs";

/** Smallest text of an illustration, in pixels of the finished card. */
export const MIN_ART_TEXT = 22;

const isText = (value) => typeof value === "string" && Boolean(value.trim());
const escapeXml = (text) => String(text ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const n = (value) => Math.round(value * 100) / 100;

export const isProblemCard = (card) => card.template === "problem";

/** A screenshot card on the dark problem tone: the pain as the headline, the real screen that answers it under it. */
export const isPainScreen = (card) => card.tone === "problem" && !isProblemCard(card);

/** Area the illustration is laid out for: about what the headline, label, and footer leave of the format. */
export function artRegion(format) {
  const [top, right, bottom, left] = format.safe;
  const width = format.w - left - right;
  const height = format.h - top - bottom;
  return format.row ? { width: Math.round(width * 0.5), height: Math.round(height * 0.86) } : { width, height: Math.round(height * 0.46) };
}

/** Errors of the story parts of a card, whatever its template. */
export function storyCardErrors(card, formats) {
  const errors = [];
  if (card.tone !== undefined && card.tone !== "problem") errors.push(`${card.id}: tone must be "problem" (got ${JSON.stringify(card.tone)})`);
  if (!isProblemCard(card)) {
    if (isPainScreen(card) && (!card.image || card.photo || card.background || !["headline", "slide", "thumbnail"].includes(card.template ?? "headline"))) errors.push(`${card.id}: tone "problem" is for a headline, slide, or thumbnail card with a real screenshot (image), without photo or background`);
    const stray = ["illustration", "label", "offer"].filter((key) => card[key] !== undefined);
    return [...errors, ...(stray.length ? [`${card.id}: ${stray.join(", ")} ${stray.length > 1 ? "are" : "is"} for the problem template`] : [])];
  }
  const refused = ["image", "photo", "callout", "result_badge", "background", "educational"].filter((key) => card[key] !== undefined);
  if (refused.length) errors.push(`${card.id}: the problem template takes no ${refused.join(", ")}: it illustrates the pain; show the product with a real screenshot in another template`);
  for (const key of ["label", "offer"]) if (card[key] !== undefined && !isText(card[key])) errors.push(`${card.id}: ${key} must be a non-empty string`);
  const shape = illustrationErrors(card.id, card.illustration);
  errors.push(...shape);
  if (!shape.length) for (const name of (card.formats ?? []).filter((format) => formats[format])) {
    if (!layoutIllustration(card.illustration, { ...artRegion(formats[name]), min: MIN_ART_TEXT, lang: card.lang })) errors.push(`${card.id}: the ${card.illustration.type} illustration's text does not fit ${name} at ${MIN_ART_TEXT} px or larger: shorten or cut entries`);
  }
  return errors;
}

/** Errors of a cards spec against the profile: opt-in, label, competitors, and the pain and structure it cites. */
export function storySpecErrors(spec, config) {
  const problems = spec.cards.filter(isProblemCard);
  const screens = spec.cards.filter(isPainScreen);
  if (!problems.length && !screens.length && !spec.structure && !spec.pain) return [];
  const story = storyProfile(config);
  if (story.errors.length) return story.errors.map((error) => `profile ${error}`);
  const errors = citationErrors(spec, story);
  if (!errors.length) errors.push(...specStructureErrors(spec, story));
  const pain = story.pains.find((entry) => entry.id === spec.pain);
  for (const card of screens) {
    if (config?.cards?.problem !== true) errors.push(`${card.id}: tone "problem" needs cards.problem true in the profile's Parameters`);
    for (const name of namedCompetitors([card.headline, card.kicker, card.lead].filter(isText), config)) errors.push(`${card.id}: names the competitor ${name}; a pain is told without naming anyone`);
  }
  for (const card of problems) {
    if (config?.cards?.problem !== true) errors.push(`${card.id}: the problem template needs cards.problem true in the profile's Parameters`);
    if (!isText(card.label) && !story.label) errors.push(`${card.id}: an illustration needs a visible label that says so (label on the card, or story.illustration_label in the profile)`);
    if (pain?.illustrations && card.illustration?.type && !pain.illustrations.includes(card.illustration.type)) errors.push(`${card.id}: pain ${pain.id} is illustrated with ${pain.illustrations.join(", ")} in the profile, not ${card.illustration.type}`);
    const texts = [card.headline, card.kicker, card.lead, ...illustrationTexts(card.illustration)].filter(isText);
    for (const name of namedCompetitors(texts, config)) errors.push(`${card.id}: names the competitor ${name}; a pain is told without naming anyone`);
  }
  return errors;
}

/** Checked and colored text of an SVG: data-w is the width its box leaves for it. */
const label = (text, x, y, size, color, width, { weight = 700, anchor = "start" } = {}) => `<text x="${n(x)}" y="${n(y + size * 0.36)}" font-size="${n(size)}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}" data-w="${n(width)}">${escapeXml(text)}</text>`;
const rect = (x, y, w, h, r, fill, extra = "") => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(r)}" fill="${fill}"${extra}/>`;

function repeatArt(art, c, lang) {
  const { form, fields, title, counter, scale, width, height } = art;
  const back = 3;
  const room = Math.min(56 * scale, (width - form.w) / (back * 2 + 1));
  const size = counter ? Math.min(counter.fontSize, Math.max(40, 50 * scale)) : 0;
  const lift = counter ? Math.max(0, size * 1.45 - 20 * scale) : 0;
  const k = Math.min(1, (height - lift) / (form.h + back * 8));
  const left = (width - form.w * k) / 2;
  const top = height - lift - form.h * k;
  const sheet = (depth, side) => rect(left + side * depth * room, top - depth * 8, form.w * k, form.h * k, 32 * scale * k, c.surface, ` stroke="${c.surface_line}" stroke-width="3" opacity="${n(1 - depth * 0.22)}"`);
  const behind = [3, 2, 1].flatMap((depth) => [sheet(depth, -1), sheet(depth, 1)]).join("");
  const rows = fields.map((field, index) => {
    const y = form.top + form.titleHeight + index * form.row;
    const w = form.w - form.pad * 2;
    return `${label(field.label, form.pad, y + form.labelHeight * 0.4, form.label, c.surface_muted, w, { weight: 600 })}${rect(form.pad, y + form.labelHeight, w, form.fieldHeight, 14, c.surface, ` stroke="${index === fields.length - 1 ? c.highlight : c.surface_line}" stroke-width="4"`)}${label(field.value, form.pad + 22 * scale, y + form.labelHeight + form.fieldHeight / 2, form.value, c.surface_ink, w - 40 * scale)}`;
  }).join("");
  const front = `<g transform="translate(${n(left)} ${n(top)}) scale(${n(k)})">${rect(0, 0, form.w, form.h, 32 * scale, c.surface)}${label(title, form.pad, form.top + form.titleHeight * 0.35, form.title, c.surface_ink, form.w - form.pad * 2, { weight: 800 })}${rows}</g>`;
  if (!counter) return behind + front;
  const text = formatCount(counter.text, counter.to, lang);
  const h = size * 1.45;
  const w = Math.min(width, textWidth(text, size) + size * 1.6);
  return `${behind}${front}<g data-pill="">${rect((width - w) / 2, height - h, w, h, h / 2, c.highlight)}${label(text, width / 2, height - h / 2, size, c.on_button, w - size, { weight: 850, anchor: "middle" })}</g>`;
}

const lines = (list, x, middle, size, color, width, options) => list.map((line, index) => label(line, x, middle + (index - (list.length - 1) / 2) * size * 1.16, size, color, width, options)).join("");

const DRAW = {
  repeat: repeatArt,
  choices: ({ cards, fontSize, dot, mark }, c) => cards.map((card) => `${rect(card.x, card.y, card.w, card.h, 26, c.surface)}<circle cx="${n(card.x + 26 + dot / 2)}" cy="${n(card.y + card.h / 2)}" r="${n(dot / 2)}" fill="${c.highlight}"/>${label(mark, card.x + 26 + dot / 2, card.y + card.h / 2, dot * 0.62, c.on_button, dot, { weight: 900, anchor: "middle" })}${lines(card.lines, card.x + 48 + dot, card.y + card.h / 2, fontSize, c.surface_ink, card.w - dot - 60)}`).join(""),
  pile: ({ sheets, header, fontSize }, c) => sheets.map((sheet, index) => {
    const rows = index === sheets.length - 1 ? [0.72, 0.56, 0.8, 0.48].map((share, row) => ({ share, y: header + 34 + row * 62 })).filter(({ y }) => y + 38 <= sheet.h - 16).map(({ share, y }) => `${rect(44, y, 34, 34, 9, "none", ` stroke="${c.highlight}" stroke-width="5"`)}${rect(104, y + 8, (sheet.w - 150) * share, 18, 9, c.surface_line)}`).join("") : "";
    return `<g transform="translate(${n(sheet.x)} ${n(sheet.y)}) rotate(${sheet.angle} ${n(sheet.w / 2)} ${n(sheet.h / 2)})">${rect(0, 0, sheet.w, sheet.h, 30, c.surface, ` stroke="${c.background}" stroke-width="5"`)}<path d="M0 ${n(header)}V30a30 30 0 0 1 30-30H${n(sheet.w - 30)}a30 30 0 0 1 30 30V${n(header)}z" fill="${c.header}"/>${label(sheet.title, sheet.w / 2, header / 2, fontSize, c.on_header, sheet.w - 40, { weight: 800, anchor: "middle" })}${rows}</g>`;
  }).join(""),
  thread: ({ bubbles, fontSize, fromSize, width }, c) => bubbles.map((bubble) => {
    const right = bubble.side === "right";
    const name = bubble.from ? label(bubble.from, right ? width - 12 : 12, bubble.nameY + fromSize * 0.65, fromSize, c.muted, width, { weight: 650, anchor: right ? "end" : "start" }) : "";
    return `${name}${rect(bubble.x, bubble.y, bubble.w, bubble.h, 38, right ? c.highlight : c.surface)}${lines(bubble.lines, bubble.x + 36, bubble.y + bubble.h / 2, fontSize, right ? c.on_button : c.surface_ink, bubble.w - 40, { weight: 650 })}`;
  }).join(""),
  counter: ({ number, unit, bars, text, to, width }, c, lang) => `${label(formatCount(text, to, lang), width / 2, number.h / 2, number.fontSize, c.highlight, width, { weight: 900, anchor: "middle" })}${unit ? unit.lines.map((line, index) => label(line, width / 2, unit.y + (index + 0.5) * unit.fontSize * 1.15, unit.fontSize, c.text, width, { weight: 750, anchor: "middle" })).join("") : ""}${bars.map((bar, index) => rect(bar.x, bar.y, bar.w, bar.h, 12, c.highlight, ` opacity="${n(0.35 + (0.65 * (index + 1)) / bars.length)}"`)).join("")}`,
};

/** The illustration as an inline SVG, laid out for the format. */
export function illustrationSvg(card, format, palette) {
  const lang = card.lang ?? "pt-BR";
  const art = layoutIllustration(card.illustration, { ...artRegion(format), min: MIN_ART_TEXT, lang });
  return `<svg class="art" viewBox="0 0 ${art.width} ${art.height}" role="img" aria-label="${escapeXml(card.alt ?? card.label ?? "")}">${DRAW[art.type](art, palette, lang)}</svg>`;
}

/** Stylesheet of the template, over the shared one. Colors come from the problem tone of the brand. */
export function problemCss(brand, format, px) {
  const c = tonePalette(brand.colors, "problem");
  const light = tonePalette(brand.colors, "solution");
  return `
html,body,.canvas.problem{background:${c.background}}
.canvas.problem{background:radial-gradient(120% 75% at 50% 80%,${c.glow} 0%,${c.background} 70%);color:${c.text}}
.problem .hl,.problem .kicker{color:${c.highlight}}
.problem .chip{border-color:${c.highlight};color:${c.highlight}}
.problem .lead,.problem .counter{color:${c.text}}
.problem h1{font-size:${px(format.row ? 92 : 84)}}
.problem .logo{box-sizing:content-box;background:${light.background};border-radius:${px(16)};padding:${px(10)} ${px(20)}}
.problem .art-box{display:flex;flex-direction:column;align-items:center;gap:${px(18)};flex:1 1 0;min-height:0;min-width:0}
.problem.row .art-box{flex:1.1 1 0;align-self:stretch}
.problem .art{flex:1 1 0;min-height:0;width:100%;overflow:visible}
.problem .art-label{flex:none;font-size:${Math.max(20, Math.round(26 * format.scale))}px;font-weight:600;color:${c.on_caption};background:${c.caption};border:2px solid ${c.caption_line};border-radius:999px;padding:${px(8)} ${px(24)};white-space:nowrap}
.problem .offer{align-self:flex-start;background:${c.surface};color:${c.surface_ink};border-radius:${px(20)};padding:${px(14)} ${px(28)};font-size:${px(38)};font-weight:800;line-height:1.2}
.problem .cta{background:${c.button};color:${c.on_button};font-size:${px(format.row ? 28 : 34)};padding:${px(18)} ${px(36)}}`;
}

/** The problem tone over the shared stylesheet, for a card that keeps its screenshot. */
export function painScreenCss(brand) {
  const c = tonePalette(brand.colors, "problem");
  const light = tonePalette(brand.colors, "solution");
  return `
html,body,.canvas.pain-screen{background:${c.background}}
.canvas.pain-screen{background:radial-gradient(120% 75% at 50% 80%,${c.glow} 0%,${c.background} 70%);color:${c.text}}
.pain-screen .hl,.pain-screen .kicker{color:${c.highlight}}
.pain-screen .chip{border-color:${c.highlight};color:${c.highlight}}
.pain-screen .lead,.pain-screen .counter,.pain-screen .shot-notes,.pain-screen .shot-label{color:${c.text}}
.pain-screen .logo{box-sizing:content-box;background:${light.background};border-radius:16px;padding:10px 20px}
.pain-screen .cta{background:${c.button};color:${c.on_button}}`;
}

/** Copy, illustration, and offer chip of the template: {copy, image}. */
export function problemParts(card, format, brand, { copy }) {
  const offer = card.offer ? `<p class="offer">${escapeXml(card.offer)}</p>` : "";
  const image = `<div class="art-box">${illustrationSvg(card, format, tonePalette(brand.colors, "problem"))}<p class="art-label">${escapeXml(card.label)}</p></div>`;
  return format.row ? { copy: `${copy}${offer}`, image } : { copy, image: `${image}${offer}` };
}

/**
 * Runs inside the page (serialized): what a problem card needs beyond layoutCheck. Illustration text large enough and
 * inside its box, the label and offer inside the safe area, and no part of the card over another.
 */
export function problemCheck({ minArtText = 22 } = {}) {
  const art = document.querySelector(".problem .art");
  if (!art) return [];
  const warnings = [];
  const safe = document.querySelector(".safe").getBoundingClientRect();
  const blocks = [...document.querySelectorAll(".problem .logo, .problem .chip, .problem .kicker, .problem h1, .problem .lead, .problem .art, .problem .art-label, .problem .offer, .problem .foot")].map((el) => ({ name: el.getAttribute("class") ?? el.tagName.toLowerCase(), box: el.getBoundingClientRect(), el }));
  for (const { name, box, el } of blocks) {
    if (/^(?:art|art-label|offer)$/.test(name) && (box.top < safe.top - 1 || box.bottom > safe.bottom + 1 || box.left < safe.left - 1 || box.right > safe.right + 1)) warnings.push(`${name} leaves the safe area`);
    if (name === "art-label" && el.scrollWidth > el.clientWidth + 1) warnings.push("art-label overflows horizontally");
  }
  blocks.forEach((a, index) => blocks.slice(index + 1).forEach((b) => {
    if (a.box.left < b.box.right - 2 && b.box.left < a.box.right - 2 && a.box.top < b.box.bottom - 2 && b.box.top < a.box.bottom - 2) warnings.push(`${a.name} overlaps ${b.name}: shorten the copy`);
  }));
  const texts = [...art.querySelectorAll("text")];
  const small = Math.min(...texts.map((el) => Number(el.getAttribute("font-size")) * el.getScreenCTM().a));
  if (small < minArtText - 0.5) warnings.push(`illustration text drawn at ${Math.round(small)}px: too small to read on a phone; shorten the headline or cut entries`);
  for (const el of texts) if (el.getComputedTextLength() > Number(el.dataset.w) + 1) warnings.push(`illustration text "${el.textContent}" is wider than its box: shorten it`);
  return warnings;
}
