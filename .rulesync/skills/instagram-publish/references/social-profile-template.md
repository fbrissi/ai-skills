# Social content profile

Copy this template to `docs/ai/social-content.md` in your repository and fill it in. Every social content skill and agent reads it (`social-content-plan`, `copy-guard`, `image-cards`, `video-shorts`, `social-review`, the publishers, and the `facebook-content`, `instagram-content`, `youtube-content`, `linkedin-content`, `x-content`, and `threads-content` agents). The prose sections are the context for writing; the JSON block under `## Parameters` is read by the scripts, so keep it valid JSON.

Facts in this file are the only claims the agents may make. Anything not here, or not in a source listed here, is not said.

````markdown
# Social content: <Project>

## Audience
<who reads the posts: segments, their problem, the words they use>

## Goal
<what a post should make the reader do: visit, sign up, learn; one primary goal>

## Offer
<the current offer, with dates and conditions, and its source; or "none">

## Allowed claims
Each claim with its source (a file path in this repository or a URL). Agents use only these.
- <claim> (source: <path or URL>)

## Strengths to feature
The product's strengths, ranked (most important first). Every item's creative brief names one strength and states its mechanism; a batch gives each strength at least its minimum share, in rank order. The mechanism is one concrete sentence: subject + verb + result, what the product actually does (not a benefit such as "more agility"), and its source is a file or URL that shows it.

| Rank | Id | Strength | Mechanism | Source | Min share per batch |
|---|---|---|---|---|---|
| 1 | <kebab-case id> | <strength in the reader's words> | <subject + verb + result, for example "a recorrência emite a nota do mês com o valor do contrato"> | <path or URL> | <for example 1 item, or 30%> |

## Forbidden claims
- <for example: numbers of customers, testimonials, savings, "the only", results the product does not guarantee>

## Sources
Files and URLs agents may read for facts and for screenshots: <paths, URLs>.
Real product screens for images and videos: <folder of screenshots or recordings with fictitious data, and how to capture new ones>. Never generate product UIs with AI.

## Calendar hooks
Dated events worth a post, each with its source (they also go in Parameters):
- <YYYY-MM-DD>: <hook> (source: <URL>)

## Voice and style
<tone, person (você/tu, we/I), words to prefer and avoid, pronunciation notes for narration ("say" spellings)>

## Brand
The creative context for copy and images (`social-content-plan`'s creative method). Ground every line in the product and the audience; claims still come only from Allowed claims.

### Positioning
<one or two sentences: for whom, what job the product does in their month, and how it differs from the alternative they use today, without unsupported comparisons>

### Personality
<three to five traits with what each means in copy, for example "direct: one idea per post, plain verbs">

### Audience pains in their words
- <a sentence a reader would actually say about a recurring moment ("todo fim de mês eu emito as mesmas notas"), with the segment>

### Messaging pillars
- <pillar>: <what it says, the allowed claims behind it>

### Copy examples
Good (imitate the moves, never reuse the sentences):
- <example caption or headline, with why it works>

Bad (never write like this):
- <example, with what is wrong: product-description sentence, feature list, generic benefit, repeated template>

### Visual direction
<how cards and videos look: which screens to show and how to crop them, which field or button to highlight for each strength, required labels (for example "Tela real · dados fictícios") and disclaimers, composition rules; text-only cards (no screen) only when `cards.text_only` allows them>

### Visual QA
Extra checks `social-review` adds to its built-in visual QA checklist for every item (one per bullet, as P1, P2, …; omit the section when there are none):
- <for example: no real customer data and no AI-generated product UI on any screen>

## Parameters

```json
{
  "project": "<Project>",
  "language": "pt-BR",
  "timezone": "America/Sao_Paulo",
  "batches_dir": "social/batches",
  "campaign_brief": "<optional: docs/ai/campaigns/<campaign>.md>",
  "site_domains": ["example.com"],
  "utm": { "source": "{platform}", "medium": "social", "campaign": "organic-{theme}" },
  "blackout_dates": [{ "date": "2026-12-25", "reason": "Natal" }],
  "calendar_hooks": [{ "date": "2026-12-01", "hook": "<hook>", "source": "<URL>" }],
  "brand": {
    "colors": { "background": "#f5f7fa", "ink": "#14213d", "primary": "#2d5bab", "on_primary": "#ffffff", "accent": "#2a7d45", "muted": "#4a5d78" },
    "font": { "family": "<Brand Sans>", "files": [{ "path": "<path/to/font.woff2>", "weight": "100 900" }] },
    "logo": "<path/to/logo.svg>",
    "footer": "example.com"
  },
  "screens": [
    { "id": "<kebab-case id>", "path": "<docs/screens/recorrencia-form.png>", "role": "hero", "kind": "form", "shows": "<what data the screen shows, for example the recurrence form with the contract value filled>", "strengths": ["<strength id>"] },
    { "id": "<confirm-dialog>", "path": "<docs/screens/confirmar-emissao.png>", "role": "step", "kind": "dialog", "shows": "<confirmation of the batch issue>" }
  ],
  "story": {
    "structures": {
      "problem-first": { "beats": ["hook", "pain", "turn", "solution", "offer"], "weight": 3 },
      "question-answer": { "beats": ["hook", "solution", "cta"], "weight": 1, "formats": ["photo", "short"] }
    },
    "beats": { "proof": { "scenes": ["screen", "statement"] } },
    "selection": { "order": "priority", "max_share_per_pain": 0.34, "repeat_after_days": 14 },
    "illustration_label": "<optional: label under every illustration, for example Ilustração · dados fictícios>"
  },
  "pains": [
    { "id": "<kebab-case id>", "statement": "<the problem in the reader's words>", "audiences": ["<segment>"], "strengths": ["<strength id>"], "priority": 1, "illustrations": ["repeat"], "source": "<path or URL that shows the pain is real>" }
  ],
  "social_memory": { "drive_folder": "<Project>/memory", "confirm_items": 5, "confirm_lift": 1.1, "expire_weeks": 8, "explore_share": 0.3 },
  "social_results": { "paid_reads": [], "conversions": "<optional: docs/ai/social-conversions.json>" },
  "cards": { "text_only": "never", "disclaimer": "<optional: line drawn under every card screenshot, for example Tela real · dados fictícios>" },
  "copy_guard": {
    "forbidden": [{ "pattern": "\\b<TERM>\\b", "reason": "<why and what to say instead>" }],
    "disable": [],
    "max_hashtags": { "instagram": 5, "x": 1, "threads": 1, "default": 3 },
    "max_emoji": 3,
    "allowed_numbers": [],
    "banned_headlines": ["<a headline that must never come back, for example an example headline of an old brief>"],
    "headline_history": 4,
    "headline_overlap": 0.8,
    "max_corrections": 3
  },
  "review": {
    "label": "marketing-content",
    "drive_root": "<Project>",
    "drive_share": true,
    "commands": { "adjust": "/adjust", "approve": "/aprove", "publish": "/publicar", "republish": "/republicar" }
  },
  "platforms": {
    "facebook": { "enabled": true, "days": ["mon", "tue", "wed", "thu", "fri"], "times": ["12:30"], "per_batch": 5, "scheduled": true, "visibility": "public", "formats": ["photo", "post"], "images": true, "video": false },
    "instagram": { "enabled": true, "days": ["mon", "wed", "fri"], "times": ["12:00"], "per_batch": 3, "formats": ["photo", "carousel"], "images": true, "video": false, "stories_with_feed": false, "media_prefix": "marketing/instagram/{date}/{id}/" },
    "youtube": { "enabled": true, "days": ["thu"], "times": ["18:00"], "per_batch": 1, "scheduled": true, "visibility": "public", "formats": ["short", "video"], "video": true, "long_form": { "days": ["tue", "fri"], "times": ["10:00"], "per_batch": 2, "min_seconds": 180, "max_seconds": 600 }, "category_id": "28", "playlist_id": null, "made_for_kids": false, "paid_product_placement": false },
    "linkedin": { "enabled": true, "publishing": "manual", "days": ["tue", "thu"], "times": ["09:00"], "per_batch": 2, "formats": ["photo", "post"], "images": true, "video": false, "ai_disclosure": null },
    "x": { "enabled": false, "days": ["mon", "wed", "fri"], "times": ["11:00"], "per_batch": 3, "formats": ["post", "photo"], "images": true, "video": false, "link_in_reply": true },
    "threads": { "enabled": false, "days": ["tue", "thu"], "times": ["12:00"], "per_batch": 2, "formats": ["post", "photo"], "images": true, "video": false, "media_prefix": "marketing/threads/{date}/{id}/" }
  },
  "costs": {
    "prices": {
      "azure-speech": { "unit": "characters", "per_million_usd": 16, "voices": { "pt-BR-Macerio:DragonHDLatestNeural": 30 }, "note": "<price page and date you copied it>" }
    }
  },
  "video": {
    "voice": "pt_BR-faber-medium",
    "length_scale": 0.92,
    "music": {
      "drive_folder_id": "<Drive folder id with the tracks>",
      "bed_volume": 0.18,
      "ducked_volume": 0.07,
      "tracks": [{ "file": "city-sunshine.mp3", "title": "City Sunshine", "author": "Kevin MacLeod", "source": "FreePD", "license": "CC0", "license_url": "<URL of the license or the track page>", "evidence": "<Drive file id of the saved license page or receipt>", "sha256": "<sha256 of the mp3: shasum -a 256 city-sunshine.mp3>" }]
    },
    "footnote": "<for example: Telas reais com dados fictícios>",
    "screen_disclaimer": "<required line under every product screen, or omit; for example: Alíquotas e tributação: informadas por você ou pelo seu contador.>"
  }
}
```
````

## Field notes

- `campaign_brief`: optional path (from the repository root) to the current campaign's brief: free-text requests plus an `## Assets` section listing the stock music, sound effects, photos, and video clips the project chose, with Drive ids, license evidence, and SHA-256 (format in the `campaign-assets.md` reference of `social-content-plan`, `image-cards`, and `video-shorts`). The agents read it first, follow its requests within this profile's rules (claims, blackout dates, and the copy guard always win), use its assets when they fit, and fall back to `video.music.tracks` and real screens otherwise. Omit it when there is no campaign.
- Strengths to feature: the ranked table above. `Id` is what each item's creative brief cites as `Strength: <id>`; `Mechanism` is the sentence the copy states and the media shows (the field, button, or result on a real screen); `Min share per batch` is a count of items or a percentage of the batch. The plan fills the batch in rank order before a lower strength repeats, and the batch pass keeps the same strength and mechanism, and any headline, from repeating across platforms in one week.
- `### Visual QA` (under Brand): each bullet is a check `social-review` runs on every item's media after its built-in ones and reports as its own column (P1, P2, …) in the visual QA comment of the review issue.
- `screens`: the real screens the media may show. Without it, the plan warns that main images are picked by hand, and the renders refuse only main images whose file name marks a transient capture (dialog, modal, toast, confirm, menu, button, loading, empty, success). `role` is `hero` (may be the main image of a card, a carousel cover, a story, or a video hook) or `step` (only later carousel slides and video steps); `kind` is `form`, `list`, `catalog`, `result`, `dashboard`, or `detail` for screens that show data, and `dialog`, `modal`, `toast`, `loading`, `empty`, or `menu` for transient ones, which can only be `step`; `shows` says what data is on it; `strengths` lists the strength ids it proves. `path` is relative to the repository root, exactly as specs reference it. The plan lists them for the briefs, and `image-cards` and `video-shorts` refuse an image off the list or a non-hero main image.
- `copy_guard.banned_headlines`, `copy_guard.headline_history` (default 4), and `copy_guard.headline_overlap` (default 0.8): `copy-guard` fails a headline whose words overlap by that share with a banned headline, with example text of this profile or the campaign brief, with a headline of the last `headline_history` batches of any platform under `batches_dir`, or with another headline of the batch.
- `copy_guard.max_corrections` (default 3, from 0 to 10): how many times the agent may correct a rejected item in the same run before the item is left out of the batch and listed in the review.
- `cards`: optional. A profile without it renders as `{ "text_only": "never" }` with no disclaimer, so every card needs a screenshot or photo; add `"text_only": "educational"` before upgrading if the project posts educational text-only cards.
- `story` and `pains`: optional, and without both nothing changes. With either, the plan gives each slot a pain, the strength that answers it, and a structure, and `video-shorts` accepts story scenes (`pain`, `turn`, `offer`, kinetic hook, `tone`).
- `story.structures`: any names, any order and number of beats. `weight` (default 1) is how often a structure is used against the others; `formats` limits it to item types. Without it, one structure is used: `problem-first`.
- `story.beats`: your own beats, or other scene kinds for a known beat (`hook`, `pain`, `turn`, `solution`, `proof`, `offer`, `cta`). `scenes` lists the kinds that may play it: `hook`, `screen`, `footage`, `statement`, `cta`, `pain`, `turn`, `offer`.
- `story.selection`: `order` is `priority` (lowest `priority` first), `least-recent` (the pain unused for longest first), or `performance` (what the learnings of `social_memory` show to work, plus a share of new ideas; without learnings, the same as `priority`, with a notice); `max_share_per_pain` is the largest share of a batch one pain may take (always at least one item); `repeat_after_days` the days before a pain returns on any platform. When the catalog is too small for them, the plan relaxes them and says so. `spread_platforms` (default `false`): `true` varies the pains across platforms generated at the same time, which cannot read each other's batch: each plan first works out the enabled platforms listed before it in `platforms`, in that order. Run them with the same start date, `--previous`, and `--learnings`.
- `social_memory`: optional, and without it nothing changes. A Drive folder where the agents keep what worked, for competitors and for us (format in the `social-memory.md` reference of `competitor-watch` and `social-content-plan`). `drive_folder` (required) is a path under My Drive, created by the script. `confirm_items` (default 5) is how many ranked items confirm a learning; `confirm_lift` (default 1.1, a number above 1) how far above the median it must be, so chance alone rarely confirms one; `expire_weeks` (default 8) how many weeks without a confirmation expire it; `explore_share` (default 0.3) the share of slots that try a new idea when `story.selection.order` is `performance`. Learnings change angle, structure, format, and timing only: never a claim, the offer, the brand, or a copy guard rule.
- `social_results`: optional settings of `social-results`, which reads the metrics of our own published posts into `social_memory`. `paid_reads` (default `[]`) lists the platforms whose reads are charged and may be made anyway (`["x"]`: X charges for every post read). `conversions` (default none) is a JSON file the project writes with counts per campaign and week; names, e-mails, and ids of people are refused.
- `story.illustration_label`: the visible label of every illustration whose scene or card sets none.
- `pains`: the problems the product answers. `strengths` (ids of the Strengths to feature table, at least one) and `source` are required; `audiences` is matched against `platforms.<p>.audiences`; `priority` 1 comes first; `illustrations` limits how it may be drawn (`repeat`, `choices`, `pile`, `thread`, `counter`). List every problem the product solves, so the batches vary; the agents never use a pain that is not here.
- `platforms.<p>.audiences`: optional segments the platform speaks to; pains for other segments are not planned there.
- `cards.problem`: `true` lets `image-cards` render the `problem` template (a pain, its illustration, an offer chip, and a button, with no screenshot) and the `tone: "problem"` card (a pain over the real screen that answers it). Default off.
- `cards.min_shot_scale` (default 0.6) and `video.min_screen_scale` (default none; a number, or `{ "portrait": 0.8, "landscape": 0.5 }`): the smallest a screen may be drawn against its source pixels, so its text reads on a phone. For captures at 2x, 0.8 keeps 14 px text at about 22 px.
- `cards.callout_dim` (default 0.28) and `video.callout_dim` (default 0.3): how dark the screen gets around a callout, from 0 to 0.6.
- `brand.colors.alert`: optional highlight of the problem tone (default `#ff8a5c`).
- `cards.text_only`: when `image-cards` may render a card with no screenshot or photo (a statement, cover, or story of text): `"never"` (default) or `"educational"` (only cards marked `"educational": true`, for educational topics such as a rule or a date that has no product screen). `cards.disclaimer`: an optional line `image-cards` draws under every card screenshot, in regular weight and smaller than the headline (a card's own `disclaimer` overrides it).
- `utm`: `{platform}` and `{theme}` are filled per item; every link to a `site_domains` host carries `utm_source`, `utm_medium`, and `utm_campaign`, with the UTM before any `#anchor`.
- `blackout_dates` and `calendar_hooks`: list holidays and events yourself; nothing is assumed from a calendar library.
- `platforms.<p>.days`: `mon`…`sun`; `times`: `HH:MM` in `timezone`; `per_batch`: most items per batch; `formats`: item types to rotate.
- `platforms.instagram`, `platforms.linkedin`, `platforms.x`, and `platforms.threads`: always published by the consumer's cron (no scheduling APIs). `media_prefix` is the bucket key prefix (`{date}`, `{id}`; Instagram and Threads).
- `platforms.<p>.publishing`: `"api"` (default) or `"manual"`. Manual platforms are planned and reviewed the same way, but the publisher (run with `--profile`) writes a ready-to-paste package per due item (final text, link with UTM, media files) for the workflow to deliver to a person, instead of calling the API; use it while API access is pending (for example LinkedIn's Community Management API).
- `platforms.youtube.long_form`: optional long-form (16:9) cadence besides the Shorts of `days` and `times`: `days`, `times`, `per_batch`, and the length bounds `min_seconds` and `max_seconds` (checked by `validate --profile`). List `video` in `formats` too.
- `platforms.x.link_in_reply`: `true` sends each X item's link in a self-reply instead of the post (X charges more for posts with a URL). X posts fit 280 characters (each link counts 23); Threads posts 500. `copy_guard.max_hashtags` per platform caps their hashtags.
- `review.commands`: the review-issue comment commands, each optional with these defaults: `adjust` (`/adjust <id>: <change>`), `approve` (`/aprove`), `publish` (`/publicar <id>`: publish that approved item now, the publisher's `--item <id>`), and `republish` (`/republicar <id>`: publish an item already out again, `--item <id> --repeat`). The workflows read them; only comments from people with write access count.
- `review.drive_root`: the Drive folder of the batches. Each generate run gets `<drive_root>/<Platform>/<YYYY-MM-DD HH-mm>/` (the run's creation time in `timezone`) with a `README.md` and one subfolder per publish date; adjust revisions reuse the batch's run folder.
- `video.music.drive_folder_id`: a Drive folder whose tracks the app can see (uploaded with `drive.mjs upload`, since the `drive.file` scope only sees app-created files), or a public folder read with `GOOGLE_API_KEY`. Every track used must be listed in `tracks` with its license, `license_url`, `evidence` (Drive file id of the license evidence) and `sha256`; `video-shorts` refuses a track without them or whose file hash differs, and the review issue links the evidence.
- `video.music.bed_volume` and `video.music.ducked_volume`: optional music levels (gain in (0, 1]) between narration lines and under the voice; defaults 0.18 and 0.07, and `ducked_volume` must not exceed `bed_volume`. A video spec can override them with `music_volume: {bed, ducked}`.
- `costs.prices`: optional USD prices of the paid generation tools, keyed by the ledger `service` (today `azure-speech`): `unit` (the billed unit, `characters`), `per_million_usd` (service default), and `voices` (`{<voice>: <USD per million>}` overrides, for example HD voices). Copy them from the provider's price page; the review issue's "Custos de geração" comment and the run README estimate from them, and a missing price shows "preço não configurado" instead of a guess. Only generation tools count: no AI tokens, subscriptions, or infrastructure.
- `copy_guard.allowed_numbers`: numeric claims allowed besides those in Offer, Allowed claims, and Calendar hooks, written with the word that follows the number (`"50 números"`); a bare `"30"` allows the number in any context. `copy-guard` flags every other number in digits.
- `video.screen_disclaimer`: a line `video-shorts` draws under every product screen (screenshots and real recordings), at most 80 characters; when set, the render stops when a product screen lacks it. Optional: without it product screens render bare with a warning. `video.footnote` is the small line near the bottom of screen scenes when the spec has none.
- `video.tts`: optional; without it narration uses Piper with `video.voice`. `engine` is `piper` (default) or `azure` (Azure AI Speech, needs `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION`); `voices` lists the allowed voice ids (a spec's `voice` must be one of them); more than one voice requires `rotation: "alternate"` (anything else is rejected), and then the plan assigns voices in publish order so consecutive videos of a platform never share one. Azure example: `{ "engine": "azure", "voices": ["pt-BR-Macerio:DragonHDLatestNeural", "pt-BR-FranciscaNeural"], "rotation": "alternate" }`. `video.length_scale` applies to Piper only.
- `video.voice_credits.<voice>.<pt|en>`: credit text for a Piper voice other than `pt_BR-faber-medium` (required), or for an Azure voice (optional: Azure prebuilt voices get no credit line without it).
