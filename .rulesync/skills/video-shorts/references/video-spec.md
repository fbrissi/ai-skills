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
    { "id": "hook", "kind": "hook", "title": "Todo mês, a mesma nota?", "highlight": "a mesma nota?", "voice": "Todo mês, a mesma nota para o mesmo cliente?" },
    { "id": "config", "kind": "screen", "headline": "Configure uma vez", "image": "docs/screens/recorrencia.png", "focus": { "x": 320, "y": 180, "w": 640, "h": 400 }, "pan_to": { "x": 320, "y": 480, "w": 640, "h": 300 }, "label": "Tela real · dados fictícios", "voice": "Configure a recorrência uma vez." },
    { "id": "lote", "kind": "footage", "headline": "Emita o lote", "video": "docs/recordings/lote.mp4", "from": 3.2, "to": 9.5, "crop": "1024:538:256:112", "label": "Tela real · dados fictícios", "voice": "No fechamento, emita todas de uma vez." },
    { "id": "cta", "kind": "cta", "title": "Teste grátis", "body": "Sem cartão de crédito.", "url": "example.com", "voice": "Acesse example ponto com.", "say": "Acesse exêmpou ponto com." }
  ]
}
```

| Scene field | Kinds | Meaning |
|---|---|---|
| `id`, `kind` | all | unique id; `hook`, `screen`, `footage`, `statement`, `cta` |
| `voice` | all | the spoken line and its captions (hook and CTA show no captions) |
| `say` | all | pronunciation spelling read by the TTS engine instead of `voice` |
| `title`, `highlight` | hook, statement, cta | large text; `highlight` colors its last occurrence (hook) |
| `body` | statement, cta | second line |
| `headline` | screen, footage | line above the screen |
| `image`, `focus`, `pan_to` | screen | real screenshot; camera boxes in image pixels (start, end) |
| `video`, `from`, `to`, `crop` | footage | real recording or supplied clip, cut in seconds, optional ffmpeg crop `w:h:x:y` that removes account names or navigation |
| `label` | screen, footage | source chip ("Tela real · dados fictícios", "Clipe gerado com IA"); a stock clip defaults to `Vídeo: <source>` |
| `synthetic` | footage | `true` for realistic AI-generated footage (sets `synthetic_media`) |
| `min_seconds` | all | longer hold for a scene |
| `chapter` | all | YouTube chapter title starting at this scene (long-form); the first scene needs one when any scene has it |

`format` (top level): `portrait` (default, 1080x1920 for Shorts and Reels) or `landscape` (1920x1080 for long-form YouTube: the screen window on the left, headline and captions in the right column, no Shorts safe area). The screen window stays 1000x720 in both, so camera boxes and crops are the same.

`music_volume` is optional: `bed` (between lines) and `ducked` (under the voice) override the profile's `video.music.bed_volume` and `ducked_volume` for this video (defaults 0.18 and 0.07; each in (0, 1], `ducked` at most `bed`).

`render.mjs` refuses a `screen` without `image`, a `footage` without `video`, missing files, and any scene with `generated_ui`.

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

The profile's `video.screen_disclaimer` (for example "Alíquotas e tributação: informadas por você ou pelo seu contador.") is drawn under the screen frame of every `screen` scene and every `footage` scene that is neither `"synthetic": true` nor a stock clip asset. It comes only from the profile: the spec has no field for it, and `render.mjs` stops when a product screen would render without it or when it is longer than 80 characters. The key is opt-in: a profile without it renders product screens bare, and `render.mjs` prints a warning naming those scenes. `footnote` falls back to the profile's `video.footnote`.

## Zoom and crop

Screens and footage show in a 1000x720 frame. The camera scales the `focus` box (default: the whole image) to fill the frame, but never zooms out past the image covering the frame, so a box with another aspect than 1000:720, or the whole of a wider or taller screenshot, loses its edges. `render.mjs` refuses a `focus` or `pan_to` box the frame cannot show whole, a box past the image, and footage (its `crop`, or the clip itself) whose aspect is more than 2% off 1000:720.

- Prefer a screenshot captured or cropped to the useful area at the 1000:720 aspect (a Playwright `clip`, or `ffmpeg -i full.png -vf crop=w:h:x:y area.png`), so the scene needs no zoom box at all.
- Draw each box at the 1000:720 aspect (for example 700x504 or 1000x720 image pixels), inside the image.
- Each box either spans the full screenshot width, or every edge falls on empty background with at least 24 px of margin from text and controls; never put an edge through a filter, sidebar label, menu item, column header, or button. The frame's rounded corners hide about 20 px at each corner.
- `render.mjs` decodes the screenshot with `ffmpeg` and scans each frame edge that lies inside the image (plus 6 px inward) for the start (`focus`) and end (`pan_to`) views: a pixel off the edge's background whose neighbourhood across the edge is not flat counts as cut content (text, an icon, a control). Dividers, borders, and filled panels crossing the edge are flat and pass. It refuses the spec with the edge, its position, and the range it cuts; `--allow-cut-edges` skips the scan for a frame you checked by eye. The scan does not see the frames in the middle of a pan, nor low-contrast text, so still look at the frames from `frames.mjs`.
- Zoom at most 2.4x the covering scale; a smaller box shows more context around it, never less of the box.
- Crop footage with `crop: "w:h:x:y"` at the 1000:720 aspect (a 1920x1080 recording: `1500:1080:<x>:0`).

## Timing

Each scene lasts the longest of: its minimum (hook 2.4 s, screen 4 s, footage 3.5 s, statement 3.5 s, CTA 5.5 s + 0.6 s hold), the voice plus 0.25 s lead (0.1 s on the hook) and 0.5 s tail, or the footage clip at up to 2x speed. Without generated narration, timing assumes 2.6 words per second.

## Audio

Music plays at about 18% between lines and ducks to about 7% under the voice with 8-frame ramps, fading in over 0.6 s and out over 1.5 s. The final mix is normalized to −16 LUFS integrated (true peak −1.5 dB) with a two-pass `loudnorm`.

## Safe area

The 1080x1920 layout keeps text out of the top 250 px and bottom 400 px, where Shorts and Reels draw their buttons and captions. The 1920x1080 layout has no overlay to avoid; YouTube's progress bar covers only the bottom edge, below the footnote.
