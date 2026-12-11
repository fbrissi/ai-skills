# milestone-report

Reports the progress of one or more milestones ([operate milestones](../delivery-flow.md#operate-milestones)): issues done and remaining as counts and percentages, remaining work by status, hours active so far, and an estimate of the time left, extrapolated from the average pace since the milestone was created (low confidence under 3 finished issues, none with 0). An open issue labeled done (its task PR is merged into the release branch, the issue closes when the release merges) counts as done and is reported apart from the closed ones. Issues closed as not planned are left out of the totals, and the current pause is not counted as active time. With no milestone given, it reports the ones in progress.

**Requires:** Node.js 22+, `gh` (authenticated).

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Milestones | titles | the milestones in progress |
| Repository | `owner/name` | the current one |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/milestone-report v1.2`, `/milestone-report` |
| Codex CLI | `$milestone-report v1.2` |
| OpenCode | "use the milestone-report skill on v1.2" |

## Side effects

None: read-only.
