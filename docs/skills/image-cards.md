# image-cards

Renders social image cards from HTML/CSS templates to PNG or JPEG with Chromium (Playwright) in Docker with `--network none`, in the brand's colors and fonts, with real product screenshots.

**Requires:** Docker (or Node.js with `playwright-core` and `CARDS_NO_DOCKER=1`). Brand values from the social profile.

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Cards | headline, chip, kicker, lead, highlight, badge, CTA button, screenshot with callout and result badge | from the brief |
| Photos | stock `photo` assets of the profile's `campaign_brief`, as background or illustration, hash-checked; photos need a brief (`--assets` overrides it) | none |
| Formats | `ig-portrait`, `ig-square`, `story`, `fb-portrait`, `fb-landscape`, `yt-thumbnail` | per platform |
| Profile | path | `docs/ai/social-content.md` |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/image-cards carousel of 5 slides about bulk issuance` |
| Codex CLI | `$image-cards youtube thumbnail for the recurring invoices short` |
| OpenCode | "use the image-cards skill for this week's Instagram cards" |

## What it does

1. Writes a cards spec (`templates`: headline, statement, slide, thumbnail, and, with the profile's `cards.problem`, problem: a pain with a labeled generic illustration, an offer chip, and a button).
2. Renders 1080x1350, 1080x1080, 1080x1920, 1200x630, and 1280x720 offline, JPEG for Instagram and thumbnails; centers cards without an image with larger type; crops screenshots to a region with `image_focus`; highlights the field the item talks about with a `callout` and the outcome with a `result_badge`, adds an audience `chip` and a `cta_button`, and draws the profile's `cards.disclaimer` under every screenshot in regular weight; keeps the CTA button and badge on one line; with a profile `screens` list, refuses images off it and non-hero main images (a dialog or modal never carries a card); refuses text-only cards unless the profile's `cards.text_only` allows them for educational topics; places campaign stock photos full-bleed under a contrast-checked brand overlay or in the image slot, with a credit chip; flags overflow, safe-area, font problems, a mostly blank safe area, and screenshots drawn too small to read.
3. Checks each image and records it in the manifest with alt text.

## Side effects

Writes images under the batch's `media/` and a cache in `.cache/image-cards/`.

Part of the [social content flow](../social-content.md).
