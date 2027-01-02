import assert from "node:assert/strict";
import { test } from "node:test";
import { brandFrom, buildPage, cardRules, contrast, escapeHtml, FORMATS, layoutCheck, MIN_PHOTO_CONTRAST, photoOverlay, validateCard } from "../../.rulesync/skills/image-cards/scripts/cards.mjs";
import { jobsFor, loadInputs } from "../../.rulesync/skills/image-cards/scripts/render-cards.mjs";
import { asset, brief, png, sha, tempDir } from "./helpers.mjs";

test("formats cover every platform size", () => {
  const sizes = Object.fromEntries(Object.entries(FORMATS).map(([name, f]) => [name, `${f.w}x${f.h}:${f.type}`]));
  assert.deepEqual(sizes, { "ig-portrait": "1080x1350:jpeg", "ig-square": "1080x1080:jpeg", story: "1080x1920:jpeg", "fb-portrait": "1080x1350:png", "fb-landscape": "1200x630:png", "yt-thumbnail": "1280x720:jpeg", "li-landscape": "1200x627:png", "li-square": "1200x1200:png", "x-landscape": "1600x900:png", "threads-portrait": "1080x1350:jpeg" });
});

test("pages escape text, inline images and fonts, and use brand colors", () => {
  const root = tempDir({ "shot.png": png(4, 4), "font.woff2": "font" });
  const brand = brandFrom({ brand: { colors: { primary: "#ff0000" }, font: { family: "Brand", files: ["font.woff2"] } } });
  const html = buildPage({ id: "a", headline: "Lote <script>x</script> só", highlight: "só", image: "shot.png", formats: ["story"] }, "story", brand, root);
  assert.ok(!html.includes("<script>x"));
  assert.match(html, /Lote &lt;script&gt;x&lt;\/script&gt; <span class="hl">só<\/span>/);
  assert.match(html, /src="data:image\/png;base64,/);
  assert.match(html, /@font-face\{font-family:"Brand";src:url\(data:font\/woff2;base64,/);
  assert.match(html, /\.hl\{color:#ff0000\}/);
  assert.match(html, /width:1080px;height:1920px/);
  assert.equal(escapeHtml(`"'&`), "&quot;&#39;&amp;");
});

test("spec validation lists every problem; jobs expand card x format", () => {
  assert.deepEqual(validateCard({ id: "Bad Id", template: "x", formats: ["nope"] }), ["card id must be kebab-case: Bad Id", "Bad Id: unknown template x", "Bad Id: headline is required", "Bad Id: unknown format nope (ig-portrait, ig-square, story, fb-portrait, fb-landscape, yt-thumbnail, li-landscape, li-square, x-landscape, threads-portrait)"]);
  const jobs = jobsFor({ cards: [{ id: "a", headline: "h", formats: ["ig-portrait", "story"] }, { id: "b", headline: "h", formats: ["yt-thumbnail"] }] }, { only: "a" });
  assert.deepEqual(jobs.map((job) => job.format), ["ig-portrait", "story"]);
});

test("cards without an image center a larger composition instead of leaving the bottom blank", () => {
  const brand = brandFrom({});
  const story = buildPage({ id: "s", template: "statement", headline: "Em 07/12/2026, o layout nacional muda", lead: "Link na bio.", formats: ["story"] }, "story", brand);
  assert.match(story, /class="canvas statement on-primary solo"/);
  assert.match(story, /<div class="safe"><div class="grow"><\/div><h1>.*<\/h1><p class="lead">Link na bio\.<\/p><div class="grow"><\/div><\/div>/);
  assert.match(story, /\.solo h1\{font-size:119px;line-height:1\.04\}/);
  const shot = buildPage({ id: "s", headline: "h", image: "shot.png", formats: ["story"] }, "story", brand, tempDir({ "shot.png": png(4, 4) }));
  assert.doesNotMatch(shot, /class="canvas[^"]*solo/);
  assert.doesNotMatch(buildPage({ id: "t", template: "thumbnail", headline: "h", formats: ["yt-thumbnail"] }, "yt-thumbnail", brand), /class="canvas[^"]*solo/);
});

test("image_focus crops the screenshot to a region drawn at its own size", () => {
  const root = tempDir({ "shot.png": png(2880, 1800) });
  const brand = brandFrom({});
  const html = buildPage({ id: "c", headline: "h", image: "shot.png", image_focus: { x: 400, y: 300, w: 1200, h: 900 }, formats: ["ig-portrait"] }, "ig-portrait", brand, root);
  const svg = Buffer.from(/class="shot" src="data:image\/svg\+xml;base64,([^"]+)"/.exec(html)[1], "base64").toString();
  assert.match(svg, /^<svg [^>]*width="1200" height="900" viewBox="400 300 1200 900"><image [^>]*href="data:image\/png;base64,[^"]+" x="0" y="0" width="2880" height="1800"\/><\/svg>$/);
  assert.throws(() => buildPage({ id: "c", headline: "h", image: "shot.png", image_focus: { x: 2000, y: 0, w: 1200, h: 900 }, formats: ["ig-portrait"] }, "ig-portrait", brand, root), /image_focus goes past the image \(2880x1800\)/);
  assert.deepEqual(validateCard({ id: "c", headline: "h", formats: ["story"], image_focus: { x: 0, y: 0, w: 0 } }), ["c: image_focus needs an image", "c: image_focus must be {x, y, w, h} in image pixels"]);
});

/** Minimal DOM for layoutCheck: rects by selector, an optional screenshot with its natural width. */
function fakeDom({ safe, elements, shot = null }) {
  const rect = (top, bottom, left = 96, right = 984) => ({ top, bottom, left, right, height: bottom - top, width: right - left });
  const els = elements.map(([className, top, bottom]) => ({ className, tagName: "P", scrollWidth: 0, clientWidth: 0, getBoundingClientRect: () => rect(top, bottom) }));
  const shotEl = shot ? { className: "shot", tagName: "IMG", naturalWidth: shot.natural, scrollWidth: 0, clientWidth: 0, getBoundingClientRect: () => rect(shot.top, shot.bottom, 96, 96 + shot.width) } : null;
  globalThis.document = {
    querySelector: (selector) => (selector === ".safe" ? { getBoundingClientRect: () => rect(safe[0], safe[1]) } : selector === ".safe .shot" ? shotEl : null),
    querySelectorAll: () => [...els, ...(shotEl ? [shotEl] : [])],
    body: {},
    fonts: [],
  };
  globalThis.getComputedStyle = () => ({ fontFamily: "system-ui" });
}

test("layout check warns on a mostly blank safe area and on screenshots too small to read", () => {
  try {
    fakeDom({ safe: [250, 1520], elements: [["kicker", 250, 290], ["h1", 310, 640], ["lead", 660, 760], ["foot", 1480, 1520]] });
    assert.deepEqual(layoutCheck(), ["57% of the safe area is blank (y 760-1480): balance the composition, use larger type, or add a cropped real screenshot"]);
    fakeDom({ safe: [250, 1520], elements: [["kicker", 610, 650], ["h1", 670, 1000], ["lead", 1020, 1120], ["foot", 1480, 1520]] });
    assert.deepEqual(layoutCheck(), []);
    fakeDom({ safe: [96, 1254], elements: [["h1", 96, 300], ["foot", 1214, 1254]], shot: { top: 320, bottom: 1190, width: 888, natural: 2880 } });
    assert.deepEqual(layoutCheck(), ["screenshot drawn at 31% of its 2880px width: its UI text is too small to read on a phone; crop it to the relevant region with image_focus (at most about 1480px wide)"]);
    fakeDom({ safe: [96, 1254], elements: [["h1", 96, 300], ["foot", 1214, 1254]], shot: { top: 320, bottom: 1190, width: 888, natural: 1200 } });
    assert.deepEqual(layoutCheck(), []);
  } finally {
    delete globalThis.document;
    delete globalThis.getComputedStyle;
  }
});

const photoAsset = asset({ id: "cafe", kind: "photo", file: "cafe.jpg", title: "Café", author: "Ana Lima", sha256: sha("jpg") });

test("a background photo fills the card under a brand overlay that keeps the text legible", () => {
  const root = tempDir({ "cafe.jpg": "jpg" });
  const brand = brandFrom({});
  const [{ card }] = jobsFor({ cards: [{ id: "c", headline: "Fechou o mês", formats: ["ig-portrait"], photo: { file: "cafe.jpg", mode: "background", position: "50% 30%" } }] }, { assets: { assets: [photoAsset] }, root });
  assert.equal(card.photo.credit, "Foto: Ana Lima / Pixabay");
  const html = buildPage(card, "ig-portrait", brand, root);
  const alpha = photoOverlay(brand.colors);
  assert.match(html, /class="canvas headline on-photo solo"><img class="photo-bg" src="data:image\/jpeg;base64,[^"]+" alt="" style="object-position:50% 30%"><div class="photo-overlay" style="background:rgba\(20,33,61,0\.\d+\)">/);
  assert.match(html, new RegExp(`rgba\\(20,33,61,${alpha}\\)`));
  assert.match(html, /<p class="photo-credit">Foto: Ana Lima \/ Pixabay<\/p><\/div><\/main>/);
  for (const base of [[255, 255, 255], [0, 0, 0]]) {
    const ink = [20, 33, 61];
    const mixed = base.map((value, index) => Math.round(ink[index] * alpha + value * (1 - alpha)));
    assert.ok(contrast([255, 255, 255], mixed) >= MIN_PHOTO_CONTRAST);
  }
  assert.throws(() => photoOverlay({ ink: "#ffffff", on_primary: "#ffffff" }), /cannot keep text legible over a photo/);
});

test("an illustration photo takes the screenshot's slot with a credit chip, never next to a screenshot", () => {
  const root = tempDir({ "cafe.jpg": "jpg", "shot.png": png(4, 4) });
  const [{ card }] = jobsFor({ cards: [{ id: "c", headline: "h", formats: ["fb-landscape"], lang: "en", photo: { file: "cafe.jpg", mode: "illustration" } }] }, { assets: { assets: [photoAsset] }, root });
  const html = buildPage(card, "fb-landscape", brandFrom({}), root);
  assert.match(html, /<div class="stage"><img class="pic" src="data:image\/jpeg;base64,[^"]+" alt="" style="object-position:center"><span class="pic-credit">Photo: Ana Lima \/ Pixabay<\/span><\/div>/);
  assert.doesNotMatch(html, /class="canvas[^"]*on-photo|<img class="shot"/);
  assert.deepEqual(validateCard({ id: "c", headline: "h", formats: ["story"], image: "shot.png", photo: { file: "cafe.jpg", mode: "illustration" } }), ['c: a photo with mode "illustration" takes the screenshot\'s place; a card cannot have both photo and image']);
  assert.deepEqual(validateCard({ id: "c", headline: "h", formats: ["story"], photo: { file: "cafe.jpg", mode: "cover", position: "url(x)", credit: "" } }), ["c: photo.mode must be background or illustration", 'c: photo.position must be a CSS object-position such as "center" or "50% 30%"', "c: photo.credit must be a non-empty string"]);
  assert.deepEqual(validateCard({ id: "c", headline: "h", formats: ["story"], image: "shot.png", photo: { file: "cafe.jpg", mode: "background" } }), []);
});

test("card photos must be hash-checked photo assets of a campaign brief; without one they are refused", () => {
  const root = tempDir({ "cafe.jpg": "other", "free.jpg": "x" });
  const spec = (photo) => ({ cards: [{ id: "c", headline: "h", formats: ["story"], photo: { mode: "background", ...photo } }] });
  assert.throws(() => jobsFor(spec({ file: "cafe.jpg" }), { assets: { assets: [photoAsset] }, root }), /c: photo cafe\.jpg does not match the sha256 of asset cafe/);
  assert.throws(() => jobsFor(spec({ file: "free.jpg" }), { assets: { assets: [photoAsset] }, root }), /c: photo free\.jpg is not a photo asset of the campaign brief/);
  assert.throws(() => jobsFor(spec({ file: "cafe.jpg" }), { assets: { assets: [asset({ kind: "sfx", file: "cafe.jpg" })] }, root }), /cafe\.jpg is the sfx asset easy-baby, not a photo asset/);
  assert.throws(() => jobsFor(spec({ file: "missing.jpg" }), { root }), /c: photo not found: missing\.jpg/);
  assert.throws(() => jobsFor(spec({ file: "free.jpg" }), { root }), /c: photo needs a campaign brief \(--assets, or campaign_brief in the profile\) that lists it as a photo asset/);
  assert.throws(() => jobsFor(spec({ file: "free.jpg", credit: "Foto: arquivo próprio" }), { root }), /c: photo needs a campaign brief/);
  const [{ card }] = jobsFor(spec({ file: "cafe.jpg", credit: "Foto: Ana" }), { assets: { assets: [{ ...photoAsset, sha256: sha("other") }] }, root });
  assert.deepEqual([card.photo.credit, card.photo.asset], ["Foto: Ana", "cafe"]);
  const [{ card: chip }] = jobsFor(spec({ file: "cafe.jpg" }), { assets: { assets: [{ ...photoAsset, sha256: sha("other"), credit: "Imagem de Ana Lima por Pixabay, uso livre sob a Pixabay Content License" }] }, root });
  assert.equal(chip.photo.credit, "Foto: Ana Lima / Pixabay");
  assert.equal((layoutCheck.toString().match(/\.safe \.pic-credit/g) ?? []).length, 2);
});

test("render-cards loads the profile's campaign_brief when --assets is absent; --assets overrides it", () => {
  const root = tempDir({
    "a/cafe.jpg": "jpg",
    "docs/brief.md": brief([photoAsset]),
    "docs/other.json": JSON.stringify({ version: 1, assets: [{ ...photoAsset, sha256: sha("nope") }] }),
    "docs/profile.md": `# P\n\n## Parameters\n\n\`\`\`json\n${JSON.stringify({ campaign_brief: "docs/brief.md" })}\n\`\`\`\n`,
    "spec.json": JSON.stringify({ cards: [{ id: "c", headline: "h", formats: ["story"], photo: { file: "a/cafe.jpg", mode: "background" } }] }),
  });
  const { jobs, assets } = loadInputs(["--spec", "spec.json", "--out", "out", "--profile", "docs/profile.md", "--root", root]);
  assert.equal(assets.assets[0].id, "cafe");
  assert.deepEqual([jobs[0].card.photo.asset, jobs[0].card.photo.credit], ["cafe", "Foto: Ana Lima / Pixabay"]);
  assert.throws(() => loadInputs(["--spec", "spec.json", "--out", "out", "--profile", "docs/profile.md", "--assets", "docs/other.json", "--root", root]), /does not match the sha256 of asset cafe/);
  assert.throws(() => loadInputs(["--spec", "spec.json", "--out", "out", "--root", root]), /c: photo needs a campaign brief/);
});

test("chip, callout, result badge, and CTA button draw the mechanism over the real screenshot", () => {
  const root = tempDir({ "shot.png": png(1200, 800) });
  const card = { id: "r", headline: "A nota sai com o valor do contrato", formats: ["ig-portrait"], chip: "Para escritórios", image: "shot.png", image_focus: { x: 200, y: 0, w: 700, h: 504 }, callout: { x: 270, y: 252, w: 350, h: 126, label: "Valor <do> contrato" }, result_badge: "Nota emitida", cta_button: "Teste grátis", image_label: "Tela real · dados fictícios" };
  assert.deepEqual(validateCard(card), []);
  const html = buildPage(card, "ig-portrait", brandFrom({ brand: { footer: "example.com" } }), root);
  assert.match(html, /<div class="safe"><p class="chip">Para escritórios<\/p><h1>/);
  assert.match(html, /<div class="stage framed"><div class="shot-box" style="width:min\(100cqw, calc\(100cqh \* 700 \/ 504\), 910px\);aspect-ratio:700 \/ 504"><img class="shot" src="data:image\/svg\+xml;base64,[^"]+" alt="">/);
  assert.match(html, /<span class="callout" style="left:10%;top:50%;width:50%;height:25%"><span class="callout-label above">Valor &lt;do&gt; contrato<\/span><\/span>/);
  assert.match(html, /<span class="result-badge"><svg [^>]+>.*?<\/svg>Nota emitida<\/span><\/div><span class="shot-label">Tela real · dados fictícios<\/span><\/div>/);
  assert.match(html, /<div class="foot"><span class="foot-left"><span class="cta">Teste grátis<svg [^>]+>.*?<\/svg><\/span><span class="foot-text">example\.com<\/span><\/span><\/div>/);
  const plain = buildPage({ id: "p", headline: "h", formats: ["ig-portrait"], image: "shot.png" }, "ig-portrait", brandFrom({}), root);
  assert.match(plain, /<div class="stage"><img class="shot" src="data:image\/png;base64,/);
  assert.deepEqual(validateCard({ id: "x", headline: "h", formats: ["story"], callout: { x: 0, y: 0, w: 0, h: 1 }, result_badge: "", chip: 3, educational: "yes" }), ["x: chip must be a non-empty string", "x: result_badge must be a non-empty string", "x: result_badge sits over the screenshot and needs an image", "x: callout highlights a field of the screenshot and needs an image", "x: callout must be {x, y, w, h, label} in image pixels", "x: educational must be true or false"]);
  assert.deepEqual(validateCard({ ...card, callout: { x: 100, y: 0, w: 200, h: 50 } }), ["r: callout must lie inside image_focus, or the highlighted field is cut"]);
});

test("the disclaimer sits under the screenshot in regular weight, smaller than the headline", () => {
  const root = tempDir({ "shot.png": png(1000, 720) });
  const html = buildPage({ id: "d", headline: "h", formats: ["fb-landscape"], image: "shot.png", image_label: "Tela real", disclaimer: "Alíquotas: informadas por você." }, "fb-landscape", brandFrom({}), root);
  assert.match(html, /<div class="media"><div class="stage"><img class="shot" [^>]+><\/div><p class="shot-notes"><b>Tela real<\/b> · Alíquotas: informadas por você\.<\/p><\/div>/);
  assert.doesNotMatch(html, /class="shot-label"/);
  const size = (selector) => Number(new RegExp(`${selector}\\{font-size:(\\d+)px`).exec(html)[1]);
  assert.ok(size("\\.shot-notes") < size("h1"));
  assert.match(html, /\.shot-notes\{font-size:\d+px;font-weight:400/);
  const [{ card }] = jobsFor({ cards: [{ id: "d", headline: "h", formats: ["story"], image: "shot.png" }] }, { root, rules: cardRules({ cards: { disclaimer: "Do perfil." } }) });
  assert.equal(card.disclaimer, "Do perfil.");
  const [{ card: own }] = jobsFor({ cards: [{ id: "d", headline: "h", formats: ["story"], image: "shot.png", disclaimer: "Do card." }] }, { root, rules: cardRules({ cards: { disclaimer: "Do perfil." } }) });
  assert.equal(own.disclaimer, "Do card.");
});

test("text-only cards render only when the profile allows them for educational topics", () => {
  const spec = (extra) => ({ cards: [{ id: "t", template: "statement", headline: "Em 07/12 o layout muda", formats: ["story"], ...extra }] });
  assert.deepEqual(cardRules(null), { textOnly: "never", disclaimer: null, screens: { declared: false, screens: [], errors: [], warnings: [] }, minShotScale: 0.6, calloutDim: 0.28 });
  assert.throws(() => jobsFor(spec({ educational: true }), { rules: cardRules(null) }), /t: text-only card \(no screenshot or photo\): show the mechanism on a real screenshot with image \(and callout\), or the profile allows text-only cards only with cards\.text_only "educational"/);
  assert.throws(() => jobsFor(spec({}), { rules: cardRules({ cards: { text_only: "educational" } }) }), /mark it "educational": true only for an educational topic/);
  assert.equal(jobsFor(spec({ educational: true }), { rules: cardRules({ cards: { text_only: "educational" } }) }).length, 1);
  assert.throws(() => jobsFor(spec({ educational: true }), { rules: cardRules({ cards: { text_only: "always" } }) }), /cards\.text_only must be never or educational \(got "always"\)/);
  const root = tempDir({ "spec.json": JSON.stringify(spec({})), "p.md": `# P\n\n## Parameters\n\n\`\`\`json\n{}\n\`\`\`\n` });
  assert.throws(() => loadInputs(["--spec", "spec.json", "--out", "out", "--profile", "p.md", "--root", root]), /text-only card/);
});

test("the CTA button and the badge never wrap: they keep their width and the footer text gives way", () => {
  const html = buildPage({ id: "c", headline: "h", formats: ["fb-landscape"], cta_button: "Ver os planos", badge: "Ver os planos →", footer: "example.com" }, "fb-landscape", brandFrom({}));
  assert.match(html, /\.badge\{flex:none;white-space:nowrap;/);
  assert.match(html, /\.cta\{flex:none;display:inline-flex;[^}]*white-space:nowrap\}/);
  assert.match(html, /\.foot-text\{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap\}/);
  assert.match(html, /<span class="cta">Ver os planos<svg /);
  const rect = (top, bottom) => ({ top, bottom, left: 100, right: 400, height: bottom - top, width: 300 });
  const el = (className, top, bottom, scroll = 0) => ({ className, tagName: "SPAN", scrollWidth: scroll, clientWidth: 0, getBoundingClientRect: () => rect(top, bottom) });
  try {
    const run = (elements) => {
      globalThis.document = { querySelector: (selector) => (selector === ".safe" ? { getBoundingClientRect: () => rect(0, 600) } : null), querySelectorAll: () => elements, body: {}, fonts: [] };
      globalThis.getComputedStyle = () => ({ fontFamily: "system-ui", fontSize: "17px" });
      return layoutCheck({ maxEmptyShare: 1 });
    };
    assert.deepEqual(run([el("cta", 500, 540), el("badge", 500, 536)]), []);
    assert.deepEqual(run([el("cta", 480, 560)]), ["cta wraps onto more than one line: shorten its text"]);
    assert.deepEqual(run([el("foot-text", 500, 530, 400)]), ["footer text is cut to fit the CTA and badge: shorten the footer or drop the badge"]);
  } finally {
    delete globalThis.document;
    delete globalThis.getComputedStyle;
  }
});

test("with a profile screens list, card images must be listed and the main image a hero screen", () => {
  const root = tempDir({ "docs/form.png": png(1000, 720), "docs/dialog.png": png(1000, 720), "docs/other.png": png(1000, 720) });
  const config = { screens: [
    { id: "recorrencia-form", path: "docs/form.png", role: "hero", kind: "form", shows: "recurrence form with the contract value filled", strengths: ["recorrencia"] },
    { id: "confirmar-emissao", path: "./docs/dialog.png", role: "step", kind: "dialog", shows: "confirmation dialog of the batch" },
  ] };
  const rules = cardRules(config);
  const card = (extra) => ({ id: "c", headline: "h", formats: ["ig-portrait"], image: "docs/form.png", ...extra });
  assert.equal(jobsFor({ cards: [card({})] }, { root, rules }).length, 1);
  assert.throws(() => jobsFor({ cards: [card({ image: "docs/dialog.png" })] }, { root, rules }), /c: docs\/dialog\.png is screen confirmar-emissao \(role step, dialog\); the main image of a card, cover, or hook must be a hero screen/);
  assert.throws(() => jobsFor({ cards: [card({ image: "docs/other.png" })] }, { root, rules }), /c: docs\/other\.png is not in the profile's screens list/);
  assert.equal(jobsFor({ cards: [card({ template: "slide", index: 2, total: 3, image: "docs/dialog.png" })] }, { root, rules }).length, 1);
  assert.throws(() => jobsFor({ cards: [card({ template: "slide", index: 1, total: 3, image: "docs/dialog.png" })] }, { root, rules }), /must be a hero screen/);
  assert.equal(jobsFor({ cards: [card({ image: "docs/other.png" })] }, { root, rules: cardRules({}) }).length, 1, "without a screens list only names of transient captures are refused");
  assert.throws(() => jobsFor({ cards: [card({ image: "docs/dialog.png" })] }, { root, rules: cardRules({}) }), /c: docs\/dialog\.png is named like a transient capture \(dialog, toast, menu, lone button\) and the profile lists no screens with roles/);
  assert.equal(jobsFor({ cards: [card({ template: "slide", index: 2, image: "docs/dialog.png" })] }, { root, rules: cardRules({}) }).length, 1, "a later slide may show a step");
  assert.throws(() => jobsFor({ cards: [card({})] }, { root, rules: cardRules({ screens: [{ id: "m", path: "docs/form.png", role: "hero", kind: "modal", shows: "x" }] }) }), /profile screens\[0\] \(m\): a modal cannot be a hero screen/);
});
