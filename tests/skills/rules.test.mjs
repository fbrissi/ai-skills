import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(root, ".rulesync", p), "utf8");

function has(file, ...patterns) {
  const text = read(file);
  for (const p of patterns) {
    assert.match(text, p, `${file} must match ${p}`);
  }
}

test("dev, developer, task-implementer: never reduce existing coverage", () => {
  has("skills/dev/SKILL.md", /Never reduce existing coverage/, /never lower or bypass a threshold/, /new or changed file/);
  has("subagents/developer.md", /Never reduce the existing test coverage/, /coverage commands/);
  has("subagents/task-implementer.md", /Coverage gate/, /before opening the PR/, /Never open the PR with a coverage drop/);
});

test("pr-fix: run coverage after a base merge, before the push", () => {
  const text = read("skills/pr-fix/SKILL.md");
  const merge = text.indexOf("after every base merge run the project's coverage commands");
  assert.ok(merge > -1, "pr-fix must require coverage after the base merge");
  assert.ok(text.indexOf("before you push", merge) > merge, "coverage must run before the push");
  assert.ok(text.indexOf("## 6. Commit, push, reply") > merge, "the rule belongs to the align step");
});

test("pr-fix: verify before push, ledger, diagnostic round", () => {
  has("skills/pr-fix/SKILL.md", /Verify what failed before you push/, /ai-pr-fix-ledger v1/, /Round 4 .* is diagnostic/, /refuse/, /only the open findings/, /closed question and a recommendation/, /pr-fix-fixed:/, /pr-fix-unfixed:/, /pr-fix-diagnosis:/, /pr-fix-question:/, /This is a diagnostic round/);
  has("subagents/pr-shepherd.md", /diagnostic round/, /two options/);
});

test("review-changes and code-reviewer: local diff, verify removal claims", () => {
  has("skills/review-changes/SKILL.md", /Always compute the diff locally/, /never from the hosting API's diff/, /git diff <parent> <head> -- <files>/, /drop the finding/);
  assert.doesNotMatch(read("skills/review-changes/SKILL.md"), /or use `gh pr diff/, "the PR row must not offer the API diff");
  has("subagents/code-reviewer.md", /Compute the diff locally/, /git diff <previously approved parent> <head>/);
});

test("qa-e2e and qa-tester: known gap criteria", () => {
  has("skills/qa-e2e/SKILL.md", /### Known gaps/, /@fiscal/, /@cron/, /@external-lambda/, /no file of the diff affects the scenario/, /A real defect is never a gap/, /on demand/);
  has("subagents/qa-tester.md", /known gap/, /no file of the diff affects the scenario/, /Never call a real defect a gap/, /on demand/);
  assert.ok(existsSync(join(root, ".rulesync/skills/qa-e2e/references/known-gaps.md")));
  has("skills/qa-e2e/references/known-gaps.md", /All three must hold/, /Never a gap/, /Examples/, /disposable, freshly seeded stack|freshly seeded/);
  has("skills/qa-e2e/references/profile-template.md", /Environment limits/);
  has("skills/qa-e2e/references/report-format.md", /## Known gaps/);
});

test("public library: no private names in the new rules", () => {
  for (const f of ["skills/qa-e2e/references/known-gaps.md", "skills/dev/SKILL.md", "skills/pr-fix/SKILL.md", "skills/review-changes/SKILL.md", "subagents/qa-tester.md"]) {
    assert.doesNotMatch(read(f), /nota-profile|oliblish|kool run/i, `${f} must stay neutral`);
  }
});
