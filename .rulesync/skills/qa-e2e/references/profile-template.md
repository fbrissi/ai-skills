# QA end-to-end profile

Copy this template to `docs/ai/qa-e2e.md` in your repository and fill it in.

```markdown
# QA end to end

## Environments
- Local base URL: <http://localhost:3000>
- Other apps on the stack: <admin URL, API URL, ...>
- Allowed staging or preview hosts: <host names, or none>   # production is never allowed
- Start the stack: <command>
- Check the stack is up: <command or URL>
- Reset or seed test data: <command>                        # test environment only
- CI setup: <command that installs the browsers and starts the stack in CI | none>   # none: targeted validation in CI (focused tests, headless app checks)
- Browser tool: <playwright | selenium>

## Scenarios
- Folder: <docs/bdd/>                                       # defaults to the bdd-scenarios profile folder
- Default scope when nothing is given: <@smoke>

## Test accounts
- Source: <seed or fixture file paths>                      # never write passwords here
- Accounts by role: <owner -> seed "owner", member -> seed "member", ...>

## E-mail
- Mail catcher: <name and URL, e.g. a local SMTP catcher web UI>
- How to find a message: <search by recipient, clear inbox command>

## External test modes
- Payments: <provider test mode; where the test keys are configured; test card source>
- CAPTCHA or bot checks: <test keys configured locally, or "disabled locally">
- Other sandboxes: <storage emulator, SMS sandbox, ...>

## Documents
- Document readers: <format -> project helper, script, dev dependency, or skill; e.g. pdf -> scripts/pdf-text.mjs, xlsx -> xlsx skill | none>   # tried before other skills and the built-in fallback
- Automated document assertions: <E2E steps or tests that check document content, or none>

## Environment limits
- <@tag -> what the stack lacks and the command that runs it on demand | none>   # for example: @fiscal -> no signing certificate or external provider on the CI stack; @cron -> no scheduler on the stack, run the job with <command to run one scheduled job>; @external-lambda -> no function runtime on the CI stack
- Run the whole schedule: <command, only on a disposable, freshly seeded stack with test data | never>   # `@cron` scenarios trigger the job on demand; failures caused only by these limits are reported as known gaps, never as CHANGES REQUIRED

## Viewports
- Desktop: <1440x900>
- Mobile: <375x812>

## Report
- Folder: <docs/qa/reports/>
- Commit reports: <yes | no>

## Known noise
- <console messages or requests to ignore, with the reason>
```
