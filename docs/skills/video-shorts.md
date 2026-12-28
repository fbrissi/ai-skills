# video-shorts

Makes vertical 9:16 Shorts and Reels, or 16:9 long-form videos with chapters (spec `"format": "landscape"`, scene `chapter` titles; the render prints the `0:00 <title>` lines for the description), with Remotion: Piper or Azure AI Speech narration normalized to −16 LUFS, captions, real screenshots or recordings with pan and zoom, a ducked music bed from the project's Drive folder, an end card, and the voice and music credits for the description.

**Requires:** Node.js 22+, `ffmpeg`/`ffprobe`, and network for the first studio install. Piper (default) needs Python with `piper-tts` and network for the voice download; Azure AI Speech needs only network plus `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION`. Optional: Google Drive credentials for the music folder.

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Brief | theme, claims, call to action | from the plan |
| Voice | Piper voice id (`video.voice`), or `video.tts` with the engine (`piper` or `azure`) and the allowed voices, alternated between consecutive videos | `pt_BR-faber-medium` |
| Music | track from the profile's Drive folder | none |
| Campaign assets | the profile's `campaign_brief`: stock music, sound effects (`sfx`), and clips, hash-checked (`--assets` overrides the brief) | none |
| Music volume | `video.music.bed_volume` and `ducked_volume` (spec `music_volume: {bed, ducked}` overrides) | `0.18` and `0.07` |
| Story | `structure` and `pain` of the profile's `story` and `pains`; scenes `pain`, `turn`, `offer`, a kinetic hook, and `tone` | off |
| Profile | path | `docs/ai/social-content.md` |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/video-shorts reel about recurring invoices, 25 s` |
| Codex CLI | `$video-shorts redo the short with a shorter hook` |
| OpenCode | "use the video-shorts skill for this week's YouTube Short" |

## What it does

1. Writes a scene spec (a hook that shows a real screen or result in its first 2 s with the title over it, screen and footage steps with a `callout` or an animated `cursor` on the field they name, an optional statement, and a CTA with a button label, the link's domain, and an optional QR; subtitles are burned into every spoken scene; `format: "landscape"` gives a 16:9 tutorial); `render.mjs` refuses a CTA without button or domain, callouts outside the view, fake product UIs, missing files, zoom boxes or footage the 1000:720 screen frame would cut, boxes whose frame edges slice UI text (a pixel scan of the screenshot), and a product screen without the profile's `video.screen_disclaimer` when the profile sets it (it draws the line under every product screen; without the key it warns).
   Profiles with `story` or `pains` also get story scenes in any order: generic labeled illustrations (`repeat`, `choices`, `pile`, `thread`, `counter`), checked against the structure the spec cites, with text fit, safe areas, and contrast checked before the render.
2. `voice.mjs` generates one WAV per line with Piper or Azure AI Speech (`AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`), then the same silence trim, EQ, and loudnorm, and with `--usage <batch-dir>/usage.jsonl` logs the billable characters of each Azure call for the review issue's generation-cost comment; `render.mjs` renders 1080x1920 H.264 with the bundled studio and normalizes the mix to −16 LUFS.
3. `frames.mjs` extracts the first and last frame of every screen scene, full and cropped to the screen window, to check the edges by eye.
4. `credits.mjs` writes the Piper license chain (CC0 dataset, CC BY 4.0 base model; Azure prebuilt voices need no credit unless the profile adds one), the music credit, and with `--assets --spec` a line per campaign asset used, for the description; `synthetic_media` is set when supplied AI footage (Veo) is used.

## Side effects

Writes the MP4 under the batch's `media/` and caches in `.cache/video-shorts/`.

Part of the [social content flow](../social-content.md).
