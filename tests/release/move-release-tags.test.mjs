import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";

const SCRIPT = resolve(import.meta.dirname, "../../scripts/move-release-tags.sh");
const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};
const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

const git = (cwd, ...args) => execFileSync("git", args, { cwd, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// A bare remote and a clone with one commit per release tag.
function repo(...versions) {
  const root = mkdtempSync(join(tmpdir(), "move-release-tags-"));
  roots.push(root);
  const remote = join(root, "remote.git");
  const work = join(root, "work");
  git(root, "init", "-q", "--bare", remote);
  git(root, "clone", "-q", remote, work);
  for (const version of versions) {
    git(work, "commit", "-q", "--allow-empty", "-m", version);
    git(work, "tag", "-a", version, "-m", `Release ${version}`);
  }
  git(work, "push", "-q", "origin", "HEAD:refs/heads/main", "--tags");
  return { remote, work };
}

const run = (cwd, ...args) => spawnSync("bash", [SCRIPT, ...args], { cwd, env: ENV, encoding: "utf8" });
const remoteTag = (remote, tag) => {
  const result = spawnSync("git", ["rev-parse", "-q", "--verify", `refs/tags/${tag}^{commit}`], { cwd: remote, env: ENV, encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : "";
};
const commitOf = (cwd, tag) => git(cwd, "rev-parse", `refs/tags/${tag}^{commit}`);

test("moves vX and vX.Y to the newest release and is idempotent", () => {
  const { remote, work } = repo("v0.24.0", "v0.25.0", "v0.25.1");
  const result = run(work, "v0.25.1");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(remoteTag(remote, "v0.25"), commitOf(work, "v0.25.1"));
  assert.equal(remoteTag(remote, "v0"), commitOf(work, "v0.25.1"));
  assert.match(result.stdout, /Moved v0\.25 to v0\.25\.1/);
  assert.match(result.stdout, /Moved v0 to v0\.25\.1/);

  const again = run(work, "0.25.1");
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /v0\.25 already points to v0\.25\.1/);
  assert.match(again.stdout, /v0 already points to v0\.25\.1/);
});

test("moves a moving tag that already exists forward", () => {
  const { remote, work } = repo("v1.2.0");
  assert.equal(run(work, "v1.2.0").status, 0);
  git(work, "commit", "-q", "--allow-empty", "-m", "v1.3.0");
  git(work, "tag", "-a", "v1.3.0", "-m", "Release v1.3.0");
  git(work, "push", "-q", "origin", "refs/tags/v1.3.0");
  const result = run(work, "v1.3.0");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(remoteTag(remote, "v1"), commitOf(work, "v1.3.0"));
  assert.equal(remoteTag(remote, "v1.3"), commitOf(work, "v1.3.0"));
  assert.equal(remoteTag(remote, "v1.2"), commitOf(work, "v1.2.0"));
});

test("a patch of an older line moves only its minor tag", () => {
  const { remote, work } = repo("v0.24.0", "v0.25.0", "v0.24.1");
  assert.equal(run(work, "v0.25.0").status, 0);
  const result = run(work, "v0.24.1");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(remoteTag(remote, "v0.24"), commitOf(work, "v0.24.1"));
  assert.equal(remoteTag(remote, "v0"), commitOf(work, "v0.25.0"));
  assert.match(result.stdout, /v0 stays: v0\.25\.0 is the newest release of its line, not v0\.24\.1/);
});

test("orders versions numerically and ignores prereleases and moving tags", () => {
  const { remote, work } = repo("v0.9.0", "v0.10.0-rc.1", "v0.10.0");
  git(work, "tag", "v0.99", "v0.9.0");
  const result = run(work, "v0.10.0");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(remoteTag(remote, "v0"), commitOf(work, "v0.10.0"));
  assert.equal(remoteTag(remote, "v0.10"), commitOf(work, "v0.10.0"));
});

test("dry run prints the moves and pushes nothing", () => {
  const { remote, work } = repo("v0.25.0");
  const result = run(work, "--dry-run", "v0.25.0");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Would move v0\.25 to v0\.25\.0 \([0-9a-f]{40}\): git tag --force v0\.25 [0-9a-f]{40} && git push --force origin refs\/tags\/v0\.25/);
  assert.match(result.stdout, /Would move v0 to v0\.25\.0/);
  assert.equal(remoteTag(remote, "v0"), "");
  assert.equal(remoteTag(remote, "v0.25"), "");
  assert.equal(spawnSync("git", ["rev-parse", "-q", "--verify", "refs/tags/v0"], { cwd: work, env: ENV }).status, 1);
});

test("a prerelease moves nothing", () => {
  const { remote, work } = repo("v1.0.0-rc.1");
  const result = run(work, "v1.0.0-rc.1");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /prerelease/);
  assert.equal(remoteTag(remote, "v1"), "");
});

test("fails on an invalid version, a missing tag, or bad arguments", () => {
  const { work } = repo("v0.25.0");
  assert.equal(run(work, "v0.25").status, 1);
  const missing = run(work, "v0.26.0");
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Release tag v0\.26\.0 does not exist/);
  assert.equal(run(work).status, 2);
  assert.equal(run(work, "v0.25.0", "--unknown").status, 2);
});
