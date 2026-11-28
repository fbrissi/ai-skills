---
name: technical-refinement
description: >-
  Write a repo-grounded technical plan on each issue of a GitHub milestone (or
  one issue) and make sure the milestone's issues can be built in parallel
  without conflicts: disjoint areas or explicit dependencies, splitting or
  merging issues when needed. Use when the user or a workflow asks for
  technical refinement, to plan a milestone's issues, or to prepare issues
  for parallel implementation.
---

# Technical refinement

Plan only. Do not edit source files, create branches, or change the business sections of an issue.

## Inputs

Resolve every value with [references/delivery-profile.md](references/delivery-profile.md). This skill reads `milestone` or `issue` (one is required, on GitHub), `base-branch`, `output-language`, `status-labels`, `project`, `project-status-field`, `project-status-options`, `research-sources`, `context`, `requested-by`, and `profile`.

Stop with `Unable to refine: missing milestone or issue` if neither is given.

## 1. Load

1. Load the target with comments and attachments following [references/tickets.md](references/tickets.md): for a milestone, every issue in it (`gh issue list --milestone "<title>" --state all --json number,title,labels,body,state`), so plans already written count in the conflict pass. Download and read the tracker attachments an issue lists under `## Attachments`, and open every image of the issue and its source yourself, as [Images in every stage](references/tickets.md#images-in-every-stage) says: the plan's UI and rules come from the images, not their descriptions.
2. In scope: issues in `needs-technical-refinement`, and issues in `technical-blocked` whose questions were answered since, on the issue or on its parent (the parent issue, or the source ticket of a milestone refined from one; an answer there binds every issue its question lists, [references/tickets.md](references/tickets.md)). A resume may name the sub-issues it resumes in its instructions. Leave the others as they are, and never plan a parent issue (one with sub-issues): its sub-issues are the tasks.
3. Read the repository's guidance (`AGENTS.md`, `CLAUDE.md`, project docs, the profile's Code map and Context) once for the whole run.

## 2. Plan each issue

Follow the `ticket-plan` skill for each issue in scope, without sync and without asking (record assumptions instead). If it is not installed: read the issue and its comments, inspect the code, schema, config, and tests it touches, and confirm current behavior instead of trusting the issue text.

Each plan states, in `output-language`:

```md
## Technical plan
- Approach: <how, in a few lines>
- Areas: <files, modules, migrations, endpoints, UI routes it changes>
- Technical choices: <libraries, patterns, data changes, and why>
- Tests: <tests to add or update>
- Validation: <commands and observable checks>
- Depends on #<n>: <why> (omit when none)
- Assumptions / Risks: <only if they matter>
```

When a question blocks a reliable plan (a missing contract, an unknown external system, a choice with product impact), do not guess: it goes to step 4 as blocked. Consult `research-sources` before deciding something is unknown.

## 3. Cross-issue pass (milestone)

Issues in a milestone are implemented in parallel, each on its own branch from the milestone branch. Make that safe:

1. List each issue's Areas side by side, including issues already planned, ready, or in progress.
2. For every pair that touches the same file, migration sequence, shared contract, or generated artifact:
   - Make them disjoint by moving the shared change into the issue that owns it, or
   - Add `Depends on #<n>` to the later one so it starts only after the other is done, or
   - Split an issue whose parts have different dependencies, or merge two issues that cannot be separated. Splits and merges keep the business sections and acceptance criteria intact across the result, keep every resulting issue in the milestone, link the originals, and close a merged-away issue with a comment pointing to the survivor. On GitHub, keep one level of parents: when the split issue has no parent, it becomes the parent as `business-refinement` does (it keeps its body as context, loses its status label, and every part, the first included, is a new sub-issue); when it is already a sub-issue, keep the first part on it and add the other parts as sub-issues of the same parent.
   - Business refinement already shaped the issues by deliverable. Split or merge here only for code reasons (areas, dependencies, size), say the code reason in the linking comment, and never undo a business split or merge for a reason that is not technical.
3. Reject dependency cycles: reorder or merge until the graph is acyclic.
4. Never edit an issue that is already `in-progress` or later. If it conflicts, add the dependency to the other issue instead.

## 4. Revise triage

With [references/triage.md](references/triage.md) and the profile's `## Triage` section, for each planned issue (including issues created by a split):

1. Revise Size, Estimate, and Effort from its technical plan and similar past work. Split an issue above the profile's `Largest size per issue` (default `S`), sized for one implement run as [references/triage.md](references/triage.md) (Size for one implement run) says: content volume, areas, and scenarios count, not only the code. Use step 3's split rules; each part gets its own triage. Keep an issue that cannot be split without a part that is not acceptable on its own, and say why.
2. When dependencies move its Start date or Target date, update them.
3. Fill empty Start and Target dates: when the profile defines them and either is still empty, set it now with the no-deadline defaults of `triage.md` and the revised Estimate, even when no dependency moved it. Readiness review sends back an issue with an empty required date.
4. Set any other required triage field that is still empty.

Values a person set change only when this refinement changed the scope, with a comment, as `triage.md` says.

## 5. Write and set status

Write the plan into the issue body as the `## Technical plan` section, after the business sections, replacing that section on a re-run (body through a temp file). Then, with [references/work-status.md](references/work-status.md):

- Planned without open questions: `needs-review`.
- Blocked: ask each question once (what is missing, why it blocks, options when known) as Questions on the parent in `references/delivery-profile.md` says, with stage `technical-refinement`: numbered on the issue's parent when it has one, listing every issue of the milestone the question blocks (a question several issues share is one question); for an issue without a GitHub parent in a milestone refined from a source ticket (for example Jira, linked in the milestone description), on that ticket through the access in [references/tickets.md](references/tickets.md), written for its readers in the language it is written in; else on the issue. Set `technical-blocked` only on the issues a question lists, each with a short blocker comment that links the question. The other issues go on to `needs-review`; an issue that depends on a blocked one keeps its `Depends on` line and goes on too.
- The business content is wrong or contradicts the code in a way only the requester can settle: comment why and set `needs-business-refinement`.

## Output

```text
Technical refinement: <milestone | #issue>
| Issue | Areas | Depends on | Size / Estimate / Effort | Dates | Status | Note |
|---|---|---|---|---|---|---|
Triage fields skipped: <field: reason, or none>
Conflicts resolved: <pair: how>
Splits / merges: <what changed, or none>
Questions: <issue: question, or none>
Blocked:
- #<issue> technical-blocked: <summary> | questions: <comment URL>
```
