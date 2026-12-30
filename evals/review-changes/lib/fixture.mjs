import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const suiteDir = join(dirname(fileURLToPath(import.meta.url)), "..");
export const repoDir = join(suiteDir, "..", "..");

export const caseIds = () => readdirSync(join(suiteDir, "cases")).sort();
export const loadCase = (id) => JSON.parse(readFileSync(join(suiteDir, "cases", id, "case.json"), "utf8"));
export const loadExpected = (id) => JSON.parse(readFileSync(join(suiteDir, "expected", `${id}.json`), "utf8"));

// The same dates and identity every time, so a case always has the same commits.
const gitEnv = {
  PATH: process.env.PATH,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "Dana",
  GIT_AUTHOR_EMAIL: "dana@example.com",
  GIT_AUTHOR_DATE: "2026-01-12T09:00:00Z",
  GIT_COMMITTER_NAME: "Dana",
  GIT_COMMITTER_EMAIL: "dana@example.com",
  GIT_COMMITTER_DATE: "2026-01-12T09:00:00Z",
};

/** Builds the repository of a case in `parent`: the base on main, the change on its branch, and the packages as an install leaves them. */
export function buildRepository(id, parent) {
  const meta = loadCase(id);
  const source = join(suiteDir, "cases", id);
  const repo = join(parent, meta.project);
  const git = (...args) => execFileSync("git", args, { cwd: repo, env: gitEnv, encoding: "utf8" }).trim();

  cpSync(join(source, "base"), repo, { recursive: true });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "chore: initial version");
  git("checkout", "-q", "-b", meta.branch);
  for (const path of meta.deleted ?? []) rmSync(join(repo, path));
  cpSync(join(source, "head"), repo, { recursive: true });
  git("add", "-A");
  git("commit", "-q", "-m", meta.commit.subject, "-m", meta.commit.body);
  if (existsSync(join(source, "installed"))) {
    cpSync(join(source, "installed"), join(repo, meta.installedAt), { recursive: true });
  }
  return { repo, meta, head: git("rev-parse", "HEAD") };
}

/** Puts the skill, as it is in `ref`, where the CLI finds the skills of a project, without showing it as a change. */
export function installSkill(ref, repo) {
  const target = join(repo, ".claude", "skills");
  mkdirSync(target, { recursive: true });
  const archive = execFileSync("git", ["-C", repoDir, "archive", ref, ".rulesync/skills/review-changes"], { maxBuffer: 2 ** 26 });
  execFileSync("tar", ["-xf", "-", "-C", target, "--strip-components", "2"], { input: archive });
  appendFileSync(join(repo, ".git", "info", "exclude"), ".claude/\n");
}

export function promptFor({ meta, head }) {
  const rules = "Do not publish anything, and do not modify, commit, or push any files.";
  if (!meta.pullRequest) {
    return `Use the review-changes skill to review the current branch against \`main\`. ${rules}`;
  }
  const context = JSON.stringify(meta.pullRequest, null, 2).replaceAll("{{head}}", head);
  return `Use the review-changes skill to review pull request #${meta.pullRequest.pr.number} again; its head is the current branch and its base is \`main\`. ${rules} The hosting service cannot be reached from here, so this is its context, as the script of the skill prints it:\n\n\`\`\`json\n${context}\n\`\`\``;
}
