# social-content-plan

Plans the next batch of organic posts for Facebook, Instagram, or YouTube from the project's social profile: dated slots, briefs built only from sourced claims, and a skeleton batch manifest.

**Requires:** Node.js 22+ and a [social profile](../social-content.md#profile) at `docs/ai/social-content.md`.

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Platform | `facebook`, `instagram`, `youtube` (Shorts, plus long-form `video` slots from `long_form`), `linkedin`, `x`, `threads` | asks |
| Themes | `--themes-from <manifest>`: another platform's batch of the same window, retold on X and Threads | none |
| Previous batches | `--previous <manifest> ...`: the last batch of the platform for voices; recent batches of every platform for pains | none |
| Learnings | `--learnings <file>`: from `social-memory.mjs learnings`, for profiles with `social_memory` and `story.selection.order: "performance"` | none |
| Window | start date, days | the Monday after today, 7 days |
| Profile | path | `docs/ai/social-content.md` |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/social-content-plan instagram next week` |
| Codex CLI | `$social-content-plan youtube from 2026-12-07` |
| OpenCode | "use the social-content-plan skill for the Facebook batch" |

## What it does

1. Runs `scripts/plan-slots.mjs` to turn days, times, time zone, blackout dates, and calendar hooks into dated slots (`publish_at` with offset; `null` on Instagram) and writes a skeleton `manifest.json`.
   When the profile sets `story` or `pains`, it also assigns a pain, the strength that answers it, and a story structure to each slot, following the profile's order, share, and repeat rules, and reports the strengths and claims no pain leads to.
   With `social_memory`, the `performance` order prefers the pains and structures that worked for the project or its competitors and gives a share of the slots (30% by default) to new ideas, marked `selection: "explore"`. A missing or unreadable memory is reported and the plan goes on. A workflow can download the learnings and the competitive brief in a job before the agent's with `social-memory.mjs pull --only brief,learnings`.
2. Reads the profile's `campaign_brief` first when set (requests plus stock assets, validated with `scripts/social-assets.mjs`) and follows it within the profile's claims, blackout dates, and copy guard.
3. Writes one brief per slot: theme, claims with their sources, hook, format, media, the campaign assets that fit it, and a link with the profile UTM. Claims without a source are dropped.
4. Adds a creative brief per item (insight in the audience's words, the `screen` from the profile's hero screens that shows the mechanism's data, the featured `strength` from the profile's ranked Strengths to feature and its `mechanism` sentence with a source, single-minded message, pillar, angle, scene, proof, call to action) from the profile's Brand section, spreading angles, closings, and strengths across the batch and keeping topics and headlines from repeating across platforms in a week.
5. Runs a specificity review (redundancy, vague words, selling adjectives, quantity promises, one source per claim, mechanism present) before the copy guard.
6. Hands off to the copy (written from the creative brief with `references/creative-method.md`), media, and `copy-guard` steps.

## Side effects

Writes the batch directory and its skeleton manifest. With `social_memory`, records the new ideas it tried in the memory's `experiments.json` in Drive.

Part of the [social content flow](../social-content.md).
