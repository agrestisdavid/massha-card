import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readLicenseBanner } from "../../tools/license-banner.mjs";

for (const file of ["LICENSE", "THIRD_PARTY_NOTICES.md"]) {
  test(`rejects a closing comment in ${file} before building the bundle`, t => {
    const dir = mkdtempSync(join(tmpdir(), "license-banner-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, "LICENSE"), "Example license");
    writeFileSync(join(dir, "THIRD_PARTY_NOTICES.md"), "Example notices");
    writeFileSync(join(dir, file), "First line\n*/ trailing text");
    assert.throws(() => readLicenseBanner(dir), {
      message: `Cannot build license banner: ${file} contains the closing comment sequence */`,
    });
  });
}
