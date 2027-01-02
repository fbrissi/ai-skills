---
name: image-cards
description: >-
  Render social media image cards from HTML/CSS templates to PNG or JPEG with
  Chromium (Playwright) in Docker with no network: Instagram 4:5, square, and
  Stories 9:16, carousel slides, Facebook 1080x1350 and 1200x630, YouTube
  thumbnails 1280x720, in the project's brand colors and fonts, with real
  product screenshots. Use when a post, carousel, story, or thumbnail needs an
  image, or the user asks for social cards or a thumbnail.
---

# Image cards

Write a cards spec, render it offline, look at every image, fix what is off, and hand the files to the manifest.

## Inputs

- **Cards**: what each image says (headline, optional chip, kicker, lead, highlight, badge, CTA button), which real screenshot it shows, and the mechanism from the item's creative brief: the field or action the callout highlights and the result badge.
- **Profile**: default `docs/ai/social-content.md`; `brand` gives colors, font files, logo, and footer, `cards.text_only` whether a card without a screenshot may render, `cards.disclaimer` the line under every screenshot, and the Brand section's Visual direction how cards look. Without font files the cards use the system font; say so.
- **Output**: the batch's `media/` directory.

## 1. Spec

Write `<batch-dir>/specs/<item-id>.cards.json` (format in [references/cards-spec.md](references/cards-spec.md); load it now). Formats:

| Format | Size | Type | Use |
|---|---|---|---|
| `ig-portrait` | 1080x1350 | JPEG | Instagram feed and carousel slides (4:5) |
| `ig-square` | 1080x1080 | JPEG | Instagram square |
| `story` | 1080x1920 | JPEG | Instagram and Facebook Stories; text stays out of the top 250 px and bottom 400 px |
| `fb-portrait` | 1080x1350 | PNG | Facebook feed |
| `fb-landscape` | 1200x630 | PNG | Facebook link and landscape posts |
| `yt-thumbnail` | 1280x720 | JPEG | YouTube custom thumbnail |
| `li-landscape` | 1200x627 | PNG | LinkedIn single image and link posts |
| `li-square` | 1200x1200 | PNG | LinkedIn square and multi-image posts |
| `x-landscape` | 1600x900 | PNG | X single image and multi-image posts (16:9) |
| `threads-portrait` | 1080x1350 | JPEG | Threads image and carousel posts (4:5; Threads takes JPEG) |

Instagram accepts only JPEG, so keep the default types. Text on the card follows the `copy-guard` rules too: run its checker on the headlines and leads (`--text -`).

Mechanism: a card shows the mechanism its item states, on a real screenshot. Put a `chip` for who and when ("Para escritórios · fechamento do mês"), a `callout` on the field or value that carries it (`{x, y, w, h, label}` in image pixels, inside `image_focus`), a `result_badge` with what comes out ("Nota emitida no dia 5"), and a `cta_button` with the call to action when the card closes with one (the button and the badge never wrap; the footer text gives way, and the render fails when the footer text gets cut). Headline at most 8 words, unique in the week.

Screen choice: the screenshot shows the mechanism's data (a form with filled fields, a list with values, a catalog, a generated result): the screen where the work is visible, or the result after it, never the moment of clicking the final button. The last step of a flow (confirm, save, success) is the least informative screen; do not pick it because it ends the flow or because the library has the most captures of it. A confirmation dialog, modal, toast, loading or empty state, or menu alone is never a card's main image or crop. When the profile lists `screens`, the render refuses an image off the list and a main image (every card but carousel slides after the first) whose screen is not `role: "hero"`.

Screens: only real screenshots or frames the project provides (the profile's Sources section), with fictitious data and no personal or customer data. Never draw or generate a fake product UI. Label them ("Tela real · dados fictícios") with `image_label` when the data is fictitious. The profile's `cards.disclaimer` (or a card's `disclaimer`) is drawn under the screenshot with the label, in regular weight and smaller than the headline, so it never competes with it. A whole-page screenshot shrunk into a card is unreadable on a phone: show the region with the data the card talks about (never crop down to a dialog, toast, or lone button), captured that way or cropped with `image_focus` (`{x, y, w, h}` in image pixels), with its edges on empty background so no word or control is cut. A region about 1.6 times the image slot's width in source pixels or less keeps UI text legible.

Photos: when the profile sets `campaign_brief`, read it first; its `photo` assets (format in [references/campaign-assets.md](references/campaign-assets.md)) may go on a card as `photo` (`background` full-bleed under a brand overlay, or `illustration` in the image slot of a card without a screenshot), when they fit the card. Download them with `drive.mjs download-assets --kind photo` (from `video-shorts` or `social-review`). A stock photo is only imagery: it never stands in for or imitates a product screen, and it is not AI-generated. Record the asset ids used in the item `notes`.

Problem cards: when the profile sets `cards.problem: true`, a card may use the `problem` template: a question or pain as the headline, one generic `illustration` with a visible `label`, an `offer` chip, and a `cta_button`. Use an illustration the item's `pain` lists, with fictitious data; never name or imitate another product, and never draw the project's own screens. The offer comes from the profile. A single image, with no next slide to show the product, may instead keep its real screenshot and set `"tone": "problem"`: the pain is the headline, the screen that answers it sits under it, both on the dark tone.

Composition: every card fills its safe area with intent. A text-only card (no screenshot or photo: a statement, story, or carousel cover) renders only when the profile sets `cards.text_only: "educational"` and the card has `"educational": true`, for an educational topic with no product screen (a rule, a date); otherwise the render refuses it, so carry a cropped real screen with a callout. An allowed text-only card is centered vertically with larger type and a statement short enough to hold the space (headline at most 8 words, lead up to about 20). Follow the profile's visual direction when it sets one.

## 2. Render

From the repository root:

```bash
bash <skill-dir>/scripts/render.sh --spec <batch-dir>/specs/<item-id>.cards.json --out <batch-dir>/media --profile docs/ai/social-content.md [--assets <brief>]
```

It refuses a text-only card the profile does not allow and fills `cards.disclaimer` in for screenshots without their own. It runs `mcr.microsoft.com/playwright:v1.65.0-noble` with `--network none` (the first run installs `playwright-core` into `.cache/image-cards/` with network; add `.cache/` to `.gitignore`). Without Docker, `CARDS_NO_DOCKER=1` runs a local Node with `playwright-core`. Output: `<out>/<card-id>-<format>.<jpg|png>` and a JSON report on stdout (with the photo's `asset` id when it has one). Every `photo` must be a `photo` asset of the campaign brief matching its `sha256`: the profile's `campaign_brief` is loaded by default and `--assets <brief>` overrides it; without a brief, photos are refused. A `WARN` line (text outside the safe area, overflow, image area too small, more than 35% of the safe area's height blank in one stretch, a screenshot drawn below 60% of its source width or the profile's `cards.min_shot_scale`, a callout label cut by the screenshot's edge, font not loaded) makes it exit 1: shorten or enlarge the copy, crop the screenshot with `image_focus`, or change the template, then render again. Pass `--allow-warnings` only for a warning you checked and accept.

## 3. Check and record

Open every rendered image and check it: legible at phone size (UI text in screenshots included), the callout on the field the item talks about, nothing cut, no large empty area, the right screenshot, brand colors, the label and disclaimer present and quieter than the headline. Then add each file to the item's `media` (`{path, kind: "image", width, height, alt}`, `alt` describing the image) or `thumbnail`, and set the item's `spec`.

## Output

```text
Cards: <n> rendered (<formats>), <n> warnings accepted
<card-id>-<format>: <path> <width>x<height>
```
