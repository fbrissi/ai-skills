# social-results

Reads the results of our own published social posts, 7 and 28 days after publication, from each platform's official API, compares each with the median of the same platform and format, and stores them in the social memory, so the next plan learns from them. Read-only on the platforms; it runs unattended.

**Requires:** Node.js 22+, a [social profile](../social-content.md#profile) with `social_memory`, `GH_TOKEN` with issues read, the `GOOGLE_DRIVE_*` variables, and, per platform, the read credentials in [`references/platform-metrics.md`](../../.rulesync/skills/social-results/references/platform-metrics.md). A platform without them is skipped and reported with the scope it needs.

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Profile | `--profile <md>` | required (`docs/ai/social-content.md`) |
| Published items | review issues with the profile's label, or `--manifest <manifest> ...` | the review issues |
| Paid reads | `social_results.paid_reads: ["x"]` in the profile | none: X charges per post read and stays off |
| Conversions | `social_results.conversions` or `--conversions <json>`: counts per campaign and week | none |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/social-results collect this week's results` |
| Codex CLI | `$social-results dry run` |
| OpenCode | "use the social-results skill to read last month's posts" |

## What it does

1. Reads the manifest marker of each review issue and takes the items that are out, with the platform post id the publisher recorded.
2. Reads each one due: from day 7, and again from day 28, once each. The 28-day reading goes to its own weekly file and never replaces the 7-day one; the learnings use the 7-day reading, and the 28-day one is kept for reporting.
3. Stores metrics (`null` for what the API does not return; an answer without any metric is not stored and is read again), theme, format, slot, pain, structure, the learnings the item followed, the comparison, and the campaign's conversions.
4. Rebuilds the learnings the planner reads.

It never refreshes or writes a platform token. A refused credential, a failed or missed reading, and a missing file are all in the JSON output and make the status `partial`; what nobody has to act on is in `notes`; exit code 3 means the review issues or the memory could not be used.

## Side effects

Writes the weekly file and `learnings.json` in the project's Drive folder. No writes on any social platform.

Part of the [social content flow](../social-content.md#own-results).
