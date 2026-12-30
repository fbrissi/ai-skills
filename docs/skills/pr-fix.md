# pr-fix

Triage PR review feedback and failing CI, fix what is valid, push, and reply to each item with the fix, a reasoned disagreement, or a clarification question. Replaces Kompass `/pr/fix` and `/pr/fix/loop`.

**Requires:** `gh` (authenticated), `jq`. On GitLab, `glab` (no helper script; the skill falls back to `glab mr view --comments`).

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| PR | number or URL | PR of the current branch |
| Mode | `review` (asks before pushing/replying), `auto` (no approval, one pass, no waiting; suits event-driven runs), `loop` (auto + watch CI and new comments) | `review` (`auto` in CI) |
| Pass limit | e.g. "max 3 passes" (loop only) | 5 |
| Guidance | free text | none |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/pr-fix`, `/pr-fix 123 auto`, `/pr-fix 123 loop only the CI failures` |
| Codex CLI | `$pr-fix 123 loop` |
| OpenCode | "use the pr-fix skill on PR 123 in loop mode" |
| Any (automatic) | "address the review comments on my PR" |

## What it does

1. Loads the whole PR in one call: `scripts/pr-context.sh` returns metadata, failing checks, reviews, comments and **unresolved** threads.
2. Checks out the PR branch and merges the latest base if it is behind (never rebases or force-pushes). After the merge it runs the project's coverage commands for the touched stacks before pushing, since a base merge can lower coverage on its own.
3. Reads the failing CI logs, then classifies each item as `actionable`, `already-addressed`, `superseded`, `disputed` or `needs-clarification`. Project members and the PR author carry more weight on intent; bot claims must be proven in code.
4. Fixes the actionable items, then runs the relevant tests/lint/typecheck. Stops if they fail.
5. In `review` mode it shows a summary and waits for your approval.
6. Commits, pushes, replies inline on review threads, and posts one aggregated comment for everything else.
7. Verifies each fix by running what failed (the specific scenario, test, or coverage command) before pushing, and records why when it cannot run. Findings and attempts are kept in one ledger comment (`<!-- ai-pr-fix-ledger v1 -->`). From round 4 the run is diagnostic: it classifies why the loop does not converge (environment, false positive, conflicting demands, scope), may refuse unsupported findings with evidence (an environment limit leaves the finding open), asks a re-review of only the open ones or proposes a split or revert, and otherwise escalates with a closed A/B question and a recommendation.
8. In `loop` mode it repeats: `gh pr checks --watch`, then loads only new activity (`--since`), until clean, waiting on clarification, out of passes, or no longer making progress.

## Final state of every finding

A non-interactive run ends its final message with lines a workflow can validate. `pr-fix-findings:` lists every finding of the pass (or `none`), and each one has exactly one state:

| Line | State |
| --- | --- |
| `pr-fix-fixed: <id>: <what>` | fixed on the remote head |
| `pr-fix-refused: <id>: <reason>` | refused with a reason |
| `pr-fix-unfixed: environment\|defect: <id>: <reason>` | open |

A listed finding without a state line, or a report without `pr-fix-findings:` (an older version of the skill, or a run cut short), is not settled. `pr-fix-findings:` and `pr-fix-refused:` are additions: parsers that only know the other lines ignore them. The ledger comment and its markers did not change.

## Side effects

Commits, pushes, and posts PR replies. It resolves a thread only when a bot (or its own earlier review) started it and the pushed commit fixes it, so a merge gate waiting for zero open threads does not stall; threads people started stay open for them unless you ask.
