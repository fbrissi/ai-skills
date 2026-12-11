---
name: milestone-report
description: >-
  Report the progress of one or more milestones of a repository: issues done
  and remaining as counts and percentages, remaining work by status, hours
  active so far, and an estimate of the time left. Read-only. Use when the
  user asks for a milestone report, progress, status, how much is left, or
  when a milestone will finish.
---

# Milestone report

Read-only progress report. Read [references/milestone-flow.md](references/milestone-flow.md) only if you need the meaning of a status label or of the pause marker.

`flow` below is `node <absolute path of this skill>/scripts/milestone-flow.mjs`, run from the repository root (Node.js 22+, `gh` authenticated).

## Inputs

- **Milestones**: one or more titles. Optional.
- **Repository**: the current one, or `--repo owner/name`.

## 1. Choose the milestones

If none were given, run `flow milestones --filter in-progress` and report all of them, or ask which when there are more than three (multiple choice when the client has a question tool). With none in progress, say so and stop. A named milestone that does not exist: report `Milestone not found: <title>` and go on with the others.

## 2. Collect

For each milestone: `flow report --milestone "<title>"`. If it fails, report that milestone as `not verified (GitHub did not answer)` and go on. Do not read issues, runs, or logs yourself.

## 3. Report

Per milestone, short and in this order:

- **Done**: `done` of `total` (`percentDone`%), split into `inRelease` (done label, issue still open until the release merges) and `closed`. **Remaining**: `remaining` (`percentRemaining`%). Mention `dropped` (closed as not planned, left out of the totals) only when above zero.
- **Remaining by status**: `remainingByStatus`, in flow order (refinement, ready, in-progress, in-review, blocked, no status). Say `blocked` when above zero: blocked issues make the estimate optimistic.
- **Time**: `activeHours` active so far (`hoursSinceCreated` since creation; when `pausedHours` is above zero, say that the current pause is not counted and earlier pauses are).
- **Estimate**: `etaHours` left, around `etaAt`, from the average pace so far (`done` issues in `activeHours`). Give the confidence: `low` means fewer than 3 issues finished, so treat it as a rough guide; `none` means nothing finished yet (or the milestone has no countable issues: then say it has no issues), so say there is no estimate; `complete` means no issue is left. If `afterDue`, say it lands after the due date `dueOn`. If `paused`, say the milestone is paused and the estimate assumes it resumes now.
- **Link**: the milestone `url`.

With more than one milestone, finish with a one-line total across them (done of total, percent). Round hours above 48 to days and hours. Do not show raw JSON. Answer in the user's language.

## Limits

The pace is the average since creation, so it ignores issues added later, uneven issue sizes, and queueing. It is an estimate, not a commitment.
