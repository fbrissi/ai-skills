# milestone-watch

Schedules a recurring watch of one or more milestones of a repository that uses the [fbrissi/github-actions](https://github.com/fbrissi/github-actions) AI delivery flow ([operate milestones](../delivery-flow.md#operate-milestones)), with the client's scheduler (Claude Code's cron tool, or `/loop` as a fallback) every 30 or 60 minutes. Each run calls one script that reads the milestone with a few targeted `gh` queries and prints a few kilobytes of JSON, so a run costs few tokens and never reads logs.

Each run reports, in your language:

- progress since the last run: merged task PRs, new PRs, issues closed, AI runs completed, status counts;
- stuck items: PRs held or blocked at merge decision, by branch protection, or by conflicts; checks pending too long; handoffs and blocker comments needing a human; `ai:needs-human`; business- or technical-blocked issues; stages that hit the dispatch limit; runs waiting to start;
- loops: a PR cycling PR Fix/QA without converging, repeated timeouts (exit 124) on one issue, the same handoff posted again;
- actions: what the watch did, then what you should do, with links.

Authority is opt-in at setup; by default it only reports. You may allow it to merge task PRs into `release/*` (approval on the head commit, AI QA passed, every check green and non-empty, mergeable) and to resume dispatch-limit handoffs (`/ai-resume <stage>`, then one direct `gh workflow run` fallback after 30 minutes if the comment-triggered run did not start). It never merges into the base branch. A failed or empty GitHub answer is retried once and otherwise reported as not verified, never acted on.

**Requires:** Node.js 22+, `gh` (authenticated; pull requests write to merge, issues write to resume), and a scheduler in the client.

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Milestones | titles | ask, from the milestones in progress |
| Interval | minutes | ask; 30 or 60 |
| Authority | `merge`, `resume` | none (report only) |
| Repository | `owner/name` | the current one |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/milestone-watch v0.1.0-beta.2.2.49 every 30 minutes`, `/milestone-watch` |
| Codex CLI | `$milestone-watch v0.1.0-beta.2.3` |
| OpenCode | "use the milestone-watch skill on v0.1.0-beta.2.3, report only" |

## Side effects

Creates a schedule and keeps local state in `~/.local/state/ai-skills/milestone-watch/`. Merges and comments only within the authority you gave.
