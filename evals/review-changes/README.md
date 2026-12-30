# Evaluation of the review skill

Runs a real agent with two versions of `review-changes` over small repositories with planted defects, and compares defects found, false findings, verdict, duration, cost, and tokens. Use it before a release that changes the skill.

**It costs money.** `npm test` runs only the unit tests of the scorer and of the fixtures; nothing in CI starts the agent, and the command refuses to run there.

## Run

Requires Node.js 22.22+, `git`, macOS or Linux, and the `claude` CLI, signed in or with `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` set.

```bash
npm run eval:review -- --out /tmp/review-eval --case php-package --reps 1   # try the setup first
npm run eval:review -- --out /tmp/review-eval                               # every case, 2 versions, 2 repetitions
npm run eval:review -- --out /tmp/review-eval --report-only                 # score the saved results again
```

The whole suite is 92 runs. In December 2026, 60 runs of the first 15 cases took about 8 minutes and the CLI reported about $4.30 in total: $0.07 for most runs and up to $0.20 for a large case. Prices, models, and longer reviews change this, so keep `--max-cost`.

| Option | Default | |
| --- | --- | --- |
| `--out` | required | Results and full transcripts. Outside the repository; do not commit them |
| `--version name=ref` | `old=origin/main`, `new=HEAD` | Repeat it for each version. The skill is read from the commit, so commit your change first |
| `--case` | all | Repeat it to run a few |
| `--reps` | `2` | |
| `--model`, `--effort` | `claude-sonnet-5-5`, `high` | The values recommended for code review in [github-actions](https://github.com/fbrissi/github-actions/blob/main/docs/models.md) |
| `--parallel` | `3` | |
| `--max-cost` | `25` | Dollars for everything in `--out`; no new run starts when it could pass this |
| `--max-run-cost`, `--timeout-minutes` | `2`, `20` | Limits of one run |

The same command continues an interrupted evaluation: finished runs in `--out` are kept, failed ones are repeated.

## Cases

For each of PHP, TypeScript, Python, and Java:

- `*-package`: a changed argument whose effect is only visible in the installed package.
- `*-cross-module`: a change in one module that breaks another one.
- `*-false-alarm`: a change that looks wrong and is right, as the called function shows.

And `clean` (must end in `approve`), `re-review` (an open finding of the same reviewer and nothing new: the verdict is `changes`), and `large-change` (over 800 lines, the defect in the last file, a documentation page).

Harder cases:

- `broad-change`: 38 files and 1,604 lines with two defects in the middle of the list, a test that no longer checks anything and a guide that contradicts the code.
- `java-adapter`: a defect between two modules that do not know each other, connected by an adapter.
- `lockfile-upgrade` and `python-lockfile-upgrade`: only the lockfile changes, and a new default of a package breaks a call that did not change.
- `php-far-false-alarm` and `python-far-false-alarm`: like `*-false-alarm`, with the proof two or more calls away.
- `large-refactor`: 1,204 lines, correct, must end in `approve`.
- `large-move`: the same change, but one of the moved classes loses a condition.

`cases/<id>/` has the repository before the change (`base/`), the files the change writes (`head/`) or deletes (`deleted` in `case.json`), and for `*-package` the ignored folder that an install leaves (`installed/`, placed at `installedAt`). `expected/<id>.json` has the answer. The packages are fictional and written for this suite. The JAR of `java-package` holds only the classes of the source folder beside it, compiled with `javac --release 17 -g:none`. That case keeps the Maven repository in the project (`.mvn/maven.config` says so), because the sandbox hides the home folder.

Run the code of a new case before and after its change to prove the defect, or that there is none. Never write the answer in a case: no hint in names, comments, or commit messages.

## Isolation

Each run gets a new temporary repository and the skill as a project skill. User settings, instructions, memory, skills, plugins, and MCP servers are not loaded; the runner checks this in the first message of the CLI and discards the run otherwise. The CLI keeps a few skills of its own in the list, which the agent may not start. The sandbox blocks the network, writes to the repository, and access to the folder that holds this checkout, the results, the home folder, and the repositories of other runs. The agent may run any command inside it, as in the workflows. One gap remains: the CLI gives the commands of every run the same temporary folder, so a run can see files that another one left there.

## Scoring

By code, from the final output only:

- **Found**: each planted defect counts. It needs a `critical`, `high`, or `medium` finding that names an expected path and matches every expected keyword. One reported as `low` counts apart, because it does not change the verdict.
- **False findings**: every other finding of those severities. Read them before you conclude: one may be a real point that the case did not plan.
- **Valid verdict line**: the last line is exactly one of the three `review-verdict:` lines. Versions before that contract have none.
- **Correct conclusion**: the verdict line, or without one what the stars and the coverage mean.

Do not change a case or a keyword to make a version pass. When the scorer is wrong about a review, fix it with a unit test and score all saved results again.

Two repetitions show only large differences. Equal results do not prove that two versions are equally good, and small, synthetic repositories are easier than real ones.
