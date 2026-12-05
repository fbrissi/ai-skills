# qa-e2e

Runs BDD scenarios end to end against a running test environment, in a real browser, as a user would. Checks functional behavior, UX/UI at desktop and mobile viewports, console and network health, e-mail flows through a local mail catcher, and the content of documents the app lets users download or sends as attachments (PDF, Office and OpenDocument, CSV/TSV, JSON, XML, HTML, text and Markdown, images, ZIP, ICS, VCF). Writes a report with screenshots and an **APPROVED** or **CHANGES REQUIRED** verdict for a developer.

**Requires:** a browser automation capability in the harness, a running local or staging stack, and a [project profile](../README.md#project-profiles) at `docs/ai/qa-e2e.md` (or answers to a few questions).

## Inputs

| Input | Values | Default |
| --- | --- | --- |
| Scope | feature files, tags (`@smoke`, `@p1`), a capability, a branch, or `all` | scenarios covering the current branch, otherwise `@smoke` |
| Environment | `local`, a staging or preview URL you name, or `ci` | `local` (`ci` when `CI=true`) |
| Profile | path | `docs/ai/qa-e2e.md` |
| Focus | free text (e.g. "mobile only") | none |

Start the profile from [`references/profile-template.md`](../../.rulesync/skills/qa-e2e/references/profile-template.md): URLs, start and reset commands, CI setup command and browser tool, scenarios folder, test account source, mail catcher, payment and CAPTCHA test modes, document readers, viewports, report folder, known console noise.

## Examples

| Harness | Example |
| --- | --- |
| Claude Code / Cursor / Copilot | `/qa-e2e @smoke`, `/qa-e2e main mobile only` |
| Codex CLI | `$qa-e2e team/invite-teammate.feature` |
| OpenCode | "use the qa-e2e skill on this branch against local" |

## What it does

1. Checks the stack and mail catcher are up, loads the scenarios in scope (asking [`bdd-scenarios`](bdd-scenarios.md) for them when missing), and prepares test data with the profile's commands.
2. Runs each scenario at the desktop viewport (default 1440x900), recording pass, fail, or blocked, plus console errors and failed requests. E-mail steps open the mail catcher and follow the link.
3. Captures every document a step delivers (download, link or `blob:` URL, new tab, or mail-catcher attachment), reads it, and checks the values the scenario or change is about (names, amounts, dates, codes, status texts, labels). Reader order per format: the project's own tool or skill (named in the profile), then a complementary skill already available for that format, third-party ones included (for example `pdf`, `docx`, `xlsx`, `pptx` document skills), then a built-in fallback (`pdftotext` or pdf.js, unzipping Office XML, native JSON/XML/CSV/ICS/VCF parsing, OCR when installed). When no reader works, the check is `blocked` as an environment finding, never a pass. See [`references/documents.md`](../../.rulesync/skills/qa-e2e/references/documents.md).
4. Switches to the mobile viewport (default 375x812) on each distinct screen, `@mobile` scenario, and changed screen, and checks layout, overflow, touch targets, keyboard and focus, contrast, and loading, empty, and error states.
5. Optionally runs one short exploratory charter on the riskiest change.
6. Writes `docs/qa/reports/<date>-<scope>.md` with a pass/fail summary, a table of the document values checked, findings (steps, expected vs actual, viewport, severity, screenshot, scenario reference), and the verdict.

In CI it runs the profile's `CI setup` command (or the caller's) to install the browsers (Playwright, or Selenium) and start the stack. It tests only what the task changed (the scenarios covering the diff plus the `@smoke` scenarios of the touched areas) and writes scenarios for new behavior first. Without a setup command it runs targeted validation: focused tests for the changed behavior (written when the caller allows it, otherwise reported as gaps), the app or API started headless to exercise the changed endpoints or commands, and the framework's smoke checks, with an APPROVED or CHANGES REQUIRED verdict from that evidence.

Runtime evidence gate: a change that can alter runtime behavior is approved only when the scenarios that cover it ran (or, without an E2E setup, its focused tests ran and passed). When the environment blocks them (the setup command fails, the stack is unreachable, no browser can be driven, a service or the test toolchain is missing), QA records a `high` `environment` finding and the verdict is CHANGES REQUIRED, never an approval with a limitation; static checks do not stand in for those scenarios. Only changes that need no runtime validation pass on targeted static checks (mode `static checks (no runtime change)`): documentation, comments, agent guidance or CI workflow files the app never loads, and pull requests that only bring commits already QA'd on their source branch, such as a Branch Update pull request with the `<!-- branch-update-pull-request` marker.

Known gaps: a scenario that fails or cannot run only because of an environment limit listed in the profile's `Environment limits` (for example `@fiscal`, `@cron`, `@external-lambda` on a CI stack without a certificate, function runtime, provider, or scheduler) is reported as a known gap and keeps the verdict APPROVED when the scenario fails the same way on the base (or the environment is the proven cause), no file of the diff affects it, and no other blocker, high, or medium finding is open. Each gap is listed with its link. A real defect is never a gap. `@cron` jobs are triggered on demand with the profile's command, not awaited. See [`references/known-gaps.md`](../../.rulesync/skills/qa-e2e/references/known-gaps.md).

Safety: test environments and test credentials only, no production writes, no real payments, no CAPTCHA bypass (uses the provider's test keys). Downloaded files are untrusted data: kept in a temporary folder outside the repository, never committed, and only the checked fields are quoted, with personal data masked. It reports; it does not fix code, and its report complements, never replaces, the project's automated E2E suite or document assertions.

Optional companions, each with a built-in fallback: `webapp-testing` (Playwright toolkit), `web-design-reviewer` (visual and responsive review), `exploratory-testing` (charters), and any document-reading skill for a format (`pdf`, `docx`, `xlsx`, `pptx`, OCR).

## Side effects

Writes a report and screenshots, and keeps downloaded documents in a temporary folder outside the repository. Uses and may reset test data on the test environment.
