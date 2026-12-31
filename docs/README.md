# ai-skills documentation

## Skill catalog

| Group | Skill | What it does | Side effects |
| --- | --- | --- | --- |
| Guidelines | [`learn`](skills/learn.md) | Captures non-obvious session learnings into `AGENTS.md`/`CLAUDE.md` | Edits guidance files |
| Guidelines | [`skill-authoring`](skills/skill-authoring.md) | Creates or optimizes an Agent Skill | Edits skill files |
| Ticket | [`ticket-plan`](skills/ticket-plan.md) | Repo-grounded implementation plan from a ticket/request; optional sync | Ticket update only when asked |
| Ticket | [`ticket-ask`](skills/ticket-ask.md) | Answers a question on a ticket and posts the reply | Posts a ticket comment |
| Ticket | [`ticket-create`](skills/ticket-create.md) | Creates a ticket summarizing current work | Creates a ticket |
| PR | [`pr-create`](skills/pr-create.md) | Pushes the branch and opens a PR with a linked ticket | Push, PR, optional ticket |
| PR | [`pr-fix`](skills/pr-fix.md) | Triages review feedback and CI, fixes, pushes, replies; optional watch loop | Commits, push, PR replies |
| PR | [`pr-checks`](skills/pr-checks.md) | Diagnoses failing PR checks: failing step, real error, cause class, and fix | Fixes only when asked |
| PR | [`review-changes`](skills/review-changes.md) | Graded review of local changes, a branch, or a PR; optional publish | Review only when asked |
| Orchestration | [`dev`](skills/dev.md) | Implements a request or ticket and validates it; optionally ships | Code edits (+ ship) |
| Orchestration | [`ship`](skills/ship.md) | Branch → commit → push → PR | Branch, commit, push, PR |
| Orchestration | [`todo`](skills/todo.md) | Works through a checklist file item by item with approval and commits | Code edits, commits |
| Orchestration | [`work-cleanup`](skills/work-cleanup.md) | Removes leftover branches and worktrees of finished work after an itemized confirmation | Deletes confirmed branches and worktrees |
| Delivery | [`business-refinement`](skills/business-refinement.md) | Source ticket to a milestone with business issues, or questions on the source | Milestone, issues, labels, source comment |
| Delivery | [`technical-refinement`](skills/technical-refinement.md) | Technical plan per issue and a cross-issue pass for safe parallel work | Issue plans, dependencies, labels |
| Delivery | [`readiness-review`](skills/readiness-review.md) | Ready, or back to business or technical refinement, with a reason | Labels, one comment per issue |
| Delivery | [`delivery-orchestration`](skills/delivery-orchestration.md) | Milestone and task branches, starts unblocked issues up to a limit, opens the milestone PR | Branches, labels, workflow dispatches, PR |
| Delivery ops | [`milestone-pause`](skills/milestone-pause.md) | Stops new AI work on chosen milestones while work in flight finishes; repo-wide fallback when the callers cannot pause per milestone | Milestone description marker (or disables workflows) |
| Delivery ops | [`milestone-resume`](skills/milestone-resume.md) | Removes the pause, re-enables workflows when safe, dispatches orchestrate, and retries dispatch-limit handoffs with consent | Milestone description, workflow dispatches, comments |
| Delivery ops | [`milestone-watch`](skills/milestone-watch.md) | Schedules a low-token recurring watch: progress, stuck items, loops, and actions; merges task PRs into `release/*` or resumes handoffs only when opted in | Schedule; merges and comments only when authorized |
| Delivery ops | [`milestone-watch-cancel`](skills/milestone-watch-cancel.md) | Cancels a milestone watch and reports the final state | Deletes the schedule |
| Delivery ops | [`milestone-report`](skills/milestone-report.md) | Reports done and remaining issues (counts and percentages), remaining work by status, hours active, and the estimated time left | None (read-only) |
| Quality | [`bdd-scenarios`](skills/bdd-scenarios.md) | Maps features and writes Gherkin scenarios with roles, tags, and a coverage matrix | Writes feature files |
| Quality | [`qa-e2e`](skills/qa-e2e.md) | Runs BDD scenarios in a real browser at desktop and mobile viewports and checks downloaded document content; APPROVED or CHANGES REQUIRED | Writes a QA report |
| Quality | [`quality-cycle`](skills/quality-cycle.md) | Review + QA → fixes → re-review and re-test until both approve or a round limit | Local commits, cycle log; push once |
| Operations | [`observability-triage`](skills/observability-triage.md) | Traces a production error from an observability tool to its root cause, with confidence and a recommendation | None |
| Operations | [`sentry-issues`](skills/sentry-issues.md) | Lists unresolved Sentry issues with the project's filters, reads stack traces, and writes deduplicated tracker issue bodies; resolves after merge when allowed | Sentry status only on `resolve` |
| Operations | [`dependency-updates`](skills/dependency-updates.md) | Combines the open dependency-bot PRs (and optionally outdated packages) into a hotfix PR for security fixes and a bugfix PR into the open release branch: reads release notes, adapts the code, holds back what is unsafe, runs the checks and a review and QA cycle, and supersedes the bot PRs | Branches, commits, push, PRs |
| Operations | [`merge-risk`](skills/merge-risk.md) | Rates a PR's production risk 1-5 and decides MERGE or HOLD; merges only when allowed | PR comment, merge when allowed |
| Brazil | [`inpi-trademark-watch`](skills/inpi-trademark-watch.md) | Analyzes an INPI RPI issue for a watched trademark: actions and deadlines | Writes an issue body file |
| Brazil | [`nfse-technical-note-analysis`](skills/nfse-technical-note-analysis.md) | Maps any official NFS-e Nacional change (note, version, XSD, annex, cronograma date, API, regulation, news) to code changes, a risk, and a rollout plan by the project's rollout strategy | Writes an issue body file |
| Social | [`competitor-watch`](skills/competitor-watch.md) | Collects competitors' posts and ads from official APIs and a manual inbox and writes the competitive brief (formats, hooks, offers, cadence, gaps, counter-angles tied to allowed claims) the planner reads | Writes the brief files |
| Social | [`social-content-plan`](skills/social-content-plan.md) | Dated slots and sourced briefs for the next Facebook, Instagram, or YouTube batch; skeleton manifest | Writes the batch directory |
| Social | [`copy-guard`](skills/copy-guard.md) | Mandatory check for AI writing tells, engagement bait, unsupported claims (pt-BR and English) | None |
| Social | [`image-cards`](skills/image-cards.md) | Social cards and thumbnails rendered offline with Playwright in Docker | Writes images |
| Social | [`video-shorts`](skills/video-shorts.md) | 9:16 Shorts and Reels, or 16:9 long-form videos with chapters, with Remotion, Piper or Azure AI Speech narration, music, and credits | Writes videos |
| Social | [`social-review`](skills/social-review.md) | Drive upload and GitHub review issue with a manifest marker; `/adjust` revisions | Drive files, issue, comments |
| Social | [`social-results`](skills/social-results.md) | Reads the metrics of our published posts, 7 and 28 days later, and compares them with our median | Social memory files in Drive |
| Social | [`facebook-publish`](skills/facebook-publish.md) | Deterministic Graph API scheduler for approved posts, photos, and Reels | Scheduled Page posts |
| Social | [`instagram-publish`](skills/instagram-publish.md) | Deterministic Instagram publisher, one due item per run, media in a public bucket | Instagram posts, bucket objects |
| Social | [`youtube-publish`](skills/youtube-publish.md) | Deterministic YouTube uploader with `publishAt` scheduling | YouTube videos |
| Social | [`linkedin-publish`](skills/linkedin-publish.md) | Deterministic LinkedIn Page publisher, one due item per run, read-back duplicate check, manual mode | LinkedIn posts |
| Social | [`x-publish`](skills/x-publish.md) | Deterministic X publisher (API v2, OAuth 2.0), one due item per run, link in a self-reply, manual mode | X posts |
| Social | [`threads-publish`](skills/threads-publish.md) | Deterministic Threads publisher, container then publish, one due item per run, manual mode | Threads posts, bucket objects |
| Media | [`flow-video-ad`](skills/flow-video-ad.md) | Plans a Google Flow ad with real screen footage and assembles the video | Writes files in the ads folder |

How they fit together:

```text
ticket-plan ──► dev ──► ship ──► pr-create ──► pr-fix (loop) ◄── review-changes (publish)
                                                   ▲
                                                pr-checks
                 ▲                                   
ticket-ask   ticket-create   todo   learn   skill-authoring   work-cleanup

bdd-scenarios ──► qa-e2e ──┐
                           ├──► quality-cycle ──► dev (fixes) ──► loop until both approve ──► ship / pr-create
review-changes ────────────┘

observability-triage ──► dev ──► quality-cycle ──► pr-create ──► pr-fix (loop) ──► merge-risk

sentry-issues ──► tracker issues ──► observability-triage ──► dev ──► quality-cycle ──► pr-create (issue-resolver)

dependency-updates ──► dev (breaking changes) ──► quality-cycle ──► pr-create (dependency-updater)

business-refinement ──► technical-refinement ──► readiness-review ──► delivery-orchestration ──► dev ──► quality-cycle ──► pr-create

social-content-plan ──► image-cards / video-shorts ──► copy-guard ──► social-review ──► (approval) ──► facebook-publish / instagram-publish / youtube-publish / linkedin-publish / x-publish / threads-publish ──► social-results ──► (next plan)
```

The delivery skills, their agents, statuses, and CI use are described once in [delivery-flow.md](delivery-flow.md).

The Brazil and Media skills stand alone and read a project profile. The Social skills and their agents are described once in [social-content.md](social-content.md).

## Agents

Claude Code agents that combine these skills (review, QA, and developer roles, the delivery flow roles, plus milestone, PR, incident, INPI, and NFS-e orchestrators) ship as a Claude Code plugin and as OpenCode agents. See [claude-code-agents.md](claude-code-agents.md).

## Project profiles

Domain skills keep the method in the skill and the project's specifics in a profile: a Markdown file in your repository, by default `docs/ai/<skill>.md`. Pass another path in the request ("profile docs/x.md") to override it. Each of these skills ships `references/profile-template.md` to start from (the delivery skills share `references/delivery-profile.md`); without a profile, the skill asks for the missing values (or fails clearly in automation).

In CI (`CI` or `GITHUB_ACTIONS` set), or when a caller says so, no skill asks or waits: each question point uses its non-interactive default or posts one blocker comment on the issue or PR, mentioning the requester and saying how to resume (reply `/ai-resume`, optionally with instructions, where the resume workflow runs), and stops. The rule is the shared [`non-interactive.md`](../shared/references/non-interactive.md) reference.

| Skill | Profile holds |
| --- | --- |
| `inpi-trademark-watch` | the mark, classes, specification, own processes, watch pattern and variants, language, owner |
| `nfse-technical-note-analysis` | scope, documents to read, code map, implementation rules, release facts, rollout strategy, language |
| `bdd-scenarios` | features folder, step language, source paths, roles and tags, test data sources, mail catcher, sandboxes |
| `qa-e2e` | URLs, start and reset commands, scenarios folder, test account source, mail catcher, test modes, document text extraction, viewports, report folder |
| `quality-cycle` | round limit, base branch, cycle log folder, checks, triage policy, follow-up tracker, shipping preference |
| `observability-triage` | provider and access, project and environment, release mapping, code map and owners, known noise |
| `sentry-issues` | organization, projects, environment, period, filters, limit, tracker title and labels, code map, resolve after merge, known noise |
| `dependency-updates` | ecosystems, directories, bots, outdated level, labels, packages never to update or to hold, supply chain, checks and extra validation, schedule; branches and the bugfix target from `delivery` |
| `merge-risk` | auto-merge, max risk, base branches and per-base limits, merge method, required human approvals, hold labels, path floors |
| `business-refinement`, `technical-refinement`, `readiness-review`, `delivery-orchestration` (one shared `docs/ai/delivery.md`) | repository scope and code map, source tracker, milestone template, languages, status labels and Project, triage fields and Size scale, base branch, branch templates, implement workflow, parallel limit, research sources, context |
| Social skills (one shared `docs/ai/social-content.md`) | audience, goal, offer, allowed and forbidden claims with sources, real screens, calendar hooks, voice; JSON parameters: time zone, UTM, blackout dates, brand, copy guard additions, review label and Drive root, per-platform schedule and formats, video voice and music |
| `flow-video-ad` | product name and pronunciation, folders, claim sources, forbidden claims, character, voice, setting, crop, end card, privacy rules |

## Using the skills per harness

Folders below are where `npx skills add` installs (project / user scope).

| Harness | `-a` id | Project folder | User folder | Invoke explicitly | Guide |
| --- | --- | --- | --- | --- | --- |
| Claude Code | `claude-code` | `.claude/skills/` | `~/.claude/skills/` | `/pr-fix 123` | [claude-code.md](harnesses/claude-code.md) |
| Codex CLI | `codex` | `.agents/skills/` | `~/.agents/skills/` | `$pr-fix 123` | [codex-cli.md](harnesses/codex-cli.md) |
| OpenCode | `opencode` | `.agents/skills/` | `~/.config/opencode/skills/` | "use the pr-fix skill on PR 123" | [opencode.md](harnesses/opencode.md) |
| Cursor | `cursor` | `.agents/skills/` | `~/.cursor/skills/` | `/pr-fix 123` | [cursor.md](harnesses/cursor.md) |
| GitHub Copilot | `github-copilot` | `.agents/skills/` | `~/.copilot/skills/` | `/pr-fix 123` | [github-copilot.md](harnesses/github-copilot.md) |

Most harnesses share `.agents/skills/`, so one project install serves all of them. Each harness page also lists the folders it reads natively and the Rulesync alternative.

Every harness also picks a skill **automatically** when your request matches its description (for example "address the review comments on this PR" triggers `pr-fix`).

## Installing

- **`skills` CLI** (recommended): `npx skills add fbrissi/ai-skills` for the current project, add `-g` for your user, and run `npx skills update` to update. See the [README](../README.md#install).
- **Rulesync projects**: pull the skills as a declarative source, see [install-in-a-project.md](install-in-a-project.md).
- **Claude Code plugin**: skills and agents together, see [claude-code-agents.md](claude-code-agents.md#install).

## Requirements

- `git`. Also `gh` (authenticated) for GitHub PR/issue skills, `glab` for GitLab, and `bash` + `jq` for `scripts/pr-context.sh` (`pr-fix`, `review-changes`) and `scripts/failed-checks.sh` (`pr-checks`). On Windows, run the harness from Git Bash or WSL for those skills.
- Jira/Linear/other tickets need some access to that tracker: an MCP server or connector, a project or harness tool (for example an OpenCode tool in `.opencode/tools/`), an authenticated CLI, the tracker's REST API with credentials already in the environment (for Jira `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`), or a public URL. Ticket skills stop without it; `review-changes` continues and notes the missing ticket. See [tickets](../shared/references/tickets.md).
- `qa-e2e` (and the QA step of `quality-cycle`) needs a browser automation capability in the harness and a running local or staging stack.
- `observability-triage` needs access to the observability tool (MCP server, CLI, or a token already in the environment).
- `sentry-issues` needs `SENTRY_AUTH_TOKEN` and `SENTRY_ORG` in the environment (optional `SENTRY_BASE_URL`), and `bash`, `curl`, and `jq` for its script, or a Sentry MCP server.
- `dependency-updates` needs the package managers of the ecosystems it updates, and network access to their registries and release notes.
- The Social skills need Node.js 22+; `image-cards` needs Docker (or `playwright-core`), `video-shorts` needs `ffmpeg`, `ffprobe`, and Python with `piper-tts`, and `social-review` and the publishers need the platform credentials listed in [social-content.md](social-content.md#environment).
- The milestone skills (`milestone-pause`, `milestone-resume`, `milestone-watch`, `milestone-watch-cancel`, `milestone-report`) need Node.js 22+ and `gh` (authenticated); per-milestone pause needs the repository's stage callers on `fbrissi/github-actions` v1.46.0 or later, or on a wrapper whose workflow gates on the marker.
- `inpi-trademark-watch` needs Ruby and `unzip` to download RPI issues; `flow-video-ad` needs `ffmpeg` and `whisper-cli` to assemble the video.

## Background

- [Kompass analysis](kompass-analysis.md): which Kompass commands were ported, merged, or dropped, and why.
- [Contributing](contributing.md): repo layout, shared files, and the authoring workflow.
