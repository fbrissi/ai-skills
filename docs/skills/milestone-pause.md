# milestone-pause

Pauses the AI delivery flow of chosen milestones in a repository that uses the [fbrissi/github-actions](https://github.com/fbrissi/github-actions) workflows ([operate milestones](../delivery-flow.md#operate-milestones)). No new business refinement, technical refinement, readiness review, or orchestrate work starts for them; implement, code review, AI QA, PR Fix, merge decision, and the other milestones keep running. With no milestone given, it lists the milestones in progress (open issues in the flow or open task PRs) and asks.

It writes `<!-- ai-delivery paused since=<time> by=<login> mode=<milestone|repo-wide> reason=<text> -->` in the milestone description, which `ai-task.yml` honors from `fbrissi/github-actions` v1.46.0 ([Pause a milestone](https://github.com/fbrissi/github-actions#pause-a-milestone)), and by any wrapper whose `ai-task.yml` gates on it (`support` reads the wrapper at the caller's ref; one that cannot be read is `not verified`, and `- Pause: per-milestone` in `docs/ai/delivery.md` declares it). When the repository's stage callers do not honor it yet, it says so and, after you confirm, falls back to `gh workflow disable` of the six work-starting workflows (`ai-orchestrate.yml`, `ai-orchestrate-on-merge.yml`, `ai-business-refinement.yml`, `ai-technical-refinement.yml`, `ai-readiness-review.yml`, `ai-issue-intake.yml`), which pauses every milestone and issue intake.

**Requires:** Node.js 22+, `gh` (authenticated; issues write, actions write for the fallback).

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Milestones | titles | ask, from the milestones in progress |
| Reason | free text | ask once |
| Repository | `owner/name` | the current one |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/milestone-pause v0.1.0-beta.2.2.49 QA env is down`, `/milestone-pause` |
| Codex CLI | `$milestone-pause v0.1.0-beta.2.3` |
| OpenCode | "use the milestone-pause skill on v0.1.0-beta.2.3" |

## Side effects

Edits the milestone description; with the fallback, disables workflows. Reports what was still running.
