# ai-skills

Personal library of reusable AI agent skills. Plain [Agent Skills](https://agentskills.io) for Claude Code, Codex CLI, OpenCode, Cursor, GitHub Copilot and any harness the `skills` CLI supports, plus Claude Code and OpenCode agents built on them. Sources live in `.rulesync/`; [Rulesync](https://github.com/dyoshikawa/rulesync) generates the harness folders and the Claude Code plugin.

## Skills

| Group | Skills |
| --- | --- |
| Guidelines | [`learn`](docs/skills/learn.md), [`skill-authoring`](docs/skills/skill-authoring.md) |
| Ticket | [`ticket-plan`](docs/skills/ticket-plan.md), [`ticket-ask`](docs/skills/ticket-ask.md), [`ticket-create`](docs/skills/ticket-create.md) |
| PR | [`pr-create`](docs/skills/pr-create.md), [`pr-fix`](docs/skills/pr-fix.md), [`pr-checks`](docs/skills/pr-checks.md), [`review-changes`](docs/skills/review-changes.md) |
| Orchestration | [`dev`](docs/skills/dev.md), [`ship`](docs/skills/ship.md), [`todo`](docs/skills/todo.md), [`work-cleanup`](docs/skills/work-cleanup.md) |
| Delivery | [`business-refinement`](docs/skills/business-refinement.md), [`technical-refinement`](docs/skills/technical-refinement.md), [`readiness-review`](docs/skills/readiness-review.md), [`delivery-orchestration`](docs/skills/delivery-orchestration.md) |
| Delivery ops | [`milestone-pause`](docs/skills/milestone-pause.md), [`milestone-resume`](docs/skills/milestone-resume.md), [`milestone-watch`](docs/skills/milestone-watch.md), [`milestone-watch-cancel`](docs/skills/milestone-watch-cancel.md), [`milestone-report`](docs/skills/milestone-report.md) ([flow](docs/delivery-flow.md#operate-milestones)) |
| Quality | [`bdd-scenarios`](docs/skills/bdd-scenarios.md), [`qa-e2e`](docs/skills/qa-e2e.md), [`quality-cycle`](docs/skills/quality-cycle.md) |
| Operations | [`observability-triage`](docs/skills/observability-triage.md), [`sentry-issues`](docs/skills/sentry-issues.md), [`dependency-updates`](docs/skills/dependency-updates.md), [`merge-risk`](docs/skills/merge-risk.md) |
| Brazil | [`inpi-trademark-watch`](docs/skills/inpi-trademark-watch.md), [`nfse-technical-note-analysis`](docs/skills/nfse-technical-note-analysis.md) |
| Social | [`competitor-watch`](docs/skills/competitor-watch.md), [`social-content-plan`](docs/skills/social-content-plan.md), [`copy-guard`](docs/skills/copy-guard.md), [`image-cards`](docs/skills/image-cards.md), [`video-shorts`](docs/skills/video-shorts.md), [`social-review`](docs/skills/social-review.md), [`social-results`](docs/skills/social-results.md), [`facebook-publish`](docs/skills/facebook-publish.md), [`instagram-publish`](docs/skills/instagram-publish.md), [`youtube-publish`](docs/skills/youtube-publish.md), [`linkedin-publish`](docs/skills/linkedin-publish.md), [`x-publish`](docs/skills/x-publish.md), [`threads-publish`](docs/skills/threads-publish.md) ([flow](docs/social-content.md)) |
| Media | [`flow-video-ad`](docs/skills/flow-video-ad.md) |

Full catalog and per-harness usage: [docs/](docs/README.md).

## Agents (Claude Code and OpenCode)

| Kind | Agents |
| --- | --- |
| Workers | `code-reviewer`, `qa-tester`, `developer`, `ci-investigator` |
| Orchestrators | `milestone-delivery`, `pr-shepherd`, `issue-resolver`, `dependency-updater`, `inpi-watch`, `nfse-compliance` |
| Delivery flow | `business-analyst`, `tech-lead`, `readiness-reviewer`, `delivery-orchestrator`, `task-implementer` ([flow](docs/delivery-flow.md)) |
| Social content | `facebook-content`, `instagram-content`, `youtube-content`, `linkedin-content`, `x-content`, `threads-content`, `social-competitor-watch` ([flow](docs/social-content.md)) |

They ship with every skill as the `ai-skills` Claude Code plugin:

```text
/plugin marketplace add fbrissi/ai-skills
/plugin install ai-skills@fbrissi
```

Run an orchestrator as the main agent so it can delegate to the workers: `claude --agent ai-skills:milestone-delivery`. `nfse-compliance` can merge its own PRs, but only with auto-merge turned on (off by default), a human approval, and a risk rating within the limit. The same agents are generated for OpenCode in `plugins/ai-skills/opencode/agent/` (copy them into `.opencode/agent/`; run with `opencode run --agent <name>`). Details: [docs/claude-code-agents.md](docs/claude-code-agents.md).

## Install

Install with the [`skills` CLI](https://github.com/vercel-labs/skills) (requires Node.js 22.20+). It asks which skills, which harnesses, and whether to install in the current project or for your user:

```bash
npx skills add fbrissi/ai-skills
```

For your user, in every project:

```bash
npx skills add fbrissi/ai-skills -g
```

Without prompts (example: every skill for Claude Code and Codex, user-level):

```bash
npx skills add fbrissi/ai-skills -g -s '*' -a claude-code -a codex -y
```

Update or remove later:

```bash
npx skills update
```

```bash
npx skills check
```

```bash
npx skills remove
```

Pin a release with `npx skills add fbrissi/ai-skills@v0.1.0` (see [CHANGELOG.md](CHANGELOG.md) and [Releases](https://github.com/fbrissi/ai-skills/releases)). Releases also move the tags `vX` and `vX.Y` to the newest `vX.Y.Z` of their line. Pin `v1` to get every compatible release (a breaking change bumps the major), or `v1.Y` for one minor line's fixes. Pin `vX.Y.Z` for a fixed version.

Agent ids for `-a`: `claude-code`, `codex`, `opencode`, `cursor`, `github-copilot` ([full list](https://github.com/vercel-labs/skills/blob/main/docs/agents.md)). Codex, OpenCode, Cursor and Copilot share `.agents/skills/` in a project. Start a new session afterwards so the harness picks up the skills.

`pr-fix` and `review-changes` run a bash script and need `gh` and `jq`; on Windows use Git Bash or WSL. More in [requirements](docs/README.md#requirements).

| Harness | Invoke |
| --- | --- |
| Claude Code, Cursor, GitHub Copilot | `/pr-fix 123` |
| Codex CLI | `$pr-fix 123` |
| OpenCode | "use the pr-fix skill on PR 123" |

Projects that use Rulesync can pull the skills as a declarative source instead: see [docs/install-in-a-project.md](docs/install-in-a-project.md).

## Comment commands

The comment commands of the delivery and social content flows (`/ai-resume`, `/ai-complement`, `/branch-update`, `/adjust`, `/aprove`) are run by the reusable workflows of [fbrissi/github-actions](https://github.com/fbrissi/github-actions); their usage is in its canonical [comment commands table](https://github.com/fbrissi/github-actions#comment-commands). The skills here only write the handoff and review comments those commands answer ([delivery flow](docs/delivery-flow.md#resume), [social content](docs/social-content.md)). This repository's own CI enables only:

- `/ai-complement` and its alias `/ai-complemente` (`.github/workflows/ai-complement.yml`), the agent in the `code-review` environment writing as the task App (`TASK_APP_CLIENT_ID`) in `ai-task`, its publish job in `ai-publish`, with credentials from AWS Secrets Manager (no GitHub secret); see [docs/contributing.md](docs/contributing.md#ci-and-releases).
- `/ai-resume` (`.github/workflows/ai-resume.yml`), which dispatches again a stopped `code-review`, `qa`, `pr-fix`, `merge-decision`, or `dependency-update` stage on `main`; it runs no agent and acts as the `AGENT_APP_*` App in `ai-publish`.
- `/branch-update` (`.github/workflows/branch-update-command.yml`) on a pull request, suggested in a comment when Quality Checks fails and its branches are behind; the agent in the `code-review` environment and the `AGENT_APP_*` App's jobs (suggestion and publish) in `ai-publish`, with credentials from AWS Secrets Manager (no GitHub secret); see [docs/contributing.md](docs/contributing.md#ci-and-releases).

## Develop

Requires Node.js 22.22+. Edit only `.rulesync/`, `shared/` and `docs/`. `AGENTS.md`, `CLAUDE.md`, and the plugin in `plugins/ai-skills/` (except its `.claude-plugin/plugin.json`), including the OpenCode agents in `plugins/ai-skills/opencode/agent/`, are generated by `npm run generate` and committed; the harness folders (`.claude/`, `.agents/`, `.cursor/`, `.opencode/`, `.github/skills/`) are generated and gitignored.

```bash
npm install
```

```bash
npm run generate
```

```bash
npm run check
```

See [docs/contributing.md](docs/contributing.md) for the workflow, CI and releases.

## License

[MIT](LICENSE). Several skills are adapted from [Kompass](https://github.com/kompassdev/kompass) (MIT), and `copy-guard` adapts rules from `humanizer-pt-br` and `no-ai-slop` (MIT); see [NOTICE.md](NOTICE.md).
