---
name: milestone-pause
description: >-
  Pause the AI delivery flow of specific milestones in a repository that uses
  the fbrissi/github-actions workflows: no new refinement, readiness, or
  orchestrate work starts for them while runs and open PRs in flight finish
  and other milestones keep running. Records who, when, and why; falls back to
  a repo-wide workflow disable when the callers cannot pause per milestone. Use
  when the user asks to pause, stop, freeze, or hold a milestone or the AI flow.
---

# Milestone pause

Stop new AI work on chosen milestones without killing what is already running. Read [references/milestone-flow.md](references/milestone-flow.md) when you need a flow detail (stages, markers, the repo-wide fallback and its blast radius).

`flow` below is `node <absolute path of this skill>/scripts/milestone-flow.mjs`, run from the repository root (Node.js 22+, `gh` authenticated with write access to issues and, for the fallback, actions).

## Inputs

- **Milestones**: one or more titles. Optional.
- **Reason**: free text. Ask once if not given; `not given` is accepted.
- **Repository**: the current one, or `--repo owner/name`.

## 1. Choose the milestones

If none were given, run `flow milestones --filter in-progress`, drop the ones already `paused`, and ask which to pause, as a multiple choice when the client has a question tool (one option per milestone: `<title>: <active> running, <taskPrs> task PRs, <flowIssues> in flow`). With none in progress, say so and stop.

A named milestone that is not open: stop with `Milestone not found or closed: <title>`. One already paused: report its marker and skip it.

## 2. Pick the mechanism

Run `flow support`.

- `perMilestone: true`: per-milestone pause. Nothing else stops.
- Otherwise: the repo-wide fallback. Before acting, tell the user which callers do not honor the marker (and which are `not verified`: `unverified` lists callers whose wrapper could not be read; if the user knows the wrapper honors the pause, they can add `- Pause: per-milestone` to the profile) and the blast radius (every milestone stops starting work, issue intake stops, follow-up dispatches to the disabled workflows post `dispatch-failed` handoffs), and ask to confirm. Without a yes, stop and suggest updating the callers to `fbrissi/github-actions` v1.46.0 or later. In a non-interactive run, do not use the fallback: report and stop.

## 3. Pause

For each milestone: `flow pause --milestone "<title>" --by <login> --reason "<reason>" --mode <milestone|repo-wide>` (`<login>` from `gh api user --jq .login`). If `verified` is not `true`, read it once more with `flow milestones --filter paused`; if still absent, report it as `not verified` and do not claim it is paused.

Fallback only, once for all milestones: for each of `ai-orchestrate.yml`, `ai-orchestrate-on-merge.yml`, `ai-business-refinement.yml`, `ai-technical-refinement.yml`, `ai-readiness-review.yml`, `ai-issue-intake.yml` that exists (`gh workflow view <file>`), run `gh workflow disable <file>`. Never disable `ai-implement.yml`, `code-review.yml`, `qa.yml`, `pr-fix.yml`, `merge-decision.yml`, or `ai-resume.yml`. Then confirm with `gh workflow list --all --json path,state --jq '.[] | select(.path | test("ai-")) | "\(.path) \(.state)"'`.

## 4. Report what is still running

For each paused milestone, `flow snapshot --milestone "<title>"` and report its `active` work: `statusCounts` `in-progress`/`in-review`, open task PRs, `stuck` items, and runs waiting. These finish on their own; a refinement or orchestrate run already started also finishes, and its follow-up dispatches nothing new.

## Output

Answer in the user's language.

```text
Paused: <milestone> (since <time>, by @<login>, reason: <reason>)
Mechanism: per milestone (marker in the milestone description) | repo-wide fallback: disabled <files>; blast radius: every milestone, issue intake
Still running (will finish): <milestone>: <n> in progress, <n> in review, task PRs <#n, ...>
Not verified: <items> | none
Resume with: milestone-resume <milestone>
```
