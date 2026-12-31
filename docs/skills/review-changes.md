# review-changes

High-signal code review with a 1-5 star grade and severity-ranked findings. Works on uncommitted changes, a branch, or a PR, and can publish a formal PR review. Replaces Kompass `/review` and `/pr/review`.

**Requires:** `git`. For PRs: `gh` and `jq`.

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Target | `uncommitted`, a base branch, or a PR number/URL | uncommitted changes if any, otherwise branch vs the default base |
| Publish | say "publish" / "post the review" (PR targets only) | not published |
| Scope | a scope file or list of files, one assigned part, or the results of every part | the skill builds the list from the diff |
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
2. Reads the nearest `AGENTS.md`/`CLAUDE.md` (binding criteria), then opens every changed file in full before it looks at the diff, which it prints without context lines (`git diff -U0`), so that a hunk never stands in for the file.
   The changed files are the minimum, not a limit: it reads what a changed call does with the value, searches the callers of a changed signature, and checks business rules against the guide, documentation, ticket, and tests. Package behavior is checked at the version the project resolves, in any language: installed source, then the published source of that version, then its official documentation. What no source can confirm is listed as `Not confirmed:` in the output, never stated from memory. It asks the build tool or its configuration where packages live, and never searches the whole disk or home directory. Installing the project's dependencies before the review gives it the best source.
3. Reports only material defects that have a concrete failure mode: correctness, security, contracts, migrations, concurrency, partial updates, stale references.
4. On PRs it skips concerns that are already settled (resolved threads, author-declined items, its own earlier reviews) unless new code reopens them. On a re-review it publishes, it resolves its own earlier threads whose finding the current head fixes (with a one-line reply), and never touches threads people started.
5. Publishing: a 5-star result approves the PR (falling back to a comment with only ★★★★★ if approval fails; any other text there is read as a request for changes). Anything lower is submitted as **one** review with every inline comment anchored to the head SHA.
6. Security and privacy: when the change touches authentication, tokens, permissions, tenancy, personal data, secrets, storage, or retention, the review also answers the questions in `references/security-privacy.md` (access policy, account enumeration, tenant filters, secrets and PII in logs, LGPD purpose and retention, injection).
7. A change over 3000 changed lines or 100 files (without lockfiles and generated output) is always split into parts, reviewed by subagents or one after another, and consolidated into one review. A smaller one is reviewed in a single pass. A workflow can do the split instead: see [Review in parts](#review-in-parts).
8. A review is partial only when something failed, such as a timeout or missing access; size, tests, and documentation are not reasons. It publishes a partial `COMMENT` review with `Covered:` / `Not covered:` lines and never approves. A later pass reads only what is still uncovered and counts earlier own passes on the same head (or on an earlier head whose diff to the current one was reviewed). When the passes together cover every changed file and no finding remains unresolved, the 5-star result approves.

It never checks out or switches branches.

The output always has the line `Published: <review URL | approved | skipped (head already approved) | skipped (no new findings) | not requested>`, so a CI job can tell a deliberate skip from a failure (for example, `grep -q '^Published: skipped'`).

`Coverage: full` and an approval require that every file on the list was opened and read. The reviewer declares this itself: a workflow that needs proof compares the scope with the files the harness saw opened.

The last line of the output is always the verdict, as plain text outside any code fence, so a workflow does not have to interpret prose or stars. It is never part of the published review:

| Last line | Meaning |
| --- | --- |
| `review-verdict: approve` | Everything in scope was reviewed and no finding is open, also on a re-review with nothing new. Low findings that are only listed do not count |
| `review-verdict: changes` | At least one finding is open, new or from an earlier review |
| `review-verdict: partial` | Part of the scope was not reviewed because of a stated failure |

## Review in parts

A caller, for example a workflow, can split a change and run one reviewer per part, each in its own context, then one more to consolidate. The formats are in [`references/parts.md`](../../.rulesync/skills/review-changes/references/parts.md):

| Mode | Give the skill | It returns |
| --- | --- | --- |
| Part | the scope (or the assigned files and the full list of changed files), the part, the PR summary | one JSON object with the findings and the files read; it publishes nothing and needs no publishing credential |
| Only reviewer | the same, saying that the whole change is one part, a path for the part result, and whether to publish | the JSON object at that path, and the usual output with one verdict |
| Consolidation | the scope, the result of every part, the files no part covered (`missing`), and whether to publish | the usual output: one review, without duplicates and with the problems between parts, and one verdict, `partial` when files are `missing` |

The part result goes to the path the caller names, or is the whole output when it names none. The published review always agrees with the verdict line, so a workflow can refuse one that does not.

## Side effects

None unless publishing was requested.
