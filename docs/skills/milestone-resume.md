# milestone-resume

Resumes milestones paused by [`milestone-pause`](milestone-pause.md) ([operate milestones](../delivery-flow.md#operate-milestones)). With no milestone given, it lists the paused ones and asks. It removes the pause marker; when the repo-wide fallback was used, it re-enables the work-starting workflows only if no other milestone still holds a repo-wide pause. It then dispatches `gh workflow run ai-orchestrate.yml -f milestone=<m> -f requested_by=<login>` per resumed milestone, and offers to resume the stuck dispatch-limit handoffs with `/ai-resume <stage>` (only on your yes).

**Requires:** Node.js 22+, `gh` (authenticated; issues and actions write).

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Milestones | titles | ask, from the paused milestones |
| Retry handoffs | yes, no | ask |
| Repository | `owner/name` | the current one |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/milestone-resume v0.1.0-beta.2.2.49`, `/milestone-resume` |
| Codex CLI | `$milestone-resume v0.1.0-beta.2.3` |
| OpenCode | "use the milestone-resume skill" |

## Side effects

Edits the milestone description, may re-enable workflows, dispatches orchestrate, and comments `/ai-resume` when you agree.
