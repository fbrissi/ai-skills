# review-changes

High-signal code review with a 1-5 star grade and severity-ranked findings. Works on uncommitted changes, a branch, or a PR, and can publish a formal PR review. Replaces Kompass `/review` and `/pr/review`.

**Requires:** `git`. For PRs: `gh` and `jq`.

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Target | `uncommitted`, a base branch, or a PR number/URL | uncommitted changes if any, otherwise branch vs the default base |
| Publish | say "publish" / "post the review" (PR targets only) | not published |
| Focus | free text (e.g. "security", "migrations") | none |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/review-changes`, `/review-changes main`, `/review-changes 123 and publish` |
| Codex CLI | `$review-changes uncommitted focus on auth` |
| OpenCode | "use the review-changes skill on PR 123 and publish it" |

## What it does

1. Loads the scope: git diff, or `scripts/pr-context.sh` plus a referenced ticket for PRs. If the ticket cannot be loaded (for example a Jira key in CI with no Jira access), it reviews the diff alone and adds a `Ticket: <ref> not loaded` line instead of stopping.
   The diff is always computed locally (`git fetch`, then `git diff origin/<base>...<head>`), never taken from the hosting API, which can lag after a push or merge. A claim that a merge removed or reverted code is checked with `git diff <previously approved parent> <head> -- <files>` first; an empty diff drops the finding.
2. Reads the nearest `AGENTS.md`/`CLAUDE.md` (binding criteria) and every changed file in full.
   The changed files are the minimum, not a limit: it reads what a changed call does with the value, searches the callers of a changed signature, and checks business rules against the guide, documentation, ticket, and tests. Package behavior is checked at the version the project resolves, in any language: installed source, then the published source of that version, then its official documentation. What no source can confirm is listed as `Not confirmed:` in the output, never stated from memory. Installing the project's dependencies before the review gives it the best source.
3. Reports only material defects that have a concrete failure mode: correctness, security, contracts, migrations, concurrency, partial updates, stale references.
4. On PRs it skips concerns that are already settled (resolved threads, author-declined items, its own earlier reviews) unless new code reopens them. On a re-review it publishes, it resolves its own earlier threads whose finding the current head fixes (with a one-line reply), and never touches threads people started.
5. Publishing: a 5-star result approves the PR (falling back to a comment with only ★★★★★ if approval fails; any other text there is read as a request for changes). Anything lower is submitted as **one** review with every inline comment anchored to the head SHA.
6. Security and privacy: when the change touches authentication, tokens, permissions, tenancy, personal data, secrets, storage, or retention, the review also answers the questions in `references/security-privacy.md` (access policy, account enumeration, tenant filters, secrets and PII in logs, LGPD purpose and retention, injection).
7. Large PRs: a pass that cannot read everything publishes a partial `COMMENT` review with `Covered:` / `Not covered:` lines and never approves. Later passes read only what is still uncovered and count earlier own passes on the same head (or on an earlier head whose diff to the current one was reviewed). When the passes together cover every changed file and no finding remains unresolved, the 5-star result approves.

It never checks out or switches branches.

The output always has the line `Published: <review URL | approved | skipped (head already approved) | skipped (no new findings) | not requested>`, so a CI job can tell a deliberate skip from a failure (for example, `grep -q '^Published: skipped'`).

The last line of the output is always the verdict, so a workflow does not have to interpret prose or stars. It is never part of the published review:

| Last line | Meaning |
| --- | --- |
| `review-verdict: approve` | Everything in scope was reviewed and no finding is open, also on a re-review with nothing new. Low findings that are only listed do not count |
| `review-verdict: changes` | At least one finding is open, new or from an earlier review |
| `review-verdict: partial` | Part of the scope was not reviewed |

## Side effects

None unless publishing was requested.
