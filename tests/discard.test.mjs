// Discarding one file from the Changes view, against disposable repositories.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { executeAction } from "../mods/nebula-changes/graph/execute.js";
import { commandsFor, dialogFor, doneText } from "../mods/nebula-changes/graph/git.js";

const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.invalid" };

function repo(withCommit = true) {
  const root = mkdtempSync(join(tmpdir(), "nebula-discard-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const exec = async (program, args, options) => {
    const r = spawnSync(program, args, { cwd: options.cwd, env, encoding: "utf8" });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  };
  const status = () => Object.fromEntries(git("status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all").split("\0").filter(Boolean).map((e) => [e.slice(3), e.slice(0, 2)]));
  const write = (name, text) => writeFileSync(join(root, name), text);
  const read = (name) => readFileSync(join(root, name), "utf8");
  git("init", "-q", "-b", "main");
  git("config", "core.autocrlf", "false");
  if (withCommit) {
    for (const name of ["kept.txt", "mod.txt", "staged.txt", "partly.txt", "gone.txt", "a[1].js", "a1.js"]) write(name, "original\n");
    git("add", "-A"); git("commit", "-qm", "initial");
  }
  const discard = async (path) => {
    const head = withCommit ? git("rev-parse", "HEAD").trim() : null;
    const current = git("symbolic-ref", "--short", "HEAD").trim();
    return executeAction({ type: "discard", path, xy: status()[path], hasHead: withCommit }, {}, { root, on: null, head, current }, exec);
  };
  return { root, git, status, write, read, discard, done: () => rmSync(root, { recursive: true, force: true }) };
}

test("each kind of change goes back to HEAD, staged and unstaged alike", async () => {
  const r = repo();
  try {
    r.write("mod.txt", "changed\n");
    r.write("staged.txt", "changed\n"); r.git("add", "staged.txt");
    r.write("partly.txt", "staged\n"); r.git("add", "partly.txt"); r.write("partly.txt", "both\n");
    rmSync(join(r.root, "gone.txt"));
    r.write("new.txt", "untracked\n");
    r.write("added.txt", "added\n"); r.git("add", "added.txt");
    assert.deepEqual(r.status(), { "mod.txt": " M", "staged.txt": "M ", "partly.txt": "MM", "gone.txt": " D", "new.txt": "??", "added.txt": "A " });
    for (const path of ["mod.txt", "staged.txt", "partly.txt", "gone.txt", "new.txt", "added.txt"]) {
      assert.deepEqual(await r.discard(path), { ok: true }, path);
      assert.equal(r.status()[path], undefined, `${path} has no changes left`);
    }
    for (const path of ["mod.txt", "staged.txt", "partly.txt", "gone.txt"]) assert.equal(r.read(path), "original\n", path);
    assert.equal(existsSync(join(r.root, "new.txt")), false, "an untracked file is deleted");
    assert.equal(existsSync(join(r.root, "added.txt")), false, "a new file leaves the disk too");
    assert.deepEqual(r.status(), {});
  } finally { r.done(); }
});

test("a file name is never a pattern", async () => {
  const r = repo();
  try {
    r.write("a[1].js", "changed\n"); r.write("a1.js", "changed\n");
    assert.deepEqual(await r.discard("a[1].js"), { ok: true });
    assert.deepEqual(r.status(), { "a1.js": " M" }, "a1.js matches the glob a[1].js but is left alone");
  } finally { r.done(); }
});

test("before the first commit a staged file is taken out and deleted", async () => {
  const r = repo(false);
  try {
    r.write("first.txt", "x\n"); r.write("other.txt", "y\n"); r.git("add", "-A");
    assert.deepEqual(await r.discard("first.txt"), { ok: true });
    assert.deepEqual(r.status(), { "other.txt": "A " });
    assert.equal(existsSync(join(r.root, "first.txt")), false);
  } finally { r.done(); }
});

test("dialog, refusals and the toast", () => {
  assert.match(dialogFor({ type: "discard", path: "n.txt", xy: "??", hasHead: true }, {}).detail, /^Delete n\.txt\?/);
  assert.match(dialogFor({ type: "discard", path: "m.txt", xy: " M", hasHead: true }, {}).detail, /last committed version/);
  assert.match(dialogFor({ type: "discard", path: "a.txt", xy: "AM", hasHead: true }, {}).detail, /It is new, so it is deleted/);
  assert.equal(dialogFor({ type: "discard", path: "m.txt", xy: " M", hasHead: true }, {}).danger, true);
  assert.throws(() => commandsFor({ type: "discard", path: "c.txt", xy: "UU", hasHead: true }), /Resolve the conflict first/);
  assert.throws(() => commandsFor({ type: "discard", path: "", xy: " M", hasHead: true }), /Invalid file/);
  assert.equal(doneText({ type: "discard", path: "m.txt" }), "Discarded changes to m.txt");
});
