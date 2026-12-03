# Scheduling a milestone watch

Load this when setting up or cancelling a recurring milestone watch.

## Pick the scheduler

Use the first one the client has:

| Client | Create | List | Cancel |
| --- | --- | --- | --- |
| Claude Code | the cron scheduling tool (`CronCreate`, durable when offered), cron from the interval | `CronList` | `CronDelete <id>` |
| Claude Code, no cron tool | `/loop <interval> <prompt>` in the session | the session's loop | stop the loop (end the session or the loop command) |
| Other clients | their scheduled or recurring task feature | its list | its delete |

If the client has none, say so and offer a one-off run instead; do not start a shell loop or a system cron.

A session-bound loop stops when the session ends: say so when you fall back to it.

## Interval

Ask for the interval, offering 30 and 60 minutes (30 is the default). Shorter than 15 minutes costs tokens without new information, because comment-triggered runs lag 8 to 30 minutes. As cron: every 30 minutes is `*/30 * * * *`, every 60 is `7 * * * *` (an off-minute spreads load).

## The scheduled prompt

One prompt per watch, naming everything a later run needs, so a run never asks:

```text
Run the milestone-watch skill in run mode for <owner/repo>, milestones <m1>, <m2>. Authority: <report-only | merge | resume | merge, resume>. Language: <user's language>. Script: <absolute path of milestone-flow.mjs>.
```

Record the scheduler's id with `milestone-flow.mjs watch-add --milestone <m> --interval <minutes> --authority <list> --job <id>` for each milestone, so `milestone-watch-cancel` finds it even in a client that cannot list its schedules.
