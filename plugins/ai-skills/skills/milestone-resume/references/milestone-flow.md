# Milestone flow conventions

Load this when a milestone skill needs a detail of the AI delivery flow it operates. The flow itself is defined by the shared workflows of [fbrissi/github-actions](https://github.com/fbrissi/github-actions); link to its docs instead of restating them: [how the workflows chain](https://github.com/fbrissi/github-actions/blob/main/docs/flows.md), [AI Task and its stages](https://github.com/fbrissi/github-actions#ai-task), [Resume](https://github.com/fbrissi/github-actions#resume), [Pause a milestone](https://github.com/fbrissi/github-actions#pause-a-milestone), and the [comment commands](https://github.com/fbrissi/github-actions#comment-commands).

## Model

- A milestone is a release version. Its issues move through `status:*` labels; task PRs go from `feature/...` branches into the release branch (`Release branch template` of the profile, default `release/{slug}`), and one milestone PR goes from the release branch into the base branch.
- Stages: business refinement, technical refinement, readiness review, orchestrate, implement (up to `Max parallel` per milestone), code review, AI QA, PR Fix, merge decision.
- Work-starting stages: business refinement, technical refinement, readiness review, orchestrate (and issue intake, which has no milestone). The others finish work already in flight.
- The profile is `docs/ai/delivery.md` in the repository (lines such as `- Release branch template: release/{name}`, `- Max parallel: 3`).

## Handoffs and resume

- When the flow needs a person it posts a handoff comment as the agent App, ending with `<!-- ai-resume stage=... state=open -->` and a `gh workflow run ...` fallback command in a collapsed block. A person resumes it by replying `/ai-resume [stage] [instructions]`; the resume workflow marks it `state=resumed`.
- Reasons the script reports (`reason`): `blocked` (refinement questions), `idle` (orchestrate started nothing), `dispatch-limit` (the follow-up already dispatched the stage `max-auto-dispatches` times, default 3, for this milestone; large milestones hit it often), `send-back-limit`, `timeout` (a run cancelled or cut at the harness timeout, exit 124), `failed`, `no-pr`, `escalated`, `pr-fix-escalated`, `merge-held`, `merge-blocked`, `merge-not-evaluated`, `dispatch-failed`.
- Other markers: `<!-- ai-delivery blocker -->` (an agent stopped for a human), `<!-- pr-fix round=N head=... -->`, the `ai:needs-human` label, `<!-- ai-delivery-dispatches stage=N ... -->` in the milestone description (counters; a resume resets them).

## Pause

- Per milestone: `<!-- ai-delivery paused since=<ISO time> by=<login> mode=<milestone|repo-wide> reason=<text> -->` in the milestone description. From `fbrissi/github-actions` v1.46.0, `ai-task.yml` skips the work-starting stages for that milestone, the follow-up does not dispatch them, and `/ai-resume` of them is refused. Implement, code review, QA, PR Fix, and merge decision keep running.
- `milestone-flow.mjs support` says whether the repository's callers honor it: each of `ai-business-refinement.yml`, `ai-technical-refinement.yml`, `ai-readiness-review.yml`, and `ai-orchestrate.yml` must call a workflow that gates on the marker: `fbrissi/github-actions/.github/workflows/ai-task.yml` at `@v1` (once v1.46.0 is released) or `@v1.46.0` or later, or a wrapper (`<owner>/<wrapper>/.github/workflows/ai-task.yml@<ref>`) whose workflow, read at that ref, runs `ai-delivery pause-check` or itself calls fbrissi's `ai-task.yml` or `ai-delivery` at v1.46.0 or later (one level of nesting is followed). A wrapper that cannot be read (for example no access) is `not verified` and counts as not honoring, unless the profile declares `- Pause: per-milestone`. `ai-orchestrate-on-merge.yml` only dispatches `ai-orchestrate.yml` and is gated there.
- Repo-wide fallback, when the callers do not honor the marker: `gh workflow disable` of `ai-orchestrate.yml`, `ai-orchestrate-on-merge.yml`, `ai-business-refinement.yml`, `ai-technical-refinement.yml`, `ai-readiness-review.yml`, and `ai-issue-intake.yml` (each that exists). Keep `ai-implement.yml`, `code-review.yml`, `qa.yml`, `pr-fix.yml`, `merge-decision.yml`, and `ai-resume.yml` enabled. Blast radius: every milestone of the repository stops starting work, issue intake stops, and dispatches by the follow-up to a disabled workflow fail and post `dispatch-failed` handoffs. The marker is still written, with `mode=repo-wide`, to record who, when, and why.

## Script

`scripts/milestone-flow.mjs` (Node.js 22+, `gh` authenticated) prints one line of JSON per call; run it by absolute path from the repository root (`--repo owner/name` to target another repository). It reads the profile from the working tree, or from the default branch with `--repo`.

| Command | Prints |
| --- | --- |
| `milestones --filter in-progress\|paused\|all` | open milestones with `flowIssues` (open issues with a flow status), `active` (`in-progress`/`in-review`), `taskPrs` (open PRs into the release branch), and `paused` |
| `support` | per caller, whether it honors the pause marker, and `perMilestone` |
| `pause --milestone <t> --by <login> --reason <text> [--mode milestone\|repo-wide]` | writes the marker (once) and reads it back (`verified`) |
| `unpause --milestone <t>` | removes the marker, reads back, and lists `stillPaused` milestones with their mode |
| `snapshot --milestone <t> [--pending-minutes 45] [--lag-minutes 30]` | progress since the last snapshot, `stuck`, `loops`, `mergeCandidates`, `pendingResumes`, `verified`/`notVerified` |
| `mark --milestone <t> --resumed <item>:<stage> \| --fallback <item>:<stage> \| --merged <pr>` | records an action of the watch for the next run |
| `watch-add`, `watch-remove`, `watch-list` | the local registry of watches (`--interval`, `--authority merge,resume`, `--job <scheduler id>`) |

State lives outside the repository, in `$AI_MILESTONE_STATE_DIR` or `${XDG_STATE_HOME:-~/.local/state}/ai-skills/milestone-watch/<owner>__<repo>/`.

## GitHub instability

- One failed or empty API answer is not evidence. The script retries once; if it still fails it prints `verified: false` (or lists `notVerified`) and keeps the previous state. Report those parts as `not verified`, never as "nothing happened" or "all done".
- Comment-triggered runs (`/ai-resume`, `issue_comment` workflows) can start 8 to 30 minutes late or not at all. After 30 minutes with the handoff still open, dispatch its `gh workflow run ...` command once, and never again for the same handoff.
- Never merge with an empty or pending check list.
