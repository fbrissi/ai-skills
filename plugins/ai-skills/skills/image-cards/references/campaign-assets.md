# Campaign brief and assets

A campaign brief is a Markdown file in the project (for example `docs/ai/campaigns/<campaign>.md`) that the profile points to with `campaign_brief` in its Parameters. It says what the campaign wants (free text: theme, moments, requests) and, in its `## Assets` section, lists the stock assets the project chose for it: music, sound effects, photos, and video clips, already saved in Google Drive with their license evidence and SHA-256. The project decides which provider and which files; the skills never search for, pick, or prefer a provider. They use what the brief lists, when it fits the item.

The profile still wins: Allowed and Forbidden claims, blackout dates, the copy guard, and the "real screens only" rule for product UI apply to everything the brief asks for. A stock photo or clip never stands in for a product screen.

## Assets block

The `## Assets` section holds one ```json block (any other block in the file is ignored). A plain `.json` file with the same object works too.

```json
{
  "version": 1,
  "drive_folder_id": "<Drive folder of this campaign's assets>",
  "assets": [
    {
      "id": "easy-baby",
      "kind": "music",
      "file": "easy-baby.mp3",
      "drive_file_id": "<Drive file id>",
      "title": "Easy Baby",
      "author": "GreenRocketAudio",
      "source": "Pixabay",
      "source_url": "https://pixabay.com/music/...",
      "license": "Pixabay Content License",
      "license_url": "https://pixabay.com/service/license-summary/",
      "evidence": "<Drive file id of the saved license evidence>",
      "sha256": "<64 lowercase hex>",
      "content_id": false,
      "use": "free text: where and how the campaign wants it used",
      "credit": "optional explicit credit line"
    }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `version` | yes | `1` |
| `drive_folder_id` | no | the campaign's Drive folder, for people |
| `id` | yes | kebab-case, unique in the brief; recorded in the item notes |
| `kind` | yes | `music`, `sfx` (sound effect), `photo`, or `video` (stock clip) |
| `file` | yes | plain file name (no folders): the name it is downloaded as and matched by |
| `drive_file_id` | yes | Drive file id of the asset |
| `title`, `author`, `source`, `license` | yes | for the credit line |
| `license_url` | yes | http(s) URL of the license |
| `source_url` | no | http(s) URL of the asset page |
| `evidence` | yes | Drive file id of the saved license evidence (page as PDF, receipt) |
| `sha256` | yes | SHA-256 of the file (`shasum -a 256 <file>`) |
| `content_id` | yes | `true` when the track is registered with YouTube Content ID; such an asset is refused, since it would claim the video |
| `use` | no | what the campaign wants it for |
| `credit` | no | credit line used as is instead of the generated one |

Validation lists every error and stops: a missing field, an unknown `kind`, a duplicate `id`, a `file` with folders, two assets with the same `file` (case-insensitive), a `drive_file_id` or `evidence` that is not a Drive id (letters, digits, `_`, `-`), a non-URL `license_url`, a `sha256` that is not 64 lowercase hex characters, and any `content_id: true`.

```bash
node <skill-dir>/scripts/social-assets.mjs validate --assets <brief> [--kind music|sfx|photo|video]
```

## Download

```bash
node <skill-dir>/scripts/drive.mjs download-assets --assets <brief> [--out .cache/social-assets] [--kind <kind>]
```

(`drive.mjs` ships with `video-shorts` and `social-review`.) It downloads each asset by `drive_file_id` to `<out>/<file>`, keeps a cached file whose hash matches, and stops when a download's SHA-256 differs from the brief (deleting it). It needs the same Drive credentials as the rest of `drive.mjs` (`GOOGLE_DRIVE_*` for files the app uploaded, or `GOOGLE_API_KEY` for a public folder).

## Use

`render.mjs`, `credits.mjs`, and `render.sh` load the profile's `campaign_brief` (resolved from the repository root) when given `--profile`; `--assets <brief>` overrides it. Without a brief, sound effects and card photos are refused.

- **Music** (`video-shorts`): a spec `music` whose file name matches a `music` asset is accepted with that asset's license evidence besides the profile's `video.music.tracks`.
- **Sound effects** (`video-shorts`): the spec's `sfx` list; every file must be a `sfx` asset, so sound effects need `--assets`.
- **Stock clips** (`video-shorts`): a `footage` scene whose `video` is a `video` asset. It is not a product screen: no screen disclaimer, and its label defaults to `Vídeo: <source>` (`Video: <source>` in English).
- **Photos** (`image-cards`): a card's `photo`, as a full-bleed background under a brand overlay or as the illustration where a screenshot would go .

Every local file is checked against its `sha256` before rendering. Stock assets are not AI-generated: they never set `synthetic_media` or `ai_audio`. `credits.mjs --spec <video.json>` (with `--no-music` when the render had it) adds a line for each asset a video uses (`credit`, or `<Kind>: "title", author (source, license).`); cards carry a small `Foto: <author> / <source>` chip.
