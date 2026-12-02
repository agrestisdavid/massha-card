import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { test } from "node:test";
import { REPO_ROOT } from "../../tools/lib/args.mjs";
import { makePrivateDirectory, privateOutputDirectory, writePrivateFile } from "../../tools/lib/private-output.mjs";

test("canonical output validation uses the nearest existing ancestor", (t) => {
  const box = mkdtempSync(join(tmpdir(), "massha-private-"));
  t.after(() => rmSync(box, { recursive: true, force: true }));
  const root = join(box, "repo");
  makePrivateDirectory(root);
  const inside = [root, root + sep + "nested", join(box, "missing") + sep + ".." + sep + "repo" + sep + "secret"];
  if (process.platform === "win32") inside.push(root.toUpperCase() + sep + "secret");
  for (const dir of inside) assert.throws(() => privateOutputDirectory(dir, "--out", root), /outside the repository/);
  const dir = privateOutputDirectory(join(box, "repo-sibling", "new"), "--out", root);
  assert.equal(dir, join(realpathSync.native(box), "repo-sibling", "new"));
  assert.equal(existsSync(dir), false, "validation must not create artifacts");
  makePrivateDirectory(dir);
  const file = join(dir, "calls.jsonl");
  writePrivateFile(file, "old");
  writePrivateFile(file, "a");
  writePrivateFile(file, "b", { append: true });
  assert.equal(readFileSync(file, "utf8"), "ab");
  if (process.getuid) {
    assert.equal(statSync(dir).mode & 0o777, 0o700);
    assert.equal(statSync(file).mode & 0o777, 0o600);
  }
});

test("both live CLIs refuse a repository output before authenticating", () => {
  for (const [script, flag] of [["server", "--log-dir"], ["shots", "--out"]]) {
    const child = spawnSync(process.execPath, [`tools/live-preview/${script}.mjs`, flag, REPO_ROOT,
      "--ha-url", "http://127.0.0.1", "--config", "none"], { encoding: "utf8", env: { SystemRoot: process.env.SystemRoot ?? "" } });
    assert.equal(child.status, 2);
    assert.match(child.stderr, new RegExp(flag + " must be outside the repository"));
  }
});
