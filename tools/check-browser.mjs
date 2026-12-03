#!/usr/bin/env node
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { withPreview } from "./browser/preview.mjs";
import { fullQueueChecks } from "./browser/full-queue-toggle.mjs";
import { layoutChecks } from "./browser/layout.mjs";
import { playerChecks } from "./browser/player.mjs";
import { sizeChecks } from "./browser/size.mjs";

const checks = { layout: layoutChecks, size: sizeChecks, player: playerChecks, "full-queue": fullQueueChecks };
try {
  const { values } = parseArgs({ options: {
    scenario: { type: "string", default: Object.keys(checks).join(",") }, out: { type: "string", default: "screenshots/checks" },
    chrome: { type: "string" }, shots: { type: "boolean" }, "update-measurements": { type: "boolean" }, help: { type: "boolean", short: "h" },
  } });
  if (values.help) console.log(`Usage: npm run check:browser -- [--scenario ${Object.keys(checks).join(",")}] [--shots] [--update-measurements] [--out <dir>] [--chrome <path>]`);
  else {
    const out = resolve(values.out);
    mkdirSync(out, { recursive: true });
    const failures = [];
    for (const name of values.scenario.split(",")) {
      if (!Object.hasOwn(checks, name)) throw new Error(`Unknown scenario: ${name}`);
      // Size checks must see native scrollbars whenever the card would show them.
      await withPreview({ chrome: values.chrome, hideScrollbars: name !== "size" }, async ({ open, errors }) => {
        const checkPage = ({ params, ...options }) => open({ ...options, params: { theme: "light", lang: "de", tab: "discover", media: "radio,audiobooks", ...params } });
        failures.push(...await checks[name]({ open: checkPage, errors, out, shots: values.shots, updateMeasurements: values["update-measurements"] }));
        failures.push(...errors.map(error => `${name}: ${error}`));
      });
    }
    if (failures.length) throw new Error(failures.join("\n"));
    console.log(`All browser checks passed. Reports: ${out}`);
  }
} catch (error) { console.error(error.stack ?? error); process.exitCode = 1; }
