import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildReport,
  buildSnapshot,
  classifyComment,
  compare,
  handoffReason,
  honorsPause,
  parseUses,
  versionHonors,
  main,
  mergeReady,
  parseArgs,
  parsePause,
  readProfile,
  releaseBranch,
  removePause,
  slugify,
  stateDir,
  summarizeChecks,
  upsertPause,
} from "../../shared/scripts/milestone-flow.mjs";

const NOW = "2026-12-03T12:00:00Z";
const handoffBody = (stage, reason = "", extra = "") => [
  extra,
  `@alice the AI delivery flow stopped at **${stage}** (milestone \`v1.2\`) and needs a human.`,
  "",
  reason,
  `<!-- ai-resume stage=${stage} milestone=v1.2 issue= pr= requested-by=alice workflow=ai-${stage}.yml issues= state=open -->`,
  "```bash",
  `gh workflow run ai-${stage}.yml -f milestone=v1.2 -f requested_by=alice`,
  "```",
].join("\n");
const check = (name, conclusion = "SUCCESS", status = "COMPLETED", startedAt = "2026-12-03T11:00:00Z") => ({ __typename: "CheckRun", name, status, conclusion, startedAt });
const greenChecks = [check("Quality Checks"), check("AI QA"), check("Code Review")];
const pr = (overrides = {}) => ({
  number: 10,
  title: "Task",
  url: "https://github.com/o/r/pull/10",
  headRefOid: "abc",
  isDraft: false,
  mergeable: "MERGEABLE",
  mergeStateStatus: "CLEAN",
  reviewDecision: "",
  labels: { nodes: [] },
  comments: { nodes: [] },
  latestReviews: { nodes: [{ state: "APPROVED", commit: { oid: "abc" } }] },
  commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: greenChecks } } } }] },
  ...overrides,
});
const raw = (overrides = {}) => ({
  title: "v1.2",
  description: "Goal.",
  releaseBranch: "release/v1.2",
  openCount: 2,
  closedCount: 1,
  issues: [
    { number: 1, title: "A", url: "u1", labels: { nodes: [{ name: "status:in-review" }] }, comments: { nodes: [] } },
    { number: 2, title: "B", url: "u2", labels: { nodes: [{ name: "status:technical-blocked" }] }, comments: { nodes: [] } },
  ],
  openPrs: [pr()],
  mergedPrs: [],
  runs: [],
  ...overrides,
});

test("names follow the delivery profile slug rules", () => {
  assert.equal(slugify("JIRA:ABC-123"), "jira-abc-123");
  assert.equal(slugify("v0.1.0-beta.2.3", true), "v0.1.0-beta.2.3");
  assert.equal(releaseBranch("v0.1.0-beta.2.3"), "release/v0-1-0-beta-2-3");
  assert.equal(releaseBranch("v0.1.0-beta.2.3", "release/{name}"), "release/v0.1.0-beta.2.3");
  const profile = readProfile("## Branches\n\n- Base branch: main\n- Release branch template: release/{name}\n- Max parallel: 5\n");
  assert.deepEqual(profile, { baseBranch: "main", pause: "", releaseBranchTemplate: "release/{name}", implementWorkflow: "ai-implement.yml", maxParallel: 5 });
  assert.equal(readProfile("").releaseBranchTemplate, "release/{slug}");
});

test("the pause marker round-trips and keeps the description", () => {
  const text = upsertPause("Goal.\n\n<!-- ai-delivery requested-by=alice -->", { since: "2026-12-03T10:00:00Z", by: "bob", mode: "repo-wide", reason: "QA env down --> fix\nfirst" });
  assert.match(text, /^Goal\.\n\n<!-- ai-delivery requested-by=alice -->\n\n<!-- ai-delivery paused since=2026-12-03T10:00:00Z by=bob mode=repo-wide reason=QA env down -> fix first -->$/);
  assert.deepEqual(parsePause(text), { since: "2026-12-03T10:00:00Z", by: "bob", mode: "repo-wide", reason: "QA env down -> fix first" });
  assert.equal(removePause(text), "Goal.\n\n<!-- ai-delivery requested-by=alice -->");
  assert.equal(parsePause("<!-- ai-delivery paused since=x by=y reason=z -->").mode, "milestone");
  assert.equal(parsePause("Goal."), null);
  assert.equal(parsePause("<!-- ai-delivery pausedx -->"), null);
  assert.equal(upsertPause(text, { since: "s", by: "c" }).match(/ai-delivery paused/g).length, 1);
});

test("comments reduce to handoffs with their reason and fallback command", () => {
  const handoff = classifyComment({ body: handoffBody("orchestrate", "The flow already dispatched orchestrate automatically 3 times for this milestone (limit 3)."), url: "c1", createdAt: NOW });
  assert.deepEqual(handoff, {
    url: "c1", at: NOW, kind: "handoff", stage: "orchestrate", state: "open", reason: "dispatch-limit", workflow: "ai-orchestrate.yml",
    command: "gh workflow run ai-orchestrate.yml -f milestone=v1.2 -f requested_by=alice",
  });
  assert.equal(handoffReason("The implement run was cancelled or timed out: https://x"), "timeout");
  assert.equal(handoffReason("<!-- merge-decision held head=abc -->\n..."), "merge-held");
  assert.equal(handoffReason("<!-- pr-fix escalated -->"), "pr-fix-escalated");
  assert.equal(handoffReason("<!-- ai-delivery blocked -->"), "blocked");
  assert.equal(classifyComment({ body: "<!-- pr-fix round=2 head=abc -->" }).kind, "pr-fix-round");
  assert.equal(classifyComment({ body: "<!-- ai-delivery blocker -->\nNeeds a human" }).kind, "blocker");
  assert.equal(classifyComment({ body: "LGTM" }), null);
});

test("checks are summarized with QA, pending age, and failures", () => {
  const summary = summarizeChecks([check("AI QA"), check("Build", "FAILURE"), check("Deploy", null, "IN_PROGRESS", "2026-12-03T10:00:00Z"), { __typename: "StatusContext", context: "ci/legacy", state: "PENDING", createdAt: "2026-12-03T09:00:00Z" }]);
  assert.deepEqual(summary, { total: 4, passing: 1, pending: ["Deploy", "ci/legacy"], failing: ["Build"], oldestPendingAt: "2026-12-03T09:00:00Z", qa: "pass", review: "" });
});

test("a task PR is merge-ready only with an approval on its head, QA, and green checks into release/*", () => {
  const ready = (overrides, branch = "release/v1.2") => mergeReady(buildSnapshot(raw({ openPrs: [pr(overrides)] }), NOW).prs[0], branch);
  assert.equal(ready({}), true);
  assert.equal(ready({}, "main"), false);
  assert.equal(ready({ latestReviews: { nodes: [{ state: "APPROVED", commit: { oid: "old" } }] } }), false);
  assert.equal(ready({ latestReviews: { nodes: [{ state: "APPROVED", commit: { oid: "abc" } }, { state: "CHANGES_REQUESTED", commit: { oid: "abc" } }] } }), false);
  assert.equal(ready({ commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [] } } } }] } }), false);
  assert.equal(ready({ commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [check("Quality Checks"), check("Code Review")] } } } }] } }), false);
  assert.equal(ready({ commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [...greenChecks, check("Build", null, "QUEUED")] } } } }] } }), false);
  assert.equal(ready({ isDraft: true }), false);
  assert.equal(ready({ mergeable: "CONFLICTING" }), false);
  assert.equal(ready({ labels: { nodes: [{ name: "ai:needs-human" }] } }), false);
});

test("compare reports progress since the last run", () => {
  const prev = { ...buildSnapshot(raw(), "2026-12-03T11:00:00Z") };
  const cur = buildSnapshot(raw({
    closedCount: 3,
    openPrs: [pr(), pr({ number: 11, headRefOid: "def", url: "u11" })],
    mergedPrs: [{ number: 9, title: "Old", url: "u9", mergedAt: "2026-12-03T10:00:00Z" }, { number: 12, title: "New", url: "u12", mergedAt: "2026-12-03T11:30:00Z" }],
    runs: [{ workflowName: "AI Implement", status: "completed", updatedAt: "2026-12-03T11:10:00Z", createdAt: "2026-12-03T10:50:00Z" }],
  }), NOW);
  const { progress, mergeCandidates } = compare(prev, cur);
  assert.deepEqual(progress.mergedPrs, ["#12"]);
  assert.deepEqual(progress.newPrs, ["#11"]);
  assert.equal(progress.issuesClosed, 2);
  assert.equal(progress.runsCompleted, 1);
  assert.deepEqual(mergeCandidates.map((item) => item.pr), [10]);
});

test("compare finds stuck items", () => {
  const cur = buildSnapshot(raw({
    issues: [
      { number: 1, title: "A", url: "u1", labels: { nodes: [{ name: "status:ready" }] }, comments: { nodes: [{ body: handoffBody("orchestrate", "The flow already dispatched orchestrate automatically 3 times"), url: "h1", createdAt: NOW }] } },
      { number: 2, title: "B", url: "u2", labels: { nodes: [{ name: "status:business-blocked" }] }, comments: { nodes: [] } },
      { number: 3, title: "C", url: "u3", labels: { nodes: [] }, comments: { nodes: [{ body: "<!-- ai-delivery blocker -->\nstop", url: "b3" }] } },
    ],
    openPrs: [
      pr({ number: 20, mergeable: "CONFLICTING", mergeStateStatus: "DIRTY" }),
      pr({ number: 21, mergeStateStatus: "BLOCKED", mergeable: "MERGEABLE", labels: { nodes: [{ name: "ai:needs-human" }] } }),
      pr({ number: 22, commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [check("Build", null, "IN_PROGRESS", "2026-12-03T10:00:00Z")] } } } }] } }),
      pr({ number: 23, comments: { nodes: [{ body: `<!-- merge-decision held head=abc -->\n${handoffBody("merge-decision")}`, url: "m23" }] } }),
    ],
    runs: [{ workflowName: "AI Implement", status: "queued", createdAt: "2026-12-03T11:00:00Z", url: "r1" }],
  }), NOW);
  const kinds = compare(null, cur).stuck.map((item) => `${item.kind} ${item.item}`);
  assert.deepEqual(kinds.sort(), [
    "blocker #3", "branch-protection #21", "business-blocked #2", "checks-pending #22", "conflicts #20",
    "dispatch-limit #1", "merge-decision #23", "needs-human #21", "run-waiting AI Implement",
  ]);
});

test("compare finds loops: timeouts, re-posted handoffs, and PR Fix cycling", () => {
  const timeout = (url) => ({ body: handoffBody("implement", "The implement run was cancelled or timed out: https://run").replace("state=open", "state=resumed"), url });
  const reposted = (url) => ({ body: handoffBody("orchestrate", "The flow already dispatched orchestrate automatically 3 times").replace("state=open", "state=resumed"), url });
  const cur = buildSnapshot(raw({
    issues: [
      { number: 1, title: "A", url: "u1", labels: { nodes: [] }, comments: { nodes: [timeout("t1"), timeout("t2")] } },
      { number: 2, title: "B", url: "u2", labels: { nodes: [] }, comments: { nodes: [reposted("r1"), reposted("r2")] } },
    ],
    openPrs: [pr({
      comments: { nodes: [1, 2, 3].map((n) => ({ body: `<!-- pr-fix round=${n} head=x -->` })) },
      commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [check("AI QA", "FAILURE")] } } } }] },
    })],
  }), NOW);
  const loops = compare(null, cur).loops.map((item) => `${item.kind} ${item.item}`);
  assert.deepEqual(loops, ["repeated-timeouts #1", "handoff-reposted #2", "pr-fix-cycling #10"]);
});

test("a resume still open after the lag is due for one fallback dispatch", () => {
  const cur = buildSnapshot(raw({
    issues: [{ number: 1, title: "A", url: "u1", labels: { nodes: [] }, comments: { nodes: [{ body: handoffBody("orchestrate", "dispatched orchestrate automatically 3 times"), url: "h1" }] } }],
  }), NOW);
  const due = compare(null, cur, { marks: { resumed: { "1:orchestrate": "2026-12-03T11:20:00Z" } } }).pendingResumes;
  assert.deepEqual(due, [{ key: "1:orchestrate", minutes: 40, stillOpen: true, fallbackDone: false, fallbackDue: true, command: "gh workflow run ai-orchestrate.yml -f milestone=v1.2 -f requested_by=alice" }]);
  const early = compare(null, cur, { marks: { resumed: { "1:orchestrate": "2026-12-03T11:50:00Z" } } }).pendingResumes[0];
  assert.equal(early.fallbackDue, false);
  const done = compare(null, cur, { marks: { resumed: { "1:orchestrate": "2026-12-03T11:00:00Z" }, fallback: { "1:orchestrate": "2026-12-03T11:40:00Z" } } }).pendingResumes[0];
  assert.equal(done.fallbackDue, false);
});

test("resume marks belong to the handoff they were made for", () => {
  const withHandoff = (createdAt, state = "open") => buildSnapshot(raw({
    issues: [{ number: 12, title: "A", url: "u12", labels: { nodes: [] }, comments: { nodes: [{ body: handoffBody("orchestrate", "dispatched orchestrate automatically 3 times").replace("state=open", `state=${state}`), url: "h", createdAt }] } }],
  }), NOW);
  const marks = { resumed: { "12:orchestrate": "2026-12-03T08:00:00Z" }, fallback: { "12:orchestrate": "2026-12-03T08:40:00Z" } };

  // The flow stopped at the same stage again after the earlier resume: a new handoff, not the resumed one.
  const again = compare(null, withHandoff("2026-12-03T11:45:00Z"), { marks });
  assert.deepEqual(again.pendingResumes, []);
  assert.deepEqual(again.staleMarks, ["12:orchestrate"]);
  assert.ok(again.stuck.some((item) => item.kind === "dispatch-limit" && item.item === "#12"));

  // The earlier resume worked: no open handoff left.
  assert.deepEqual(compare(null, withHandoff("2026-12-03T07:00:00Z", "resumed"), { marks }).staleMarks, ["12:orchestrate"]);

  // A fallback made for an older handoff does not count for the one the current mark covers.
  const current = { resumed: { "12:orchestrate": "2026-12-03T11:50:00Z" }, fallback: { "12:orchestrate": "2026-12-03T08:40:00Z" } };
  const [pending] = compare(null, withHandoff("2026-12-03T11:45:00Z"), { marks: current }).pendingResumes;
  assert.equal(pending.fallbackDone, false);
  assert.equal(pending.fallbackDue, false);

  // An orphan fallback mark is dropped.
  assert.deepEqual(compare(null, withHandoff("2026-12-03T11:45:00Z"), { marks: { fallback: { "1:implement": NOW } } }).staleMarks, ["1:implement"]);
});

test("a wrapper honors the pause when its own workflow gates on pause-check", () => {
  const gate = "jobs:\n  gate:\n    steps:\n      - run: ai-delivery pause-check\n";
  const files = {
    "acme/ai-wrapper/.github/workflows/ai-task.yml@v2": gate,
    "acme/ai-wrapper/.github/workflows/ai-task.yml@old": "jobs:\n  run:\n    steps:\n      - run: echo hi\n",
    "acme/ai-wrapper/.github/workflows/ai-task.yml@main": "jobs:\n  run:\n    uses: ./.github/workflows/inner.yml\n",
    "acme/ai-wrapper/.github/workflows/inner.yml@main": gate,
    "acme/ai-wrapper/.github/workflows/ai-task.yml@deep": "jobs:\n  run:\n    uses: ./.github/workflows/a.yml\n",
    "acme/ai-wrapper/.github/workflows/a.yml@deep": "jobs:\n  run:\n    uses: ./.github/workflows/b.yml\n",
    "acme/ai-wrapper/.github/workflows/b.yml@deep": gate,
  };
  const deps = { readFile: (repo, path, ref) => files[`${repo}/${path}@${ref}`] ?? "", released: () => true };
  const wrapper = (ref) => `acme/ai-wrapper/.github/workflows/ai-task.yml@${ref}`;
  assert.equal(honorsPause(wrapper("v2"), deps), true);
  assert.equal(honorsPause(wrapper("old"), deps), false);
  assert.equal(honorsPause(wrapper("main"), deps), true);
  assert.equal(honorsPause(wrapper("deep"), deps), false);
  assert.equal(honorsPause(wrapper("missing"), deps), null);
  assert.equal(honorsPause("acme/ai-wrapper/.github/workflows/ai-task.yml", deps), false);
});

test("a wrapper that calls the fbrissi ai-task.yml honors the pause from v1.46.0", () => {
  const calling = (ref, path = "fbrissi/github-actions/.github/workflows/ai-task.yml") =>
    `jobs:\n  run:\n    uses: ${path}@${ref}\n    secrets: inherit\n`;
  const files = {
    "acme/ai-wrapper/.github/workflows/ai-task.yml@new": calling("v1.46.0"),
    "acme/ai-wrapper/.github/workflows/ai-task.yml@float": calling("v1"),
    "acme/ai-wrapper/.github/workflows/ai-task.yml@old": calling("v1.45.1"),
    "acme/ai-wrapper/.github/workflows/ai-task.yml@action": "steps:\n  - uses: fbrissi/github-actions/ai-delivery@v1.50.0\n",
    "acme/ai-wrapper/.github/workflows/ai-task.yml@branch": calling("main"),
    "fbrissi/github-actions/.github/workflows/ai-task.yml@main": "steps:\n  - run: ai-delivery pause-check\n",
  };
  const deps = (released) => ({ readFile: (repo, path, ref) => files[`${repo}/${path}@${ref}`] ?? "", released: () => released });
  const wrapper = (ref) => `acme/ai-wrapper/.github/workflows/ai-task.yml@${ref}`;
  assert.equal(honorsPause(wrapper("new"), deps(true)), true);
  assert.equal(honorsPause(wrapper("float"), deps(true)), true);
  assert.equal(honorsPause(wrapper("float"), deps(false)), false);
  assert.equal(honorsPause(wrapper("old"), deps(true)), false);
  assert.equal(honorsPause(wrapper("action"), deps(true)), true);
  assert.equal(honorsPause(wrapper("branch"), deps(true)), true);

  // Another fbrissi workflow at v1.46.0+ has no gate; a commented pause-check is not a gate.
  const other = {
    "acme/ai-wrapper/.github/workflows/ai-task.yml@qa": calling("v1.50.0", "fbrissi/github-actions/.github/workflows/qa.yml"),
    "fbrissi/github-actions/.github/workflows/qa.yml@v1.50.0": "steps:\n  - run: echo qa\n",
    "acme/ai-wrapper/.github/workflows/ai-task.yml@comment": "steps:\n  # pause-check not implemented\n  - run: echo hi # ai-delivery pause-check\n",
    "acme/ai-wrapper/.github/workflows/ai-task.yml@gate": "steps:\n  - run: ai-delivery pause-check # gate\n",
  };
  const otherDeps = { readFile: (repo, path, ref) => other[`${repo}/${path}@${ref}`] ?? "", released: () => true };
  assert.equal(honorsPause(wrapper("qa"), otherDeps), false);
  assert.equal(honorsPause(wrapper("comment"), otherDeps), false);
  assert.equal(honorsPause(wrapper("gate"), otherDeps), true);
});

test("fbrissi callers are judged by version without reading files", () => {
  const deps = (released) => ({ readFile: () => assert.fail("must not read"), released: () => released });
  const uses = (ref) => `fbrissi/github-actions/.github/workflows/ai-task.yml@${ref}`;
  assert.equal(honorsPause(uses("v1"), deps(true)), true);
  assert.equal(honorsPause(uses("v1"), deps(false)), false);
  assert.equal(honorsPause(uses("v1.46.0"), deps(false)), true);
  assert.equal(honorsPause(uses("v1.45.1"), deps(true)), false);
  assert.equal(honorsPause(uses("v2"), deps(false)), true);
  assert.equal(versionHonors("main", true), null);
  assert.deepEqual(parseUses(uses("v1")), { repo: "fbrissi/github-actions", path: ".github/workflows/ai-task.yml", ref: "v1" });
});

test("the profile can declare per-milestone pause", () => {
  assert.equal(readProfile("- Pause: per-milestone\n").pause, "per-milestone");
  assert.equal(readProfile("").pause, "");
});

test("report counts finished and remaining issues and estimates the time left", () => {
  const issue = (number, state, labels = [], extra = {}) => ({ number, state, labels: labels.map((name) => ({ name })), ...extra });
  const milestone = { title: "v1.2", state: "open", created_at: "2026-12-01T00:00:00Z", due_on: "2026-12-10T00:00:00Z", description: "", html_url: "u" };
  const issues = [
    issue(1, "closed"), issue(2, "closed"), issue(3, "closed"),
    issue(4, "closed", [], { state_reason: "not_planned" }),
    issue(5, "open", ["ai:in-progress"]), issue(6, "open", ["ai:ready"]), issue(7, "open", ["ai:technical-blocked"]), issue(8, "open"),
    issue(9, "open", [], { pull_request: {} }),
  ];
  const report = buildReport(milestone, issues, "2026-12-03T00:00:00Z");
  assert.deepEqual([report.total, report.done, report.remaining, report.dropped], [7, 3, 4, 1]);
  assert.deepEqual([report.percentDone, report.percentRemaining], [42.9, 57.1]);
  assert.deepEqual(report.remainingByStatus, { "in-progress": 1, ready: 1, "technical-blocked": 1, "no-status": 1 });
  assert.equal(report.blocked, 1);
  assert.equal(report.activeHours, 48);
  assert.equal(report.etaHours, 64);
  assert.equal(report.etaAt, "2026-12-05T16:00:00Z");
  assert.equal(report.etaConfidence, "ok");
  assert.equal(report.afterDue, false);

  // An open issue with the done label (task PR merged into the release, waiting for the release) counts as done.
  const waiting = buildReport(milestone, [issue(1, "closed"), issue(2, "open", ["ai:done"]), issue(3, "open", ["ai:in-review"]), issue(4, "open")], "2026-12-03T00:00:00Z");
  assert.deepEqual([waiting.total, waiting.done, waiting.closed, waiting.inRelease, waiting.remaining], [4, 2, 1, 1, 2]);
  assert.deepEqual(waiting.remainingByStatus, { "in-review": 1, "no-status": 1 });

  // The current pause is not active time.
  const paused = buildReport({ ...milestone, description: "<!-- ai-delivery paused since=2026-12-02T00:00:00Z by=a mode=milestone reason=x -->" }, issues, "2026-12-03T00:00:00Z");
  assert.deepEqual([paused.pausedHours, paused.activeHours, paused.etaHours], [24, 24, 32]);

  // Nothing finished: no estimate. Everything finished: zero.
  assert.equal(buildReport(milestone, [issue(1, "open")], NOW).etaHours, null);
  assert.equal(buildReport(milestone, [issue(1, "open")], NOW).etaConfidence, "none");
  assert.equal(buildReport(milestone, [issue(1, "closed", [], {}), issue(2, "closed")], NOW).etaConfidence, "complete");
  assert.equal(buildReport(milestone, [issue(1, "closed"), issue(2, "open")], NOW).etaConfidence, "low");

  // A closed milestone stops counting at its close; an empty one has no percentages.
  const closed = buildReport({ ...milestone, state: "closed", closed_at: "2026-12-02T00:00:00Z" }, [issue(1, "closed")], NOW);
  assert.deepEqual([closed.activeHours, closed.etaAt], [24, ""]);
  assert.equal(buildReport(milestone, [], NOW).percentDone, 0);
  assert.equal(buildReport(milestone, [], NOW).etaConfidence, "none");
  assert.equal(buildReport(milestone, [issue(1, "closed", [], { state_reason: "not_planned" })], NOW).etaHours, null);
  assert.throws(() => main(["report"]), /report needs --milestone/);
});

test("arguments, state dir, and command errors", () => {
  assert.deepEqual(parseArgs(["pause", "--milestone", "v1.2", "--dry"]), { command: "pause", opts: { milestone: "v1.2", dry: true } });
  assert.equal(stateDir("o/r", { AI_MILESTONE_STATE_DIR: "/tmp/x" }), "/tmp/x/o__r");
  assert.equal(stateDir("o/r", { XDG_STATE_HOME: "/s" }), "/s/ai-skills/milestone-watch/o__r");
  assert.throws(() => main(["nope"]), /Unknown command 'nope'/);
  assert.throws(() => main(["pause", "--milestone", "v1.2"]), /pause needs --by/);
});

test("isMainModule compares real paths so a symlinked entry path still counts", async () => {
  const { mkdtempSync, symlinkSync, realpathSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { pathToFileURL } = await import("node:url");
  const { isMainModule } = await import("../../shared/scripts/milestone-flow.mjs");
  const real = realpathSync(new URL("../../shared/scripts/milestone-flow.mjs", import.meta.url).pathname);
  const dir = mkdtempSync(join(tmpdir(), "mf-link-"));
  const link = join(dir, "milestone-flow.mjs");
  symlinkSync(real, link);
  assert.equal(isMainModule(link, pathToFileURL(real).href), true);
  assert.equal(isMainModule(real, pathToFileURL(real).href), true);
  assert.equal(isMainModule(join(dir, "other.mjs"), pathToFileURL(real).href), false);
  assert.equal(isMainModule(undefined, pathToFileURL(real).href), false);
});

test("the script prints its JSON when run through a symlinked scripts directory", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, symlinkSync, realpathSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { dirname, join } = await import("node:path");
  const realDir = dirname(realpathSync(new URL("../../shared/scripts/milestone-flow.mjs", import.meta.url).pathname));
  const dir = mkdtempSync(join(tmpdir(), "mf-link-"));
  symlinkSync(realDir, join(dir, "scripts"));
  const out = execFileSync(process.execPath, [join(dir, "scripts", "milestone-flow.mjs"), "watch-list", "--repo", "owner/name"], {
    encoding: "utf8",
    env: { ...process.env, AI_MILESTONE_STATE_DIR: join(dir, "state") },
  });
  assert.notEqual(out.trim(), "");
  assert.ok(JSON.parse(out));
});
