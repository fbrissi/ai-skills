# Social memory

What the social agents learned, kept between runs in a Google Drive folder. It exists only when the profile's Parameters set `social_memory`; without it, nothing here applies. `scripts/social-memory.mjs` is the only way to read or write it: never edit its files by hand and never write a learning yourself.

```text
<drive_folder>/
  competitors/2026-W48.json    one weekly file per ISO week, append-only
  own-results/2026-W48.json    the same format, for our own published posts
  learnings.json               rebuilt from the weekly files; the only learnings the planner reads
  experiments.json             the new ideas each plan tried
  brief.json, brief.md         the latest competitive brief
  competitors/2026-W48.brief.json, .brief.md    the last brief of each week, next to its weekly file
  registry.json                the competitor registry of the discovery
```

It uses the same OAuth variables as the batches (`GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN`, scope `drive.file`: the app sees only the files it created, so let the script create the folder).

## Commands

| Command | Does |
| --- | --- |
| `config --profile <md>` | the settings with defaults |
| `record --profile <md> [--file <weekly.json>]` | appends a weekly file; `kind` and `week` come from the file. Default file: `<output_dir>/latest-memory.json`, which the competitor watch writes |
| `rebuild --profile <md> [--week YYYY-Www] [--now ISO]` | rebuilds `learnings.json` from every weekly file up to the week (default: the current one in the profile's time zone) |
| `learnings --profile <md> [--out <file>] [--now ISO]` | downloads the learnings for the planner, or prints them without `--out`; `warnings` says when they are more than a week old. It deletes an older `<file>` first, so a failed read never leaves stale learnings |
| `experiments --profile <md> --manifest <manifest.json>` | records the batch items marked `selection: "explore"` |
| `push --profile <md>` | saves `<output_dir>/latest.json` and `latest.md`, and `<output_dir>/competitors.json` unless `discovery.enabled` is false |
| `pull --profile <md> [--only brief,registry,learnings]` | downloads them to the paths the skills read: the brief to `<output_dir>/latest.{json,md}` and to `competitive_brief` (with its `.json` twin) when it is another path, the registry to `<output_dir>/competitors.json`, and the learnings to `.cache/social-memory/learnings.json`. Default: all three |

Each prints one JSON object with `command`, `status`, and, when something was not done, `reason`. Reasons and `warnings` also go to stderr:

| Status | Meaning |
| --- | --- |
| `ok` | done; the memory changed, or was read |
| `unchanged` | done; there was nothing new to write |
| `disabled` | the profile sets no `social_memory` |
| `missing` | the memory has no such file yet |
| `unavailable` | it could not be read or updated (credentials, network, permissions, a file that is not valid, or two files or folders with one name); nothing was overwritten |
| `conflict` | `push` only: the memory has a newer brief, or a registry the local one does not continue; it was kept |
| `kept` | `pull` only: the local file is newer, or a person wrote it; it was kept |
| `incomplete` | `rebuild` only: a weekly file could not be used (named in `warnings`), so the existing `learnings.json` was kept. Fix or remove that file and rebuild. A damaged file older than twice `expire_weeks` cannot change an active learning: it is skipped with a warning, and the status stays `ok` or `unchanged` |

| Exit code | When |
| --- | --- |
| `0` | `ok`, `unchanged`, `disabled`, `missing`; and always for `learnings` and `pull`, because a run goes on without them |
| `1` | invalid profile or input file |
| `2` | usage error |
| `3` | `record`, `rebuild`, or `experiments` ended `unavailable` or `incomplete`, or a part of `push` ended `unavailable`, `conflict`, or `missing` (no local file to save): that write did not happen. An agent reports it and goes on; a workflow can fail or alert on it |

`push` and `pull` handle each part on its own and report it in `parts` (`brief`, `registry`, `learnings`: `status`, `reason`, and the `files` or `paths` written). The top `status` is the worst of them: `unavailable`, `conflict`, `missing`, `ok`, `kept`, `unchanged`. They check every file before writing it, in both directions: valid JSON of the right shape, at most 5 MB, and a Markdown brief with the date of its JSON.

- `push` never replaces a file of the memory that is damaged or duplicated: fix or remove it in Drive first. A registry is saved only when its `history` includes the saved one, so a run that started without it cannot erase what was known.
- `pull` never deletes a local file, and replaces one only with a valid file that is not older. It never writes to Drive.
- Paths come only from the profile and the names above, relative to the directory the script runs in (the repository root).

## In a workflow

The agent needs no `GOOGLE_DRIVE_*` variable for the memory when steps without the agent run the script around it:

| Job | Before the agent | After the agent |
| --- | --- | --- |
| Competitor watch | `pull --only registry` | `record`, `rebuild`, `push` |
| Content generation | `pull --only brief,learnings` | `experiments --manifest <manifest>` for each batch |

Without `GOOGLE_DRIVE_REFRESH_TOKEN`, `learnings --out <file>` keeps a valid file that `pull` already wrote and reports `ok` with `pulled: true`.

Run one writer at a time (for example a `concurrency` group): two runs writing the same file at once can lose one's items.

## Weekly file

```json
{
  "schema_version": 1,
  "kind": "competitors",
  "week": "2026-W48",
  "items": [
    {
      "id": "instagram:17900",
      "account": "Acme",
      "network": "instagram",
      "format": "reel",
      "url": "https://www.instagram.com/reel/AAA/",
      "published_at": "2026-11-25T15:00:00Z",
      "measured_at": "2026-11-27T15:00:00Z",
      "metrics": { "likes": 140, "comments": 12, "views": 3200 },
      "pain": "month-end",
      "structure": "problem-first",
      "anatomy": { "hook_type": "question", "pain": "...", "turn": "...", "demonstration": "...", "offer": null, "call_to_action": "...", "length": "30 s" }
    }
  ]
}
```

- `kind` is `competitors` or `own-results`. `id`, `network`, `format`, `measured_at`, and `metrics` are required; `account` too for competitors. Other properties are kept as they are.
- `week` is the ISO week of the measurement. The same post may be in several weeks (measured again later); the learnings count it once, with its latest measurement, unless that one lacks a metric the one before had.
- A metric the source does not return is absent or `null`, never `0`.
- `pain` and `structure` are ids of the profile's `pains` and `story.structures`, or `null`.
- For our own posts, use `<platform>:<manifest item id>` as `id`, the same id `experiments.json` uses. Only ids of the form `<source>:<native id>` (letters, digits, `.`, `_`, `-`) are listed as evidence.
- Our own posts are read twice, 7 and 28 days after publication, by the `social-results` skill. Both readings keep the same `id` and are told apart by `reading_days`; they are taken more than a week apart, so each is in the weekly file of its own week and the first is never changed. The learnings count the post once, in the week it was published, with the 28-day reading, or with the 7-day one while the later lacks a metric it had (for example a click count the platform stops giving).
- Items of `own-results` also have `batch_id`, `theme`, `slot`, `strength`, `selection`, `learnings` (the ids the item followed), `comparison` (the lift at the time of the reading, against readings of the same age), and `conversions` (a count of the item's whole campaign, never part of the lift).
- Never store media, captions, excerpts, or personal data: links, counts, ids, and our own words only.
- Append-only: recording a week again adds the items it lacks. A recorded item never changes, except that an empty `pain`, `structure`, or `anatomy` is filled in. Recording the same input twice changes nothing.

## Ranking

Each item is compared with the median of the same account, network, and format:

1. Each metric is divided by the share a post has at that age (half of its engagement in 2 days; a post younger than 1 day counts as 1 day old), so a new post is not penalized.
2. Each metric is divided by the group's median of that metric, among the items that have it. The `lift` is the median of those ratios: `1.5` is one and a half times the group's usual result.
3. A group with fewer than 5 items for a metric is a small sample: marked `small_sample` in the brief and never used as evidence of a learning.
4. An item without metrics, publication date, or account has no lift (`lift: null` with the reason). It is never ranked as zero.

The learnings compare items across weeks, with the ones published less than `expire_weeks` weeks apart, so small weekly groups add up and an account's growth does not count as a result.

## Learnings

```json
{
  "schema_version": 1,
  "week": "2026-W48",
  "thresholds": { "confirm_items": 5, "confirm_lift": 1.1, "expire_weeks": 8 },
  "sources": { "competitors": { "weeks": 6, "items": 80, "ranked": 52 }, "own-results": { "weeks": 0, "items": 0, "ranked": 0 } },
  "learnings": [
    { "id": "competitors:pain:month-end", "source": "competitors", "type": "pain", "key": "month-end", "status": "confirmed", "sample": 7, "lift": 1.6, "first_confirmed": "2026-W43", "last_confirmed": "2026-W48", "evidence": ["instagram:17900"] }
  ]
}
```

- One learning per `source`, `type` (`pain` or `structure`), and `key`. `source` tells what worked for competitors from what worked for us.
- `sample` counts the pattern's ranked items since the last gap of `expire_weeks` weeks without a confirming week: a learning that keeps being confirmed accumulates, and one that expired and comes back starts again. `evidence` is the ids of the latest 20.
- `lift` is the lower of two medians: of all those items, and of the ones published in the last `expire_weeks` weeks. A learning whose recent items do worse than the median stops being confirmed, whatever its history.
- A week confirms a learning when the median lift of the items published in it is above 1 (an item without a date counts in the week that first recorded it). Measuring an old post again changes its lift, never the week it confirms. A pattern no week confirmed is not listed.
- `status`: `expired` after `expire_weeks` weeks without a confirming week; else `confirmed` with at least `confirm_items` items and a `lift` of at least `confirm_lift` (default 1.1, so an average pattern is not confirmed by chance); else `candidate`. A confirmed learning whose lift falls below it is a `candidate` again.
- Same weekly files, thresholds, and week, same learnings. While a weekly file is not valid, nothing is rebuilt (except for one older than twice `expire_weeks`, which is skipped).
- `id` is always `<source>:<type>:<key>`. A file with anything else in a known field is refused, and `learnings` returns only the fields above without `thresholds` and `sources`, so no text in the file reaches a prompt.

A learning holds ids and numbers only. It changes angle, structure, format, and timing; it never adds or changes a claim, the offer, the brand, or a copy guard rule.

## Experiments

```json
{ "schema_version": 1, "experiments": [{ "id": "instagram:2026-12-01-month-end", "batch_id": "2026-12-01-instagram", "platform": "instagram", "date": "2026-12-01", "pain": "month-end", "strength": "export", "structure": "problem-first" }] }
```

Append-only by `id`. The result of an experiment is the item with the same `id` in `own-results`.
