// Colors, text fitting, and the generic pain illustrations shared by the card and video renderers. Pure functions: every
// text and number comes from the spec, and every box returned stays inside the region it was asked for.
import { ILLUSTRATIONS } from "./social-manifest.mjs";

export const TONES = ["problem", "solution"];
/** WCAG AA contrast of normal text; body text and headlines on a tone's background reach the higher one. */
export const MIN_CONTRAST = 4.5;
export const MIN_TEXT_CONTRAST = 7;
/** Highlight of the problem tone when the brand sets no colors.alert. */
export const DEFAULT_ALERT = "#ff8a5c";

export function rgb(hex) {
  const value = String(hex).replace("#", "");
  const full = value.length === 3 ? [...value].map((char) => char + char).join("") : value;
  if (!/^[0-9a-f]{6}$/i.test(full)) throw new Error(`not a #rrggbb color: ${hex}`);
  return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16));
}

export function luminance([r, g, b]) {
  const channel = (value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];
const hex = (color) => `#${color.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
const mix = (from, to, share) => from.map((value, index) => Math.round(value + (to[index] - value) * share));
const byLight = (colors) => [...colors].sort((a, b) => luminance(a) - luminance(b));

/** The color moved toward `end` in small steps until it reaches `min` contrast over every background. */
function readable(color, end, backgrounds, min) {
  for (let step = 0; step <= 50; step += 1) {
    const candidate = mix(color, end, step / 50);
    if (backgrounds.every((background) => contrast(candidate, background) >= min)) return candidate;
  }
  return end;
}

/**
 * The colors and pace of a tone, from the brand colors: "problem" is the brand's darkest color, darker, with a tint of
 * colors.alert; "solution" its lightest. Each text color is moved toward white or black until its contrast is enough.
 */
export function tonePalette(colors, tone) {
  if (!TONES.includes(tone)) throw new Error(`tone must be ${TONES.join(" or ")} (got ${JSON.stringify(tone)})`);
  const [darkest, lightest] = byLight([rgb(colors.ink), rgb(colors.background)]);
  const onPrimary = (background) => (contrast(rgb(colors.on_primary), background) >= MIN_CONTRAST ? rgb(colors.on_primary) : contrast(WHITE, background) > contrast(BLACK, background) ? WHITE : BLACK);
  const night = readable(mix(darkest, BLACK, 0.4), BLACK, [WHITE], 14);
  const surfaceInk = readable(darkest, BLACK, [WHITE], MIN_TEXT_CONTRAST);
  const surface = { surface: "#ffffff", surface_ink: hex(surfaceInk), surface_muted: hex(readable(rgb(colors.muted), BLACK, [WHITE], MIN_CONTRAST)), surface_line: hex(mix(WHITE, surfaceInk, 0.2)) };
  if (tone === "problem") {
    const alert = rgb(colors.alert ?? DEFAULT_ALERT);
    const glow = readable(mix(night, alert, 0.18), night, [WHITE], 11);
    const text = readable(lightest, WHITE, [night, glow], MIN_TEXT_CONTRAST);
    const highlight = readable(alert, WHITE, [night, glow], MIN_CONTRAST);
    return {
      tone, background: hex(night), glow: hex(glow), text: hex(text), muted: hex(readable(mix(night, text, 0.6), WHITE, [night, glow], MIN_CONTRAST)), highlight: hex(highlight),
      button: hex(highlight), on_button: hex(night), header: hex(highlight), on_header: hex(night), caption: hex(night), on_caption: hex(text), caption_line: hex(mix(night, text, 0.3)), ...surface, pace: { step: 3, damping: 14, stiffness: 200 },
    };
  }
  const background = readable(lightest, WHITE, [BLACK], 15);
  const glow = mix(background, WHITE, 0.6);
  const text = readable(darkest, BLACK, [background, glow], MIN_TEXT_CONTRAST);
  const button = rgb(colors.primary);
  return {
    tone, background: hex(background), glow: hex(glow), text: hex(text), muted: hex(readable(rgb(colors.muted), BLACK, [background], MIN_CONTRAST)), highlight: hex(readable(rgb(colors.accent), BLACK, [background], MIN_CONTRAST)),
    button: hex(button), on_button: hex(onPrimary(button)), header: hex(button), on_header: hex(onPrimary(button)), caption: hex(text), on_caption: hex(background), caption_line: hex(text), ...surface, pace: { step: 4, damping: 16, stiffness: 150 },
  };
}

// ---------- text fitting ----------

const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}]/u;

/** Estimated width of a bold line, in em, on the wide side for common sans fonts. */
export function textWidth(text, fontSize = 1) {
  let width = 0;
  for (const char of String(text)) {
    if (WIDE.test(char)) width += 1.1;
    else if (/[MW@%]/.test(char)) width += 0.95;
    else if (/[mw]/.test(char)) width += 0.9;
    else if (/[\p{Lu}&]/u.test(char)) width += 0.73;
    else if (/[ijlI.,:;'|!]/.test(char)) width += 0.33;
    else if (/[\s()[\]\-/frt·]/.test(char)) width += 0.42;
    else width += 0.61;
  }
  return width * fontSize;
}

/** Keeps a compound with a one- or two-letter part ("NFS-e", "e-mail") on one line: a word joiner after its hyphen. */
export const keepCompounds = (text) => String(text).replace(/(?<=\p{L})-(?=\p{L}{1,2}(?!\p{L}))|(?<=(?<!\p{L})\p{L}{1,2})-(?=\p{L})/gu, "-\u2060");

/** Lines of a text at a size, broken at spaces (never at a no-break space); null when a single word is wider than the box. */
export function wrapText(text, fontSize, width) {
  const lines = [];
  for (const word of String(text).trim().split(/[ \t\n]+/)) {
    if (textWidth(word, fontSize) > width) return null;
    const joined = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && textWidth(joined, fontSize) <= width) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  return lines;
}

/** The largest size between max and min at which the text fits the box: {fontSize, lines}, or null. */
export function fitText(text, { width, height = Infinity, max, min, lineHeight = 1.15, maxLines = Infinity }) {
  for (let fontSize = Math.floor(max); fontSize >= Math.ceil(min); fontSize -= 1) {
    const lines = wrapText(text, fontSize, width);
    if (lines && lines.length <= maxLines && lines.length * fontSize * lineHeight <= height) return { fontSize, lines };
  }
  return null;
}

/** "{n}" replaced by the number written the way the language writes it. */
export function formatCount(text, value, lang = "en") {
  return text.replaceAll("{n}", Math.round(value).toLocaleString(lang));
}

// ---------- illustrations ----------

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isText = (value) => typeof value === "string" && Boolean(value.trim());
const KEYS = { repeat: ["title", "fields", "counter"], choices: ["options", "mark"], pile: ["items"], thread: ["messages"], counter: ["from", "to", "text", "unit"] };

function countErrors(where, counter, text) {
  const errors = [];
  const from = counter.from ?? 0;
  if (!Number.isInteger(counter.to) || !Number.isInteger(from) || from < 0 || counter.to <= from) errors.push(`${where}: from and to must be whole numbers, 0 or more, with to above from`);
  if (text !== undefined && (!isText(text) || !text.includes("{n}"))) errors.push(`${where}: text must contain {n}, where the number goes`);
  return errors;
}

function listErrors(where, list, min, max, check, shape) {
  if (!Array.isArray(list) || list.length < min || list.length > max) return [`${where} must list ${min} to ${max} ${shape}`];
  return list.flatMap((entry, index) => (check(entry) ? [] : [`${where}[${index}] must be ${shape.startsWith("{") ? shape : "a non-empty text"}`]));
}

/** Errors of an illustration's shape. Properties outside its type are refused: no image, logo, or screen gets in. */
export function illustrationErrors(where, illustration) {
  if (!isObject(illustration) || !ILLUSTRATIONS.includes(illustration.type)) return [`${where}: illustration.type must be ${ILLUSTRATIONS.join(", ")}`];
  const { type } = illustration;
  const at = `${where}: illustration`;
  const errors = Object.keys(illustration).filter((key) => key !== "type" && !KEYS[type].includes(key)).map((key) => `${at}: unknown property ${key} for ${type} (${KEYS[type].join(", ")}); illustrations are generic shapes with the spec's text, never an image, a logo, or a real screen`);
  if (type === "repeat") {
    if (!isText(illustration.title)) errors.push(`${at}.title is required`);
    errors.push(...listErrors(`${at}.fields`, illustration.fields, 1, 4, (field) => isObject(field) && isText(field.label) && isText(field.value) && Object.keys(field).length === 2, "{label, value}"));
    if (illustration.counter !== undefined) errors.push(...(isObject(illustration.counter) ? countErrors(`${at}.counter`, { from: 1, ...illustration.counter }, illustration.counter.text ?? "") : [`${at}.counter must be {from, to, text}`]));
  }
  if (type === "choices") {
    errors.push(...listErrors(`${at}.options`, illustration.options, 3, 8, isText, "options"));
    if (illustration.mark !== undefined && (!isText(illustration.mark) || [...illustration.mark].length > 2)) errors.push(`${at}.mark must be one or two characters`);
  }
  if (type === "pile") errors.push(...listErrors(`${at}.items`, illustration.items, 2, 5, isText, "titles"));
  if (type === "thread") {
    errors.push(...listErrors(`${at}.messages`, illustration.messages, 2, 5, (message) => isObject(message) && isText(message.text) && (message.from === undefined || isText(message.from)) && [undefined, "left", "right"].includes(message.side) && Object.keys(message).every((key) => ["text", "from", "side"].includes(key)), "{text, from, side}"));
  }
  if (type === "counter") {
    errors.push(...countErrors(at, illustration, illustration.text));
    if (illustration.unit !== undefined && !isText(illustration.unit)) errors.push(`${at}.unit must be a non-empty text`);
  }
  return errors;
}

/** Every text an illustration draws. */
export function illustrationTexts(illustration) {
  if (!isObject(illustration)) return [];
  const { title, fields = [], counter, options = [], mark, items = [], messages = [], text, unit } = illustration;
  return [title, ...fields.flatMap((field) => [field?.label, field?.value]), counter?.text, ...options, mark, ...items, ...messages.flatMap((message) => [message?.from, message?.text]), text, unit].filter(isText);
}

/** Competitors the profile pins (competitor_watch.competitors) that a text names. */
export function namedCompetitors(texts, config) {
  const names = (config?.competitor_watch?.competitors ?? []).map((entry) => (typeof entry === "string" ? entry : entry?.name)).filter(isText);
  const all = ` ${texts.join(" ").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  return names.filter((name) => all.includes(` ${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `));
}

const common = (fits) => (fits.every(Boolean) ? Math.min(...fits.map((fit) => fit.fontSize)) : null);

function repeatLayout({ title, fields, counter }, { width, height, min, lang }) {
  const base = { width: 620, height: 128 + fields.length * 128 };
  const s = Math.min(width / base.width, height / base.height, 1.5);
  const inner = (base.width - 88) * s;
  const line = (text, max, box) => fitText(text, { width: box, max: max * s, min, maxLines: 1 });
  const titleFit = line(title, 44, inner);
  const label = common(fields.map((field) => line(field.label, 34, inner)));
  const value = common(fields.map((field) => line(field.value, 38, inner - 52 * s)));
  const pill = counter ? fitText(formatCount(counter.text, counter.to, lang), { width: width * 0.8, max: 68 * s, min: Math.max(min, 40), maxLines: 1 }) : null;
  if (!titleFit || !label || !value || (counter && !pill)) return null;
  return { scale: s, form: { w: base.width * s, h: base.height * s, pad: 44 * s, top: 36 * s, title: titleFit.fontSize, titleHeight: 70 * s, label, value, row: 128 * s, labelHeight: 42 * s, fieldHeight: 72 * s }, fields, title, ...(counter ? { counter: { from: 1, ...counter, fontSize: pill.fontSize } } : {}) };
}

function choicesLayout({ options, mark = "?" }, { width, height, min }) {
  const cols = options.length > 4 ? 2 : 1;
  const rows = Math.ceil(options.length / cols);
  const gap = 22;
  const w = Math.min(cols === 1 ? 820 : 640, (width - gap * (cols - 1)) / cols);
  const h = Math.min(150, (height - gap * (rows - 1)) / rows);
  const dot = Math.min(64, h * 0.52);
  const sized = (maxLines, smallest) => common(options.map((option) => fitText(option, { width: w - dot - 78, height: h - 16, max: 50, min: smallest, maxLines })));
  const fontSize = sized(1, Math.max(min, 36)) ?? sized(2, min);
  if (!fontSize) return null;
  const left = (width - w * cols - gap * (cols - 1)) / 2;
  const top = (height - h * rows - gap * (rows - 1)) / 2;
  const cards = options.map((option, index) => {
    const alone = cols === 2 && index === options.length - 1 && options.length % 2;
    return { x: alone ? (width - w) / 2 : left + (index % cols) * (w + gap), y: top + Math.floor(index / cols) * (h + gap), w, h, lines: wrapText(option, fontSize, w - dot - 78) };
  });
  return { cards, fontSize, dot, mark };
}

function pileLayout({ items }, { width, height, min }) {
  const header = Math.min(104, height * 0.17);
  const step = header;
  const w = Math.min(680, width * 0.74);
  const h = Math.min(w * 0.86, height - step * (items.length - 1) - 24);
  const fontSize = common(items.map((item) => fitText(item, { width: w - 60, max: header * 0.52, min, maxLines: 1 })));
  if (!fontSize || h < header * 1.6) return null;
  const top = (height - h - step * (items.length - 1)) / 2;
  const angles = [-2.6, 1.8, -1.4, 2.2, -1];
  return { header, fontSize, sheets: items.map((title, index) => ({ title, x: (width - w) / 2 + (index % 2 ? 14 : -14), y: top + index * step, w, h, angle: angles[index] })) };
}

function threadLayout({ messages }, { width, height, min }) {
  const gap = 24;
  const w = Math.min(width * 0.82, 860);
  for (let fontSize = 48; fontSize >= min; fontSize -= 1) {
    const from = Math.max(min, Math.round(fontSize * 0.68));
    const wrapped = messages.map((message) => ({ message, lines: wrapText(message.text, fontSize, w - 72), name: message.from && textWidth(message.from, from) <= w - 40 }));
    if (wrapped.some(({ message, lines, name }) => !lines || (message.from && !name))) continue;
    const heights = wrapped.map(({ message, lines }) => (message.from ? from * 1.4 : 0) + lines.length * fontSize * 1.24 + 44);
    const total = heights.reduce((sum, value) => sum + value, 0) + gap * (messages.length - 1);
    if (total > height) continue;
    let y = (height - total) / 2;
    const bubbles = wrapped.map(({ message, lines }, index) => {
      const nameHeight = message.from ? from * 1.4 : 0;
      const bubbleWidth = Math.min(w, Math.max(...lines.map((line) => textWidth(line, fontSize))) + 72);
      const side = message.side ?? "left";
      const box = { x: side === "left" ? 0 : width - bubbleWidth, y: y + nameHeight, w: bubbleWidth, h: heights[index] - nameHeight, lines, side, from: message.from ?? null, nameY: y };
      y += heights[index] + gap;
      return box;
    });
    return { fontSize, fromSize: from, bubbles };
  }
  return null;
}

function counterLayout({ from = 0, to, text = "{n}", unit }, { width, height, min, lang }) {
  const number = fitText(formatCount(text, to, lang), { width: width * 0.86, height: height * 0.46, max: 340, min: Math.max(min, 90), lineHeight: 1, maxLines: 1 });
  const unitFit = unit ? fitText(unit, { width, height: height * 0.2, max: 60, min, maxLines: 2 }) : null;
  if (!number || (unit && !unitFit)) return null;
  const unitHeight = unitFit ? unitFit.lines.length * unitFit.fontSize * 1.15 : 0;
  const top = number.fontSize * 1.05 + 14 + unitHeight + 34;
  const bars = 12;
  const slot = Math.min(width, 920) / bars;
  const space = height - top;
  return {
    from, to, text, number: { fontSize: number.fontSize, h: number.fontSize * 1.05 },
    unit: unitFit ? { fontSize: unitFit.fontSize, lines: unitFit.lines, y: number.fontSize * 1.05 + 14 } : null,
    bars: Array.from({ length: bars }, (_, index) => {
      const h = space * (0.14 + 0.86 * ((index + 1) / bars) ** 1.7);
      return { x: (width - slot * bars) / 2 + index * slot + slot * 0.14, y: height - h, w: slot * 0.72, h };
    }),
  };
}

const LAYOUTS = { repeat: repeatLayout, choices: choicesLayout, pile: pileLayout, thread: threadLayout, counter: counterLayout };

/**
 * Boxes, line breaks, and font sizes of an illustration inside a region: {type, width, height, ...}, or null when its
 * text cannot fit at `min` pixels or larger.
 */
export function layoutIllustration(illustration, { width, height, min, lang = "en" }) {
  const layout = LAYOUTS[illustration.type](illustration, { width, height, min, lang });
  return layout && { type: illustration.type, width, height, ...layout };
}
