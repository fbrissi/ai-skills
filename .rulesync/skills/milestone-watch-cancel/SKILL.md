---
name: milestone-watch-cancel
description: >-
  Cancel the scheduled milestone-watch of given milestones: deletes the
  recurring task in the client's scheduler, removes the watch from the local
  registry, and reports the milestones' final state. Use when the user asks to
  stop, cancel, or remove a milestone watch or monitoring.
---

# Milestone watch cancel

Read [references/milestone-scheduling.md](references/milestone-scheduling.md) for how each client lists and deletes schedules.

`flow` below is `node <absolute path of this skill>/scripts/milestone-flow.mjs`, run from the repository root (Node.js 22+, `gh` authenticated).

## Inputs

- **Milestones**: one or more titles. Optional.
- **Repository**: the current one, or `--repo owner/name`.

## 1. Find the watches

Run `flow watch-list` and list the client's schedules. A watch is a schedule whose prompt runs `milestone-watch` for this repository, or a registry entry. Match them by milestone and `job` id.

If no milestone was given, show the active watches (milestone, interval, authority, since) and ask which to cancel (multiple choice when the client has a question tool). With none, say so and stop.

## 2. Cancel

For each chosen milestone:

1. Delete its schedule in the client. A schedule that covers several milestones: if all of them are being cancelled, delete it; otherwise delete it and create a new one with the same interval, authority, and prompt for the remaining milestones, and update their `job` with `flow watch-add`.
2. `flow watch-remove --milestone "<title>"` (add `--purge` only if the user asked to forget its history).
3. List the schedules again and confirm it is gone; if it is still listed, report `not verified`.

A registry entry without a schedule (the session that ran it ended): remove the entry and say the schedule was already gone.

## 3. Final state

For each cancelled milestone, run `flow snapshot --milestone "<title>"` once and report its counts, stuck items, and whether it is paused, in the milestone-watch format, without taking any action.

## Output

Answer in the user's language.

```text
Cancelled: <milestone> (every <n> min, authority <list>) | not found
Schedule: deleted <id> | recreated for <milestones> | already gone | not verified
Final state: <milestone>: status <done n, in-review n, ...>, stuck <n>, task PRs open <n>[, paused since <time>]
Still watched: <milestones> | none
```
