# milestone-watch-cancel

Cancels the [`milestone-watch`](milestone-watch.md) of given milestones ([operate milestones](../delivery-flow.md#operate-milestones)). With no milestone given, it lists the active watches and asks. It deletes the schedule in the client (recreating it for the other milestones when one schedule covered several), removes the watch from the local registry, and reports each milestone's final state without acting on it.

**Requires:** Node.js 22+, `gh` (authenticated).

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Milestones | titles | ask, from the active watches |
| Repository | `owner/name` | the current one |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/milestone-watch-cancel v0.1.0-beta.2.2.49`, `/milestone-watch-cancel` |
| Codex CLI | `$milestone-watch-cancel` |
| OpenCode | "use the milestone-watch-cancel skill" |

## Side effects

Deletes the schedule and the registry entry; with `purge`, also the watch history.
