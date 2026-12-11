#!/usr/bin/env node
// Compact, deterministic reads and writes of a repository's AI delivery flow per milestone, for the milestone-pause,
// milestone-resume, and milestone-watch skills. Every GitHub call goes through `gh`; the output is small JSON, so an
// agent never reads raw API answers or logs.
//
// Usage (from the repository root):
//   milestone-flow.mjs milestones [--filter in-progress|paused|all]
//   milestone-flow.mjs support
//   milestone-flow.mjs report --milestone <title>
//   milestone-flow.mjs pause --milestone <title> --by <login> --reason <text> [--mode milestone|repo-wide]
//   milestone-flow.mjs unpause --milestone <title>
//   milestone-flow.mjs snapshot --milestone <title> [--pending-minutes 45] [--lag-minutes 30]
//   milestone-flow.mjs mark --milestone <title> (--resumed <item>:<stage> | --fallback <item>:<stage> | --merged <pr>)
//   milestone-flow.mjs watch-add --milestone <title> --interval <minutes> [--authority merge,resume] [--job <id>]
//   milestone-flow.mjs watch-remove --milestone <title>
//   milestone-flow.mjs watch-list
// Common options: --repo <owner/name> (default: the current repository), --profile <path> (default docs/ai/delivery.md).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const PAUSED_STAGES = ["business-refinement", "technical-refinement", "readiness-review", "orchestrate"];
// The callers a repo-wide pause disables: they start new work. implement, code review, QA, PR Fix, merge decision, and
// ai-resume stay enabled so the work in flight finishes.
export const WORK_STARTING_WORKFLOWS = [
  "ai-orchestrate.yml",
  "ai-orchestrate-on-merge.yml",
  "ai-business-refinement.yml",
  "ai-technical-refinement.yml",
  "ai-readiness-review.yml",
  "ai-issue-intake.yml",
];
// First fbrissi/github-actions release whose ai-task.yml honors the pause marker: it runs `ai-delivery pause-check`.
export const PAUSE_RELEASE = "v1.46.0";
export const PAUSE_REPO = "fbrissi/github-actions";
const PAUSE_STEP = /\bpause-check\b/;
// The gate itself: ai-task.yml or the ai-delivery action. Other workflows of PAUSE_REPO (qa.yml, ai-implement.yml) have none.
const PAUSE_GATE_PATH = /(^|\/)(ai-task\.yml|ai-delivery(\/|$))/;
// `pause-check` on a line that is not a comment.
const hasPauseStep = (text) => text.split("\n").some((line) => PAUSE_STEP.test(line.replace(/(^|\s)#.*$/, "")));
const parseVersion = (ref) => /^v(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(ref ?? "")?.slice(1).map((part) => (part === undefined ? null : Number(part))) ?? null;

// `owner/repo/path@ref` -> { repo, path, ref }; null for anything else.
export function parseUses(uses) {
  const match = /^([^/\s@]+\/[^/\s@]+)\/([^\s@]+)@([^\s#]+)$/.exec(String(uses ?? ""));
  return match ? { repo: match[1], path: match[2], ref: match[3] } : null;
}

// Whether a version ref of PAUSE_REPO has the pause gate: true, false, or null when the ref is not a version (a branch).
export function versionHonors(ref, released) {
  const version = parseVersion(ref);
  if (!version) return null;
  const [major, minor, patch] = version;
  const [needMajor, needMinor, needPatch] = parseVersion(PAUSE_RELEASE);
  if (major !== needMajor) return major > needMajor;
  if (minor === null) return Boolean(released);
  return minor > needMinor || (minor === needMinor && (patch ?? 0) >= needPatch);
}

// Whether the workflow a caller `uses:` implements the pause gate, found in the wrapper itself: true, false, or null
// when it cannot be read (not verified). PAUSE_REPO tags of its gate (ai-task.yml, ai-delivery) are judged by version. Anything else is read at its ref and
// honors the pause when it runs `pause-check` or calls a workflow or action that does, one level down. `readFile(repo,
// path, ref)` returns the text or "" and `released()` says whether PAUSE_RELEASE exists.
export function honorsPause(uses, { readFile, released = () => false }, level = 0, from = null) {
  const target = parseUses(uses) ?? (from && /^\.\/.+/.test(String(uses)) ? { ...from, path: String(uses).slice(2) } : null);
  if (!target) return false;
  if (target.repo === PAUSE_REPO && PAUSE_GATE_PATH.test(target.path)) {
    const byVersion = versionHonors(target.ref, released());
    if (byVersion !== null) return byVersion;
  }
  const text = readFile(target.repo, target.path, target.ref);
  if (!text) return null;
  if (hasPauseStep(text)) return true;
  if (level >= 1) return false;
  const nested = [...text.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)].map((match) => match[1])
    .filter((ref) => /^\.\/.+\.ya?ml$/.test(ref) || (parseUses(ref) && /\.ya?ml@|ai-delivery/.test(ref)));
  const found = nested.map((ref) => honorsPause(ref, { readFile, released }, level + 1, target));
  return found.includes(true) ? true : found.includes(null) ? null : false;
}
const PAUSED = /\n*<!-- ai-delivery paused\b(.*?)-->/s;
const BLOCKED_STATES = ["business-blocked", "technical-blocked"];
const HUMAN_LABEL = "ai:needs-human";

// ---------- names ----------

export function slugify(title, keepDots = false) {
  const pattern = keepDots ? /[^a-z0-9.]+/g : /[^a-z0-9]+/g;
  return String(title ?? "").toLowerCase().replace(pattern, "-").replace(/^[-.]+|[-.]+$/g, "");
}

export function releaseBranch(title, template = "release/{slug}") {
  return template.replaceAll("{slug}", slugify(title)).replaceAll("{name}", slugify(title, true));
}

export function readProfile(text = "") {
  const line = (name) => new RegExp(`^\\s*-\\s*${name}:\\s*(.+?)\\s*$`, "mi").exec(text)?.[1]?.replace(/^`|`$/g, "") ?? "";
  return {
    baseBranch: line("Base branch"),
    pause: line("Pause").toLowerCase(),
    releaseBranchTemplate: line("Release branch template") || "release/{slug}",
    implementWorkflow: line("Implement workflow") || "ai-implement.yml",
    maxParallel: Number(line("Max parallel")) || 3,
  };
}

// ---------- pause marker ----------

export function parsePause(description = "") {
  const match = PAUSED.exec(description ?? "");
  if (!match) return null;
  const text = match[1].trim();
  const field = (name) => new RegExp(`(?:^|\\s)${name}=(\\S+)`).exec(text)?.[1] ?? "";
  return {
    since: field("since"),
    by: field("by"),
    mode: field("mode") || "milestone",
    reason: /(?:^|\s)reason=(.*)$/s.exec(text)?.[1].trim() ?? "",
  };
}

export function upsertPause(description = "", { since, by, mode = "milestone", reason = "" }) {
  const clean = String(reason).replace(/\s+/g, " ").replace(/-->/g, "->").trim();
  const marker = `<!-- ai-delivery paused since=${since} by=${by} mode=${mode} reason=${clean} -->`;
  const text = removePause(description);
  return text ? `${text.replace(/\s+$/, "")}\n\n${marker}` : marker;
}

export function removePause(description = "") {
  return String(description ?? "").replace(PAUSED, "").replace(/\s+$/, "");
}

// ---------- comments ----------

const field = (body, name) => new RegExp(`<!-- ai-resume [^>]*\\b${name}=([^\\s>]*)`).exec(body)?.[1] ?? "";

export function handoffReason(body = "") {
  if (body.includes("<!-- ai-delivery blocked -->")) return "blocked";
  if (body.includes("<!-- ai-delivery idle -->")) return "idle";
  if (/<!-- merge-decision held\b/.test(body)) return "merge-held";
  if (/<!-- merge-decision blocked\b/.test(body)) return "merge-blocked";
  if (/<!-- merge-decision not-evaluated\b/.test(body)) return "merge-not-evaluated";
  if (/<!-- pr-fix escalated\b/.test(body)) return "pr-fix-escalated";
  if (/dispatched \S+ automatically \d+ times/.test(body)) return "dispatch-limit";
  if (/sent the issues back to an earlier refinement stage/.test(body)) return "send-back-limit";
  if (/was cancelled or timed out/.test(body)) return "timeout";
  if (/escalated to a human/.test(body)) return "escalated";
  if (/ended without a pull request/.test(body)) return "no-pr";
  if (/could not dispatch/.test(body)) return "dispatch-failed";
  if (/run failed:/.test(body)) return "failed";
  return "other";
}

// One comment reduced to what the watch needs, or null.
export function classifyComment(comment) {
  const body = comment?.body ?? "";
  const base = { url: comment?.url ?? "", at: comment?.createdAt ?? "" };
  if (/<!-- ai-resume /.test(body)) {
    const command = /^gh workflow run .+$/m.exec(body)?.[0] ?? "";
    return { ...base, kind: "handoff", stage: field(body, "stage"), state: field(body, "state") || "open", reason: handoffReason(body), workflow: decodeURIComponent(field(body, "workflow")), command };
  }
  if (/<!-- pr-fix round\b/.test(body)) return { ...base, kind: "pr-fix-round" };
  if (/<!--\s*ai-delivery blocker\b/.test(body)) return { ...base, kind: "blocker" };
  return null;
}

// ---------- checks ----------

export function summarizeChecks(contexts = []) {
  const out = { total: 0, passing: 0, pending: [], failing: [], oldestPendingAt: "", qa: "", review: "" };
  for (const node of contexts) {
    const name = node.name ?? node.context ?? "";
    let state;
    if (node.__typename === "StatusContext" || node.context) {
      state = node.state === "SUCCESS" ? "pass" : ["PENDING", "EXPECTED"].includes(node.state) ? "pending" : "fail";
    } else if (node.status !== "COMPLETED") {
      state = "pending";
    } else {
      state = ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(node.conclusion) ? "pass" : "fail";
    }
    out.total += 1;
    if (state === "pass") out.passing += 1;
    if (state === "pending") {
      out.pending.push(name);
      const started = node.startedAt ?? node.createdAt ?? "";
      if (started && (!out.oldestPendingAt || started < out.oldestPendingAt)) out.oldestPendingAt = started;
    }
    if (state === "fail") out.failing.push(name);
    if (/\bQA\b/i.test(name)) out.qa = out.qa === "fail" ? "fail" : state;
    if (/review/i.test(name)) out.review = out.review === "fail" ? "fail" : state;
  }
  return out;
}

// ---------- snapshot ----------

const labelsOf = (node) => (node.labels?.nodes ?? []).map((label) => label.name);
const minutesBetween = (from, to) => (from && to ? Math.round((Date.parse(to) - Date.parse(from)) / 60000) : 0);

export function buildSnapshot(raw, now) {
  const issues = raw.issues.map((issue) => {
    const labels = labelsOf(issue);
    const status = labels.find((name) => /(^|:)(needs-business-refinement|business-blocked|needs-technical-refinement|technical-blocked|needs-review|ready|in-progress|in-review|done)$/.test(name)) ?? "";
    return {
      number: issue.number,
      title: issue.title,
      url: issue.url,
      status: status.replace(/^.*:/, ""),
      comments: (issue.comments?.nodes ?? []).map(classifyComment).filter(Boolean),
      lastIsBlocker: classifyComment((issue.comments?.nodes ?? []).at(-1))?.kind === "blocker",
    };
  });
  const prs = raw.openPrs.map((pr) => {
    const commit = pr.commits?.nodes?.[0]?.commit;
    return {
      number: pr.number,
      title: pr.title,
      url: pr.url,
      head: pr.headRefOid,
      isDraft: pr.isDraft,
      mergeable: pr.mergeable,
      mergeState: pr.mergeStateStatus,
      review: pr.reviewDecision ?? "",
      approvedHead: (pr.latestReviews?.nodes ?? []).some((review) => review.state === "APPROVED" && review.commit?.oid === pr.headRefOid),
      changesRequested: (pr.latestReviews?.nodes ?? []).some((review) => review.state === "CHANGES_REQUESTED"),
      labels: labelsOf(pr),
      checks: summarizeChecks(commit?.statusCheckRollup?.contexts?.nodes ?? []),
      comments: (pr.comments?.nodes ?? []).map(classifyComment).filter(Boolean),
    };
  });
  const statusCounts = {};
  for (const issue of issues) if (issue.status) statusCounts[issue.status] = (statusCounts[issue.status] ?? 0) + 1;
  return {
    at: now,
    milestone: raw.title,
    paused: parsePause(raw.description),
    releaseBranch: raw.releaseBranch,
    openIssues: raw.openCount,
    closedIssues: raw.closedCount,
    statusCounts,
    issues,
    prs,
    merged: raw.mergedPrs.map((pr) => ({ number: pr.number, title: pr.title, url: pr.url, mergedAt: pr.mergedAt })),
    runs: raw.runs ?? [],
  };
}

// True when every merge condition holds; never for a base outside release/*.
export function mergeReady(pr, releaseBranchName) {
  if (!/^release\//.test(releaseBranchName)) return false;
  const c = pr.checks;
  return !pr.isDraft
    && pr.mergeable === "MERGEABLE"
    && !pr.labels.includes(HUMAN_LABEL)
    && c.total > 0 && c.pending.length === 0 && c.failing.length === 0
    && c.qa === "pass"
    && pr.approvedHead && !pr.changesRequested
    && pr.review !== "CHANGES_REQUESTED";
}

const openHandoffs = (items) => items.flatMap((item) => item.comments
  .filter((comment) => comment.kind === "handoff" && comment.state === "open")
  .map((comment) => ({ item: item.number, itemUrl: item.url, ...comment })));

export function compare(prev, cur, { now = cur.at, pendingMinutes = 45, lagMinutes = 30, marks = {} } = {}) {
  const since = prev?.at ?? "";
  const prevPrs = new Set((prev?.prs ?? []).map((pr) => pr.number));
  const progress = {
    since,
    mergedPrs: cur.merged.filter((pr) => !since || pr.mergedAt > since).map((pr) => `#${pr.number}`),
    newPrs: since ? cur.prs.filter((pr) => !prevPrs.has(pr.number)).map((pr) => `#${pr.number}`) : [],
    issuesClosed: prev ? Math.max(0, cur.closedIssues - prev.closedIssues) : 0,
    done: cur.statusCounts.done ?? 0,
    runsCompleted: cur.runs.filter((run) => run.status === "completed" && (!since || run.updatedAt > since)).length,
    open: cur.openIssues,
    closed: cur.closedIssues,
  };

  const stuck = [];
  const handoffs = openHandoffs([...cur.issues, ...cur.prs]);
  for (const handoff of handoffs) {
    const kind = handoff.reason === "dispatch-limit" ? "dispatch-limit"
      : handoff.reason.startsWith("merge-") ? "merge-decision"
        : "handoff";
    stuck.push({ kind, item: `#${handoff.item}`, stage: handoff.stage, reason: handoff.reason, url: handoff.url, at: handoff.at, command: handoff.command });
  }
  for (const issue of cur.issues) {
    if (BLOCKED_STATES.includes(issue.status)) stuck.push({ kind: issue.status, item: `#${issue.number}`, url: issue.url });
    if (issue.lastIsBlocker && !handoffs.some((h) => h.item === issue.number)) {
      stuck.push({ kind: "blocker", item: `#${issue.number}`, url: issue.comments.findLast((comment) => comment.kind === "blocker").url });
    }
  }
  const mergeCandidates = [];
  for (const pr of cur.prs) {
    const ref = `#${pr.number}`;
    if (pr.mergeable === "CONFLICTING" || pr.mergeState === "DIRTY") stuck.push({ kind: "conflicts", item: ref, url: pr.url });
    else if (pr.mergeState === "BLOCKED" && pr.checks.failing.length === 0 && pr.checks.pending.length === 0 && pr.approvedHead) {
      stuck.push({ kind: "branch-protection", item: ref, url: pr.url });
    }
    if (pr.labels.includes(HUMAN_LABEL) && !handoffs.some((h) => h.item === pr.number)) stuck.push({ kind: "needs-human", item: ref, url: pr.url });
    const pendingFor = minutesBetween(pr.checks.oldestPendingAt, now);
    if (pr.checks.pending.length > 0 && pendingFor >= pendingMinutes) {
      stuck.push({ kind: "checks-pending", item: ref, url: pr.url, minutes: pendingFor, checks: pr.checks.pending.slice(0, 5) });
    }
    if (mergeReady(pr, cur.releaseBranch)) mergeCandidates.push({ pr: pr.number, head: pr.head, url: pr.url, base: cur.releaseBranch });
  }
  for (const run of cur.runs) {
    const age = minutesBetween(run.createdAt, now);
    if (run.status !== "completed" && age >= lagMinutes) stuck.push({ kind: "run-waiting", item: run.workflowName, url: run.url, minutes: age, status: run.status });
  }

  const loops = [];
  for (const item of [...cur.issues, ...cur.prs]) {
    const ref = `#${item.number}`;
    const all = item.comments.filter((comment) => comment.kind === "handoff");
    const timeouts = all.filter((comment) => comment.reason === "timeout").length;
    if (timeouts >= 2) loops.push({ kind: "repeated-timeouts", item: ref, count: timeouts, url: item.url });
    const byStage = {};
    for (const comment of all) byStage[`${comment.stage}|${comment.reason}`] = (byStage[`${comment.stage}|${comment.reason}`] ?? 0) + 1;
    for (const [key, count] of Object.entries(byStage)) {
      const [stage, reason] = key.split("|");
      if (count >= 2 && reason !== "timeout") loops.push({ kind: "handoff-reposted", item: ref, stage, reason, count, url: item.url });
    }
  }
  for (const pr of cur.prs) {
    const rounds = pr.comments.filter((comment) => comment.kind === "pr-fix-round").length;
    const before = (prev?.prs ?? []).find((item) => item.number === pr.number);
    const heads = [...new Set([...(before?.heads ?? (before?.head ? [before.head] : [])), pr.head])];
    pr.heads = heads.slice(-10);
    const failing = pr.checks.failing.length > 0 || pr.checks.qa === "fail" || pr.changesRequested;
    if (rounds >= 3 && failing) loops.push({ kind: "pr-fix-cycling", item: `#${pr.number}`, rounds, heads: heads.length, url: pr.url });
    else if (heads.length >= 4 && failing) loops.push({ kind: "pr-fix-cycling", item: `#${pr.number}`, rounds, heads: heads.length, url: pr.url });
  }

  // A mark belongs to the open handoff it was made for: one posted before the mark. A key with no open handoff (the
  // resume worked) or only a newer one (the flow stopped there again) is stale and dropped, so the new handoff is
  // resumed and given its own wait before the fallback.
  const pendingResumes = [];
  const staleMarks = [];
  for (const [key, at] of Object.entries(marks.resumed ?? {})) {
    const [item, stage] = key.split(":");
    const handoff = handoffs.findLast((h) => String(h.item) === item && h.stage === stage);
    if (!handoff || (handoff.at && handoff.at > at)) {
      staleMarks.push(key);
      continue;
    }
    const fallbackAt = marks.fallback?.[key] ?? "";
    const fallbackDone = Boolean(fallbackAt) && (!handoff.at || fallbackAt >= handoff.at);
    pendingResumes.push({
      key,
      minutes: minutesBetween(at, now),
      stillOpen: true,
      fallbackDone,
      fallbackDue: !fallbackDone && minutesBetween(at, now) >= lagMinutes,
      command: handoff.command ?? "",
    });
  }
  for (const key of Object.keys(marks.fallback ?? {})) {
    if (!marks.resumed?.[key] && !staleMarks.includes(key)) staleMarks.push(key);
  }

  return { progress, stuck, loops, mergeCandidates, pendingResumes, staleMarks };
}

// ---------- gh ----------

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function gh(args, { retries = 1, delayMs = 5000 } = {}) {
  let last;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      last = error;
      if (attempt < retries) sleep(delayMs);
    }
  }
  const message = String(last?.stderr || last?.message || last).trim().split("\n").slice(-2).join(" ");
  throw new Error(`gh ${args.slice(0, 3).join(" ")} failed: ${message}`);
}

const ghJson = (args, options) => JSON.parse(gh(args, options) || "null");

function repoOf(opts) {
  if (opts.repo) return opts.repo;
  return gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]).trim();
}

// A file of the repository: the working tree when run in it, else the default branch through the API ("" when absent).
function repoFile(opts, repo, path) {
  if (!opts.repo && existsSync(path)) return readFileSync(path, "utf8");
  try {
    return Buffer.from(gh(["api", `repos/${repo}/contents/${path}`, "--jq", ".content"]).trim(), "base64").toString("utf8");
  } catch {
    return "";
  }
}

function profileOf(opts, repo) {
  return readProfile(repoFile(opts, repo, opts.profile || "docs/ai/delivery.md"));
}

function milestones(repo, state = "open") {
  return ghJson(["api", "--paginate", "--slurp", `repos/${repo}/milestones?state=${state}&per_page=100`]).flat();
}

function findMilestone(repo, title) {
  const found = milestones(repo, "all").find((milestone) => milestone.title === title);
  if (!found) throw new Error(`Milestone not found: ${title}`);
  return found;
}

function setDescription(repo, milestone, description) {
  gh(["api", "-X", "PATCH", `repos/${repo}/milestones/${milestone.number}`, "-f", `description=${description}`]);
}

const SNAPSHOT_QUERY = `query($owner:String!,$name:String!,$number:Int!,$base:String!,$after:String){
 repository(owner:$owner,name:$name){
  milestone(number:$number){ title description
   openIssues: issues(states:OPEN, first:100, after:$after){ totalCount pageInfo{hasNextPage endCursor}
    nodes{ number title url labels(first:20){nodes{name}} comments(last:10){nodes{body createdAt url}} } }
   closedIssues: issues(states:CLOSED){ totalCount } }
  openPrs: pullRequests(baseRefName:$base, states:OPEN, first:50){ nodes{ number title url headRefOid isDraft mergeable
   mergeStateStatus reviewDecision labels(first:20){nodes{name}} comments(last:20){nodes{body createdAt url}}
   latestReviews(first:20){nodes{state commit{oid}}}
   commits(last:1){nodes{commit{statusCheckRollup{contexts(first:80){nodes{__typename
    ... on CheckRun{name status conclusion startedAt} ... on StatusContext{context state createdAt}}}}}}} } }
  merged: pullRequests(baseRefName:$base, states:MERGED, last:50){ nodes{ number title url mergedAt } } } }`;

function fetchRaw(repo, milestone, branch) {
  const [owner, name] = repo.split("/");
  const issues = [];
  let after = "";
  let data;
  for (let page = 0; page < 10; page += 1) {
    const args = ["api", "graphql", "-f", `query=${SNAPSHOT_QUERY}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `number=${milestone.number}`, "-f", `base=${branch}`];
    if (after) args.push("-f", `after=${after}`);
    data = ghJson(args).data.repository;
    issues.push(...data.milestone.openIssues.nodes);
    if (!data.milestone.openIssues.pageInfo.hasNextPage) break;
    after = data.milestone.openIssues.pageInfo.endCursor;
  }
  const runs = ghJson(["run", "list", "--limit", "60", "--json", "workflowName,status,conclusion,createdAt,updatedAt,url"])
    .filter((run) => /^(AI|ai-|QA|Code Review|PR Fix|Merge Decision)/i.test(run.workflowName));
  return {
    title: data.milestone.title,
    description: data.milestone.description,
    releaseBranch: branch,
    openCount: data.milestone.openIssues.totalCount,
    closedCount: data.milestone.closedIssues.totalCount,
    issues,
    openPrs: data.openPrs.nodes,
    mergedPrs: data.merged.nodes,
    runs,
  };
}

// ---------- report ----------

const hoursBetween = (from, to) => Math.max(0, Math.round(((Date.parse(to) - Date.parse(from)) / 3600000) * 10) / 10);
const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

// Progress of one milestone from its issues (REST issue objects; pull requests are ignored). Closed as not planned is
// reported as `dropped` and left out of the totals. An open issue with the done label counts as done (`inRelease`). Active hours run from the milestone's creation (to its close, when
// closed), minus the current pause. The estimate extrapolates the average pace so far, so it is `low` confidence under
// 3 finished issues and absent with none.
export function buildReport(milestone, issues, now) {
  const own = issues.filter((issue) => !issue.pull_request);
  const dropped = own.filter((issue) => issue.state === "closed" && issue.state_reason === "not_planned");
  const counted = own.filter((issue) => !dropped.includes(issue));
  const closed = counted.filter((issue) => issue.state === "closed");
  // A task PR merged into the release branch moves its issue to the done status, but the issue stays open until the
  // release merges into the base branch, so an open issue with the done label is finished work waiting for the release.
  const labelsOf = (issue) => (issue.labels ?? []).map((item) => (typeof item === "string" ? item : item.name));
  const inRelease = counted.filter((issue) => issue.state === "open" && labelsOf(issue).some((name) => /(^|:)done$/.test(name)));
  const done = [...closed, ...inRelease];
  const open = counted.filter((issue) => issue.state === "open" && !inRelease.includes(issue));
  const byStatus = {};
  for (const issue of open) {
    const label = (issue.labels ?? []).map((item) => (typeof item === "string" ? item : item.name))
      .find((name) => /(^|:)(needs-business-refinement|business-blocked|needs-technical-refinement|technical-blocked|needs-review|ready|in-progress|in-review)$/.test(name));
    const status = label ? label.replace(/^.*:/, "") : "no-status";
    byStatus[status] = (byStatus[status] ?? 0) + 1;
  }
  const pause = parsePause(milestone.description);
  const end = milestone.state === "closed" && milestone.closed_at ? milestone.closed_at : now;
  const elapsed = hoursBetween(milestone.created_at, end);
  const pausedHours = pause?.since && milestone.state !== "closed" ? Math.min(elapsed, hoursBetween(pause.since, now)) : 0;
  const activeHours = Math.round((elapsed - pausedHours) * 10) / 10;
  let etaHours = null;
  if (open.length === 0) etaHours = done.length > 0 ? 0 : null;
  else if (done.length > 0 && activeHours > 0) etaHours = Math.round((open.length / (done.length / activeHours)) * 10) / 10;
  const etaAt = etaHours === null || milestone.state === "closed" ? "" : new Date(Date.parse(now) + etaHours * 3600000).toISOString().replace(/\.\d+Z$/, "Z");
  return {
    milestone: milestone.title,
    url: milestone.html_url,
    state: milestone.state,
    total: counted.length,
    done: done.length,
    closed: closed.length,
    inRelease: inRelease.length,
    remaining: open.length,
    dropped: dropped.length,
    percentDone: percent(done.length, counted.length),
    percentRemaining: percent(open.length, counted.length),
    remainingByStatus: byStatus,
    blocked: (byStatus["business-blocked"] ?? 0) + (byStatus["technical-blocked"] ?? 0),
    createdAt: milestone.created_at,
    dueOn: milestone.due_on ?? "",
    hoursSinceCreated: elapsed,
    pausedHours,
    activeHours,
    paused: pause,
    etaHours,
    etaAt,
    etaConfidence: etaHours === null ? "none" : open.length === 0 ? "complete" : done.length < 3 ? "low" : "ok",
    afterDue: Boolean(etaAt && milestone.due_on && Date.parse(etaAt) > Date.parse(milestone.due_on)),
    generatedAt: now,
  };
}

// ---------- state ----------

export function stateDir(repo, env = process.env) {
  const root = env.AI_MILESTONE_STATE_DIR || join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "ai-skills", "milestone-watch");
  return join(root, repo.replace("/", "__"));
}
const readJson = (path, fallback) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback);
function writeJson(path, value) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 1)}\n`);
}

// ---------- commands ----------

function cmdMilestones(opts) {
  const repo = repoOf(opts);
  const profile = profileOf(opts, repo);
  const filter = opts.filter || "in-progress";
  const open = milestones(repo);
  const out = [];
  for (const milestone of open) {
    const pause = parsePause(milestone.description);
    if (filter === "paused") {
      if (pause) out.push({ title: milestone.title, paused: pause, url: milestone.html_url });
      continue;
    }
    const branch = releaseBranch(milestone.title, profile.releaseBranchTemplate);
    const statuses = ghJson(["issue", "list", "--repo", repo, "--milestone", milestone.title, "--state", "open", "--limit", "500", "--json", "labels",
      "--jq", "[.[] | [.labels[].name | select(test(\"(^|:)(needs-business-refinement|business-blocked|needs-technical-refinement|technical-blocked|needs-review|ready|in-progress|in-review)$\"))] | select(length > 0) | .[0] | sub(\"^.*:\"; \"\")]"]);
    const flowIssues = statuses.length;
    const active = statuses.filter((status) => ["in-progress", "in-review"].includes(status)).length;
    const taskPrs = Number(gh(["pr", "list", "--repo", repo, "--base", branch, "--state", "open", "--limit", "100", "--json", "number", "--jq", "length"]).trim() || 0);
    const inProgress = flowIssues > 0 || taskPrs > 0;
    if (filter === "all" || inProgress) out.push({ title: milestone.title, releaseBranch: branch, flowIssues, active, taskPrs, paused: pause, url: milestone.html_url });
  }
  return out;
}

function cmdSupport(opts) {
  const repo = repoOf(opts);
  const cache = new Map();
  const memo = (key, load) => (cache.has(key) ? cache.get(key) : cache.set(key, load()).get(key));
  const deps = {
    released: () => memo("released", () => {
      try {
        gh(["api", `repos/${PAUSE_REPO}/git/ref/tags/${PAUSE_RELEASE}`], { retries: 1 });
        return true;
      } catch {
        return false;
      }
    }),
    readFile: (from, path, ref) => memo(`${from}/${path}@${ref}`, () => {
      try {
        return Buffer.from(gh(["api", `repos/${from}/contents/${path}?ref=${encodeURIComponent(ref)}`, "--jq", ".content"], { retries: 0 }).trim(), "base64").toString("utf8");
      } catch {
        return "";
      }
    }),
  };
  const declared = profileOf(opts, repo).pause === "per-milestone";
  const callers = PAUSED_STAGES.map((stage) => `ai-${stage}.yml`).concat("ai-orchestrate-on-merge.yml").map((file) => {
    const text = repoFile(opts, repo, `.github/workflows/${file}`);
    if (!text) return { file, present: false };
    const uses = /uses:\s*([^\s#]+ai-task\.yml@[^\s#]+)/.exec(text)?.[1] ?? "";
    // A caller that only dispatches the orchestrate caller is gated there.
    if (!uses && /gh workflow run ai-orchestrate\.yml/.test(text)) return { file, present: true, uses: "", via: "ai-orchestrate.yml", honorsPause: null };
    const honored = honorsPause(uses, deps);
    // `- Pause: per-milestone` in the profile stands in for a wrapper that cannot be read.
    if (honored === null) return { file, present: true, uses, honorsPause: declared, verified: false, ...(declared ? { declaredByProfile: true } : {}) };
    return { file, present: true, uses, honorsPause: honored };
  });
  const present = callers.filter((caller) => caller.present && caller.honorsPause !== null);
  return { repo, release: PAUSE_RELEASE, callers, unverified: callers.filter((caller) => caller.verified === false).map((caller) => caller.file), perMilestone: present.length > 0 && present.every((caller) => caller.honorsPause) };
}

function cmdReport(opts) {
  const repo = repoOf(opts);
  const milestone = findMilestone(repo, opts.milestone);
  const issues = ghJson(["api", "--paginate", "--slurp", `repos/${repo}/issues?milestone=${milestone.number}&state=all&per_page=100`]).flat();
  return buildReport(milestone, issues, new Date().toISOString().replace(/\.\d+Z$/, "Z"));
}

function cmdPause(opts) {
  const repo = repoOf(opts);
  const milestone = findMilestone(repo, opts.milestone);
  const existing = parsePause(milestone.description);
  if (existing) return { milestone: milestone.title, changed: false, paused: existing };
  const since = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  setDescription(repo, milestone, upsertPause(milestone.description, { since, by: opts.by, mode: opts.mode || "milestone", reason: opts.reason || "" }));
  const check = parsePause(findMilestone(repo, opts.milestone).description);
  return { milestone: milestone.title, changed: true, verified: Boolean(check), paused: check };
}

function cmdUnpause(opts) {
  const repo = repoOf(opts);
  const milestone = findMilestone(repo, opts.milestone);
  const existing = parsePause(milestone.description);
  if (!existing) return { milestone: milestone.title, changed: false };
  setDescription(repo, milestone, removePause(milestone.description));
  const stillPaused = milestones(repo).filter((item) => item.title !== milestone.title && parsePause(item.description))
    .map((item) => ({ title: item.title, mode: parsePause(item.description).mode }));
  return { milestone: milestone.title, changed: true, was: existing, verified: !parsePause(findMilestone(repo, opts.milestone).description), stillPaused };
}

function cmdSnapshot(opts) {
  const repo = repoOf(opts);
  const profile = profileOf(opts, repo);
  const milestone = findMilestone(repo, opts.milestone);
  const branch = releaseBranch(milestone.title, profile.releaseBranchTemplate);
  const dir = stateDir(repo);
  const file = join(dir, `${slugify(milestone.title, true)}.json`);
  const prev = readJson(file, null);
  const now = new Date().toISOString();
  let raw;
  try {
    raw = fetchRaw(repo, milestone, branch);
  } catch (error) {
    return { milestone: milestone.title, verified: false, error: error.message, lastVerifiedAt: prev?.at ?? "" };
  }
  const notVerified = [];
  // An empty answer where the last run saw work is not evidence: read once more before trusting it.
  if (prev && raw.openCount === 0 && prev.openIssues > 0 && raw.closedCount <= prev.closedIssues) {
    sleep(5000);
    raw = fetchRaw(repo, milestone, branch);
    if (raw.openCount === 0 && raw.closedCount <= prev.closedIssues) notVerified.push("issues");
  }
  if (prev && raw.openPrs.length === 0 && (prev.prs?.length ?? 0) > 0 && raw.mergedPrs.length === 0) notVerified.push("pull requests");
  const cur = buildSnapshot(raw, now);
  const marks = prev?.marks ?? {};
  const result = compare(prev, cur, {
    now,
    pendingMinutes: Number(opts["pending-minutes"]) || 45,
    lagMinutes: Number(opts["lag-minutes"]) || 30,
    marks,
  });
  for (const key of result.staleMarks) {
    delete marks.resumed?.[key];
    delete marks.fallback?.[key];
  }
  if (notVerified.length === 0) writeJson(file, { ...cur, marks });
  return {
    milestone: cur.milestone,
    releaseBranch: branch,
    paused: cur.paused,
    verified: notVerified.length === 0,
    notVerified,
    statusCounts: cur.statusCounts,
    ...result,
  };
}

function cmdMark(opts) {
  const repo = repoOf(opts);
  const file = join(stateDir(repo), `${slugify(opts.milestone, true)}.json`);
  const state = readJson(file, { marks: {} });
  state.marks ??= {};
  const now = new Date().toISOString();
  for (const kind of ["resumed", "fallback", "merged"]) {
    if (!opts[kind]) continue;
    state.marks[kind] ??= {};
    state.marks[kind][opts[kind]] = now;
  }
  writeJson(file, state);
  return { milestone: opts.milestone, marks: state.marks };
}

function cmdWatchAdd(opts) {
  const repo = repoOf(opts);
  const file = join(stateDir(repo), "watches.json");
  const watches = readJson(file, {});
  watches[opts.milestone] = {
    interval: Number(opts.interval) || 30,
    authority: String(opts.authority || "").split(",").map((item) => item.trim()).filter((item) => ["merge", "resume"].includes(item)),
    job: opts.job || "",
    since: new Date().toISOString(),
  };
  writeJson(file, watches);
  return { repo, watches };
}

function cmdWatchRemove(opts) {
  const repo = repoOf(opts);
  const file = join(stateDir(repo), "watches.json");
  const watches = readJson(file, {});
  const removed = watches[opts.milestone] ?? null;
  delete watches[opts.milestone];
  writeJson(file, watches);
  const snapshot = join(stateDir(repo), `${slugify(opts.milestone, true)}.json`);
  if (opts.purge && existsSync(snapshot)) rmSync(snapshot);
  return { repo, removed, watches };
}

function cmdWatchList(opts) {
  const repo = repoOf(opts);
  const dir = stateDir(repo);
  const watches = readJson(join(dir, "watches.json"), {});
  const states = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".json") && name !== "watches.json") : [];
  return { repo, stateDir: dir, watches, snapshots: states };
}

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (!token.startsWith("--")) continue;
    const name = token.slice(2);
    const next = rest[i + 1];
    if (next === undefined || next.startsWith("--")) opts[name] = true;
    else {
      opts[name] = next;
      i += 1;
    }
  }
  return { command, opts };
}

const COMMANDS = {
  milestones: cmdMilestones,
  support: cmdSupport,
  report: cmdReport,
  pause: cmdPause,
  unpause: cmdUnpause,
  snapshot: cmdSnapshot,
  mark: cmdMark,
  "watch-add": cmdWatchAdd,
  "watch-remove": cmdWatchRemove,
  "watch-list": cmdWatchList,
};
const REQUIRED = { report: ["milestone"], pause: ["milestone", "by"], unpause: ["milestone"], snapshot: ["milestone"], mark: ["milestone"], "watch-add": ["milestone"], "watch-remove": ["milestone"] };

export function main(argv = process.argv.slice(2)) {
  const { command, opts } = parseArgs(argv);
  const run = COMMANDS[command];
  if (!run) throw new Error(`Unknown command '${command ?? ""}'. Use one of: ${Object.keys(COMMANDS).join(", ")}.`);
  const missing = (REQUIRED[command] ?? []).filter((name) => !opts[name] || opts[name] === true);
  if (missing.length > 0) throw new Error(`${command} needs --${missing.join(", --")}.`);
  return run(opts);
}

const realFileUrl = (path) => {
  try {
    return pathToFileURL(realpathSync(path)).href;
  } catch {
    return pathToFileURL(path).href;
  }
};

// True when this file is the entry point. Compares real paths so a symlinked skill install (the entry path is the link,
// import.meta.url is the target) still runs instead of exiting silently.
export function isMainModule(entry = process.argv[1], moduleUrl = import.meta.url) {
  return Boolean(entry) && realFileUrl(entry) === realFileUrl(fileURLToPath(moduleUrl));
}

const entryPath = process.argv[1];
if (isMainModule()) {
  try {
    process.stdout.write(`${JSON.stringify(main())}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
} else if (entryPath && basename(entryPath) === basename(fileURLToPath(import.meta.url))) {
  process.stderr.write(`milestone-flow.mjs: could not confirm it was run directly (${entryPath}); refusing to exit silently.\n`);
  process.exitCode = 1;
}
