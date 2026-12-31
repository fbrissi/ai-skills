import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const skill = readFileSync(join(root, ".rulesync/skills/pr-fix/SKILL.md"), "utf8");

// Frozen copy of `parseAgentReport` (actions/pr-gate/main.mjs of fbrissi/github-actions v3): callers on v3 keep running
// it, so the report must mean the same to it. Do not update it with later versions.
const plain = (text = "", length = 120) => {
  const value = String(text).replace(/[`\r\n]+/g, " ").trim();
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
};
const UNFIXED_LINE = /^[\s>*`_-]*pr-fix-unfixed:[\s*`_]*(environment|defect)\b[\s*`_:]*(.*)$/gim;
function parseV3(text = "") {
  const clean = (value, length = 200) => plain(value, length);
  const idOf = (value) => (/^([A-Za-z0-9][\w.#-]{0,39})\s*:/.exec(value.trim())?.[1] ?? clean(value, 30).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")) || "finding";
  const split = (value) => { const id = idOf(value); return { id, text: clean(value.replace(/^[^:]{1,40}:\s*/, (head) => (head.trim().replace(/:$/, "") === id ? "" : head))) }; };
  const unfixed = [...text.matchAll(UNFIXED_LINE)].map((match) => ({ kind: match[1].toLowerCase(), ...split(match[2]) }));
  const fixed = [...text.matchAll(/^[\s>*`_-]*pr-fix-fixed:[\s*`_]*(.+)$/gim)].map((match) => split(match[1]));
  const last = (name) => [...text.matchAll(new RegExp(`^[\\s>*\`_-]*${name}:[\\s*\`_]*(.+)$`, "gim"))].at(-1)?.[1]?.trim() ?? "";
  return { unfixed, fixed, diagnosis: clean(last("pr-fix-diagnosis"), 60), question: clean(last("pr-fix-question"), 800) };
}

// Reference reading of the grammar in the skill: the state of each listed finding, or null for a report without a list.
const ID = "[A-Za-z0-9][\\w.#-]{0,39}";
function states(text) {
  const lists = [...text.matchAll(/^pr-fix-findings:[ \t]*(\S.*)$/gm)];
  if (lists.length !== 1) return null;
  const value = lists[0][1].trim();
  const ids = value === "none" ? [] : value.split(/\s*,\s*/);
  if (!ids.every((id) => id !== "none" && new RegExp(`^${ID}$`).test(id))) return null;
  const line = new RegExp(`^pr-fix-(?:(fixed|refused)|unfixed: (?:environment|defect)): (${ID}): \\S.*$`, "gm");
  const found = [...text.matchAll(line)].map((match) => ({ state: match[1] ?? "open", id: match[2].toLowerCase() }));
  if (found.some(({ id }) => !ids.some((listed) => listed.toLowerCase() === id))) return null;
  return Object.fromEntries(ids.map((id) => {
    const own = new Set(found.filter((item) => item.id === id.toLowerCase()).map((item) => item.state));
    return [id, own.size === 1 ? [...own][0] : "missing"];
  }));
}

const example = /Example of a pass[^\n]*\n\n```text\n([\s\S]*?)```/.exec(skill)?.[1] ?? "";

test("pr-fix: the documented report gives every finding one state", () => {
  assert.deepEqual(states(example), { "F-1": "fixed", "F-2": "refused", "QA-3": "open", "CI-4": "open" });
});

test("pr-fix: a missing, contradictory, or unreasoned state is not fixed", () => {
  const without = (id) => example.split("\n").filter((line) => line.startsWith("pr-fix-findings:") || !line.includes(`${id}:`)).join("\n");
  assert.equal(states(without("F-1"))["F-1"], "missing");
  assert.equal(states(`${example}pr-fix-unfixed: defect: F-1: fails again\n`)["F-1"], "missing");
  assert.equal(states(example.replace(/(pr-fix-refused: F-2:).*/, "$1"))["F-2"], "missing");
  assert.equal(states(example.replace(/^pr-fix-findings:.*\n/, "")), null);
  assert.deepEqual(states("pr-fix-findings: none\n"), {});
});

test("pr-fix: the v3 parser reads the new report as it read the old one", () => {
  const extra = "pr-fix-diagnosis: scope\npr-fix-question: A) split B) keep. Recommend A.\n";
  const old = example.split("\n").filter((line) => !/^pr-fix-(findings|refused):/.test(line)).join("\n") + extra;
  const report = parseV3(example + extra);
  assert.notEqual(old, example + extra);
  assert.deepEqual(report, parseV3(old));
  assert.deepEqual(report.fixed.map((item) => item.id), ["F-1"]);
  assert.deepEqual(report.unfixed.map(({ kind, id }) => [kind, id]), [["environment", "QA-3"], ["defect", "CI-4"]]);
  assert.deepEqual([report.diagnosis, report.question], ["scope", "A) split B) keep. Recommend A."]);
});

test("pr-fix: the ledger markers and statuses keep their format", () => {
  for (const text of ["`<!-- ai-pr-fix-ledger v1 -->`", "`<!-- /ai-pr-fix-ledger -->`", "status is `open`, `fixed`, `refused`, `env`, or `escalated`"]) {
    assert.ok(skill.includes(text), text);
  }
});
