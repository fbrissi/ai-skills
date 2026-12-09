# Cards spec

A JSON file with a `cards` array. Paths are relative to the repository root (the directory `render.sh` runs from).

```json
{
  "cards": [
    {
      "id": "2026-12-01-recorrencia",
      "template": "headline",
      "formats": ["ig-portrait", "fb-landscape"],
      "chip": "Para escritórios · fechamento do mês",
      "kicker": "Recorrências",
      "headline": "Emita todas as notas do mês num lote só",
      "highlight": "num lote só",
      "lead": "Filtre as recorrências pendentes, ajuste o valor e emita.",
      "image": "docs/screens/recorrencias.png",
      "image_focus": { "x": 240, "y": 120, "w": 1000, "h": 720 },
      "callout": { "x": 980, "y": 160, "w": 220, "h": 64, "label": "Emitir lote" },
      "result_badge": "4 notas emitidas",
      "image_label": "Tela real · dados fictícios",
      "alt": "Tela de recorrências pendentes com quatro clientes fictícios selecionados",
      "cta_button": "Teste grátis",
      "badge": "Beta grátis até 31/03/2027",
      "footer": "example.com",
      "lang": "pt-BR"
    }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | kebab-case; output files are `<id>-<format>.<ext>` |
| `formats` | yes | one or more of `ig-portrait`, `ig-square`, `story`, `fb-portrait`, `fb-landscape`, `yt-thumbnail`, `li-landscape`, `li-square`, `x-landscape`, `threads-portrait` |
| `headline` | yes | main line; keep it under about 60 characters |
| `template` | no | `headline` (default: kicker, headline, lead, screenshot, footer), `statement` (large text on the primary color, no screenshot), `slide` (carousel slide with `index`/`total` counter), `thumbnail` (larger headline for YouTube) |
| `highlight` | no | part of the headline drawn in the primary color (last occurrence) |
| `kicker`, `lead` | no | line above and text below the headline |
| `image`, `image_label`, `alt` | no | real screenshot, its source label, and its description |
| `image_focus` | no | `{x, y, w, h}` in image pixels: show only that region of `image`, drawn at the region's size so its UI text stays legible; keep its edges off text and controls |
| `chip` | no | audience or moment pill above the kicker ("Para escritórios · fechamento do mês") |
| `callout` | no | `{x, y, w, h, label}` in image pixels: a box over the field or button the card talks about, the rest of the screenshot dimmed, with an optional label pill; needs `image` and must lie inside `image_focus` |
| `result_badge` | no | pill with a check over the screenshot's top right: the result the mechanism produces ("Nota emitida no dia 5"); needs `image` |
| `cta_button` | no | primary pill with an arrow at the start of the footer, before the footer text (the domain): the call to action. It and `badge` stay on one line at their own width; the footer text shrinks instead, and the render warns when the footer text is cut |
| `disclaimer` | no | line under the screenshot, in regular weight and smaller than the headline, after `image_label`; defaults to the profile's `cards.disclaimer` for every card with `image` |
| `educational` | no | `true` marks a text-only card (no `image` or `photo`) as an educational topic; it renders only when the profile sets `cards.text_only: "educational"` |
| `badge`, `footer` | no | pill on the right of the footer; footer text (default `brand.footer`) |
| `index`, `total` | no | slide counter for `slide` |
| `background` | no | `primary` puts any template on the primary color |
| `type` | no | `png` or `jpeg`, overriding the format's default |
| `logo` | no | `false` hides the brand logo |
| `lang` | no | page language (default `pt-BR`); also the credit chip language |
| `photo` | no | a stock photo of the campaign brief: `{file, mode, position, credit}` (see below) |

Without `--profile`, a `brand` object in the spec itself sets colors, font, logo, and footer (same shape as the profile's `brand`).

Screens: when the profile's Parameters list `screens` (`[{id, path, role, kind, shows, strengths}]`), every `image` must be one of their paths, and the main image (every card except a `slide` with `index` above 1) must be a `role: "hero"` screen. Dialogs, modals, toasts, loading and empty states, and menus can only be `step` screens.

Text-only cards: a card with neither `image` nor `photo` is refused unless the profile sets `cards.text_only` to `"educational"` (default `"never"`) and the card has `"educational": true`.

Without `image`, a card's copy is centered vertically between the logo and the footer, with a larger headline and lead (except row formats and `thumbnail`). The render warns when one blank stretch takes more than 35% of the safe area's height, and when a screenshot is drawn below 60% of its source width (crop it with `image_focus`).

## Photos

`photo` puts a stock photo (never a product screen) on the card:

```json
"photo": { "file": ".cache/social-assets/escritorio.jpg", "mode": "background", "position": "50% 30%", "credit": "Foto: Ana Lima / Pixabay" }
```

| Field | Required | Meaning |
|---|---|---|
| `file` | yes | the photo, downloaded with `drive.mjs download-assets` |
| `mode` | yes | `background`: full-bleed under a brand ink overlay, text in `on_primary`; `illustration`: in the image slot where a screenshot would go |
| `position` | no | CSS `object-position` of the crop (default `center`) |
| `credit` | no | credit chip text; default `Foto: <author> / <source>` from the asset (`Photo:` when `lang` is not Portuguese) |

The photo must be a `photo` asset of the campaign brief whose file matches its `sha256`. The brief is the profile's `campaign_brief` (resolved from the repository root; format in [campaign-assets.md](campaign-assets.md)), or `render.sh --assets <brief>`, which overrides it. Without a brief, a card with `photo` is refused. A card cannot have both `image` and a photo in `illustration` mode; `background` may sit under a screenshot. The overlay opacity is the lowest that keeps `on_primary` text at 4.5:1 contrast over both a white and a black photo; the render stops when the brand's `ink` and `on_primary` cannot reach it. The credit chip sits at the end of the safe area (`background`) or on the photo's corner (`illustration`). Product UI still comes only from real screenshots in `image`.

A carousel is one card per slide (`template: "slide"`, same `formats`, `index` 1..n). Instagram carousels keep every slide at the same aspect ratio.
