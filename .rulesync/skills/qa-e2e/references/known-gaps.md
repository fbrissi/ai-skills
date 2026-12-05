# Known gaps (environment limits)

Load this when a scenario fails or is blocked and the cause looks like the test environment, not the change. A **known gap** is a scenario the stack cannot run (or cannot run to the end) because of an environment limit the project documents, proven not to come from the change. It does not turn the verdict into `CHANGES REQUIRED`; it is listed in the report so a person can see exactly what was not verified.

## Which scenarios can be a gap

Only a scenario whose tag is listed under `Environment limits` in the profile (for example `@fiscal`, `@cron`, `@external-lambda`) and whose cause is the limit listed for that tag (for example no certificate or signing service, no scheduler, no external function on the CI stack). Without that profile section there are no known gaps: such scenarios stay `blocked` or `fail` as the main skill says.

## Scheduled jobs: trigger them first

For a `@cron` scenario, never wait for the schedule and never leave it `blocked` while a way to run it exists. Run the job on demand with the profile's trigger command (`Environment limits`), on the disposable test stack only, then check the `Then` steps against the result. Use the broader "run the whole schedule" command only on a throwaway stack that was freshly seeded and holds only test data (for the fiscal case: every company in the test environment, never a production one); otherwise use the command that runs one job. If the job runs and the scenario fails, it is a real failure. Only when the trigger itself cannot run because of the environment (command missing, dependency absent) can the scenario be a known gap.

## All three must hold

1. **Proof that it is the environment**: either the scenario fails the same way on the base without the diff (run it on the base commit in a separate checkout or worktree, never in the working tree, and link the run, log, or report), or the cause is shown directly (the log line or check naming the missing certificate, function, or scheduler, plus the profile's limit that covers it).
2. **The diff does not touch the scenario**: no changed file belongs to the code path, configuration, data, step definitions, or the scenario file itself that the scenario exercises (check with `git diff --name-only <base>...HEAD` and the feature's code path). A scenario the change adds or edits is never a gap.
3. **No other open finding**: no blocker, high, or medium finding remains on the changed scope. A gap never offsets another finding.

## Never a gap

- A wrong value, a failed assertion, an app error, a 4xx/5xx, or a console error that the scenario reaches **after** the environment limit: that is a defect.
- A scenario that passes on the base and fails on the head.
- A scenario whose failure you cannot separate from the change: run the base comparison; when it cannot run, the scenario stays `blocked`/`fail`.
- A tag the profile does not list, or a cause other than the listed limit.
- A document or e-mail check, or any scenario that did run: its result stands.

When unsure whether a failure is the environment or a defect, it is a defect.

## Report

In the report's `Known gaps` section list, for each gap: the scenario with a link to its feature file, the tag, the environment limit, the proof (link or path of the base run, or the log line), and the diff check (changed files that do not affect it). The Output block gets a `Known gaps: <n>` line. The verdict stays APPROVED when criteria 1-3 hold for every gap and nothing else is open; the check that reports the verdict is green, and the gap is for a person to verify where the limit does not apply (for example, manually in the real environment).

## Examples

| Situation | Result |
| --- | --- |
| `@fiscal` scenario fails at the signing step: no certificate on the CI stack. The same failure shows on the base commit. The diff only changes an admin table. | Known gap. APPROVED. |
| `@cron` scenario: you ran the job on demand with the profile's command and the `Then` step shows the job did not create the expected record. | Failure: the job ran. CHANGES REQUIRED. |
| `@cron` scenario: the schedule never ran on the stack; you ran the on-demand command and the scenario passes. | Pass. Not a gap. |
| `@external-lambda` scenario fails and the diff changes the service that calls the function. | Not a gap (the diff affects it). CHANGES REQUIRED. |
| `@fiscal` scenario fails with a calculation mismatch before the signing step. | Defect, not a gap. CHANGES REQUIRED. |
| `@fiscal` gap holds, but a `medium` UX finding is open on the changed screen. | CHANGES REQUIRED for the finding; the gap is still listed. |
| A scenario tagged `@smoke` fails because the stack does not start. | Environment finding (runtime evidence gate), not a known gap. |
