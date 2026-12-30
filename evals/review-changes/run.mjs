#!/usr/bin/env node
// Runs the review skill with a real agent over the fixture repositories and scores the results. It costs money: see README.md.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { buildRepository, caseIds, installSkill, loadExpected, promptFor, repoDir, suiteDir } from "./lib/fixture.mjs";
import { report, scoreReview } from "./lib/score.mjs";

const { values: options } = parseArgs({
  options: {
    out: { type: "string" },
    version: { type: "string", multiple: true, default: ["old=origin/main", "new=HEAD"] },
    case: { type: "string", multiple: true },
    reps: { type: "string", default: "2" },
    model: { type: "string", default: "claude-sonnet-5-5" },
    effort: { type: "string", default: "high" },
    parallel: { type: "string", default: "3" },
    "max-cost": { type: "string", default: "25" },
    "max-run-cost": { type: "string", default: "2" },
    "timeout-minutes": { type: "string", default: "20" },
    "report-only": { type: "boolean", default: false },
  },
});

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
if (process.env.CI) fail("This evaluation runs a paid model and never runs in CI.");
if (!options.out) fail("Give --out <folder> for the results, outside this repository.");
const out = resolve(options.out);
if (`${out}/`.startsWith(`${resolve(repoDir)}/`)) fail("--out must be outside this repository: it holds full transcripts.");

const cases = options.case ?? caseIds();
const unknown = cases.filter((id) => !caseIds().includes(id));
if (unknown.length) fail(`Unknown case: ${unknown.join(", ")}`);
const versions = Object.fromEntries(
  options.version.map((entry) => {
    const [name, ref] = entry.split("=");
    if (!/^[\w.-]+$/.test(name) || !ref) fail(`--version must be name=ref, not ${entry}`);
    return [name, execFileSync("git", ["-C", repoDir, "rev-parse", "--verify", `${ref}^{commit}`], { encoding: "utf8" }).trim()];
  }),
);

const resultsFile = join(out, "results.json");
const runs = existsSync(resultsFile) ? JSON.parse(readFileSync(resultsFile, "utf8")) : [];
const save = () => writeFileSync(resultsFile, `${JSON.stringify(runs, null, 2)}\n`);
const spent = () => runs.reduce((total, run) => total + (run.costUsd ?? 0), 0);

// Skills that belong to the CLI and stay listed. The agent may only start review-changes.
const BUILT_IN_SKILLS = new Set(["design", "doctor", "plugin-authoring"]);

// On macOS, /usr/bin/git needs a cache in the temporary folder, which the sandbox hides. Use the real program.
const gitFolder = execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim();

/** What the CLI loaded besides the skill under test, from its own first message. */
function isolationProblems(init) {
  if (!init) return ["the CLI reported no session"];
  const extra = (init.skills ?? []).filter((name) => name !== "review-changes" && !BUILT_IN_SKILLS.has(name));
  return [
    ...(init.skills?.includes("review-changes") ? [] : ["the skill under test was not loaded"]),
    ...extra.map((name) => `skill ${name}`),
    ...(init.mcp_servers ?? []).map((server) => `MCP server ${server.name}`),
    ...(init.plugins ?? []).filter((plugin) => plugin.path !== "builtin").map((plugin) => `plugin ${plugin.name}`),
    ...(init.memory_paths ? ["memory"] : []),
  ];
}

function runAgent(built) {
  // The folder of this repository can hold other checkouts, so it is closed as a whole.
  const closed = [dirname(realpathSync(repoDir)), realpathSync(out), homedir(), ...slots.filter((slot) => !built.repo.startsWith(`${slot}/`))];
  const settings = {
    disableBundledSkills: true,
    autoMemoryEnabled: false,
    claudeMdExcludes: [`${homedir()}/.claude/**`],
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      network: { allowedDomains: [] },
      // Nothing that shows the answers, a personal file, or the repository of another run.
      filesystem: { denyRead: closed, denyWrite: [...closed, built.repo] },
    },
  };
  const args = [
    "--print", promptFor(built),
    "--model", options.model, "--effort", options.effort,
    "--setting-sources", "project", "--settings", JSON.stringify(settings), "--strict-mcp-config",
    "--tools", "Read,Grep,Glob,Bash,Skill,Agent",
    // The sandbox is what keeps Bash read-only. Without the rule, the CLI refuses loops and some lists of commands.
    "--allowedTools", "Bash", "Read(./**)", "Grep", "Glob", "Agent", "Skill(review-changes)",
    "--permission-mode", "dontAsk", "--no-session-persistence",
    "--max-budget-usd", options["max-run-cost"],
    "--output-format", "stream-json", "--verbose",
  ];
  // A clean environment: nothing of the calling shell or of a parent agent session reaches the run.
  const env = { CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1", GIT_CONFIG_GLOBAL: "/dev/null", SHELL: "/bin/bash", LANG: "en_US.UTF-8" };
  for (const name of ["HOME", "USER", "PATH", "TMPDIR", "ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  env.PATH = `${gitFolder}:${env.PATH}`;
  return new Promise((done) => {
    const child = spawn("claude", args, { cwd: built.repo, env, stdio: ["ignore", "pipe", "pipe"], timeout: Number(options["timeout-minutes"]) * 60_000 });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
    child.on("error", (error) => done({ stdout, stderr: String(error) }));
    child.on("close", () => done({ stdout, stderr }));
  });
}

const parseLine = (line) => {
  try {
    return JSON.parse(line);
  } catch {
    return {};
  }
};

// One folder per parallel run, all known from the start, so that each run can be kept out of the others.
const slots = [];
const freeSlots = [];

async function runOne({ id, version, rep }) {
  const slot = freeSlots.pop();
  const parent = mkdtempSync(join(slot, "run-"));
  const name = `${id}.${version}.${rep}`;
  try {
    const built = buildRepository(id, parent);
    installSkill(versions[version], built.repo);
    const { stdout, stderr } = await runAgent(built);
    writeFileSync(join(out, `${name}.jsonl`), stdout);

    const events = stdout.split("\n").filter(Boolean).map(parseLine);
    const result = events.findLast((event) => event.type === "result");
    const problems = isolationProblems(events.find((event) => event.type === "system" && event.subtype === "init"));
    const skillStarted = events.some((event) => event.type === "assistant" && event.message.content.some((part) => part.type === "tool_use" && part.name === "Skill" && part.input.skill === "review-changes"));
    const usage = Object.values(result?.modelUsage ?? {});
    const error = problems.length
      ? `not isolated: ${problems.join(", ")}`
      : !result
        ? `no result: ${stderr.trim().slice(0, 300) || "stopped or timed out"}`
        : result.is_error || result.subtype !== "success"
          ? `${result.subtype}: ${String(result.result ?? "").slice(0, 300)}`
          : null;
    return {
      case: id, version, commit: versions[version], rep, model: options.model, effort: options.effort, error, skillStarted,
      costUsd: result?.total_cost_usd ?? 0,
      durationMs: result?.duration_ms ?? 0,
      turns: result?.num_turns ?? 0,
      tokens: usage.reduce((total, use) => total + use.inputTokens + use.outputTokens + use.cacheReadInputTokens + use.cacheCreationInputTokens, 0),
      outputTokens: usage.reduce((total, use) => total + use.outputTokens, 0),
      denied: (result?.permission_denials ?? []).length,
      output: result?.result ?? "",
    };
  } finally {
    rmSync(parent, { recursive: true, force: true });
    freeSlots.push(slot);
  }
}

if (!options["report-only"]) {
  mkdirSync(out, { recursive: true });
  for (let index = 0; index < Number(options.parallel); index += 1) slots.push(realpathSync(mkdtempSync(join(tmpdir(), "work-"))));
  freeSlots.push(...slots);
  const queue = [];
  for (let rep = 1; rep <= Number(options.reps); rep += 1) {
    for (const id of cases) {
      for (const version of Object.keys(versions)) {
        if (!runs.some((run) => run.case === id && run.version === version && run.rep === rep && !run.error)) queue.push({ id, version, rep });
      }
    }
  }
  const maxCost = Number(options["max-cost"]);
  const active = new Set();
  // Leaves room for the runs in progress, each as expensive as the most expensive one so far.
  const affordable = () => spent() + (active.size + 1) * Math.max(0.5, ...runs.map((run) => run.costUsd ?? 0)) <= maxCost;
  while (queue.length || active.size) {
    while (queue.length && active.size < Number(options.parallel) && affordable()) {
      const next = queue.shift();
      const task = runOne(next).then((run) => {
        runs.push(run);
        save();
        active.delete(task);
        console.error(`${run.case} ${run.version} #${run.rep}: ${run.error ?? "done"}, ${(run.durationMs / 1000).toFixed(0)} s, $${run.costUsd.toFixed(3)} (total $${spent().toFixed(2)})`);
      });
      active.add(task);
    }
    if (!active.size) break;
    await Promise.race(active);
  }
  for (const slot of slots) rmSync(slot, { recursive: true, force: true });
  if (queue.length) console.error(`Stopped before the cost limit of $${maxCost}: ${queue.length} runs left. Run the same command again with a higher --max-cost to go on.`);
}

for (const run of runs) run.score = scoreReview(run.output, loadExpected(run.case));
const names = Object.keys(versions);
console.log(report(runs, names, caseIds().filter((id) => runs.some((run) => run.case === id))));
console.log(`\nTotal reported cost: $${spent().toFixed(2)}. Cases and expected results: ${suiteDir}`);
