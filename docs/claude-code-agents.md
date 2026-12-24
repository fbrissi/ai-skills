# Agents

Agents built on the skills in this library, for Claude Code (shipped as the `ai-skills` Claude Code plugin) and OpenCode (see [OpenCode](#opencode)). Other harnesses use the skills directly.

## Install

In Claude Code:

```text
/plugin marketplace add fbrissi/ai-skills
/plugin install ai-skills@fbrissi
```

The plugin contains every skill too, so you do not need `npx skills add` for Claude Code. If you also installed the skills with `npx skills add`, Claude Code lists each skill twice (once as `ai-skills:<name>`); keep one of the two.

## Catalog

| Agent | Kind | What it does | Side effects |
| --- | --- | --- | --- |
| `code-reviewer` | Worker | Independent review with `review-changes`; never edits | PR review only when asked |
| `qa-tester` | Worker | Runs BDD scenarios in a browser with `qa-e2e` | QA reports, screenshots |
| `developer` | Worker | Implements a plan or fixes findings with `dev`; local commits | Code edits, local commits |
| `ci-investigator` | Worker | Diagnoses failing CI with `pr-checks`; read-only | None |
| `milestone-delivery` | Orchestrator | Per milestone issue: plan, implement, review and QA cycle, PR | Branches, commits, push, PRs, issue comments |
| `pr-shepherd` | Orchestrator | Takes an open PR to clean: review feedback, CI, review and QA cycle | Commits, push, PR replies |
| `issue-resolver` | Orchestrator | `intake`: source items (Sentry) to deduplicated GitHub issues with severity and the resolve label; `resolve`: one issue to a hotfix or bugfix PR, then stops | Issues, labels, branches, PRs |
| `dependency-updater` | Orchestrator | Open dependency-bot PRs (and optionally outdated packages) to a hotfix PR for security fixes and a bugfix PR into the open release branch, with release notes read, code adapted, checks, and a review and QA cycle; supersedes the bot PRs, then stops | Branches, commits, push, PRs |
| `incident-responder` | Deprecated | Alias of `issue-resolver` for one observability error; no longer merges | Issues, branches, PRs |
| `inpi-watch` | Orchestrator | RPI analysis to tracked issues with labels, owner, and due dates | Issues, labels, comments |
| `nfse-compliance` | Orchestrator | Any official NFS-e change (note, version, XSD, annex, cronograma date, API, regulation, news) to one dated issue per obligation, rollout-strategy plan, implementation or delivery handoff, PR, auto-fix, risk rating, optional merge | Issues, branches, PRs, merge when allowed |
| `business-analyst` | Delivery | Source ticket to a milestone with business issues, or questions on the source, with `business-refinement` | Milestone, issues, labels, source comment |
| `tech-lead` | Delivery | Technical plan per issue and safe parallel order, with `technical-refinement` | Issue plans, labels |
| `readiness-reviewer` | Delivery | Ready or back to refinement, with `readiness-review`; never edits bodies | Labels, comments |
| `delivery-orchestrator` | Orchestrator | Starts a milestone's unblocked issues up to a limit, with `delivery-orchestration`; keeps the draft milestone PR, marks it ready, closes the milestone after it merges | Branches, labels, workflow dispatches, PR, milestone |
| `task-implementer` | Orchestrator | One issue on its task branch: `dev`, `quality-cycle`, `pr-create` into the milestone branch | Commits, push, PR, labels |
| `facebook-content` | Social | `generate`: plans, writes, renders, guards, and opens the review issue for a Facebook batch; `adjust <issue>`: redoes what `/adjust` comments ask for. Never publishes | Drive files, review issue, comments |
| `instagram-content` | Social | Same for Instagram: JPEG cards, carousels, Stories, Reels; items wait for the publisher's cron | Drive files, review issue, comments |
| `youtube-content` | Social | Same for YouTube Shorts and 16:9 long-form tutorials: narrated videos with credits, chapters, search-intent titles, thumbnails, synthetic media flag | Drive files, review issue, comments |
| `linkedin-content` | Social | Same for a LinkedIn company Page: cards, multi-image posts, videos; items wait for the publisher's cron (or a person, in manual mode) | Drive files, review issue, comments |
| `x-content` | Social | Same for an X account: 280-character posts from the week's themes, cards, optional link in a self-reply | Drive files, review issue, comments |
| `threads-content` | Social | Same for a Threads profile: 500-character posts from the week's themes, JPEG cards and carousels | Drive files, review issue, comments |

How the agents delegate to each other:

```mermaid
flowchart LR
  subgraph ORCH["Orchestrators"]
    MD["milestone-delivery"]
    PS["pr-shepherd"]
    IR["issue-resolver"]
    DU["dependency-updater"]
    NC["nfse-compliance"]
    TI["task-implementer"]
    DO["delivery-orchestrator"]
  end
  subgraph WORK["Workers"]
    DEV["developer"]
    CR["code-reviewer"]
    QA["qa-tester"]
    CI["ci-investigator"]
  end
  IRD["incident-responder<br/>deprecated alias"] -.-> IR
  DO -->|local run| TI
  DO -->|"CI: implement workflow"| TI
  MD -.->|"and watch the PRs"| PS
  NC --> PS
  MD & IR & DU & TI --> DEV & CR & QA
  PS & NC --> DEV & CR & QA & CI
```

`inpi-watch`, the delivery agents `business-analyst`, `tech-lead`, and `readiness-reviewer`, and the social agents `facebook-content`, `instagram-content`, `youtube-content`, `linkedin-content`, `x-content`, `threads-content`, and `social-competitor-watch` work alone.

Which skills each agent follows (an agent that delegates uses the skills through its workers):

```mermaid
flowchart LR
  subgraph AG["Agents"]
    BA["business-analyst"]
    TL["tech-lead"]
    RV["readiness-reviewer"]
    DO["delivery-orchestrator"]
    TI["task-implementer"]
    MD["milestone-delivery"]
    PS["pr-shepherd"]
    IR["issue-resolver"]
    DU["dependency-updater"]
    NC["nfse-compliance"]
    IW["inpi-watch"]
    SC["facebook-content<br/>instagram-content<br/>youtube-content<br/>linkedin-content<br/>x-content<br/>threads-content"]
    CW["social-competitor-watch"]
    DEV["developer"]
    CR["code-reviewer"]
    QA["qa-tester"]
    CI["ci-investigator"]
  end
  subgraph SK["Skills"]
    sBR["business-refinement"]
    sTR["technical-refinement"]
    sTP["ticket-plan"]
    sRR["readiness-review"]
    sDO["delivery-orchestration"]
    sDEV["dev"]
    sQC["quality-cycle"]
    sPC["pr-create"]
    sPF["pr-fix"]
    sMR["merge-risk"]
    sRC["review-changes"]
    sQE["qa-e2e"]
    sBDD["bdd-scenarios"]
    sCK["pr-checks"]
    sSI["sentry-issues"]
    sOT["observability-triage"]
    sDU["dependency-updates"]
    sTC["ticket-create"]
    sNT["nfse-technical-note-analysis"]
    sIN["inpi-trademark-watch"]
    sSP["social-content-plan"]
    sCG["copy-guard"]
    sIC["image-cards"]
    sVS["video-shorts"]
    sSR["social-review"]
    sCW["competitor-watch"]
  end
  BA --> sBR
  TL --> sTR & sTP
  RV --> sRR
  DO --> sDO
  TI --> sQC & sPC
  MD --> sTP & sQC & sPC
  PS --> sPF & sQC
  IR --> sSI & sOT & sTP & sQC & sPC
  DU --> sDU & sQC & sPC
  NC --> sNT & sTC & sQC & sPC & sPF & sMR
  IW --> sIN & sTC
  SC --> sSP & sCG & sIC & sVS & sSR
  CW --> sCW
  DEV --> sDEV
  CR --> sRC
  QA --> sQE & sBDD
  CI --> sCK
```

The review and QA loop that `quality-cycle` runs inside `task-implementer`, `milestone-delivery`, `pr-shepherd`, `issue-resolver`, `dependency-updater`, and `nfse-compliance`:

```mermaid
flowchart TD
  B["branch with the change"] --> R["Reviewer: code-reviewer<br/>review-changes on the full diff"]
  B --> Q["QA: qa-tester<br/>BDD scenarios with qa-e2e,<br/>or targeted validation"]
  R --> D{"both approve?"}
  Q --> D
  D -->|yes| P["push once, cycle log"]
  D -->|"no, rounds left"| F["Developer: developer<br/>dev fixes the findings"]
  F --> R2["re-review and re-test<br/>what changed and its regressions"]
  R2 --> D
  D -->|round limit| E["escalated: the question goes to the user,<br/>or ai:needs-human on the PR in CI"]
```

**Workers** run as subagents. Claude Code picks them by description, or you ask for them by name ("use the code-reviewer agent on this branch"). `quality-cycle` delegates its Reviewer, QA, and Developer roles to them when they are installed.

**Orchestrators** delegate to the workers. A subagent cannot start other subagents, so run an orchestrator as the main agent:

```bash
claude --agent ai-skills:milestone-delivery
```

For scheduled or CI runs, run it non-interactively. It then never waits for input: questions go to the issue or PR, and that item stops there.

```bash
claude -p --agent ai-skills:inpi-watch "process the latest RPI"
```

Started as a subagent instead, an orchestrator plays the roles itself one at a time, as `quality-cycle` describes.

## OpenCode

Every agent is also generated as an OpenCode agent in `plugins/ai-skills/opencode/agent/<name>.md`, with the same body. Copy the folder into the repository's `.opencode/agent/` (or `~/.config/opencode/agent/`) and install the skills with `npx skills add fbrissi/ai-skills -a opencode`. The files use the OpenCode 1.x agent format, which OpenCode 2.x still reads:

```yaml
---
description: >-
  Independent code reviewer. ...
mode: all
name: code-reviewer
permission:
  edit: deny
---
```

- `mode: all`: each agent runs as the main agent (`opencode run --agent <name>`) and as a subagent through the task tool, so orchestrators delegate to the workers the same way.
- `model` is unset: the agent uses the model of the run, or of its parent session.
- `permission.edit: deny` for the agents that cannot write files in Claude Code (`code-reviewer`, `ci-investigator`, `readiness-reviewer`). OpenCode's `edit` permission also covers writing new files, so the agents that may write but not edit in Claude Code (`qa-tester`, `tech-lead`, `business-analyst`) keep `edit` allowed and rely on the rules in their body.

```bash
opencode run --agent milestone-delivery "deliver milestone 3"
```

## Orchestrators

### milestone-delivery

Loads the milestone's open issues, skips the ones assigned to others or already in a PR, orders the rest by dependency and priority, and asks once for approval of the plan. For each issue: `ticket-plan`, a branch, `developer`, `quality-cycle` until `code-reviewer` and `qa-tester` approve, then `pr-create` with `Closes #<n>`. One PR per issue; dependent issues get stacked branches. Never merges. Say "and watch the PRs" to run the `pr-shepherd` loop on each one.

### pr-shepherd

Each round: `pr-fix` on the review comments and CI (in `review` mode it asks before the first push and before replying; in CI it always runs `auto`), then `quality-cycle` on the PR branch, then the `pr-fix` watch loop until CI settles. Repeats while new feedback arrives, up to the round limit. Never merges. With Settle `none` it does one round and finishes with `awaiting events` instead of watching, for a CI workflow that reacts to review events and starts the next run.

### issue-resolver

Two modes, each its own run. `intake` reads a source skill (`sentry-issues` by default) with its profile's filters and keeps one GitHub issue per source item, found by the marker `<!-- ai-issue source=sentry id=<id> -->`: it creates missing issues, refreshes open ones, and reopens closed ones when the item comes back. Each new issue gets a severity label from the delivery profile's hotfix criteria and the resolve label (`ai:resolve`), which starts a resolve run where the repository's workflows react to `issues: labeled`. `resolve` fixes one issue: `observability-triage` (or `ticket-plan` for an issue without a source), then a hotfix branch into the base branch for critical issues or a bugfix branch from and into the open release branch otherwise (with none, it opens a release: a milestone named after the next version, its release branch, and the issue moved into it, which `delivery-orchestration` completes after the fix merges; a blocker only when the branch cannot be created), a failing test first, `quality-cycle`, and `pr-create`, then it stops. It never waits for approval and never merges: `pr-fix` and the merge decision run on later events. Anything but a high-confidence code defect becomes a blocker comment for `requested-by`. Run on an issue whose PR merged, it marks the source item resolved when the source profile allows it.

```bash
claude -p --agent ai-skills:issue-resolver "intake"
claude -p --agent ai-skills:issue-resolver "resolve issue 42"
```

### dependency-updater

One run per schedule with `dependency-updates`: it collects the open Dependabot or Renovate PRs into the base branch (and outdated packages when the profile asks) and the open advisories, reads each package's release notes and upgrade guide, adapts the code with `developer`, holds back what is unsafe with a reason, and runs the checks and `quality-cycle` with `code-reviewer` and `qa-tester`. It branches like `issue-resolver`: security updates (high or critical advisory, or the hotfix label) go to a hotfix branch into the base branch with a release section; the rest go to a bugfix branch into the open release branch; with none, it opens a release (milestone, release branch, and a `Dependency updates <date>` tracking issue) that `delivery-orchestration` completes after the PR merges, and waits for a later run (no blocker) only when the release branch cannot be created. Each PR, opened with `pr-create`, supersedes the bot PRs it covers; a later run updates the open PR of its kind. It never closes or merges bot PRs and never waits for approval: `pr-fix` and the merge decision run on later events. A separate agent rather than an `issue-resolver` mode, because there is no issue to resolve: each run gathers many packages from the bots and advisories into at most two PRs.

```bash
claude -p --agent ai-skills:dependency-updater "update dependencies"
```

### incident-responder (deprecated)

Kept as an alias so existing callers keep working: it runs `observability-triage` on one error and, for a high-confidence code defect, finds or creates the GitHub issue and resolves it as `issue-resolver` does. It no longer watches the PR or merges. Move callers to `issue-resolver`; the alias will be removed in a later release.

### inpi-watch

Runs `inpi-trademark-watch` for each RPI, then creates or updates `INPI: RPI <n>` with category and urgency labels, the owner, and the earliest deadline as the due date. Optionally one issue per action. When a new dispatch settles or changes an earlier action, it comments on the earlier issue, and closes it only when the profile allows. Never files anything with INPI.

### nfse-compliance

Handles every official NFS-e Nacional change: a new technical note or version, an XSD package, an annex, a cronograma date of any note, an API change, a regulation, or news. It usually receives a watcher item issue from the `nfse-watch` workflow of fbrissi/github-actions (one issue per official item, later changes as comments, each with an `nfse-watch-data` marker); in `scan` mode it reads the official pages itself. For each pending change: `nfse-technical-note-analysis` from the official files (field-level XSD and annex diffs), then one dated issue per obligation with category labels, estimates, priority, and due dates from the official dates and the rollout plan. It never duplicates: an open issue of the item is updated, a delivered one gets one linked follow-up with only the delta, and one closed as not planned is never reopened. Cosmetic changes and removals are recorded without new work. Issues go to the milestone the request's or the profile's milestone policy names. With a delivery label it labels the issues and stops, so the delivery flow implements them; otherwise required changes are implemented by the project's rollout strategy (request, else the profile's `## Rollout strategy`, else homologation first and production on the official date) on `feature/nfse-nt-<n>-<slug>`, go through `quality-cycle` and `pr-create`, then the `pr-shepherd` loop in `auto` mode until approved, then `merge-risk` in `decide` mode within the merge limit. It marks what it handled on the watcher issue, holds and mentions the owner above the limit, and mentions the owner on the merge of every regulatory change so its deploy reaches them. It never deploys.

### Social content

`facebook-content`, `instagram-content`, `youtube-content`, `linkedin-content`, `x-content`, and `threads-content` each run one platform of the [social content flow](social-content.md). `generate` follows `social-content-plan`, writes the copy, renders media with `image-cards` and `video-shorts`, passes `copy-guard`, validates the manifest, and opens the review issue with `social-review`. `adjust <issue>` restores the batch from the issue, applies only the `/adjust` comments of people with write access, and posts a revision. They are headless, never ask, never approve, and never publish: the publishers (`facebook-publish`, `instagram-publish`, `youtube-publish`, `linkedin-publish`, `x-publish`, `threads-publish`) run in a separate deterministic workflow after a person comments `/aprove`.

```bash
claude -p --agent ai-skills:youtube-content "generate"
```

`social-competitor-watch` follows `competitor-watch` to refresh the competitive brief that `social-content-plan` reads through the profile's `competitive_brief`. It uses official APIs and the manual inbox only, skips a source without credentials, keeps counter-angles within the profile's Allowed claims, and leaves the brief files for the caller to commit or upload.

```bash
claude -p --agent ai-skills:social-competitor-watch "run"
```

### Delivery flow

`business-analyst`, `tech-lead`, `readiness-reviewer`, `delivery-orchestrator`, and `task-implementer` run one step each of the [delivery flow](delivery-flow.md): business refinement, technical refinement, readiness review, orchestration, and implementation. Each step is its own non-interactive run, usually started by a workflow, and moves issues through the `status:*` labels. Every run ends with one status label per issue in scope and, for each blocked item, a comment starting with `<!-- ai-delivery blocker stage=<stage> -->` and `Blocked: <line>`, plus a `Blocked:` list in its report, so a workflow can chain the next step or hand off to `requested-by`. The first three only change issues; they follow their skill and stop if it is not installed. With a GitHub milestone as the source, `business-analyst` reorganizes the milestone's existing issues in place instead of creating new ones.

`delivery-orchestrator` never codes. In CI it dispatches the implement workflow for each unblocked issue, up to `max-parallel`, and exits; it is re-run when a task PR merges into the milestone branch. Locally it delegates each task to `task-implementer`, or plays that role itself one task at a time when it cannot start subagents. Task PRs target the milestone branch; it opens the milestone PR into the base branch as a draft early, keeps its body current, marks it ready when every issue is done, and closes the milestone after a person approves and it merges.

`task-implementer` checks out the task branch, implements the issue with `developer`, runs `quality-cycle` with `code-reviewer` and `qa-tester` until both approve, opens a PR into the milestone branch with `pr-create`, and marks the issue `in-review`. It never exits with the issue `in-progress`: an escalated cycle still opens the PR, labeled `ai:needs-human`, with the issue `in-review`; an unclear requirement, or an escalation with nothing to push, moves the issue to `technical-blocked`. In CI, QA uses a real browser when the profile's `QA in CI setup` starts a test environment, and when the profile has none runs targeted validation (focused tests, the app or API headless, smoke checks) without escalating. A setup that does not come up blocks the scenarios covering the change, and QA returns CHANGES REQUIRED with an environment finding. The PR follow-up (`pr-shepherd` or `pr-fix`, then the repository's merge process) is a separate run. None of these agents merges.

```bash
claude -p --agent ai-skills:delivery-orchestrator "milestone JIRA:ABC-123 max-parallel 2"
```

## Auto-merge

`nfse-compliance` can merge its own PRs. It stops before merging unless every condition holds:

1. **Auto-merge is on.** It is off by default. Turn it on, or off again, in its profile's Automation section (`docs/ai/nfse-technical-note-analysis.md`), or for one run in the request ("no merge", "auto-merge on"). Missing values fall back to `docs/ai/merge-risk.md`.
2. **A person approved the PR** on the current head commit (`Required human approvals`, default 1), CI is green, and no review thread is open.
3. **The risk rating is within the limit** (`Max risk to merge`, default 2), after the profile's risk floors.

The `merge-risk` skill posts its assessment on the PR every time, merged or held. Merges never use admin rights or bypass branch protection, so branch protection remains the final safeguard.

## Profiles

The agents read the profiles of the skills they use:

| Agent | Profiles |
| --- | --- |
| `milestone-delivery` | `delivery` (branch templates), plus the cycle profiles |
| `pr-shepherd` | `quality-cycle`, `review-changes`, `qa-e2e`, `bdd-scenarios` |
| `issue-resolver`, `incident-responder` | `delivery` (branches and `## Issue resolution`), the source skill's (`sentry-issues`), `observability-triage`, plus the cycle profiles |
| `dependency-updater` | `dependency-updates`, `delivery` (branches, `Bugfix release branch`, `## Issue resolution` labels, `## Release notes`), plus the cycle profiles |
| `inpi-watch` | `inpi-trademark-watch` (Automation section) |
| `nfse-compliance` | `nfse-technical-note-analysis` (Automation section), `merge-risk`, plus the cycle profiles |
| `business-analyst`, `tech-lead`, `readiness-reviewer`, `delivery-orchestrator` | `delivery` (`docs/ai/delivery.md`) |
| `task-implementer` | `delivery`, plus the cycle profiles |
| `facebook-content`, `instagram-content`, `youtube-content`, `linkedin-content`, `x-content`, `threads-content` | `social-content` (`docs/ai/social-content.md`) |
| `social-competitor-watch` | `social-content` (`docs/ai/social-content.md`, its `competitor_watch` parameters) |
