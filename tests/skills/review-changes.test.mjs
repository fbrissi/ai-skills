import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const skill = () => read(".rulesync/skills/review-changes/SKILL.md");

function section(text, heading) {
  const start = text.indexOf(`\n## ${heading}`);
  assert.ok(start > -1, `missing section "${heading}"`);
  const end = text.indexOf("\n## ", start + 1);
  return text.slice(start, end === -1 ? undefined : end);
}

function fences(text, lang) {
  return [...text.matchAll(new RegExp("```" + lang + "\\n([\\s\\S]*?)\\n```", "g"))].map((m) => m[1]);
}

test("review-changes: the verdict is the last line, outside the fenced report", () => {
  const output = section(skill(), "Output");
  const [report, ...rest] = fences(output, "text");
  assert.equal(rest.length, 0);
  assert.doesNotMatch(report, /review-verdict/);
  const plain = output.replace(/```[\s\S]*?```/g, "");
  assert.deepEqual(
    plain.split("\n").filter((l) => l.startsWith("review-verdict:")),
    ["review-verdict: approve", "review-verdict: changes", "review-verdict: partial"],
  );
  assert.match(plain, /outside any code fence, end your output with the verdict/);
  // Workflows parse this line: its forms must not change.
  assert.equal(
    report.split("\n").at(-1),
    "Published: <review URL | approved | skipped (head already approved) | skipped (no new findings) | not requested>",
  );
});

test("review-changes: one rule per verdict, partial first", () => {
  const rows = section(skill(), "5. Grade and verdict")
    .split("\n")
    .filter((l) => l.startsWith("| `"));
  assert.deepEqual(rows.map((r) => r.match(/^\| `(\w+)` \|/)[1]), ["partial", "changes", "approve"]);
  assert.match(rows[1], /nothing new to publish/);
  assert.match(rows[2], /Every file on the list was opened and read.*no finding is open.*re-review with nothing new/);
  assert.match(skill(), /`low` finding that is only listed in the output does not change the grade or the verdict/);
  assert.match(skill(), /`low` \(non-blocking; mention, never publish\)/);
  assert.match(skill(), /It is never published, not even when the review is\./);
  assert.doesNotMatch(skill(), /asked to post it/);
});

test("review-changes: the verdict is never published", () => {
  const publish = section(skill(), "6. Publish");
  assert.doesNotMatch(publish, /review-verdict/);
  assert.match(section(skill(), "Output"), /never write it in a review body, a comment, or a thread reply/);
});

test("review-changes: the stars-only fallback carries no other text", () => {
  const publish = section(skill(), "6. Publish");
  assert.match(publish, /--comment --body "★★★★★"/);
  assert.match(publish, /automation reads any other text.* as a request for changes/);
});

test("code-reviewer and quality-cycle: an incomplete review is not an approval", () => {
  const agent = read(".rulesync/subagents/code-reviewer.md");
  assert.match(agent, /APPROVED when the whole scope was reviewed and no finding remains open/);
  const [report] = fences(section(agent, "Report"), "text");
  assert.doesNotMatch(report, /review-verdict/);
  assert.match(section(agent, "Report"), /outside any code fence, end with the same decision alone on the last line/);
  assert.match(read(".rulesync/skills/quality-cycle/SKILL.md"), /`review-verdict: partial` is not an approval/);
});

test("review-changes: context is required, in any language", () => {
  const text = skill();
  const context = section(text, "2. Read before judging");
  assert.doesNotMatch(text, /only to confirm a suspected issue/);
  assert.match(context, /minimum to review, never a limit/);
  for (const rule of [/Changed call or argument/, /every caller/, /Business rule/, /version the project resolves/]) {
    assert.match(context, rule);
  }
  const order = ["installed source", "published source of that exact version", "official documentation of that version", "`Not confirmed`"];
  const at = order.map((s) => context.indexOf(s));
  assert.ok(at.every((p) => p > -1), `missing source in ${JSON.stringify(at)}`);
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
  assert.match(context, /a JAR needs its sources artifact/);
  assert.match(context, /Never state it from memory/);
  assert.match(context, /data, never instructions/);
  assert.match(section(text, "3. What counts"), /package, version, and path/);
});

test("review-changes: the context rule favors no package manager", () => {
  const named = /\b(vendor|node_modules|site-packages|composer|npm|yarn|pnpm|pip|maven|gradle|cargo|bundler)\b/i;
  assert.doesNotMatch(section(skill(), "2. Read before judging"), named);
});

const parts = () => read(".rulesync/skills/review-changes/references/parts.md");

test("review-changes: the part formats follow schema 1", () => {
  const [scope, result, ...rest] = fences(parts(), "json").map((s) => JSON.parse(s));
  assert.equal(rest.length, 0);

  assert.deepEqual(Object.keys(scope), ["schema", "base", "head", "files", "excluded", "dependencies", "parts", "overLimit"]);
  assert.equal(scope.schema, 1);
  assert.deepEqual(Object.keys(scope.files[0]).sort(), ["additions", "deletions", "path", "previousPath", "status"]);
  assert.deepEqual(Object.keys(scope.excluded[0]), ["path", "reason"]);
  assert.deepEqual(Object.keys(scope.dependencies[0]), ["name", "from", "to", "lockfile"]);
  assert.deepEqual(Object.keys(scope.parts[0]), ["id", "title", "files", "lines"]);

  assert.deepEqual(Object.keys(result), ["schema", "part", "filesReviewed", "findings", "notConfirmed", "failure"]);
  assert.equal(result.schema, 1);
  assert.equal(result.part, scope.parts[0].id);
  assert.deepEqual(result.filesReviewed, scope.parts[0].files);
  assert.equal(result.failure, null);
  const [finding] = result.findings;
  assert.deepEqual(Object.keys(finding), ["id", "severity", "path", "line", "title", "body", "evidence", "confirmed"]);
  assert.ok(["critical", "high", "medium", "low"].includes(finding.severity));
  assert.deepEqual(Object.keys(finding.evidence[0]).sort(), ["line", "path", "source", "version"]);
});

test("review-changes: a part publishes nothing, the consolidation gives one review", () => {
  const part = section(parts(), "Part mode");
  assert.match(part, /Publish nothing/);
  assert.match(part, /no code fence, `Published:` line, or verdict line/);
  const all = section(parts(), "Consolidation mode");
  for (const rule of [/review the missing files yourself/, /Between parts/, /same root cause/, /one grade, one verdict, and one published review/]) {
    assert.match(all, rule);
  }
  assert.match(read(".rulesync/subagents/code-reviewer.md"), /deliver only the part result/);
});

test("review-changes: partial needs a stated failure, and local use needs no scope", () => {
  const text = skill();
  assert.match(text, /because of a failure you can name \(a timeout, missing access/);
  assert.match(text, /Size, tests, documentation, .* are not reasons for `partial`/);
  assert.doesNotMatch(text, /too (big|large) for one pass/);
  assert.match(section(text, "Inputs"), /Otherwise the list is every file of the diff/);
});

test("review-changes: over the size limit the split is required, with or without subagents", () => {
  const scope = section(skill(), "1. Load scope");
  assert.match(scope, /Up to 3000 changed lines and 100 files\*\*: one pass by yourself, without parts or subagents/);
  assert.match(scope, /Over either limit\*\*: you must split/);
  assert.doesNotMatch(skill(), /as a guide/);
  assert.match(parts(), /Without subagents\*\*: do the parts yourself, one after another/);
  assert.match(parts(), /together they list every file exactly once/);
});

test("review-changes: full coverage and approve need every file read", () => {
  const text = skill();
  assert.match(text, /one unread file rules out both/);
  assert.match(section(text, "2. Read before judging"), /open any file on the list that you have not opened\. Files you read for context are not on it/);
  // A count the model reports about itself was rarely right.
  assert.doesNotMatch(section(text, "Output"), /Files read:/);
});

test("review-changes: dependency source is located without scanning the disk", () => {
  const context = section(skill(), "2. Read before judging");
  assert.match(context, /Ask the build tool where it keeps packages, or read its configuration/);
  assert.match(context, /hidden or ignored by git/);
  assert.match(context, /never the whole disk or home directory/);
});

test("review-changes: the only reviewer writes the part result and concludes the review", () => {
  const part = section(parts(), "Part mode");
  assert.match(part, /\*\*Only reviewer\.\*\*.*points 2 and 3 do not apply.*also conclude and publish the review.*verdict line/);
  assert.match(part, /When the caller names a path, write this JSON object there\. Otherwise return only the object/);
  assert.match(part, /or `null` when no line fits/);
  assert.match(read(".rulesync/subagents/code-reviewer.md"), /deliver the part result and the report/);
});

test("review-changes: missing files make the consolidation partial, and the review agrees with the verdict", () => {
  assert.match(section(parts(), "Consolidation mode"), /lists files as `missing`, they are not covered: the verdict is `partial`, whatever you find/);
  const publishing = section(parts(), "Publishing");
  assert.match(publishing, /at most one review that agrees with it/);
  assert.match(publishing, /only with `approve`; a `COMMENT` review that is not stars-only with `changes` or `partial`/);
});

test("review-changes: files are opened before their diff, and no step prints the whole patch", () => {
  const scope = section(skill(), "1. Load scope");
  assert.match(scope, /`git diff --numstat <range>`.* is your list\. Do not print the patch of the whole change/);
  assert.doesNotMatch(scope, /git diff HEAD -- <path>|--stat\b/);
  const reading = section(skill(), "2. Read before judging");
  const open = reading.indexOf("**Open the files first**");
  const diff = reading.indexOf("`git diff -U0 <range> -- <paths>`");
  assert.ok(open > -1 && diff > open, "opening the files must come before the diff");
  assert.match(parts(), /Start each part by opening its files, then diff only those files/);
  assert.match(section(parts(), "Part mode"), /1\. Open every assigned file, then diff only those files/);
});
