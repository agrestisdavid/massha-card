import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

for (const workflow of ["ci", "release"]) {
  test(`${workflow} checks all locale catalogs after tests and before building`, async () => {
    const yaml = await readFile(new URL(`../../.github/workflows/${workflow}.yml`, import.meta.url), "utf8");
    const commands = [...yaml.matchAll(/^ +- run: (.+)$/gm)].map(([, command]) => command.trim());
    const tests = commands.indexOf("npm test");
    const check = commands.indexOf("npm run i18n:check -- --require-all");
    assert.ok(tests >= 0 && check > tests && check < commands.indexOf("npm run build"),
      "The catalog completeness check must be a separate step after tests and before the build");
  });
}
