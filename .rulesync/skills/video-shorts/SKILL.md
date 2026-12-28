---
name: video-shorts
description: >-
  Make vertical 9:16 Shorts and Reels, or 16:9 long-form tutorial videos with
  chapters, with Remotion from a scene spec: Piper TTS
  or Azure AI Speech narration normalized to -16 LUFS, captions, real product screenshots or
  recordings with pan and zoom, a music bed from the project's Drive folder
  with ducking, an end card, and the voice and music credits for the
  description. Use when a Reel, Short, long-form YouTube video, or short
  video is needed for Instagram, Facebook, YouTube, LinkedIn, or X, or the
  user asks to render or redo one.
---

# Video shorts

Script the scenes, generate the narration, render, watch the result, and hand the MP4 and its credits to the manifest.

## Inputs

- **Brief**: the item's theme, claims (with sources), the mechanism it shows (the creative brief's `Mechanism` line: the field, action, and result on a real screen), and call to action, from `social-content-plan` or the user.
- **Profile**: default `docs/ai/social-content.md`: `brand`, `video.tts` (engine and allowed voices) or `video.voice`, `video.length_scale` (Piper), `video.music`, `video.footnote`, `video.screen_disclaimer`, and the Voice section (pronunciation). When the profile's prose requires a line on product screens but `video.screen_disclaimer` is not set, stop and ask for it (in a non-interactive run, report it as a blocker); never type the line into the spec yourself.
- **Campaign brief**: when the profile sets `campaign_brief`, read it first: its requests and its `## Assets` (stock music, sound effects, and video clips the project chose, with license evidence; format in [references/campaign-assets.md](references/campaign-assets.md)). Use an asset when it fits the item, within the profile's rules (claims, blackout dates, and copy guard win); otherwise use the profile's music library and real screens. Never search for or pick stock assets yourself.
- **Screens**: real screenshots or recordings the project provides or captures (profile Sources), with fictitious data. Never generate a fake product UI with AI. Realistic AI footage (Google Flow/Veo clips) only when supplied by a person, as `footage` scenes with `"synthetic": true`; see the `flow-video-ad` skill to plan them (if it is not installed, ask for the finished clips).
- **Requirements**: Node 22+, `ffmpeg` and `ffprobe`, and network for the first `npm ci` of the studio. Piper (the default engine) needs Python with `piper-tts` (`PIPER_PYTHON`) and network for the voice download; Azure AI Speech (`video.tts.engine: "azure"`) needs only network and `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` in the environment (never print or commit the key).

Load [references/video-spec.md](references/video-spec.md) now for the spec format and the timing rules. Follow the `remotion-best-practices` skill when changing the studio in `assets/studio/`, and the `ffmpeg` skill for footage preparation, when they are installed.

## 1. Script

Write `<batch-dir>/specs/<item-id>.video.json` with the item's `voice` when the manifest item has one (assigned at planning; when `video.tts.voices` lists more than one voice, `voice.mjs` refuses a spec without it, and a voice outside the list): a 1.5–2.5 s `hook` that shows a real screen or the result (`image` or `video`; a hero screen that shows the mechanism's data, never a dialog, modal, toast, loading or empty state, or menu alone) from its first frames with its `title` over it (a text-only hook makes `render.mjs` warn), two to four `screen` or `footage` steps of the mechanism, each with a `callout` on the field or value it talks about or an animated `cursor` that points at it (a click on the final button is one step at most, never the hook) (zoom into the area with `focus` and `pan_to`), an optional `statement`, and a `cta` with the `button` label, the `url` domain of the item's link (on the profile's `site_domains`), and an optional `qr` image of the link. One short spoken sentence per scene (`voice`, burned in as captions on every scene, hook and CTA included; `say` rewrites words only for pronunciation). Prefer screenshots captured or cropped to the useful area (the panel or list the scene talks about, at the frame's 1000:720 aspect) over zooming into a full-page capture. Give each `screen` a `focus` box (and `pan_to`) with the frame's 1000:720 aspect that either spans the full screenshot width or puts every edge on empty background with a margin from any text or control: never put a box edge through a label, filter, sidebar item, or button. Crop `footage` to 1000:720 too. Total 15–45 s; Facebook Reels must stay within 3–90 s, YouTube Shorts within 180 s.

**Story videos**: when the profile sets `story` or `pains`, the item has a `structure` and a `pain` from the plan. Write the scenes in the order of that structure's beats (the plan lists the scene kinds of each beat), copy both ids to the top of the spec, and use the story scenes of the reference: a kinetic hook, `pain` with one generic `illustration` the pain lists, `turn`, real screens with `tone`, and `offer`. The structure decides the order, so the hook may be text and the video may start anywhere the profile says. Every illustration carries a visible label, names no one, and never imitates a product; the solution is always shown on real screens. Put only sourced prices, periods, and conditions in an `offer`.

**Long-form** (YouTube `video` items): set `"format": "landscape"` (1920x1080) and write a tutorial: a hook, then one section per step of the task the viewer searched for, each opening with a scene that has a `chapter` title (the first scene must have one), several `screen` or `footage` scenes per section, and a `cta`. Keep the total within the profile's `platforms.youtube.long_form.min_seconds` and `max_seconds`, and every chapter at least 10 s. Screens keep the same 1000:720 window, so boxes and crops follow the same rules. Run the `copy-guard` checker on the voice lines (`--text -`). If `copy-guard` is not installed, check them by hand for its rules: no em dashes, no "não é X, é Y" or "not X but Y", no engagement bait, no unsupported social proof, no result or savings promises.

## 2. Music

When the profile names a Drive folder, download the tracks once:

```bash
node <skill-dir>/scripts/drive.mjs download-folder --folder <video.music.drive_folder_id> --out .cache/video-shorts/music
```

With a campaign brief, download its assets instead (or as well); each file is checked against the brief's `sha256`:

```bash
node <skill-dir>/scripts/drive.mjs download-assets --assets <campaign_brief> --out .cache/social-assets [--kind music]
```

Pick a track listed in `video.music.tracks`, or a `music` asset of the brief, and set `music` in the spec. Sound effects (`sfx`, each a `sfx` asset, placed by scene and seconds) and stock clips (`footage` scenes whose `video` is a `video` asset; not product screens, labeled `Vídeo: <source>` by default) need the brief too; see [references/video-spec.md](references/video-spec.md). Stock assets are not AI-generated: they never set `synthetic`, `synthetic_media`, or `ai_audio`. Every track needs `license_url`, `evidence` (the Drive file id of the license evidence, such as the download page saved as PDF), and `sha256` of the file in the profile: `render.mjs` refuses music without them or whose file hash differs. A YouTube Short with music must stay at most 60 s. Without music, omit it.

The bed plays at `video.music.bed_volume` between narration lines (default `0.18`) and ducks to `video.music.ducked_volume` under the voice (default `0.07`). Both are gains greater than 0 and at most 1, and the ducked level must not be louder than the bed. A spec may override either for one video with `"music_volume": {"bed": 0.22, "ducked": 0.08}` (a missing key falls back to the profile, then the default). `render.mjs` refuses invalid levels before rendering, naming the key.

## 3. Narration and render

```bash
node <skill-dir>/scripts/voice.mjs --spec <spec> --profile docs/ai/social-content.md --usage <batch-dir>/usage.jsonl --item <item-id>
node <skill-dir>/scripts/render.mjs --spec <spec> --profile docs/ai/social-content.md --out <batch-dir>/media/<item-id>.mp4 [--assets <brief>]
```

With `--profile`, `render.mjs` and `credits.mjs` load the profile's `campaign_brief` (from the repository root); `--assets <brief>` overrides it.

`--usage` keeps the batch's generation-cost ledger: every Azure call appends one JSON line (`service: "azure-speech"`, `unit: "characters"`, `quantity`, `voice`, `spec`, `scene`, `item`, `at`, and `revision` when `--revision` is passed; otherwise `social-review` tags it with the revision it uploads). The quantity is the billable characters as Azure AI Speech counts them: every Unicode code point of the XML-escaped `say` or `voice` line sent inside `<voice>` (spaces, punctuation, and escapes such as `&amp;` count; the `<speak>` and `<voice>` tags do not), with Chinese, Japanese, and Korean characters counted twice. Unchanged lines are not synthesized and not logged; Piper is local and free and logs nothing. Always pass it inside a batch, also in adjust mode, so the review issue shows what each run spent. Another paid generator (an image, video, or TTS API) logs the same way with `appendUsage` from `social-manifest.mjs`.

`voice.mjs` synthesizes each line with the profile's engine: Piper downloads its voice (default `pt_BR-faber-medium`) into `.cache/video-shorts/models`; Azure calls the Speech REST API of `AZURE_SPEECH_REGION` (48 kHz WAV). Both get the same post-processing into one WAV per scene (silence trimmed, EQ, loudnorm −16 LUFS), and unchanged lines (same text, engine, voice, and speed) are skipped. `render.mjs` copies the studio template to `.cache/video-shorts/studio` (installing it once with `npm ci --ignore-scripts` from the bundled lockfile), renders 1080x1920 (or 1920x1080 for `landscape`) at 30 fps (H.264), normalizes the mix to −16 LUFS, and prints `{path, format, width, height, duration, chapters, chapter_lines, synthetic_media, ai_audio, ai_audio_engine, voice, music, assets}` (`assets`: the ids of the campaign assets used; `chapters`: `[{at, title}]` from the scenes' `chapter` titles; `chapter_lines`: the `0:00 <title>` lines for the description). It draws `video.screen_disclaimer` under every `screen` scene, every hook with a screen, and every `footage` scene that is not `synthetic`, in regular weight and smaller than the headline, and refuses to render when one lacks it, when a `callout` or `cursor` falls outside the view the camera settles on, when a `cta` lacks its `button` or `url` (or the url is off `site_domains`), when the profile lists `screens` and a screenshot is off the list or the hook's is not a `hero` screen, when the disclaimer does not fit one line, when a `focus` or `pan_to` box cannot be shown whole (the frame would cut its edges), when a frame edge slices UI content (it scans the screenshot's pixels along each edge inside the image and names the edge and the rows or columns it cuts; `--allow-cut-edges` skips the scan for a frame you checked by eye), or when footage is not cropped to the frame aspect. Add `.cache/` to `.gitignore`.

Then extract the first settled and the last frame of every screen and footage scene, full and cropped to the screen window:

```bash
node <skill-dir>/scripts/frames.mjs --video <batch-dir>/media/<item-id>.mp4 --props .cache/video-shorts/<spec id>.props.json --out .cache/video-shorts/frames/<spec id>
```

Story scenes (`pain`, `turn`, `offer`, a kinetic hook) come out as full frames at the start, middle, and end: check that no text is cut or covered, the label is readable, and no frame is empty. Open every `*-screen.png` and read its four edges: no word, filter, sidebar item, or button may be cut (a "Perí" where the screen says "Período" is a cut). The pixel scan checks only the start and end boxes and can miss low-contrast text, so this look is required. Also check that the hook shows the real screen or result in its first 2 s (a kinetic story hook: its words and illustration), the callout or cursor lands on the field the narration names, captions on every spoken scene inside the safe area, the right screen in focus, the CTA button and domain matching the item's link, and the screen disclaimer under every product screen. Fix the spec (or recapture the screenshot cropped to the useful area) and render again.

## 4. Credits and manifest

```bash
node <skill-dir>/scripts/credits.mjs --profile docs/ai/social-content.md --voice <voice> --music <track file> [--lang pt-BR] [--spec <spec>] [--no-music] [--assets <brief>]
```

Put the output in the item's `credits` (it is appended to the caption or description). Pass the same spec, and `--no-music` when the render had it, so the credits match what the render used: with a campaign brief and `--spec`, it adds a line for every campaign asset the video uses (the asset's `credit`, or `<Kind>: "title", author (source, license).`); record the render's `assets` ids in the item's `notes`. Piper voices always get their license credit; Azure prebuilt voices get none unless the profile has `video.voice_credits.<voice>`, so the output can be only the music line or empty (then leave `credits` null). Add the MP4 to `media` with `kind: "video"`, `width`, `height`, `duration`; set `synthetic_media`, `ai_audio` (true whenever narration was generated; Meta's AI label and LinkedIn's disclosure depend on it), `ai_audio_engine` and `voice` (the next batch alternates from this voice), and `music` (the license entry) from the render output, and `spec` to the spec path. For a long-form video, put `chapter_lines` in the description (YouTube needs the first at `0:00`, at least three, each at least 10 s; `validate` checks them) and write the title for search intent: the words a viewer types for the task, first, within 100 characters, with no clickbait. For YouTube, also render a thumbnail with `image-cards` (`yt-thumbnail`; long-form videos require one); if it is not installed, extract a clear frame of the video as a 1280x720 JPEG (`ffmpeg -ss <t> -i <mp4> -vf "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720" -frames:v 1 thumb.jpg`) or leave `thumbnail` empty.

## Output

```text
Video: <item-id> <duration> s <1080x1920 | 1920x1080> (<path>)
Chapters: <n, or none>
Voice: <engine> <voice> | Music: <track or none> | Assets: <ids or none> | Synthetic media: <yes/no>
Credits: added to <item-id>
```
