# nfse-technical-note-analysis

Analyzes any official NFS-e Nacional (SEFIN/CGNFS-e) change against your codebase and writes an issue body: restricted production and production dates, the field-level changes from the official files, the code changes required, the risk, and a rollout plan by your project's rollout strategy. Changes: a new technical note (Nota Técnica) or version, an XSD package, an annex, a document, a regulation, a cronograma row of any note, an API page, a page, or news.

**Requires:** a [project profile](../README.md#project-profiles) at `docs/ai/nfse-technical-note-analysis.md` (recommended; without it the skill builds the code map by searching). Node.js 22+ for its script. For PDFs: `pdftotext`.

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Change | watcher item issue (`gh issue view <n> --json number,title,state,stateReason,body,comments`), NT text, PDF, or any official URL | asks |
| Source URL | official URL | the change's URLs |
| History | the official "Atualizações e implantações" and cronograma pages | read from gov.br when online |
| Rollout strategy | text or a document path | the profile's `## Rollout strategy`, else the generic default |
| Output | path of the issue body | printed |
| Profile | path | `docs/ai/nfse-technical-note-analysis.md` |

Start the profile from [`references/profile-template.md`](../../.rulesync/skills/nfse-technical-note-analysis/references/profile-template.md): scope, documents to read, code map, implementation rules, release facts, rollout strategy.

## Watcher issues

The `nfse-watch` workflow of [fbrissi/github-actions](https://github.com/fbrissi/github-actions) keeps one issue per official item (a technical note with its files, an XSD package per environment, a schedule row by note and release, ...) and comments later changes on it. Each change carries `<!-- nfse-watch-data {json} -->`: `id`, `item`, `change` (`added`, `changed`, `removed`), `cosmetic`, `kind`, `url`, `page`, `note`, `version`, `dates`, and `before`/`after` (`modified`, `size`, `sha256`, `cells`). The agent marks the changes it handled with `<!-- nfse-compliance handled ids=... -->`.

## Script

`node <skill-dir>/scripts/nfse-change.mjs` (JSON output):

| Command | What it prints |
| --- | --- |
| `changes <issue.json> [--handled id,...]` | The item, its deadline, the issue it follows, and every change with `handled` and the analysis method of its kind. |
| `xsd-diff <old.zip or dir> <new.zip or dir>` | Files added and removed, and per component path (`TCServ/cServ`, `@attribute`) the type, occurrences, base, enumerations, and facets that changed; comments and layout are ignored. |
| `xlsx-diff <old.xlsx> <new.xlsx>` | Rows added and removed per sheet, and sheets added or removed. |

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/nfse-technical-note-analysis https://www.gov.br/nfse/.../nt-015.pdf` |
| Codex CLI | `$nfse-technical-note-analysis watcher issue /tmp/issue.json output /tmp/nt/issue.md` |
| OpenCode | "use the nfse-technical-note-analysis skill on issue #42" |

## What it does

1. Identifies each pending change and its item; a cosmetic change is recorded as low risk with no new work.
2. Reads the official material by kind (note text, XSD and annex diffs, schedule cells, API pages), never from memory, and extracts the dates with their source. It never estimates an unpublished date.
3. Lists each technical change and rates it required, optional, or not applicable for the profile's scope.
4. Confirms the current behavior in code (`path:line`) before proposing changes that follow the profile's implementation rules and the rollout strategy, with tests, and rates the risk 1-5.
5. Plans the rollout by the rollout strategy, or by the generic default (homologation first, production on or after the official date), and flags it at risk when time is short.

## Side effects

Writes the output file only. It does not call GitHub or change the repository.
