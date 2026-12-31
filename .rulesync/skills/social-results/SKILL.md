---
name: social-results
description: >-
  Read the results of our own published social posts (views or impressions,
  likes, comments, shares, saves, clicks) from each platform's official API,
  7 and 28 days after publication, compare each with the median of the same
  platform and format, and store them in the social memory so the next plan
  learns from them. Read-only on the platforms. Use when a scheduled job or
  the user asks to collect, measure, or learn from the results of published
  Facebook, Instagram, YouTube, LinkedIn, X, or Threads posts.
---

# Social results

One script does the whole job, without an agent's judgment, so a scheduled workflow can run it alone. It never publishes, and never refreshes, rotates, or writes a platform token: the publishing jobs own them.

## Inputs

- **Profile**: default `docs/ai/social-content.md`. Its Parameters must set `social_memory` (without it the script reads nothing and says `disabled`); `social_results` is optional ([references/social-profile-template.md](references/social-profile-template.md)).
- **Published items**: the manifest markers of the review issues with the profile's `review.label` (default `marketing-content`), open or closed. Only issues opened by a bot or by someone with write access count; another one is ignored with a note. `--manifest` reads local manifests instead.
- **Env**: `GH_TOKEN` (or `GITHUB_TOKEN`) with issues read, and `GH_REPO` (or `GITHUB_REPOSITORY`); the `GOOGLE_DRIVE_*` variables of the social memory; and the platform credentials in [references/platform-metrics.md](references/platform-metrics.md). A platform without them is skipped and listed with what it needs.
- **Conversions** (optional): `social_results.conversions` or `--conversions`, a JSON file the project writes.

## Run

Once a week, before the plan of the next week:

```bash
node <skill-dir>/scripts/collect-results.mjs --profile docs/ai/social-content.md
```

| Flag | Does |
| --- | --- |
| `--repo owner/name` | repository of the review issues |
| `--manifest <manifest.json> ...` | reads these manifests instead of the issues |
| `--conversions <json>` | overrides `social_results.conversions` |
| `--out <weekly.json>` | also writes the week's items locally; after exit code 3, `social-memory.mjs record --file` can store them later |
| `--now <ISO>` | the time of the run; in the future only with `--dry-run` |
| `--dry-run` | lists what is due and calls no platform |

A post is due from day 7 to day 20 and again from day 28 to day 41, once in each window, so a failed reading is tried again by the next weekly run. An answer without any metric is a failed reading too. A reading whose window closed is listed in `missed` for two weeks. So a weekly job reports each one about twice, and stays `partial` meanwhile, although it can no longer be read; and one that closed more than two weeks before a run is never listed, so a job that was off for longer does not show everything it missed. Then the script records the week in the memory and rebuilds the learnings, which use the 7-day reading (the 28-day one is kept for reporting, and counts only for a post that has no other).

## Result

One JSON object: `status`, `week`, `published`, `due`, `results` (metrics, comparison, conversions), `skipped_platforms` (`reason`, `needs`), `skipped_posts`, `missed` (`id`, `reading_days`), `failed` (`reason`, and `needs` when a permission is missing), `paid`, `warnings`, `notes`, `conversions`, `recorded`, and `learnings`.

| Status | Exit code | Meaning |
| --- | --- | --- |
| `ok` | 0 | nobody has to act: everything due was read and stored, except what `skipped_posts` (posts that can never be read: stories, posts published by hand, posts without a recorded id) and `notes` say |
| `partial` | 0 | stored, but somebody should look: a credential is missing or refused, a reading failed or was missed, or there is a warning (no views or impressions in an answer, a missing conversions file, a damaged weekly file); also on stderr |
| `disabled` | 0 | the profile sets no `social_memory` |
| - | 1 | invalid profile, conversions file, manifest file, or `--now` |
| - | 2 | usage error |
| `unavailable` | 3 | the review issues or the memory could not be read, or the memory could not be written |
| `incomplete` | 3 | the readings are stored, but an invalid weekly file kept the learnings from being rebuilt |

`notes` never change the status: X not read because the profile does not allow its price, a metric other than views or impressions missing from an answer, a negative count, and issues whose marker was ignored, unreadable, or repeated. There is also a warning, with the issue numbers, when the marker of a trusted author cannot be read, or when issues have markers and none can be used.

A platform is skipped when its credential is missing or refused, or when no post could be read for lack of permission; what was read before is kept. A permission error on one post is a failure of that post. A metric the API does not return is `null`, never `0`. `comparison.lift` is the post against the median of our posts of the same platform and format in the same reading (7 or 28 days), corrected for the days it was read late; under 5 posts it is marked `small_sample` and teaches nothing yet. How readings become learnings: [references/social-memory.md](references/social-memory.md).

## Conversions file

```json
{ "schema_version": 1, "conversions": [{ "week": "2026-W48", "campaign": "organic-month-end", "source": "instagram", "count": 12 }] }
```

One count per ISO week, `utm_campaign`, and optional `utm_source`. Any other field, a value that is not a plain lower-case UTM value, or one with a long number or an id is refused, and the run stops with exit code 1 before reading anything; the message never repeats the value. A result gets the count of its campaign from the week it was published to the week of the reading. It belongs to the campaign, so posts that share one show the same count: never add them up.

## Rules

- Never print a token, and never store captions, comments, or who reacted: ids, links, and counts only.
- Never write a metric or a learning by hand, and never replace a `null` with a guess.
- X charges for each post read. It stays off until the project sets `social_results.paid_reads: ["x"]`; do not set it yourself.
- Run one writer of the memory at a time (a `concurrency` group shared with the competitor watch).

## Output

```text
Results: <status> week <YYYY-Www>, <n> read of <n> due
| Post | Day | Views or impressions | Lift | Sample |
|---|---|---|---|---|
Skipped: <platform: reason (needs)>
Failed: <post: reason>
Missed: <post: day>
Notes: <note>
Learnings: <confirmed> confirmed, <candidate> candidates, <expired> expired
```
