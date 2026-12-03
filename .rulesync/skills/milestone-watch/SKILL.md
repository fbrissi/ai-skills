---
name: milestone-watch
description: >-
  Schedule a recurring, low-token watch of one or more milestones of a
  repository that uses the fbrissi/github-actions AI delivery flow. Each run
  reports progress since the last run, stuck items (held merges, conflicts,
  long-pending checks, handoffs needing a human, blocked issues, dispatch
  limits), loops, and actions with links; it only reports unless the user
  opted in to merging task PRs into release branches or resuming
  dispatch-limit handoffs. Use when the user asks to watch, monitor, babysit,
  or check a milestone's AI delivery on a schedule.
---

# Milestone watch

Two modes: **setup** (default) schedules the watch; **run** is one watch pass, which the scheduled prompt calls. Read [references/milestone-flow.md](references/milestone-flow.md) for markers, handoff reasons, and the GitHub instability rules, and [references/milestone-scheduling.md](references/milestone-scheduling.md) at setup.

`flow` below is `node <absolute path of this skill>/scripts/milestone-flow.mjs`, run from the repository root (Node.js 22+, `gh` authenticated).

## Setup

1. **Milestones**: as given; if none, `flow milestones --filter in-progress` and ask which (multiple choice when the client has a question tool).
2. **Interval**: ask, offering every 30 minutes (default) or 60.
3. **Authority**: ask explicitly; the default is report only. Options, any combination:
   - `merge`: merge task PRs into `release/*` that pass every merge condition below.
   - `resume`: resume `dispatch-limit` handoffs with `/ai-resume <stage>`, with the one fallback dispatch.
   Never offered and never done: merging into the base branch (`main`) or any branch outside `release/*`, approving PRs, changing labels, rulesets, or workflows.
4. Schedule it as the scheduling reference says, with the prompt naming repository, milestones, authority, language, and the script path. Record it with `flow watch-add` per milestone.
5. Run one pass now (run mode) so the user sees the first report, and say how to stop it (`milestone-watch-cancel`).

## Run

Never ask anything in run mode: act only within the authority in the prompt, and report what needs a human.

1. For each milestone: `flow snapshot --milestone "<title>"`. Do not run other read commands unless an action below needs one. Never read run logs; link the run instead.
2. **Unverified**: if `verified` is `false`, or `notVerified` is not empty, report those parts as `not verified (GitHub did not answer)` with `lastVerifiedAt`, and take no action that depends on them (no merge, no resume).
3. **Paused**: if `paused` is set, report the pause and only progress; take no action for that milestone.
4. **Merge** (authority `merge` only), for each `mergeCandidates` item:
   - Re-check right before merging: `gh pr view <n> --json baseRefName,headRefOid,mergeable,isDraft,latestReviews,statusCheckRollup`. Merge only if the base starts with `release/`, the head equals the candidate's `head`, it is mergeable and not draft, a review on that head approved it and no latest review requests changes (a green `Code Review` check alone is not an approval), the check list is not empty and has no pending or failing check, and an `AI QA` check passed. Otherwise skip it and report why.
   - `gh pr merge <n> --match-head-commit <head> --merge` (or the method the repository allows, from `gh repo view --json mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed`; prefer merge, then squash). Then `flow mark --milestone "<title>" --merged <n>`.
   - If branch protection or a ruleset refuses it, do not retry with admin flags: report it as an owner action (add a bypass for the merging identity in the release branch ruleset, or merge by hand).
5. **Resume** (authority `resume` only):
   - Each `stuck` item of kind `dispatch-limit` not already in `pendingResumes`: comment `/ai-resume <stage>` on its item (`gh issue comment <n> --body "/ai-resume <stage>"`, which works for PRs too), then `flow mark --milestone "<title>" --resumed <n>:<stage>`.
   - Each `pendingResumes` item with `fallbackDue: true`: run its `command` once (the handoff's `gh workflow run ...` line), then `flow mark --milestone "<title>" --fallback <key>`. Never twice for the same key; with `fallbackDone` and the handoff still open, report it for a human.
6. Report.

## What to report

From the snapshot, per milestone:

- **Progress since the last run**: `mergedPrs`, `newPrs`, `issuesClosed`, `runsCompleted` (repository-wide AI runs), and the `statusCounts`. The first run has no baseline: say so.
- **Stuck**: `merge-decision` (held, blocked, not evaluated), `branch-protection`, `conflicts`, `checks-pending` (with minutes and check names), `run-waiting`, `handoff` and `blocker` (needs a human), `needs-human`, `business-blocked` / `technical-blocked`, `dispatch-limit`.
- **Loops**: `pr-fix-cycling` (rounds and heads), `repeated-timeouts` (exit 124 on the same issue: suggest splitting the issue or raising the timeout), `handoff-reposted`.
- **Actions**: what the watch did (merged, resumed, fallback dispatched), then what a human should do, each with its link. Group identical causes (for example several conflicts in one line).

Keep it short: counts and links, no prose per item, no raw JSON. Nothing changed and nothing stuck: one line.

## Output

Answer in the user's language.

```text
Watch <repo> <milestone> (<time>, since <last run>)  [paused since <time> by @<login>]
Progress: merged <#n, ...> | new PRs <#n, ...> | issues closed <n> | runs completed <n> | status <done n, in-review n, ready n, ...>
Stuck: <kind>: <#n link>[, ...]
Loops: <kind> <#n link> (<count>)
Done by the watch: merged <#n> | resumed <#n stage> | fallback dispatched <key>
For you: <action> <link>
Not verified: <parts> | none
```
