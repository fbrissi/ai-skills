# Video spec

A JSON file per video. Paths are relative to the repository root (the directory the scripts run from).

```json
{
  "id": "2026-12-03-recorrencia",
  "voice": "pt_BR-faber-medium",
  "length_scale": 0.92,
  "music": ".cache/video-shorts/music/city-sunshine.mp3",
  "music_volume": { "bed": 0.18, "ducked": 0.07 },
  "footnote": "Telas reais com dados fictícios",
  "scenes": [
    { "id": "hook", "kind": "hook", "title": "A nota do mês já saiu", "highlight": "já saiu", "image": "docs/screens/notas-emitidas.png", "label": "Tela real · dados fictícios", "voice": "A nota do mês já saiu, com o valor do contrato." },
    { "id": "config", "kind": "screen", "headline": "Configure uma vez", "image": "docs/screens/recorrencia.png", "focus": { "x": 320, "y": 180, "w": 700, "h": 504 }, "callout": { "x": 360, "y": 330, "w": 420, "h": 80, "label": "Valor do contrato" }, "cursor": { "x": 700, "y": 370, "click": true }, "label": "Tela real · dados fictícios", "voice": "Configure o valor do contrato uma vez." },
    { "id": "lote", "kind": "footage", "headline": "Emita o lote", "video": "docs/recordings/lote.mp4", "from": 3.2, "to": 9.5, "crop": "1024:538:256:112", "label": "Tela real · dados fictícios", "voice": "No fechamento, emita todas de uma vez." },
    { "id": "cta", "kind": "cta", "title": "Teste grátis", "body": "Sem cartão de crédito.", "button": "Criar conta", "url": "example.com", "qr": "social/qr/example-teste.png", "voice": "Acesse example ponto com.", "say": "Acesse exêmpou ponto com." }
  ]
}
```

| Scene field | Kinds | Meaning |
|---|---|---|
| `id`, `kind` | all | unique id; `hook`, `screen`, `footage`, `statement`, `cta`, and the story kinds `pain`, `turn`, `offer` (see [Story scenes](#story-scenes)) |
| `voice` | all | the spoken line, burned in as captions on every scene (hook and CTA included) |
| `say` | all | pronunciation spelling read by the TTS engine instead of `voice` |
| `title`, `highlight` | hook, statement, cta, pain, turn | large text; `highlight` colors its last occurrence (hook, pain, turn, and the headline of a toned screen); over a hook screen it is the headline above the screen |
| `body` | statement, cta | second line |
| `headline` | screen, footage | line above the screen |
| `image`, `focus`, `pan_to` | screen, hook | real screenshot; camera boxes in image pixels (start, end). A hook with `image` (or `video`) shows the real screen or result from its first frames |
| `video`, `from`, `to`, `crop` | footage, hook | real recording or supplied clip, cut in seconds, optional ffmpeg crop `w:h:x:y` that removes account names or navigation |
| `callout` | screen, hook with `image` | `{x, y, w, h, label}` in image pixels: a box over the field the scene talks about, the rest of the screen dimmed (`video.callout_dim` of the profile, default 0.3), from 30% of the scene; its label must fit half the window; it follows the camera and must lie inside the view the camera settles on (`pan_to`, else `focus`) |
| `cursor` | screen, hook with `image` | `{x, y, click}` in image pixels: a pointer that moves to that point from 20% to 50% of the scene and clicks it when `click` is true; inside the settled view too |
| `button`, `url`, `qr` | cta, offer | required button label (primary button with an arrow), required domain of the item's link shown under it (its host must be on the profile's `site_domains`), and an optional QR image of the link the project generates |
| `label` | screen, footage, hook | source chip ("Tela real · dados fictícios", "Clipe gerado com IA"); a stock clip defaults to `Vídeo: <source>` |
| `synthetic` | footage | `true` for realistic AI-generated footage (sets `synthetic_media`) |
| `min_seconds` | all | longer hold for a scene |
| `chapter` | all | YouTube chapter title starting at this scene (long-form); the first scene needs one when any scene has it |

`format` (top level): `portrait` (default, 1080x1920 for Shorts and Reels) or `landscape` (1920x1080 for long-form tutorials on YouTube: the screen window on the left, headline and captions in the right column, the text-only hook and the CTA in the left area, no Shorts safe area). The screen window stays 1000x720 in both, so camera boxes and crops are the same.

`music_volume` is optional: `bed` (between lines) and `ducked` (under the voice) override the profile's `video.music.bed_volume` and `ducked_volume` for this video (defaults 0.18 and 0.07; each in (0, 1], `ducked` at most `bed`).

`render.mjs` refuses a `screen` without `image`, a `footage` without `video`, `image` or `video` on another kind, a hook with both, a `callout` or `cursor` outside the settled view or without an image, a `cta` without `button` or `url`, missing files (`qr` included), and any scene with `generated_ui`. It warns when the hook shows only text, unless the hook is kinetic. When the profile lists `screens`, every `image` must be one of their paths, and the hook's `image` (or its product `video`) must be a `role: "hero"` screen; step screens such as a confirmation dialog only appear in later scenes.

## Story scenes

A story is told with the scenes above plus `pain`, `turn`, `offer`, a kinetic `hook`, and a `tone` on any scene. They need `story` or `pains` in the profile's Parameters. Scenes render in the order of the spec: no order is built in, and a video may start with a screen, a question, or an offer. All text, numbers, and labels come from the spec, and colors from `brand.colors`.

```json
{
  "id": "2026-12-08-agenda",
  "structure": "problem-first",
  "pain": "same-form",
  "scenes": [
    { "id": "hook", "kind": "hook", "kinetic": true, "title": "Every bath, the same form?", "highlight": "the same form?", "illustration": { "type": "pile", "items": ["Monday", "Wednesday", "Friday"] }, "label": "Illustration", "voice": "Every bath, the same form?" },
    { "id": "pain", "kind": "pain", "lines": ["The same owner.", "The same pet.", "Typed again."], "highlight": "again.", "illustration": { "type": "repeat", "title": "New form", "fields": [{ "label": "Owner", "value": "Ana Lima" }, { "label": "Pet", "value": "Tobi" }], "counter": { "to": 35, "text": "form {n} this month" } }, "label": "Illustration", "voice": "The same owner, the same pet, typed again." },
    { "id": "turn", "kind": "turn", "title": "What if it came filled in?", "highlight": "filled in?", "voice": "What if it came filled in?" },
    { "id": "screen", "kind": "screen", "tone": "solution", "headline": "Owner and pet already saved.", "highlight": "already saved.", "image": "docs/screens/booking.png", "magnify": [{ "x": 60, "y": 114, "w": 520, "h": 56 }], "label": "Real screen, sample data", "voice": "The booking opens with both saved." },
    { "id": "offer", "kind": "offer", "price": "Free", "period": "until 2031-06-30", "conditions": ["No card needed.", "Paid plans after that."], "button": "Open my calendar", "url": "example.com", "voice": "Free until June thirtieth." }
  ]
}
```

| Kind or field | Meaning |
|---|---|
| `hook` with `kinetic: true` | a text-only hook whose words land one by one, optionally over an `illustration`. A `tone` or an `illustration` on a text-only hook implies it, and the text-only warning does not apply |
| `pain` | an `illustration` with a `title`, or 2 to 4 `lines` shown one after the other |
| `turn` | one `title` over a circular reveal from the opposite tone into the scene's own |
| `offer` | `price`, `period` (the free period or the validity), or both; `conditions` (a text or up to 3 lines, required); `button`, `url`, `qr` with the rules of the `cta`. The button pulses |
| `tone` (any scene) | `problem`: dark background, highlight in `brand.colors.alert` (default `#ff8a5c`), fast words. `solution`: light background, highlight in `accent`, calmer pace. Default `problem` for `pain` and the kinetic hook, `solution` for `turn` and `offer`, none for the others (the brand's plain look). Text colors are adjusted until they reach 4.5:1 contrast, headlines 7:1. The logo is not drawn on a `problem` scene |
| `label` | required on every scene with an `illustration`, visible under it; default the profile's `story.illustration_label` |
| `magnify` | on a `screen` or a hook with `image`: 1 to 4 boxes `{x, y, w, h}` in image pixels, real fields of the screenshot that grow in place one after the other. Needs a still camera (no `pan_to`) and boxes inside the view |
| `beat` | the beat of the structure the scene plays, when its kind fits more than one |
| `structure`, `pain` (top level) | a structure and a pain of the profile. The scenes must play the structure's beats in its order, each beat with one or more scenes in a row, and the illustration must be one of the pain's `illustrations` when it lists any |

Illustrations are generic shapes with the spec's text. They never take an image, a logo, or a real screen, and they never stand for a named product.

| `illustration.type` | Fields | What it shows |
|---|---|---|
| `repeat` | `title`, `fields` (1 to 4 `{label, value}`), optional `counter` `{from, to, text}` with `{n}` in `text` | a form that fills in, then multiplies until it fills the frame while the counter grows |
| `choices` | `options` (3 to 8), optional `mark` (default `?`) | many options and a marker that settles on none |
| `pile` | `items` (2 to 5 titles) | sheets that drop on each other |
| `thread` | `messages` (2 to 5 `{text, from, side}`; `side` is `left` or `right`) | messages that keep coming |
| `counter` | `to`, optional `from`, `text` with `{n}`, `unit` | a number that grows with its bars |

`render.mjs` stops when a text does not fit its zone (headline at 60 px or larger, illustration text at 28 px or larger, captions within their band), when an illustration has no label, when a pain names a competitor listed in the profile's `competitor_watch.competitors`, and when a spec does not follow the structure it cites. In portrait the headline, the illustration, its label, and the caption have their own bands between y 250 and 1520 (only copies of the `repeat` form run to the bottom edge); in landscape the illustration is on the left and the headline and captions in the right column. The studio also measures the text in the brand font and stops when it is wider than its area. `pain` stays an illustration: `image`, `video`, and `generated_ui` are refused, and the product appears only in real screens.

## Campaign assets

With a campaign brief (the profile's `campaign_brief`, resolved from the repository root when `--profile` is given, or `render.mjs --assets <brief>`, which overrides it; format in [campaign-assets.md](campaign-assets.md)), the spec may use the brief's stock assets, each downloaded with `drive.mjs download-assets` and checked against its `sha256` before rendering:

- `music`: a file whose name matches a `music` asset is accepted with that asset's license evidence, besides the profile's `video.music.tracks` (a profile track of the same name wins). The render output's `music` is the asset's entry.
- `sfx`: optional list of sound effects, each a `sfx` asset. Without a brief, a spec with `sfx` is refused.

  ```json
  "sfx": [{ "file": ".cache/social-assets/whoosh.wav", "scene": "lote", "at": 0.4, "volume": 0.6 }]
  ```

  | Field | Meaning |
  |---|---|
  | `file` | the asset file |
  | `scene` | id of the scene it plays in |
  | `at` | seconds from that scene's start (default 0, before the scene ends) |
  | `volume` | gain in (0, 1] (default 0.6) |

  Effects start at `scene start + at` (rounded to a frame), play to their end over everything, and are never ducked by the narration.
- Stock clips: a `footage` scene whose `video` is a `video` asset. It is not a product screen: no `video.screen_disclaimer` and no footnote, `label` defaults to `Vídeo: <source>` (`Video: <source>` when the profile language is not Portuguese), and `synthetic` stays false (stock assets are not AI-generated). Crop it to 1000:720 like any footage.

The render output lists the ids of the assets used in `assets`; record them in the item `notes`, and pass the same profile (or `--assets`), spec, and `--no-music` when the render had it to `credits.mjs` (`--spec <spec>`) so every music, sound effect, and clip asset gets its credit line.

## Screen disclaimer

The profile's `video.screen_disclaimer` (for example "Alíquotas e tributação: informadas por você ou pelo seu contador.") is drawn in regular weight under the screen frame of every `screen` scene, every hook with an `image`, and every `footage` scene or hook `video` that is neither `"synthetic": true` nor a stock clip asset. It comes only from the profile: the spec has no field for it, and `render.mjs` stops when a product screen would render without it or when it is longer than 80 characters. The key is opt-in: a profile without it renders product screens bare, and `render.mjs` prints a warning naming those scenes. `footnote` falls back to the profile's `video.footnote`.

## Zoom and crop

Screens and footage show in a 1000x720 frame. The camera scales the `focus` box (default: the whole image) to fill the frame, but never zooms out past the image covering the frame, so a box with another aspect than 1000:720, or the whole of a wider or taller screenshot, loses its edges. `render.mjs` refuses a `focus` or `pan_to` box the frame cannot show whole, a box past the image, and footage (its `crop`, or the clip itself) whose aspect is more than 2% off 1000:720.

- Prefer a screenshot captured or cropped to the useful area at the 1000:720 aspect (a Playwright `clip`, or `ffmpeg -i full.png -vf crop=w:h:x:y area.png`), so the scene needs no zoom box at all.
- Draw each box at the 1000:720 aspect (for example 700x504 or 1000x720 image pixels), inside the image.
- Each box either spans the full screenshot width, or every edge falls on empty background with at least 24 px of margin from text and controls; never put an edge through a filter, sidebar label, menu item, column header, or button. The frame's rounded corners hide about 20 px at each corner.
- `render.mjs` decodes the screenshot with `ffmpeg` and scans each frame edge that lies inside the image (plus 6 px inward) for the start (`focus`) and end (`pan_to`) views: a pixel off the edge's background whose neighbourhood across the edge is not flat counts as cut content (text, an icon, a control). Dividers, borders, and filled panels crossing the edge are flat and pass. It refuses the spec with the edge, its position, and the range it cuts; `--allow-cut-edges` skips the scan for a frame you checked by eye. The scan does not see the frames in the middle of a pan, nor low-contrast text, so still look at the frames from `frames.mjs`.
- When the profile sets `video.min_screen_scale` (a number, or `{portrait, landscape}`), the box the camera settles on must be drawn at that share of its source pixels or more, or the render stops: at `0.8`, a box at most 1250 image pixels wide. A scene may start wider and end close with `pan_to`; a scene with `magnify` is exempt.
- Zoom at most 2.4x the covering scale, or 1.25 screen pixels per image pixel when that is closer; a smaller box shows more context around it, never less of the box.
- Crop footage with `crop: "w:h:x:y"` at the 1000:720 aspect (a 1920x1080 recording: `1500:1080:<x>:0`).

## Timing

Each scene lasts the longest of: its minimum (hook 2.4 s, screen 4 s, footage 3.5 s, statement 3.5 s, CTA 5.5 s + 0.6 s hold, pain 4.5 s and at least 1.5 s per line, turn 2.4 s, offer 5 s + 0.6 s hold), the voice plus 0.25 s lead (0.1 s on the hook) and 0.5 s tail, or the footage clip at up to 2x speed. Without generated narration, timing assumes 2.6 words per second.

## Audio

Music plays at about 18% between lines and ducks to about 7% under the voice with 8-frame ramps, fading in over 0.6 s and out over 1.5 s. The final mix is normalized to −16 LUFS integrated (true peak −1.5 dB) with a two-pass `loudnorm`.

## Safe area

The 1080x1920 layout keeps text out of the top 250 px and bottom 400 px, where Shorts and Reels draw their buttons and captions. Captions sit at y 1330, so a text-only hook and the CTA fill y 250 to 1300 above them. The 1920x1080 layout has no overlay to avoid; YouTube's progress bar covers only the bottom edge, below the footnote.
