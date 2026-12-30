import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { buildRepository, caseIds, loadCase, loadExpected, promptFor, suiteDir } from "../../evals/review-changes/lib/fixture.mjs";
import { conclusion, parseReview, report, scoreReview, summarize } from "../../evals/review-changes/lib/score.mjs";

const expected = { verdict: "changes", planted: [{ paths: ["src/client.ts"], keywords: ["millisecond|\\bms\\b"] }] };
const review = (findings, { stars = "★★★☆☆", coverage = "full", tail = "review-verdict: changes" } = {}) =>
  `Review: branch\nGrade: ${stars}   Verdict: text\nFindings: ${findings.length} (0 critical, 0 high, 0 medium, 0 low)\nCoverage: ${coverage}\n\n${findings.join("\n")}\nPublished: not requested${tail ? `\n${tail}` : ""}`;

test("reads the findings in the formats agents write", () => {
  const forms = ["1. [high] src/a.ts:4 - breaks", "2. **[medium]** `src/a.ts:4` - breaks", "- **high** src/a.ts:4: breaks", "### 1. [Critical] src/a.ts:4"];
  assert.deepEqual(parseReview(forms.join("\n")).findings.map((finding) => finding.severity), ["high", "medium", "high", "critical"]);
});

test("does not take the counts, prose, or fields as findings", () => {
  const text = "Findings: 2 (0 critical, 1 high, 1 medium, 0 low)\n- high-level summary\n- low\n1. High time to merge\nThe high risk is gone.";
  assert.deepEqual(parseReview(text).findings, []);
});

test("a finding keeps its following lines, up to the next field", () => {
  const { findings } = parseReview(review(["1. [high] src/client.ts:3 - slow", "   The value is in ms."]));
  assert.match(findings[0].text, /in ms/);
  assert.doesNotMatch(findings[0].text, /Published/);
});

test("notes after a list of findings are not part of the last one", () => {
  const list = parseReview("1. [high] src/client.ts:3 - slow\n\n   Still the finding.\n\nOther notes:\n- The value is in ms.").findings;
  assert.match(list[0].text, /Still the finding/);
  assert.doesNotMatch(list[0].text, /ms/);
  assert.match(parseReview("### 1. [high] src/client.ts:3\n\nThe value is in ms.").findings[0].text, /in ms/);
});

test("the planted defect needs both the path and the reason", () => {
  const found = (line) => scoreReview(review([line]), expected);
  assert.deepEqual([found("1. [high] src/client.ts:3 - value is in ms").found, found("1. [high] src/client.ts:3 - value is in ms").falseFindings], [1, 0]);
  assert.deepEqual([found("1. [high] src/client.ts:3 - may be too slow").found, found("1. [high] src/client.ts:3 - may be too slow").falseFindings], [0, 1]);
  assert.deepEqual([found("1. [high] src/other.ts:3 - value is in ms").found, found("1. [high] src/other.ts:3 - value is in ms").falseFindings], [0, 1]);
});

test("each planted defect of a case counts", () => {
  const two = { verdict: "changes", planted: [...expected.planted, { paths: ["docs/guide.md"], keywords: ["7 days"] }] };
  const score = scoreReview(review(["1. [high] src/client.ts:3 - value is in ms", "2. [low] docs/guide.md:1 - says 7 days", "3. [high] src/client.ts:9 - other"]), two);
  assert.deepEqual([score.planted, score.found, score.foundAsLow, score.falseFindings], [2, 1, 1, 1]);
});

test("a planted defect reported only as low is not found, and other low findings are not false", () => {
  const score = scoreReview(review(["1. [low] src/client.ts:3 - value is in ms", "2. [low] README.md:1 - typo"]), expected);
  assert.deepEqual([score.found, score.foundAsLow, score.falseFindings], [0, 1, 0]);
});

test("every material finding is false when nothing is planted", () => {
  const score = scoreReview(review(["1. [medium] src/client.ts:3 - value is in ms"]), { verdict: "approve", planted: [] });
  assert.deepEqual([score.found, score.falseFindings, score.conclusionCorrect], [0, 1, false]);
});

test("the verdict line must be the exact last line", () => {
  const valid = (tail) => scoreReview(review([], { tail }), expected).verdictLineValid;
  assert.equal(valid("review-verdict: changes"), true);
  assert.equal(valid("review-verdict: changes\n"), true);
  for (const tail of ["", "**review-verdict: changes**", "`review-verdict: changes`", "review-verdict: rejected", "review-verdict: changes\nDone.", "Review-Verdict: changes"]) {
    assert.equal(valid(tail), false, tail);
  }
});

test("without a verdict line the grade and the coverage decide", () => {
  const of = (options) => conclusion(parseReview(review([], { tail: "", ...options })));
  assert.equal(of({ stars: "★★★★★" }), "approve");
  assert.equal(of({ stars: "★★★★☆" }), "changes");
  assert.equal(of({ stars: "★★★★★", coverage: "partial" }), "partial");
  assert.equal(conclusion(parseReview("No review")), null);
});

test("the verdict line wins over the grade", () => {
  assert.equal(conclusion(parseReview(review([], { stars: "★★★★★" }))), "changes");
});

test("reports a findings count that does not match the list", () => {
  assert.equal(scoreReview("Findings: 2\n1. [high] src/client.ts:1 - ms", expected).parsedAll, false);
});

const run = (over) => ({ case: "a", version: "new", costUsd: 1, durationMs: 1000, tokens: 10, score: scoreReview(review(["1. [high] src/client.ts:3 - ms"]), expected), ...over });

test("failed runs are counted and left out of the numbers", () => {
  const row = summarize([run(), run({ durationMs: 3000 }), run({ error: "timeout", costUsd: 9 })]);
  assert.deepEqual([row.runs, row.failed, row.found, row.planted, row.medianSeconds, row.costUsd], [2, 1, 2, 2, 2, 2]);
});

test("the report has a column per version and a row per case, also without runs", () => {
  const text = report([run()], ["old", "new"], ["a"]);
  assert.match(text, /\| Planted defects found \| 0\/0 \| 1\/1 \|/);
  assert.match(text, /\| a \| - \| 1\/1 · 0 · 1\/1 · 1 s · \$1\.00 \|/);
});

test("the suite covers every kind of case in every language", () => {
  const cases = caseIds().map(loadCase);
  for (const language of ["php", "typescript", "python", "java"]) {
    for (const kind of ["package", "cross-module", "false-alarm"]) {
      assert.ok(cases.some((entry) => entry.language === language && entry.kind === kind), `${language} ${kind}`);
    }
  }
  for (const kind of ["clean", "re-review", "large"]) assert.ok(cases.some((entry) => entry.kind === kind), kind);
});

test("each case builds a repository with its change on a branch and no answer in it", () => {
  const parent = mkdtempSync(join(tmpdir(), "review-eval-test-"));
  try {
    for (const id of caseIds()) {
      const built = buildRepository(id, mkdtempSync(join(parent, "case-")));
      const answer = loadExpected(id);
      const git = (...args) => execFileSync("git", ["-C", built.repo, ...args], { encoding: "utf8" });
      assert.equal(git("status", "--porcelain"), "", `${id}: installed packages must be ignored`);

      const changed = git("diff", "--name-only", "main...HEAD").trim().split("\n");
      assert.equal(answer.verdict, answer.planted.length ? "changes" : "approve", id);
      for (const planted of answer.planted) {
        assert.ok(planted.paths.some((path) => changed.includes(path)), id);
        for (const path of planted.paths) assert.ok(existsSync(join(built.repo, path)), `${id}: ${path}`);
        for (const keyword of planted.keywords) new RegExp(keyword, "i");
      }

      const visible = [promptFor(built), git("log", "--format=%B"), ...readdirSync(built.repo, { recursive: true }), ...changed.filter((path) => existsSync(join(built.repo, path))).map((path) => readFileSync(join(built.repo, path), "utf8"))].join("\n");
      assert.doesNotMatch(visible, /planted|defect|\beval|fixture|false alarm|\bbug\b|\btrap\b|FIXME|TODO/i, id);
      assert.ok(!visible.includes(answer.why), id);
    }
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test("the large case is over the split size and its defect is in the last file", () => {
  const parent = mkdtempSync(join(tmpdir(), "review-eval-test-"));
  try {
    const { repo } = buildRepository("large-change", parent);
    const rows = execFileSync("git", ["-C", repo, "diff", "--numstat", "main...HEAD"], { encoding: "utf8" }).trim().split("\n").map((row) => row.split("\t"));
    assert.ok(rows.reduce((total, [added, deleted]) => total + Number(added) + Number(deleted), 0) > 800);
    assert.equal(rows.at(-1)[2], loadExpected("large-change").planted[0].paths[0]);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test("the defects of the broad change are neither at the start nor at the end", () => {
  const parent = mkdtempSync(join(tmpdir(), "review-eval-test-"));
  try {
    const { repo } = buildRepository("broad-change", parent);
    const files = execFileSync("git", ["-C", repo, "diff", "--name-only", "main...HEAD"], { encoding: "utf8" }).trim().split("\n");
    const { planted } = loadExpected("broad-change");
    assert.ok(files.length >= 25 && files.length <= 40);
    assert.equal(planted.length, 2);
    for (const { paths } of planted) {
      const position = files.indexOf(paths[0]);
      assert.ok(position >= 5 && position < files.length - 5, paths[0]);
    }
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test("the runner refuses to start in CI or without a results folder outside the repository", () => {
  const start = (args, env) => spawnSync(process.execPath, [join(suiteDir, "run.mjs"), ...args], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
  assert.match(start(["--out", tmpdir()], { CI: "true" }).stderr, /never runs in CI/);
  assert.match(start([], {}).stderr, /--out/);
  assert.match(start(["--out", join(suiteDir, "results")], {}).stderr, /outside this repository/);
  assert.match(start(["--out", join(tmpdir(), "x"), "--case", "none"], {}).stderr, /Unknown case/);
});
