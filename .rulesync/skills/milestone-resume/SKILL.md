---
name: milestone-resume
description: >-
  Resume the AI delivery flow of paused milestones in a repository that uses
  the fbrissi/github-actions workflows: removes the pause marker (or
  re-enables the work-starting workflows when the repo-wide fallback was used
  and no other milestone is still paused), dispatches orchestrate per milestone,
  and retries stuck dispatch-limit handoffs only with consent. Use when the
  user asks to resume, unpause, restart, or unfreeze a milestone or the AI flow.
---

# Milestone resume

The inverse of `milestone-pause`. Read [references/milestone-flow.md](references/milestone-flow.md) when you need a flow detail.

`flow` below is `node <absolute path of this skill>/scripts/milestone-flow.mjs`, run from the repository root (Node.js 22+, `gh` authenticated with write access to issues and actions).

## Inputs

- **Milestones**: one or more titles. Optional.
- **Retry handoffs**: whether to resume dispatch-limit handoffs. Default: ask.
- **Repository**: the current one, or `--repo owner/name`.

## 1. Choose the milestones

If none were given, run `flow milestones --filter paused` and ask which to resume (multiple choice when the client has a question tool: `<title>: paused since <since> by @<by>, <mode>, reason <reason>`). With none paused, also check `gh workflow list --all --json path,state` for disabled `ai-*` work-starting workflows; if some are disabled with no marker, report that and ask whether to re-enable them. Otherwise say nothing is paused and stop.

## 2. Unpause

For each milestone, `flow unpause --milestone "<title>"`. If `verified` is not `true`, read once more with `flow milestones --filter paused`; still paused means `not verified`: report it and do not dispatch for that milestone.

If any resumed milestone had `mode=repo-wide`, look at `stillPaused` from the last call:

- No milestone with `mode=repo-wide` left: re-enable each disabled work-starting workflow (`gh workflow enable <file>` for `ai-orchestrate.yml`, `ai-orchestrate-on-merge.yml`, `ai-business-refinement.yml`, `ai-technical-refinement.yml`, `ai-readiness-review.yml`, `ai-issue-intake.yml` that exist and are disabled).
- Some still paused repo-wide: keep the workflows disabled and say which milestones hold them.

## 3. Restart

For each resumed milestone whose workflows are enabled, dispatch orchestrate once:

```bash
gh workflow run ai-orchestrate.yml -f milestone="<title>" -f requested_by=<login>
```

If the caller rejects `requested_by` (`Unexpected inputs`), dispatch without it. Confirm with `gh run list --workflow ai-orchestrate.yml --limit 3 --json status,createdAt,url`; GitHub may take a minute to list it, so a missing run is `not verified`, not a failure.

## 4. Stuck dispatch-limit handoffs

Run `flow snapshot --milestone "<title>"` and take the `stuck` items of kind `dispatch-limit`. List them with their links and ask whether to resume them (in a non-interactive run, do not). On a yes, for each one comment `/ai-resume <stage>` on its issue or PR (`gh issue comment <n> --body "/ai-resume <stage>"`) and record it with `flow mark --milestone "<title>" --resumed <n>:<stage>`. Comment-triggered runs can lag 8 to 30 minutes; a later `milestone-watch` run, or the user, falls back to the handoff's `gh workflow run` command once after 30 minutes.

## Output

Answer in the user's language.

```text
Resumed: <milestone> (was paused since <time> by @<login>)
Workflows: re-enabled <files> | left disabled: still paused <milestones> | unchanged (per-milestone pause)
Orchestrate: dispatched for <milestones> (<run url> | not verified yet)
Handoffs resumed: <#n stage>, ... | none (declined | none stuck)
Not verified: <items> | none
```
