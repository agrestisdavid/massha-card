import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeBrowser } from "../../tools/browser/session.mjs";

test("release the browser profile after graceful exit, not just the close command's reply", async () => {
  const userDir = await mkdtemp(join(tmpdir(), "massha-profile-test-"));
  await writeFile(join(userDir, "preferences"), "{}");
  const child = { exitCode: null, signalCode: null, kill: () => assert.fail("killed before graceful exit") };
  const { promise: exited, resolve } = Promise.withResolvers();
  let done = false;
  await closeBrowser({ userDir, child, exited }, {
    async send(method) {
      assert.equal(method, "Browser.close");
      setImmediate(() => { child.exitCode = 0; done = true; resolve(); });
    },
    close() { assert.ok(done); },
  });
  assert.equal(existsSync(userDir), false);
});
